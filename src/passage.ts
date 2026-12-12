// the verbs over a built cut (wiki tools/trailer/index.md, The verbs and Versions): each section's levels, a passage clipped
// with its sound (and the same passage of a kept version), a version kept, the take file of a shot
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { brandless, coverImageOf, endcardOf, imageAs, type Loaded, load, mockMark, noThumbnail, Refused, type Say, takesOfLoaded } from './build.ts'
import { ffmpeg } from './ffmpeg.ts'
import { momentAt, type Trailer } from './grammar.ts'
import { coverLead } from './graph.ts'
import { cutStem, versionName, versionOf } from './versions.ts'
import { gitSync } from './util/git.ts'
import { host } from './host.ts'
import { thumbnailOfVideo } from './covers.ts'

const outOf = (l: Pick<Loaded, 'dir'>): string => join(l.dir, 'out')

/** the built video of a cut, refused when the build never ran */
function builtOf(l: Pick<Loaded, 'dir' | 'file' | 't'>, cwd: string): string {
    const f = join(outOf(l), `${l.t.name}.mp4`)
    if (!existsSync(f)) throw new Refused(`no ${relative(cwd, f)}: sk trailer ${relative(cwd, l.file)} first`)
    return f
}

/** a moment of the cut on its clock: a section or a mark, a shot, or seconds; `end` takes its end */
export function momentOf(t: Pick<Trailer, 'sections' | 'timelineAt' | 'shots'>, name: string, end: boolean): number {
    const m = momentAt(t, name, end)
    if (m === null) throw new Refused(`${name}: no section, mark or shot of that name (or write seconds)`)
    return m
}

/** each section's loudness in the built cut, and its step from the section before */
export async function levels(l: Loaded, say: Say, cwd: string): Promise<void> {
    const video = builtOf(l, cwd)
    if (l.t.sections.length === 0 || l.t.timelineAt === null) throw new Refused('levels: this cut has no section')
    // the video clock: the cut's, after the thumbnail's frames
    const at0 = l.t.timelineAt + coverLead(l.t)
    const rows = await Promise.all(
        l.t.sections.map(async (s) => {
            const err = await ffmpeg(['-loglevel', 'info', '-ss', String(at0 + s.at), '-t', String(s.seconds), '-i', video, '-vn', '-af', 'volumedetect', '-f', 'null', '-'])
            const mean = Number(/mean_volume: (-?[\d.]+)/.exec(err)?.[1] ?? Number.NaN)
            const max = Number(/max_volume: (-?[\d.]+)/.exec(err)?.[1] ?? Number.NaN)
            return { s, mean, max }
        }),
    )
    say(`${relative(cwd, video)}: each section's mean and peak, dB (video clock)`)
    rows.forEach((r, i) => {
        const prev = rows[i - 1]
        const step = prev ? `${r.mean - prev.mean >= 0 ? '+' : ''}${(r.mean - prev.mean).toFixed(1)}` : ''
        say(`  ${r.s.name.padEnd(12)} ${(at0 + r.s.at).toFixed(1).padStart(6)} s ${r.s.seconds.toFixed(1).padStart(5)} s   mean ${r.mean.toFixed(1).padStart(6)}  peak ${r.max.toFixed(1).padStart(5)}  ${step.padStart(5)}`)
    })
}

/** a kept version's video: the one mp4 of `versions/<v>/` */
export function versionVideo(dir: string, v: string): string | null {
    const d = join(dir, 'versions', v)
    if (!existsSync(d)) return null
    const f = readdirSync(d).find((x) => x.endsWith('.mp4'))
    return f ? join(d, f) : null
}

/** the version a cut names for what was typed (versions.ts): its own `v<n>` or `<stem>-v<n>`, a refusal otherwise */
const ownVersion = (l: Pick<Loaded, 'file'>, typed: string): string => {
    try {
        return versionName(cutStem(l.file), typed)
    } catch (e) {
        throw new Refused((e as Error).message)
    }
}

/** a version's cut text read as today's tool reads it, with the cut's own recipes, and its video */
async function versionCut(l: Loaded, typed: string, cwd: string): Promise<{ t: Trailer; video: string }> {
    const v = ownVersion(l, typed)
    const text = join(l.dir, 'versions', `${v}.trailer`)
    if (!existsSync(text)) throw new Refused(`no ${relative(cwd, text)}`)
    const kept = await load(text, l.root, { dir: l.dir, check: false })
    if (kept.errors.length > 0) throw new Refused(`${v} does not read with today's tool (an older version builds only in a worktree at its tag): ${kept.errors[0]!.message}`)
    let video = versionVideo(l.dir, v) ?? join(l.dir, 'versions', v, `${basename(l.dir)}-${v}.mp4`)
    // a version the disk let go comes back from the media store
    if (!existsSync(video)) video = (await host().versionVideoBack(l.root, basename(l.dir), v)) ?? video
    if (!existsSync(video)) throw new Refused(`no ${relative(cwd, video)}, on the disk or in the media store`)
    return { t: kept.t, video }
}

/** the passage from `from` to the end of `to` as its own mp4, sound included; with a version, the same passage of it too */
export async function clip(l: Loaded, from: string, to: string, pad: number, version: string | undefined, say: Say, cwd: string): Promise<void> {
    const cut = async (t: Trailer, video: string, out: string): Promise<void> => {
        const a = Math.max(0, momentOf(t, from, false) + coverLead(t) - pad)
        const b = momentOf(t, to, true) + coverLead(t) + pad
        if (b <= a) throw new Refused(`clip: ${to} ends before ${from} starts`)
        await ffmpeg(['-ss', String(a), '-to', String(b), '-i', video, '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out], { nice: 10 })
        say(`ok: ${relative(cwd, out)} (${a.toFixed(2)} to ${b.toFixed(2)} s)`)
    }
    const tag = from === to ? from : `${from}-${to}`
    await cut(l.t, builtOf(l, cwd), join(outOf(l), `clip-${tag}.mp4`))
    if (version) {
        const v = await versionCut(l, version, cwd)
        await cut(v.t, v.video, join(outOf(l), `clip-${tag}-${ownVersion(l, version)}.mp4`))
    }
}

const BUILD_HASH = '.build.hash'

/** the facts a shots folder keeps beside its files (`.media.json`, written by a host that moves shots to a store), by
 *  file name; none when it has no record */
export function shotFacts(folder: string): Record<string, unknown> {
    try {
        return JSON.parse(readFileSync(join(folder, '.media.json'), 'utf8')) as Record<string, unknown>
    } catch {
        return {}
    }
}

/** a kept video's start image, `<video>-thumbnail.jpg` beside it, the one its build opened it on (the out jpg, else
 *  the file the word names); a video built before every build opened on it is covered here. With no word, what to add */
export async function thumbnailKept(l: Loaded, video: string, say: Say, cwd: string): Promise<void> {
    if (!l.t.thumbnail) {
        say(`WARN ${relative(cwd, l.file)}: no thumbnail word, so ${relative(cwd, video)} opens on its own frame 0: ${noThumbnail(l.t, basename(l.file).replace(/\.trailer$/, ''), brandless(l.root))}`)
        return
    }
    const pic = thumbnailOfVideo(video)
    const built = thumbnailOfVideo(join(outOf(l), `${l.t.name}.mp4`))
    const named = coverImageOf(l, l.t.thumbnail.file)
    if (existsSync(built)) copyFileSync(built, pic, constants.COPYFILE_FICLONE)
    else if (named) await imageAs(named, pic)
    else throw new Refused(`${relative(cwd, l.file)}:${l.t.thumbnail.line}: no ${l.t.thumbnail.file} beside it`)
    const cover = host().coverKept
    if (cover === null) {
        say(`ok: ${relative(cwd, pic)}, beside ${relative(cwd, video)}`)
        return
    }
    const c = await cover(l.root, video, pic)
    say(`ok: ${relative(cwd, pic)}, and ${relative(cwd, video)} ${c.did === 'kept' ? 'opens on it as built' : `opens on it now: its build did not (${c.seconds.toFixed(1)} s)`}`)
}

/** keep the built cut as a version: its text, its video, its strip and each shot's take, cloned so they cost nothing.
 *  main.trailer keeps `v<n>`, another cut `<stem>-v<n>` (versions.ts). A mock keeps no take: the shelf in out/ is an
 *  older build's */
/** the built cut kept as version `typed`: its text, video, strip and takes; the kept video's path */
export function keep(l: Loaded, typed: string, say: Say, cwd: string): string {
    const v = ownVersion(l, typed)
    const text = join(l.dir, 'versions', `${v}.trailer`)
    const dir = join(l.dir, 'versions', v)
    if (existsSync(text) || existsSync(dir)) throw new Refused(`${v} is kept already: versions are never overwritten`)
    const video = builtOf(l, cwd)
    mkdirSync(join(dir, 'shots'), { recursive: true })
    writeFileSync(text, readFileSync(l.file, 'utf8'))
    // a build rewrites its files in place: a link would turn the version into the next build, a clone costs nothing on APFS
    const clone = (a: string, b: string): void => copyFileSync(a, b, constants.COPYFILE_FICLONE)
    const kept = join(dir, `${basename(l.dir)}-${v}.mp4`)
    clone(video, kept)
    const ending = endcardOf(video)
    if (l.t.endcard?.file && existsSync(ending)) clone(ending, endcardOf(kept))
    // the kept video opens on its thumbnail once covered (thumbnailKept): the render it came from is known by this
    writeFileSync(join(dir, BUILD_HASH), String(Bun.hash(readFileSync(video))))
    const strip = join(outOf(l), `${l.t.name}.strip.png`)
    if (existsSync(strip)) clone(strip, join(dir, `${l.t.name}.strip.png`))
    const shots = join(outOf(l), `${l.t.name}-shots`)
    const mock = existsSync(mockMark(l))
    // the shelf's facts go with it: a shot the media store let go stays known to the version, fetched back on demand
    const files = !mock && existsSync(shots) ? readdirSync(shots) : []
    for (const f of files) clone(join(shots, f), join(dir, 'shots', f))
    const count = new Set([...files.filter((f) => !f.startsWith('.')), ...Object.keys(shotFacts(shots))]).size
    // the clones are the machine's: git keeps the text and the index, never a version's folder
    const ignored = gitSync(l.root, ['check-ignore', '-q', dir]).code === 0
    const ignore = join(l.dir, 'versions', '.gitignore')
    if (!ignored && !existsSync(ignore)) writeFileSync(ignore, '*/\n')
    say(`ok: kept ${v}: ${relative(cwd, text)}, ${relative(cwd, dir)}/ (the video, ${existsSync(endcardOf(kept)) ? 'its end image, ' : ''}the strip, ${mock ? 'no take: the cut is a mock' : `${count} shots`})`)
    say(`then: its row in ${relative(cwd, join(l.dir, 'versions', 'index.md'))}, commit ${relative(cwd, text)} and that index, git tag trailer-${basename(l.dir)}-${v}, push the commit and the tag`)
    return kept
}

/** the built cut kept as its next version, the moment a thread shows it: one past the highest this cut has kept. null
 *  when the last kept version already holds this very render (a second post on one build) */
export function keepShown(l: Loaded, say: Say, cwd: string): string | null {
    const video = builtOf(l, cwd)
    const stem = cutStem(l.file)
    const dir = join(l.dir, 'versions')
    const kept = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith('.trailer')).map((f) => versionOf(basename(f, '.trailer')))
    const last = Math.max(0, ...kept.filter((k) => k?.cut === stem).map((k) => k!.n))
    const before = last > 0 ? versionVideo(l.dir, ownVersion(l, `v${last}`)) : null
    const was = before && existsSync(join(dirname(before), BUILD_HASH)) ? readFileSync(join(dirname(before), BUILD_HASH), 'utf8') : before ? String(Bun.hash(readFileSync(before))) : null
    if (was !== null && was === String(Bun.hash(readFileSync(video)))) return null
    keep(l, `v${last + 1}`, say, cwd)
    return ownVersion(l, `v${last + 1}`)
}

/** the take file of each named shot or footage block */
export function footage(l: Loaded, names: string[], say: Say, cwd: string): void {
    const takes = takesOfLoaded(l)
    for (const name of names) {
        const s = [...l.t.shots, ...l.t.footage].find((x) => x.name === name)
        if (!s) throw new Refused(`${name}: no shot or footage block of that name`)
        const tk = takes.find((x) => x.shot === s)
        if (!tk) {
            say(`${name}  no take: its film is ${s.film?.kind ?? 'nothing'}`)
            continue
        }
        say(`${name}  ${relative(cwd, tk.file)}${existsSync(tk.file) ? '' : '  (not filmed)'}`)
    }
}
