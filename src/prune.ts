// the trailer's cache kept small (wiki tools/trailer/index.md, The cache): what the cuts of every trailer folder still use
// stays, the rest goes. Runs after a stitch when what it reads moved, and by hand (`sk trailer prune [--dry]`). What a
// cut uses is named by the build's own key functions; a file younger than an hour is never deleted: another build may
// be writing or reading it
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { cutFiles, load } from './build.ts'
import { SCORE, musicCues } from './grammar.ts'
import { pieces } from './plan.ts'
import { stageFile } from './stage.ts'
import { bytesWords } from './util/words.ts'
import { host } from './host.ts'

/** the renders kept per section: the one the cut plays and the one before it, so undoing an edit renders nothing */
const KEEP_PER_SECTION = 2
/** a file younger than this is never deleted */
export const RENDER_GRACE_MS = 60 * 60_000
/** the folders the trailer's code writes; any other folder of the cache is dead and goes whole */
const FOLDERS = ['footage', 'pieces', 'sound', 'score', 'titles']

/** what the cuts use, by file name in each folder; `broken` names the cuts that do not read */
export interface Live {
    footage: Set<string>
    /** the render stems of pieces/, pieces/mix/ and pieces/vertical/ */
    stems: Set<string>
    sound: Set<string>
    score: Set<string>
    titles: Set<string>
    broken: string[]
}

/** the live set: each cut read, the name of every cache file its build reads, by the build's own key functions */
export async function liveSet(root: string): Promise<Live> {
    const live: Live = { footage: new Set(), stems: new Set(), sound: new Set(), score: new Set(), titles: new Set(), broken: [] }
    const [{ fileOf, titleRequest }, { trailerCache, takesOf }, { scoreWavFile }, { scoreModuleFile, scoreModule }, titles, { lookOf }, fonts, { titleMotions }, { resolveStyles }, { draftOf }] = await Promise.all([
        import('./build.ts'),
        import('./footage.ts'),
        import('./score/sound.ts'),
        import('./score/score.ts'),
        import('./titles.ts'),
        import('./look.ts'),
        import('./fonts.ts'),
        import('./graph.ts'),
        import('./grammar.ts'),
        import('./draft.ts'),
    ])
    const brand = await host().loadBrand(root)
    const look = typeof brand === 'string' ? null : lookOf(brand, await host().identityLogo(root))
    for (const file of cutFiles(root)) {
        // whatever a cut throws (its parse, the unit's take, its score), it is named and the keyed folders stay
        try {
            const l = await load(file, root, { check: false })
            const why = l.errors[0]
            if (why) {
                live.broken.push(`${relative(root, file)}:${why.line}: ${why.message}`)
                continue
            }
            const t = l.t
            const names = { footage: [] as string[], stems: [`mix-${t.name}`] as string[], titles: [] as string[], score: [] as string[], sound: [] as string[] }
            // the cut and its draft (draft.ts), each its takes, pieces and titles; the draft plays the cut's mix
            for (const lv of [l, { ...l, t: draftOf(t) }]) {
                const tv = lv.t
                names.footage.push(...takesOf(tv, root, l).map((tk) => basename(tk.file)))
                // a stage's video, by the stage's own key
                for (const s of tv.shots)
                    if (s.film?.kind === 'stage') names.footage.push(basename(stageFile({ root, cache: trailerCache(root, 'footage'), t: tv, shot: s, fileOf: (p) => fileOf(p, l), card: look?.ground[0] ?? '' }).file))
                for (const p of pieces(tv)) names.stems.push(`${tv.name}-${p.name}`)
                names.stems.push(`${tv.name}-vertical`)
                if (!look) continue
                const dir = trailerCache(root, 'titles')
                names.titles.push(basename(titles.cardFile(dir, tv.size, look)))
                resolveStyles(tv, (typeof brand === 'object' && brand?.trailer?.styles) || {})
                const motions = titleMotions(tv)
                tv.shots.forEach((s, i) =>
                    s.titles.forEach((ti, j) => {
                        const f = ti.fx?.font
                        const font = f === undefined ? null : fonts.isFontFile(f) ? fileOf(f, l) : fonts.googleFile(f, ti.fx?.weight ?? 400)
                        names.titles.push(basename(titles.titleFile(dir, { ...titleRequest(lv, ti, look, motions[i]![j]!), font })))
                    }),
                )
            }
            if (t.score && l.score) {
                names.score.push(basename(scoreModuleFile(scoreModule(t.score, t.sections).text, trailerCache(root, 'score'))))
                const sound = trailerCache(root, 'sound')
                names.sound.push(basename(scoreWavFile(l.score, l.score.seconds, sound)))
                for (const { cue, at, end } of musicCues(t)) if (cue.song === SCORE) names.sound.push(basename(scoreWavFile(l.score, cue.from + end - at, sound)))
            }
            for (const k of ['footage', 'stems', 'titles', 'score', 'sound'] as const) for (const n of names[k]) live[k].add(n)
        } catch (e) {
            live.broken.push(`${relative(root, file)}: ${(e as Error).message}`)
        }
    }
    return live
}

/** a file the prune deletes: its bytes, and whether another hard link keeps them on disk */
interface Doomed {
    file: string
    bytes: number
    linked: boolean
}

const doomed = (file: string): Doomed => {
    const s = statSync(file)
    return { file, bytes: s.size, linked: s.nlink > 1 }
}

/** the files of `dir` that `keep` refuses, past the grace */
export function unlisted(dir: string, keep: (name: string) => boolean, now = Date.now()): Doomed[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && !keep(e.name))
        .map((e) => join(dir, e.name))
        .filter((f) => now - statSync(f).mtimeMs > RENDER_GRACE_MS)
        .map(doomed)
}

/** a file stays when a cut names it, and every file named after it (its stamp `<file>.json`, its box, its levels) */
export const keepListed =
    (names: ReadonlySet<string>) =>
    (name: string): boolean =>
        names.has(name) || [...names].some((n) => name.startsWith(`${n}.`))

const RENDER_RE = /^(.+)-([0-9a-f]{16})(?:\.part)?(?:\.\w+)+$/

/** the renders of `dir` that go: every render of a stem no cut has (a renamed section, a shot's preview), and past the
 *  newest `keep` of each live stem (a cache hit touches it). `stems` null: no stem is dropped */
export function oldRenders(dir: string, stems: ReadonlySet<string> | null, keep = KEEP_PER_SECTION, now = Date.now()): Doomed[] {
    if (!existsSync(dir)) return []
    const byStem = new Map<string, Map<string, number>>()
    for (const e of readdirSync(dir, { withFileTypes: true }).filter((x) => x.isFile())) {
        const m = RENDER_RE.exec(e.name)
        if (!m) continue
        const keys = byStem.get(m[1]!) ?? new Map<string, number>()
        keys.set(m[2]!, Math.max(keys.get(m[2]!) ?? 0, statSync(join(dir, e.name)).mtimeMs))
        byStem.set(m[1]!, keys)
    }
    const kept = new Set<string>()
    for (const [stem, keys] of byStem) {
        if (stems !== null && !stems.has(stem)) continue
        for (const [k] of [...keys].sort((x, y) => y[1] - x[1]).slice(0, keep)) kept.add(`${stem}-${k}`)
    }
    return unlisted(
        dir,
        (name) => {
            const m = RENDER_RE.exec(name)
            return m === null ? stems === null : kept.has(`${m[1]}-${m[2]}`)
        },
        now,
    )
}

/** what one folder frees */
export interface Freed {
    folder: string
    files: number
    /** bytes the disk gets back */
    bytes: number
    /** bytes another hard link keeps */
    linked: number
}

export interface Pruned {
    freed: Freed[]
    /** the cuts that do not read: the folders keyed on what the cuts use were left alone */
    broken: string[]
}

function filesUnder(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]))
}

const cacheOf = async (root: string): Promise<string> => join((await import('./footage.ts')).trailerCache(root, 'footage'), '..')

/** each folder's files that go, as of `now`; `now` Infinity names the files only their age keeps too */
function planOf(cache: string, live: Live, now: number): [string, Doomed[]][] {
    const whole = live.broken.length === 0
    // titles/ holds the vertical's drawings too: only a title's and a card's files are the prune's
    const ownTitle = (n: string): boolean => /^(title|card)-[0-9a-f]{16}\./.test(n)
    const plan: [string, Doomed[]][] = [
        ['footage/', whole ? unlisted(join(cache, 'footage'), keepListed(live.footage), now) : []],
        ['pieces/', ['', 'mix', 'vertical'].flatMap((d) => oldRenders(join(cache, 'pieces', d), whole ? live.stems : null, KEEP_PER_SECTION, now))],
        ['sound/', whole ? unlisted(join(cache, 'sound'), keepListed(live.sound), now) : []],
        ['score/', whole ? unlisted(join(cache, 'score'), keepListed(live.score), now) : []],
        ['titles/', whole ? unlisted(join(cache, 'titles'), (n) => !ownTitle(n) || keepListed(live.titles)(n), now) : []],
    ]
    const dead = existsSync(cache) ? readdirSync(cache, { withFileTypes: true }).filter((e) => e.isDirectory() && !FOLDERS.includes(e.name)) : []
    for (const d of dead) plan.push([`${d.name}/ (dead)`, filesUnder(join(cache, d.name)).map(doomed)])
    return plan
}

/** what the last whole prune read, and when the first file it spared for its age comes of age */
interface Stamp {
    key: string
    until: number
}

const stampFile = (cache: string): string => join(cache, 'prune.json')

/** what the prune reads that a build can change: every cut's text, every file name in the cache's folders. The same
 *  key and no spared file of age: the prune would find what it found */
async function pruneKey(root: string, cache: string): Promise<string> {
    const { cutFiles } = await import('./build.ts')
    const h = new Bun.CryptoHasher('sha1')
    for (const f of cutFiles(root)) h.update(`${f}\0`).update(readFileSync(f)).update('\0')
    const folders = existsSync(cache) ? readdirSync(cache, { withFileTypes: true }).filter((e) => e.isDirectory()) : []
    for (const d of folders.map((e) => e.name).sort()) h.update(`${d}/\0${filesUnder(join(cache, d)).sort().join('\0')}\0`)
    return h.digest('hex')
}

/** the prune after a build: skipped while nothing it reads moved and no file it spared has come of age */
export async function pruneIfMoved(root: string, now = Date.now()): Promise<Pruned | null> {
    const cache = await cacheOf(root)
    let s: Stamp | null = null
    try {
        s = JSON.parse(readFileSync(stampFile(cache), 'utf8')) as Stamp
    } catch {}
    if (s !== null && now < s.until && s.key === (await pruneKey(root, cache))) return null
    return prune(root, { dry: false, now })
}

/** plans every folder's prune, then deletes unless `dry`; a whole prune writes its stamp */
export async function prune(root: string, o: { dry: boolean; now?: number }): Promise<Pruned> {
    const now = o.now ?? Date.now()
    const cache = await cacheOf(root)
    const live = await liveSet(root)
    const plan = planOf(cache, live, now)
    if (!o.dry && existsSync(cache)) {
        for (const [, ds] of plan) for (const d of ds) rmSync(d.file, { force: true })
        for (const d of readdirSync(cache, { withFileTypes: true }).filter((e) => e.isDirectory() && !FOLDERS.includes(e.name))) rmSync(join(cache, d.name), { recursive: true, force: true })
        rmSync(stampFile(cache), { force: true })
        if (live.broken.length === 0) {
            const spared = planOf(cache, live, Number.POSITIVE_INFINITY).flatMap(([, ds]) => ds.filter((d) => existsSync(d.file)))
            const until = Math.min(Number.MAX_SAFE_INTEGER, ...spared.map((d) => statSync(d.file).mtimeMs + RENDER_GRACE_MS))
            writeFileSync(stampFile(cache), JSON.stringify({ key: await pruneKey(root, cache), until } satisfies Stamp))
        }
    }
    return {
        freed: plan.map(([folder, ds]) => ({ folder, files: ds.length, bytes: ds.reduce((n, d) => n + (d.linked ? 0 : d.bytes), 0), linked: ds.reduce((n, d) => n + (d.linked ? d.bytes : 0), 0) })),
        broken: live.broken,
    }
}


/** the report, a line a folder; `short` folds it into one line for the end of a build */
export function sayPruned(p: Pruned, dry: boolean, short = false): string[] {
    const total = p.freed.reduce((n, f) => n + f.bytes, 0)
    const files = p.freed.reduce((n, f) => n + f.files, 0)
    if (short) return [`cache pruned: ${files} files, ${bytesWords(total)} freed${p.broken.length > 0 ? ` (a cut does not read, the keyed folders left alone: ${p.broken[0]})` : ''}`]
    return [
        dry ? 'trailer cache, a dry run: nothing deleted' : 'trailer cache pruned',
        ...p.freed.map((f) => `  ${f.folder.padEnd(20)} ${String(f.files).padStart(5)} files  ${bytesWords(f.bytes).padStart(9)}${f.linked > 0 ? `  (and ${bytesWords(f.linked)} a hard link keeps)` : ''}`),
        `  ${'total'.padEnd(20)} ${String(files).padStart(5)} files  ${bytesWords(total).padStart(9)}${dry ? ' would be freed' : ' freed'}`,
        ...(p.broken.length > 0 ? [`  footage, sound, score, titles and unknown sections left alone: a cut does not read (${p.broken.join('; ')})`] : []),
    ]
}
