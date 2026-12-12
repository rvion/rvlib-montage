// a cut's .trailer file → its mp4: load (parse, resolve every file and sound), film what is missing, draw the titles,
// stitch the pieces, lay the strip, write the montage page. `sk trailer` and its verbs call these
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { SoundRequest, TrailerCheckInput, TrailerUnit } from './adapter.ts'
import { type FilmVerb, type Film, gridCells, namedStyles, parseTrailer, placeOf, resolveStyles, COVER_FRAMES, THUMBNAIL_FORM, thumbnailHint, endcardHint, upright, ENDCARD_FORM, type Title, type SoundGen, type SoundRun, SCORE, SCORE_LEAD, type Shot, starts, total, cutsTake, type Trailer, type TrailerError, musicCues, NO_MUSIC, type Voice } from './grammar.ts'
import { filmLineOf, type Recipe, takesOf, trailerCache } from './footage.ts'
import { layerFiles } from './layer.ts'
import type { BrandLike, TrailerLook } from './look.ts'
import { frameSpans, fresh, isTake, movedParts, type Refilm, recipeWords, type Take, takeIsStill, takesToFilm, type World, type WorldState, worldFor } from './plan.ts'
import { decodeStates, edgeChanges } from './states.ts'
import { type ItemAnswer, type CutPlan, shotStatus, type ShotStatus, statusText, summaryOf, summaryText, type TakeFact, type TakeFacts } from './shot-state.ts'
import { type CompiledScore, compileScore } from './score/score.ts'
import { coverLead, coverTail, GROW_RES, type GridCell, type Source, titleMotions } from './graph.ts'
import type { TitleMotion } from './motion.ts'
import type { TitleRequest } from './titles.ts'
import type { Stitched } from './stitch.ts'
import { projectCli, readVocab } from './vocab.ts'
import { versionOf } from './versions.ts'
import { timed } from './profile.ts'
import { host } from './host.ts'
import { loadConfig } from './config.ts'
import { thumbnailOfVideo } from './covers.ts'
import type { Draft } from './draft.ts'

export type Say = (line: string) => void

export class Refused extends Error {}
const refuse = (why: string): never => {
    throw new Refused(why)
}

/** every cut a build can name: each `.trailer` under `trailer/`, at any depth, a kept version's and `out/` left out */
export function cutFiles(root: string, dir = join(root, 'trailer')): string[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? (e.name === 'versions' || e.name === 'out' ? [] : cutFiles(root, join(dir, e.name))) : e.name.endsWith('.trailer') ? [join(dir, e.name)] : []))
        .sort()
}

/** every `.trailer` under `trailer/<trailer>/` */
export function trailerFiles(root: string): string[] {
    const dir = join(root, 'trailer')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
        .filter((d) => statSync(join(dir, d)).isDirectory())
        .flatMap((d) => readdirSync(join(dir, d)).filter((f) => f.endsWith('.trailer')).map((f) => join(dir, d, f)))
        .sort()
}

/** the .trailer a command names: a file, a folder's main.trailer (or its one .trailer), or the one under trailer/ */
export function trailerFile(arg: string | undefined, root: string, cwd: string): string {
    if (arg !== undefined) {
        const p = resolve(cwd, arg)
        if (existsSync(p) && statSync(p).isDirectory()) {
            if (existsSync(join(p, 'main.trailer'))) return join(p, 'main.trailer')
            const own = readdirSync(p).filter((f) => f.endsWith('.trailer'))
            return own.length === 1 ? join(p, own[0]!) : refuse(own.length === 0 ? `${arg} has no .trailer` : `${arg} has several cuts, name one: ${own.join(', ')}`)
        }
        return existsSync(p) ? p : refuse(`no file ${arg}`)
    }
    const all = trailerFiles(root)
    if (all.length === 1) return all[0]!
    return refuse(all.length === 0 ? 'no .trailer under trailer/<trailer>/: write trailer/<name>/main.trailer (wiki tools/trailer/index.md)' : `several cuts, name one: ${all.map((f) => relative(cwd, f)).join(', ')}`)
}

/** a sound or a media word that names a file rather than an id */
export const isFileWord = (w: string): boolean => w.includes('/') || /\.[a-z0-9]{2,5}$/i.test(w)

export interface Loaded {
    root: string
    file: string
    dir: string
    t: Trailer
    errors: TrailerError[]
    /** what the trailer unit's check said and never blocks */
    warnings: TrailerError[]
    /** the project CLI's argv, null when the repo has none */
    cli: string[] | null
    verbs: FilmVerb[] | null
    /** the score's notes, null when the cut has none or it failed */
    score: CompiledScore | null
    /** each `@<file>` word of a film line, found */
    recipes: Map<string, Recipe>
    /** the repo's trailer unit, null when it has none */
    unit: TrailerUnit | null
}

/** a file a line names: beside the .trailer first, then from the repo root */
export function fileOf(path: string, l: Pick<Loaded, 'dir' | 'root'>): string | null {
    if (isAbsolute(path)) return existsSync(path) ? path : null
    for (const f of [join(l.dir, path), join(l.root, path)]) if (existsSync(f)) return f
    return null
}

/** the file parsed and checked against the repo: every error at its line, all at once; the trailer unit's check with
 *  it unless `o.check` is false (a cut read only for its keys); `o.fresh` reads the rows and the unit again; `o.missing`
 *  what a cut with no start or end image, or one whose file is not there, is: an error (a render that ships), a
 *  warning (`warn`, a mock or a preview, which never ships, built without that image), nothing (`skip`, a score heard alone, which renders no video) */
export async function load(file: string, root: string, o: { text?: string; dir?: string; check?: boolean; fresh?: boolean; variant?: string; missing?: 'warn' | 'skip' } = {}): Promise<Loaded> {
    const text = o.text ?? readFileSync(file, 'utf8')
    // a watch's build reads the rows and the unit again: a bumped version or an edited unit keys as a fresh run would
    if (o.fresh) {
        ;(await import('./vocab.ts')).forgetVocab()
        host().forgetUnit(root)
    }
    const cli = projectCli(root)
    let verbs: FilmVerb[] | null = null
    const errors: TrailerError[] = []
    const unit = await host().loadUnit(root)
    const presets = loadConfig(root)?.presets
    const variant = { ...(o.variant !== undefined ? { variant: o.variant } : {}), ...(unit?.page ? { pageWords: unit.page.words } : {}), ...(presets ? { presets } : {}) }
    const stem = basename(file).replace(/\.trailer$/, '')
    let parsed = parseTrailer(text, { verbs: null, stem, ...variant })
    // the project CLI is asked only when a film line does not read as a core film
    const lines = text.split('\n')
    if (cli !== null && parsed.errors.some((e) => /^\s*film\s/.test(lines[e.line - 1] ?? ''))) {
        try {
            verbs = readVocab(root, cli)
            parsed = parseTrailer(text, { verbs, stem, ...variant })
        } catch (e) {
            errors.push({ line: 1, message: (e as Error).message })
        }
    }
    const t = parsed.trailer
    const l: Loaded = { root, file, dir: o.dir ?? dirname(file), t, errors: [...errors, ...parsed.errors], warnings: [], cli, verbs, score: null, recipes: new Map(), unit }
    l.errors.push(...findRecipes(l))
    // the brand is read only for a cut that names one of its text styles: a check stays quick
    if (namedStyles(t).length > 0) l.errors.push(...resolveStyles(t, (await brandStyles(root)) ?? {}))
    if (l.errors.length === 0) l.errors.push(...(await recordingFiles(l)))
    if (l.errors.length === 0) l.errors.push(...checkFiles(l))
    if (l.errors.length === 0 && t.score) {
        const c = compileScore(t.score, t.sections, trailerCache(root, 'score'))
        l.score = c.score
        l.errors.push(...c.errors)
    }
    if (l.errors.length === 0 && o.check !== false) {
        // the cut's public words through the repo's one guard, beside the unit's own check
        const { cutProblems, cutWords } = await import('./public-words.ts')
        const guarded = await host().guard(root).then(
            (guard) => {
                const { words, unread } = cutWords(t, (p) => fileOf(p, l))
                // with no guard there is nothing to read the voices with, and nothing to say about them
                if (guard != null) l.warnings.push(...unread.map((u) => ({ line: u.line, message: u.why })))
                return cutProblems(guard, words)
            },
            (e: Error) => [{ line: 1, message: `the guard does not load, so nothing read the cut's words: ${e.message}` }],
        )
        if (l.unit?.check) for (const f of await l.unit.check(checkInput(l))) (f.warn ? l.warnings : l.errors).push({ line: f.line, message: f.message })
        l.errors.push(...guarded)
        // every rendered cut opens on its start image: frame 0 is the picture Reddit and X offer, the first a feed shows
        // a kept version is history, frozen as approved: the images bind the cut being made, so one kept before them warns
        const kept = basename(dirname(file)) === 'versions' && versionOf(stem) != null
        const missing = o.missing === 'skip' ? null : o.missing === 'warn' || kept ? l.warnings : l.errors
        if (missing && !t.thumbnail) missing.push({ line: 1, message: noThumbnail(t, stem) })
        // every landscape video ends on its end image: the frame a stopped player rests on, the upload of YouTube's end screen
        if (missing && !t.endcard && !upright(t)) missing.push({ line: 1, message: noEndcard(t, stem) })
        if (missing) {
            // a preview or a mock never ships: it builds without an image not made yet, so its frames can make it
            for (const w of [t.thumbnail, t.endcard]) {
                if (!w?.file || coverImageOf(l, w.file)) continue
                const word = w === t.thumbnail ? 'thumbnail' : 'endcard'
                missing.push({ line: w.line, message: `${word} ${w.file}: no such file in ${relative(root, l.dir) || '.'}/; ${word === 'thumbnail' ? thumbnailHint(t, stem, null, false, host().command) : endcardHint(t, stem, host().command)}` })
                if (o.missing === 'warn' || kept) t[word] = null
            }
            const last = t.shots.at(-1)
            if (t.endcard?.file && last && last.cut.seconds > 0)
                l.warnings.push({ line: last.cut.line, message: `the last shot ends on ${last.cut.kind}, then the end image shows for ${COVER_FRAMES} frames: a flash; end it on its final frame (no cut line), the end image that frame` })
        }
        l.warnings.sort((a, b) => a.line - b.line)
    }
    l.errors.sort((a, b) => a.line - b.line)
    return l
}

/** what a cut with no start image is told: the word, its form, the command that makes the image and the line */
export const noThumbnail = (t: Trailer, stem: string): string =>
    `no thumbnail word: every build opens the video on its start image, frame 0 being the picture Reddit, X and the feeds show, the thumbnail a venue takes as an upload. Add it to the header, ${THUMBNAIL_FORM}; ${thumbnailHint(t, stem, null, false, host().command)} (README, Thumbnails)`

/** what a landscape cut with no end image is told */
export const noEndcard = (t: Trailer, stem: string): string =>
    `no endcard word: every landscape video ends on its end image, its last ${COVER_FRAMES} frames, the picture a stopped player or a looping feed rests on, kept beside the kept video. Add it to the header, ${ENDCARD_FORM}; ${endcardHint(t, stem, host().command)} (README, Thumbnails)`

/** the file a `thumbnail` or `endcard` word names: from the .trailer's folder; null when it is not there */
export const coverImageOf = (l: Pick<Loaded, 'dir'>, file: string): string | null => {
    const f = isAbsolute(file) ? file : join(l.dir, file)
    return existsSync(f) ? f : null
}

/** each `@<file>` word of a film line, and each file a `film run` reads: beside the .trailer first, then from the repo
 *  root; its repo relative path */
function findRecipes(l: Loaded): TrailerError[] {
    const out: TrailerError[] = []
    for (const s of [...l.t.shots, ...l.t.footage]) {
        const f = s.film
        if (f?.kind === 'run')
            for (const p of f.reads ?? []) {
                const abs = fileOf(p, l)
                if (!abs) out.push({ line: f.line, message: `film run: no file ${p} beside the .trailer or from the repo root (reads)` })
                // its bytes by their digest: an image read as text would lose them
                else l.recipes.set(`reads:${p}`, { path: relative(l.root, abs), text: new Bun.CryptoHasher('sha1').update(readFileSync(abs)).digest('hex') })
            }
        if (f?.kind === 'cast') {
            const abs = fileOf(f.path, l)
            if (!abs) out.push({ line: f.line, message: `film cast: no file ${f.path} beside the .trailer or from the repo root` })
            else {
                f.file = abs
                l.recipes.set(`cast:${f.path}`, { path: relative(l.root, abs), text: new Bun.CryptoHasher('sha1').update(readFileSync(abs)).digest('hex') })
            }
        }
        if (f?.kind !== 'cli') continue
        for (const i of f.files ?? []) {
            const w = f.argv[i]!
            if (l.recipes.has(`file:${w}`)) continue
            const abs = fileOf(w, l)
            if (!abs) out.push({ line: f.line, message: `film ${f.argv[0]}: no file ${w} beside the .trailer or from the repo root` })
            else l.recipes.set(`file:${w}`, { path: abs.startsWith(`${l.root}/`) ? relative(l.root, abs) : abs, text: new Bun.CryptoHasher('sha1').update(readFileSync(abs)).digest('hex') })
        }
        for (const w of recipeWords(f.argv)) {
            if (l.recipes.has(w)) continue
            const abs = fileOf(w.slice(1), l)
            if (!abs) out.push({ line: f.line, message: `film: no recipe ${w.slice(1)} beside the .trailer or from the repo root` })
            else l.recipes.set(w, { path: abs.startsWith(`${l.root}/`) ? relative(l.root, abs) : abs, text: readFileSync(abs, 'utf8') })
        }
    }
    return out
}

/** what the trailer unit's check reads: the film lines of the project CLI, the sounds named by id */
export function checkInput(l: Loaded): TrailerCheckInput {
    const ids = soundIds(l.t)
    return {
        file: l.file,
        dir: l.dir,
        size: l.t.size,
        fps: l.t.fps,
        films: [...l.t.shots, ...l.t.footage].flatMap((s) => (s.film?.kind === 'cli' ? [filmLineOf(s, s.film, l)] : [])),
        music: [l.t.music, ...l.t.shots.map((s) => s.music)].flatMap((m) =>
            m && m.song !== NO_MUSIC && !m.prompt && !m.run && !isFileWord(m.song) ? [{ line: m.line, id: m.song, ...(m.take ? { take: m.take } : {}), from: m.from, opening: m === l.t.music }] : [],
        ),
        sfx: ids.filter((x) => x.kind === 'sfx').map((x) => ({ line: x.line, id: x.id })),
        voices: ids.filter((x) => x.kind === 'voice').map((x) => ({ line: x.line, text: x.id })),
    }
}

/** every take of the cut, its spec read through the repo's unit */
export const takesOfLoaded = (l: Loaded): Take[] => takesOf(l.t, l.root, l)

/** the world each take shows: its row's `stamp` paths, else the unit's `stamp`, else the whole repo, at the unit's
 *  `ref` or in the working tree; each measured once */
export async function worldOf(l: Pick<Loaded, 'root' | 'unit'>): Promise<(tk: Take) => WorldState> {
    const { worldStamp } = await import('./footage.ts')
    const seen = new Map<string, WorldState>()
    const ref = l.unit?.ref
    return (tk) => {
        const paths = tk.spec.stamp ?? l.unit?.stamp
        const k = JSON.stringify(paths ?? null)
        let w = seen.get(k)
        if (w === undefined) seen.set(k, (w = worldStamp(l.root, paths, ref)))
        return w
    }
}

/** the brand's text styles, null with no brand */
async function brandStyles(root: string): Promise<Record<string, string> | null> {
    const brand = await host().loadBrand(root)
    if (typeof brand === 'string') throw new Refused(brand)
    return brand?.trailer?.styles ?? null
}

/** what a title's `font` word names: a font file found beside the .trailer or from the repo root, else a Google
 *  Fonts family at its weight (400 unless it says) */
function fontOf(l: Pick<Loaded, 'dir' | 'root'>, ti: Title): { file: string | null; family?: string; weight: number } | null {
    const f = ti.fx?.font
    if (f === undefined) return null
    const weight = ti.fx?.weight ?? 400
    return /\.(ttf|otf|woff2?)$/i.test(f) ? { file: fileOf(f, l), weight } : { file: null, family: f, weight }
}

/** the font file a title draws with, fetched from Google Fonts once when it names a family; a family Google lacks
 *  fails at the title's line */
async function titleFont(l: Loaded, ti: Title): Promise<string | null> {
    const f = fontOf(l, ti)
    if (!f) return null
    if (f.file) return f.file
    if (!f.family) throw new Refused(`${relative(l.root, l.file)}:${ti.line}: title font ${ti.fx?.font}: no such font file beside the .trailer or from the repo root`)
    const { googleFont } = await import('./fonts.ts')
    try {
        return await googleFont(f.family, f.weight)
    } catch (e) {
        throw new Refused(`${relative(l.root, l.file)}:${ti.line}: ${(e as Error).message}`)
    }
}

/** what a title draws, but its font file (titleFont, or googleFile where nothing is fetched) */
export function titleRequest(l: Pick<Loaded, 'root' | 't'>, ti: Title, look: TrailerLook, motion: TitleMotion): TitleRequest {
    return { root: l.root, text: ti.text, style: ti.style, size: l.t.size, place: placeOf(ti), look, motion, ...(ti.step ? { step: ti.step } : {}), ...(ti.fx ? { fx: ti.fx } : {}) }
}

/** one line per font a title names: a file found, a Google Fonts family cached or to fetch */
export async function fontLines(l: Loaded): Promise<string[]> {
    const seen = new Map<string, string>()
    for (const s of l.t.shots)
        for (const ti of s.titles) {
            const f = fontOf(l, ti)
            if (!f || f.file) continue
            const { googleFile } = await import('./fonts.ts')
            const k = `${f.family} ${f.weight}`
            if (!seen.has(k)) seen.set(k, `font "${f.family}" ${f.weight}: ${existsSync(googleFile(f.family!, f.weight)) ? 'cached' : 'to fetch from Google Fonts'}`)
        }
    return [...seen.values()]
}

/** each `film recording` shot's file, as the host's recorder finds it */
async function recordingFiles(l: Loaded): Promise<TrailerError[]> {
    const shots = l.t.shots.filter((s) => s.film?.kind === 'clip' && s.film.recording !== undefined)
    if (shots.length === 0) return []
    const out: TrailerError[] = []
    for (const s of shots) {
        const f = s.film as Extract<Film, { kind: 'clip' }>
        try {
            f.path = await host().recording(f.recording!, l.root)
        } catch (e) {
            out.push({ line: f.line, message: `film recording: ${(e as Error).message}` })
        }
    }
    return out
}

/** the clips, images and sound files the lines name, each found where it should be */
function checkFiles(l: Loaded): TrailerError[] {
    const out: TrailerError[] = []
    const need = (line: number, what: string, path: string): void => {
        if (!fileOf(path, l)) out.push({ line, message: `${what}: no file ${path} beside the .trailer or from the repo root` })
    }
    for (const s of l.t.shots) {
        if (s.film?.kind === 'clip' || s.film?.kind === 'image') need(s.film.line, `film ${s.film.kind}`, s.film.path)
        if (s.film?.kind === 'stage' && 'image' in s.film.ground) need(s.film.line, 'film stage', s.film.ground.image)
        if (s.wrap?.on && 'picture' in s.wrap.on) need(s.wrap.line, 'wrap on', s.wrap.on.picture)
        for (const ly of s.layers ?? []) for (const p of layerFiles(ly)) need(ly.line, `layer ${ly.thing.kind}`, p)
        for (const ti of s.titles) if (ti.fx?.font && /\.(ttf|otf|woff2?)$/i.test(ti.fx.font)) need(ti.line, 'title font', ti.fx.font)
        for (const x of s.sfx) if (isFileSound(x.id, x)) need(x.line, 'sfx', x.id)
        for (const v of s.voices) if (v.file) need(v.line, 'voice file', v.file)
        for (const x of [...s.sfx, ...s.voices]) for (const f of x.run?.reads ?? []) need(x.line, `${'id' in x ? 'sfx' : 'voice'} run reads`, f)
    }
    for (const m of [l.t.music, ...l.t.shots.map((s) => s.music)]) {
        if (m && m.song !== NO_MUSIC && isFileSound(m.song, m)) need(m.line, 'music', m.song)
        for (const f of m?.run?.reads ?? []) need(m!.line, 'music run reads', f)
    }
    const v = l.t.vertical
    if (v && typeof v.outro === 'object') need(v.line, 'vertical outro', v.outro.clip)
    return out
}

/** a sound word that names a file: never a quoted prompt nor a run's */
const isFileSound = (w: string, x: { prompt?: true; run?: unknown }): boolean => !x.prompt && !x.run && isFileWord(w)

/** the ids that are not files, prompts nor runs: what the repo's trailer unit resolves (else the house) */
export function soundIds(t: Trailer): { line: number; kind: 'music' | 'sfx' | 'voice'; id: string }[] {
    const id = (x: { prompt?: true; run?: unknown }): boolean => !x.prompt && !x.run
    return [
        ...[t.music, ...t.shots.map((s) => s.music)].flatMap((m) => (m && m.song !== NO_MUSIC && id(m) && !isFileWord(m.song) ? [{ line: m.line, kind: 'music' as const, id: m.song }] : [])),
        ...t.shots.flatMap((s) => [
            ...s.sfx.filter((x) => id(x) && !isFileWord(x.id)).map((x) => ({ line: x.line, kind: 'sfx' as const, id: x.id })),
            ...s.voices.filter((v) => id(v) && v.text !== undefined).map((v) => ({ line: v.line, kind: 'voice' as const, id: v.text! })),
        ]),
    ]
}

/** a sound that is no plain file: the repo's unit first (an id it knows), else the house's maker (a prompt, a run, a
 *  `.mid`, an id the unit answers null); `takes` forces his takes on or off (sound/index.ts brandSound) */
export async function soundFile(l: Pick<Loaded, 'root' | 'file' | 'unit'>, req: SoundRequest, say: Say, takes?: boolean): Promise<string> {
    const unit = l.unit
    const own = houseOnly(req) ? null : req.kind === 'music' ? unit?.sound?.music && ((x: string) => unit.sound!.music!(x, { ...(req.take ? { take: req.take } : {}), seconds: req.seconds ?? 0 })) : req.kind === 'sfx' ? unit?.sound?.sfx : unit?.sound?.voice
    const got = own ? await own(req.text) : null
    if (got) return got
    const house = await houseSound()
    if (!house) throw new Refused(`${relative(l.root, l.file)}:${req.line}: ${req.kind} ${req.run ? 'run' : req.prompt ? `"${req.text}"` : req.text} is no file, and neither the trailer unit's sound (trailer.sound in montage.config.ts, or the host's unit) nor the sound maker makes it`)
    return house.resolveSound(l.root, req, say, takes)
}

/** a request the repo's unit never sees: a prompt, a run, a `.mid` */
const houseOnly = (r: SoundRequest): boolean => r.prompt === true || r.run !== undefined || r.text.endsWith('.mid')

/** a sound line as the house reads it */
export function soundRequest(kind: SoundRequest['kind'], text: string, x: { prompt?: true; gen?: SoundGen; run?: SoundRun; line: number }, dir: string, seconds?: number, take?: string): SoundRequest {
    const g = x.gen ?? {}
    return {
        kind,
        text,
        ...(g.seed !== undefined ? { seed: g.seed } : {}),
        ...(g.by ? { by: g.by } : {}),
        ...(g.for !== undefined ? { for: g.for } : {}),
        ...(g.hit ? { hit: true } : {}),
        ...(seconds !== undefined ? { seconds } : {}),
        line: x.line,
        ...(x.run ? { run: x.run } : {}),
        dir,
        ...(x.prompt ? { prompt: true } : {}),
        ...(take ? { take } : {}),
    }
}

/** the sounds of the cut the house makes: every prompt, run and `.mid`, and every id whose kind the unit has no
 *  function for (an id the unit answers null is known only when it answers) */
export function houseRequests(l: Loaded): SoundRequest[] {
    const s = l.unit?.sound
    const out: SoundRequest[] = []
    const add = (r: SoundRequest): void => void (houseOnly(r) || !(r.kind === 'music' ? s?.music : r.kind === 'sfx' ? s?.sfx : s?.voice) ? out.push(r) : undefined)
    for (const { cue, at, end } of musicCues(l.t)) if (cue.song !== SCORE && (!isFileSound(cue.song, cue) || cue.song.endsWith('.mid'))) add(soundRequest('music', cue.song.endsWith('.mid') && !cue.prompt && !cue.run ? (fileOf(cue.song, l) ?? cue.song) : cue.song, cue, l.dir, cue.from + end - at, cue.take))
    for (const sh of l.t.shots) {
        for (const x of sh.sfx) if (!isFileSound(x.id, x)) add(soundRequest('sfx', x.id, x, l.dir))
        for (const v of sh.voices) if (!v.file) add(soundRequest('voice', v.text ?? 'run', v, l.dir))
    }
    return out
}

/** one line per sound the house makes for this cut (its command, made or to make, a paid voice's characters), from
 *  the house's `soundStates`; none until it exists. A failure of the house is said, never thrown past the check */
export async function soundLines(l: Loaded): Promise<string[]> {
    const p = join(import.meta.dir, 'sound', 'index.ts')
    const reqs = houseRequests(l)
    if (!existsSync(p) || reqs.length === 0) return []
    try {
        const m = (await import(p)) as { soundStates?: (root: string, rs: SoundRequest[]) => Promise<unknown[]>; stateLine?: (s: unknown) => string }
        if (!m.soundStates) return []
        return (await m.soundStates(l.root, reqs)).map((s) => (m.stateLine ? m.stateLine(s) : JSON.stringify(s)))
    } catch (e) {
        return [`WARN the house's sound states failed: ${(e as Error).message}`]
    }
}

/** the engine's own sound maker (sound/index.ts) */
async function houseSound(): Promise<{ resolveSound(root: string, req: SoundRequest, say: Say, takes?: boolean): Promise<string> } | null> {
    const p = join(import.meta.dir, 'sound', 'index.ts')
    return existsSync(p) ? ((await import(p)) as { resolveSound(root: string, req: SoundRequest, say: Say, takes?: boolean): Promise<string> }) : null
}

/** the errors, which stop the build, then the warnings, which do not */
export function sayErrors(l: Loaded, say: Say, cwd: string): boolean {
    for (const e of l.errors) say(`${relative(cwd, l.file)}:${e.line}: ${e.message}`)
    for (const w of l.warnings) say(`WARN ${relative(cwd, l.file)}:${w.line}: ${w.message}`)
    return l.errors.length === 0
}

const filmText = (f: Film | null): string => {
    if (!f) return 'nothing'
    if (f.kind === 'clip' && f.recording !== undefined) return `recording ${f.recording}`
    if (f.kind === 'clip' || f.kind === 'image') return `${f.kind} ${f.path}`
    if (f.kind === 'run') return `run "${f.cmd}"${f.still ? ' still' : ''}`
    if (f.kind === 'cli') return f.argv.join(' ')
    if (f.kind === 'url') return `url ${f.route}${f.viewport ? ` viewport ${f.viewport.join('x')}` : ''}${f.still ? ' still' : ''}`
    if (f.kind === 'page') return `page ${f.route}${f.query.length ? ` ${f.query.join(' ')}` : ''}, stepped by ${f.step}${f.still ? ', still' : ''}`
    if (f.kind === 'cast') return `cast ${f.path}${f.speed ? ` at ${f.speed}x` : ''}`
    if (f.kind === 'grid') return `grid of ${f.cells.join(', ')}${f.pop ? `, a cell every ${secs(f.pop)}` : ''}${f.grow ? `, growing to ${f.grow.map(secs).join(' and ')}` : ''}`
    if (f.kind === 'split') return `split of ${f.cells.join(', ')}, seams at ${f.angle}°${f.slide ? `, sliding in over ${secs(f.slide)}` : ''}`
    if (f.kind === 'stage') return `stage on ${'image' in f.ground ? f.ground.image : 'paper' in f.ground ? `paper ${f.ground.paper}` : 'the card'}`
    return 'card'
}

/** what changes at a shot's edges in its take (states.ts): a box rising or a change playing on a cut */
function edgesOf(s: Shot, tk: Take, fps: number, rule: TrailerUnit['states']): string {
    const states = tk.stamp?.states
    if (!states) return ''
    const first = Math.ceil(s.from * fps - 1e-6)
    const found = edgeChanges(decodeStates(states), first, first + Math.round(s.length * fps) - 1, rule ?? {})
    return found.length > 0 ? `, AT ITS EDGES: ${found.join('; ')}` : ''
}

/** each shot's and footage block's take against the world: filmed or not, when, the parts that moved since; what the
 *  timeline says and what the hub's trailer page reads (shot-plan.ts writeFacts) */
export function takeFactsOf(l: Pick<Loaded, 't'>, takes: readonly Take[], world: World | null, now = new Date()): TakeFacts {
    const takeOf = (s: Shot): Take | undefined => takes.find((x) => x.shot === s)
    const filmed = (s: Shot | undefined): boolean => s !== undefined && (!isTake(s.film) || takeOf(s)?.stamp != null)
    const factOf = (s: Shot): TakeFact => {
        const f = s.film
        if (f?.kind === 'grid' || f?.kind === 'split') {
            const cells = gridCells(l.t, f.cells)
            const n = cells.filter(filmed).length
            return { kind: 'grid', filmed: n === cells.length, cells: { of: cells.length, filmed: n } }
        }
        if (!isTake(f)) return { kind: f?.kind === 'card' || f?.kind === 'stage' ? 'drawn' : 'file', filmed: true }
        const tk = takeOf(s)
        if (!tk?.stamp) return { kind: 'take', filmed: false }
        const w = world === null ? null : worldFor(world, tk)
        return { kind: 'take', filmed: true, filmedAt: tk.stamp.filmedAt, ...(w && !fresh(tk.stamp, w) ? { moved: movedParts(tk.stamp, w) ?? [] } : {}) }
    }
    return { at: now.toISOString(), shots: Object.fromEntries([...l.t.shots, ...l.t.footage].map((s) => [s.name, factOf(s)])) }
}

/** the timeline with the cut's plan and its versions' answers; the takes' facts written for the hub's trailer page unless
 *  `record` is false (a draft's takes are not the cut's) */
export async function planTimeline(l: Loaded, takes: readonly Take[], world: World | null, cwd: string, record = true): Promise<string[]> {
    if (record) host().writeFacts(l.root, l.file, takeFactsOf(l, takes, world))
    return timeline(l, takes, world, cwd, await host().shotPlan(l.root, l.file))
}

/** the timeline, one line a shot then one a footage block, each shot's state in plain words (shot-state.ts: the
 *  lanes' plan over its take), its take's details: when and on which world it was filmed, its last frame held, a
 *  change at its edges; then the cut at a glance */
export function timeline(l: Loaded, takes: readonly Take[], world: World | null, cwd: string, o: { plan?: CutPlan; items?: (id: string) => ItemAnswer | null } = {}): string[] {
    const st = starts(l.t)
    const out = [`${relative(cwd, l.file)}: ${l.t.shots.length} shots, ${total(l.t).toFixed(2)} s, ${l.t.size.join('x')} at ${l.t.fps} fps`]
    const takeOf = (s: Shot): Take | undefined => takes.find((x) => x.shot === s)
    const facts = takeFactsOf(l, takes, world)
    const statusOf = (s: Shot): ShotStatus => {
        const e = o.plan?.shots[s.name]
        return shotStatus(e, facts.shots[s.name], e?.card ? (o.items?.(e.card) ?? null) : null)
    }
    const line = (s: Shot, head: string): void => {
        const tk = takeOf(s)
        const status = statusOf(s)
        const refilm = facts.shots[s.name]?.moved !== undefined ? ` (--refilm ${s.name})` : ''
        const detail = status.detail.length > 0 ? ` · ${status.detail.join('; ')}${refilm}` : ''
        const held = tk?.stamp && !takeIsStill(tk.film) && tk.stamp.seconds - s.from < s.length - 0.05 ? `, its last frame held ${(s.length - (tk.stamp.seconds - s.from)).toFixed(2)} s` : ''
        const edges = tk ? edgesOf(s, tk, l.t.fps, l.unit?.states) : ''
        const sec = s.section ? `  [section ${s.section.name} at ${+s.section.at.toFixed(3)} s]` : ''
        const fit = s.written !== undefined ? ` (fitted, written ${s.written} s)` : s.keptCut !== undefined ? ` (written ${+(s.length - s.keptCut).toFixed(4)} s, its cut runs on into the next)` : ''
        out.push(`  ${head} ${s.name.padEnd(20)} ${s.length.toFixed(2).padStart(5)} s${fit}  ${statusText(status)}${detail}${held}${edges}${sec}`)
    }
    l.t.shots.forEach((s, i) => line(s, `${String(i + 1).padStart(2)} ${st[i]!.toFixed(2).padStart(6)} s `))
    for (const s of l.t.footage) line(s, ' footage  ')
    const eaten = cutsTake(l.t)
    if (eaten > 0) out.push(`  cuts: the timed cuts overlap their shots and take ${eaten.toFixed(2)} s off the written lengths, so each shot after one starts earlier than written; cuts keep time in the header keeps every shot on its written place`)
    const sc = l.score
    if (sc) out.push(`  score: ${sc.sections.length} sections, ${sc.notes.length} notes, ${(sc.seconds - SCORE_LEAD).toFixed(2)} s from the cut's ${(l.t.timelineAt ?? 0).toFixed(2)} s${sc.stop !== null ? `, cut dead at its ${(sc.stop - SCORE_LEAD).toFixed(2)} s` : ''}`)
    out.push(`  ${summaryText(summaryOf(l.t.shots.map((s) => ({ name: s.name, status: statusOf(s) }))))}`)
    return out
}

function secs(x: number): string {
    return `${+x.toFixed(2)} s`
}
const clockText = (x: number): string => `${Math.floor(x / 60)}:${(x % 60).toFixed(2).padStart(5, '0')}`
const cell = (s: string): string => s.replaceAll('|', '\\|').replaceAll('\n', ' ')

/** the cut as a table an agent or a human reads: `out/<cut>.montage.md`, written by every build */
export function montage(t: Trailer, file: string): string {
    const st = starts(t)
    const m = t.music
    const heard = (s: Shot): string =>
        [s.music ? `music ${s.music.song}` : '', ...s.sfx.map((x) => `sfx ${x.name ?? x.id} at ${secs(x.at)}`), ...s.voices.map((v) => `voice ${v.text ? `"${v.text}"` : v.file} at ${secs(v.at)}`)].filter(Boolean).join('<br>')
    return [
        `# Montage: ${t.name}`,
        '',
        `Written from \`${file}\` by every \`${host().command}\` build: edit the .trailer, never this file.`,
        '',
        `${secs(total(t))}, ${t.size[0]}x${t.size[1]} at ${t.fps} fps, ${t.shots.length} shots${m ? `, music \`${m.song}\` from ${clockText(m.from)}` : ''}${t.score ? `, its own score from ${clockText(t.timelineAt ?? 0)}` : ''}${!m && !t.score ? ', no music' : ''}${t.sections.length ? `, ${t.sections.length} sections: ${t.sections.map((x) => x.name).join(', ')}` : ''}${t.fadeIn ? `, opens from black over ${secs(t.fadeIn)}` : ''}.`,
        '',
        '| # | at | shot | length | film | on screen | heard | cut out |',
        '|---|---|---|---|---|---|---|---|',
        ...t.shots.map((s, i) =>
            `| ${i + 1} | ${clockText(st[i] ?? 0)} | ${s.name} | ${secs(s.length)} | ${cell(filmText(s.film) + (s.from ? `, from ${secs(s.from)}` : '') + (s.frame ? `, frame ${s.frame}${s.frameAt ? ` at ${s.frameAt.join(',')}` : ''}` : '') + (s.push ? `, push ${s.push}` : ''))} | ${cell([...s.titles.map((ti) => `${ti.style} "${ti.text}" at ${secs(ti.at)}`), ...s.shakes.map((x) => `shake at ${secs(x.at)}`), ...s.flashes.map((x) => `flash at ${secs(x.at)}`)].join('<br>'))} | ${cell(heard(s))} | ${s.cut.kind === 'hard' ? 'hard' : `${s.cut.kind} ${secs(s.cut.seconds)}`} |`,
        ),
        '',
    ].join('\n')
}

export interface BuildOptions {
    refilm: Refilm
    final: boolean
    say: Say
    cwd: string
    /** a draft of the cut (draft.ts): smaller, quicker, its own mp4, no strip unless `strip` */
    draft?: Draft
    /** the strip of a draft too */
    strip?: boolean
    /** a mock of the cut (mock.ts): a missing take is drawn as a placeholder, never filmed, and no sound is made */
    mock?: boolean
}

/** the shots `names` names and the cells their grids and splits read: what a preview films */
function withCells(l: Loaded, names: Iterable<string>): Set<string> {
    const out = new Set(names)
    for (const s of l.t.shots) if (out.has(s.name) && (s.film?.kind === 'grid' || s.film?.kind === 'split')) for (const c of s.film.cells) out.add(c)
    return out
}

/** film the takes missing (and what --refilm names), as many at once as the repo's browser cap; every shot is tried,
 *  the failures said together. A draft's (`small`, the draft's trailer) reads the cut's own takes and films the rest small */
async function filmAll(l: Loaded, world: World, refilm: Refilm, say: Say, only?: ReadonlySet<string>, small?: Trailer, mock?: Record<string, string[]>): Promise<Take[]> {
    const [{ filmTake, takesOf }, { draftTakes }] = await Promise.all([import('./footage.ts'), import('./draft.ts')])
    if (mock) return mockAll(l, world, say, mock)
    const takes = small ? draftTakes(takesOfLoaded(l), takesOf(small, l.root, l), world, refilm) : takesOfLoaded(l)
    const ask = takesToFilm(takes, world, refilm, only)
    const failed: string[] = []
    const lane = async (): Promise<void> => {
        for (let group = ask.shift(); group; group = ask.shift()) {
            try {
                const got = await timed(`film ${group[0]!.shot.name}`, () => filmTake(group[0]!, { root: l.root, t: small ?? l.t, world: worldFor(world, group[0]!), cli: l.cli, holes: l.unit?.holes === true, draft: small !== undefined, say }))
                for (const tk of group) {
                    const i = takes.indexOf(tk)
                    takes[i] = { ...tk, stamp: got.stamp }
                }
            } catch (e) {
                failed.push(e instanceof Error ? e.message : String(e))
            }
        }
    }
    const filmed = ask.flat()
    // each take's own browser holds its slot in the host, so the lanes only count up to the cap
    const lanes = ask.length === 0 ? 0 : await host().browserLanes(l.root)
    await Promise.all(Array.from({ length: lanes }, lane))
    if (failed.length > 0) throw new Refused(`${failed.length} shot(s) did not film:\n${failed.join('\n')}`)
    // a commit landing while a take films: the page may have served either world, the stamp names the one before
    if (filmed.length > 0) {
        const after = await worldOf(l)
        const moved = filmed.filter((tk) => !tk.spec.world && worldFor(world, tk).id !== after(tk).id).map((tk) => tk.shot.name)
        if (moved.length > 0) say(`WARN the world moved while ${moved.join(', ')} filmed: the page may have shown either one (--refilm ${moved.join(',')})`)
    }
    return takes
}

/** a mock's takes: each one the cut has, read as it is; each missing one a placeholder drawn at once (mock.ts) */
async function mockAll(l: Loaded, world: World, say: Say, says: Record<string, string[]>): Promise<Take[]> {
    const [{ mockTake }, { trailerCache }] = await Promise.all([import('./mock.ts'), import('./footage.ts')])
    mkdirSync(trailerCache(l.root, 'footage'), { recursive: true })
    const takes = takesOfLoaded(l)
    const drawn = new Map<string, Take>()
    for (const [i, tk] of takes.entries()) {
        if (tk.stamp !== null) continue
        // shots that share one take share one placeholder, drawn for the first
        const first = drawn.get(tk.file) ?? (await mockTake(tk, { t: l.t, file: l.file, world: worldFor(world, tk).id, says }))
        drawn.set(tk.file, first)
        takes[i] = { ...tk, file: first.file, stamp: first.stamp }
    }
    if (drawn.size > 0) say(`  mock: ${drawn.size} of ${new Set(takesOfLoaded(l).map((x) => x.file)).size} takes are placeholders (${[...drawn.values()].map((x) => x.shot.name).join(', ')})`)
    return takes
}

/** the score's wav of `seconds`, rendered by the synth when the cache misses it; each section's level said, each
 *  stretch where a phone hears it fall away warned, and a section whose notes are silent refuses the build */
export async function scoreFile(l: Loaded, seconds: number, say: Say): Promise<string> {
    const [{ levelLine, scoreWav }, { dipLine }] = await Promise.all([import('./score/sound.ts'), import('./score/heard.ts')])
    const sc = l.score ?? refuse(`${relative(l.root, l.file)}: the score did not compile`)
    const w = scoreWav(sc, seconds, trailerCache(l.root, 'sound'))
    say(w.made ? `  score: ${sc.notes.length} notes, ${Math.ceil(seconds)} s rendered in ${(w.ms / 1000).toFixed(1)} s` : '  score: cached')
    const silent: string[] = []
    for (const x of w.levels) {
        const { line, bad } = levelLine(x)
        say(`  ${bad ? 'WARN ' : ''}${line}`)
        if (bad === 'silent') silent.push(x.name)
    }
    if (silent.length > 0) refuse(`the score is silent in ${silent.join(', ')} although notes play there: an instrument at volume 0, a track volume 0, or notes out of hearing`)
    for (const d of w.heard.dips) say(`  WARN ${dipLine(d, w.heard.median)}`)
    const m = await (await import('./ffmpeg.ts')).loudnessKept(w.file)
    say(`  score: ${m.lufs.toFixed(1)} LUFS integrated, true peak ${m.truePeak.toFixed(1)} dBTP`)
    return w.file
}

/** every sound the shots play, made where the house or the unit has to: the music cues, each shot's sfx and voices */
export async function soundsOf(l: Loaded, shots: readonly Shot[], say: Say, takes?: boolean) {
    const { durationOf } = await import('./ffmpeg.ts')
    const resolve = (req: SoundRequest): Promise<string> => soundFile(l, req, say, takes)
    const ask = (kind: SoundRequest['kind'], text: string, x: { prompt?: true; gen?: SoundGen; run?: SoundRun; line: number }, seconds?: number, take?: string): SoundRequest => soundRequest(kind, text, x, l.dir, seconds, take)
    const music = await timed('sounds', () => Promise.all(
        musicCues(l.t).map(({ cue, at, end }) => {
            if (cue.song === SCORE) return scoreFile(l, cue.from + end - at, say)
            const seconds = cue.from + end - at
            if (isFileSound(cue.song, cue)) return cue.song.endsWith('.mid') ? resolve(ask('music', fileOf(cue.song, l)!, cue, seconds)) : fileOf(cue.song, l)!
            return resolve(ask('music', cue.song, cue, seconds, cue.take))
        }),
    ))
    const sfx = await Promise.all(shots.map((s) => Promise.all(s.sfx.map(async (x) => {
        const file = isFileSound(x.id, x) ? fileOf(x.id, l)! : await resolve(ask('sfx', x.id, x))
        return { file, seconds: await durationOf(file) }
    }))))
    const voices = await Promise.all(shots.map((s) => Promise.all(s.voices.map(async (v) => {
        const file = await voiceFile(l, v, say, takes)
        return { file, seconds: await durationOf(file) }
    }))))
    return { music, sfx, voices }
}

/** each `layer cutout <photo> lift` of a stage made to read its lifted png (cutout.ts), made on the GPU box when it
 *  is not kept yet; its path the kept file, whose name holds the photo's key */
async function liftCutouts(l: Loaded, s: Shot, say: Say): Promise<void> {
    const lifts = (s.layers ?? []).filter((x) => x.thing.kind === 'cutout' && x.thing.lift && typeof x.thing.path === 'string')
    if (lifts.length === 0) return
    const { liftPhoto } = await import('./cutout.ts')
    const { brandSound } = await import('./sound/index.ts')
    const comfy = (await brandSound(l.root))?.comfy
    for (const x of lifts) {
        const th = x.thing as Extract<typeof x.thing, { kind: 'cutout' }>
        const photo = fileOf(th.path as string, l) ?? refuse(`${relative(l.root, l.file)}:${x.line}: layer cutout ${th.path as string}: not there`)
        th.path = await liftPhoto({ photo, subject: th.lift!.subject, comfy, dir: join(trailerCache(l.root, 'footage'), 'lifted'), say })
        delete th.lift
    }
}

/** the file a voice line plays: its recorded file (made clean when it says so), else the line made */
async function voiceFile(l: Loaded, v: Voice, say: Say, takes?: boolean): Promise<string> {
    if (!v.file) return soundFile(l, soundRequest('voice', v.text ?? 'run', v, l.dir), say, takes)
    const file = fileOf(v.file, l) ?? refuse(`${relative(l.root, l.file)}:${v.line}: no ${v.file}`)
    return v.clean ? (await import('./sound/clean.ts')).cleanVoice(file, v.clean, join(trailerCache(l.root, 'sound'), 'clean')) : file
}

/** where heard words are kept, by the sound's content */
const wordsCache = (root: string): string => join(trailerCache(root, 'sound'), 'words')

/**
 * every beat on words a voice says placed (`at "<words>"`, `said("<words>")`): each shot that has one hears its voices,
 * made first when the cache lacks them, each heard once and kept by its content. `make: false` (a mock) places what is
 * heard already and reads 0 for the rest, said in one line
 */
export async function placeBeatsIn(l: Loaded, say: Say, make = true): Promise<void> {
    const shots = [...l.t.shots, ...l.t.footage].filter((s) => s.beats?.length)
    if (shots.length === 0) return
    const w = await import('./sound/word-times.ts')
    const hear = w.hearing.of(async () => {
        const { elevenKey, ELEVEN_SECRET } = await import('./sound/eleven.ts')
        const argv = (await host().loadBrand(l.root).then((b) => (typeof b === 'string' ? undefined : b?.trailer)))?.elevenKey
        const k = process.env.ELEVENLABS_API_KEY?.trim() || (argv?.length ? elevenKey(argv) : await host().secret(ELEVEN_SECRET))
        return k || refuse('a beat on a spoken word hears its voice with ElevenLabs Scribe: set ELEVENLABS_API_KEY, or name the argv that prints it as elevenKey in montage.config.ts')
    })
    const errors: string[] = []
    let waiting = 0
    for (const s of shots) {
        const heard = await Promise.all(
            s.voices.map(async (v) => {
                if (make) return w.wordsOf(await voiceFile(l, v, say), wordsCache(l.root), hear)
                const f = await keptVoiceFile(l, v)
                return f ? w.keptWords(f, wordsCache(l.root)) : null
            }),
        )
        const r = w.placeBeats(s, heard)
        errors.push(...r.errors.map((e) => `${relative(l.root, l.file)}:${e.line}: ${e.message}`))
        waiting += r.waiting
        if (!make) w.silenceBeats(s)
    }
    if (errors.length > 0) throw new Refused(errors.join('\n'))
    if (waiting > 0) say(`  WARN ${waiting} beat(s) on spoken words wait for voices not made yet: they read 0 in this ${make ? 'build' : 'mock'}`)
}

/** the file a voice plays when it is already on disk, with no making: a recorded file (its clean take once made), a
 *  made line's kept answer; null when it is not there yet */
async function keptVoiceFile(l: Loaded, v: Voice): Promise<string | null> {
    if (v.file) {
        const f = fileOf(v.file, l)
        if (!f || !v.clean) return f
        const out = (await import('./sound/clean.ts')).cleanFile(f, v.clean, join(trailerCache(l.root, 'sound'), 'clean'))
        return existsSync(out) ? out : null
    }
    // a line the repo's unit makes is known only once it answers
    if (v.text !== undefined && l.unit?.sound?.voice) return null
    try {
        const [{ runOf, brandSound }, { runSpec }] = await Promise.all([import('./sound/index.ts'), import('./sound/run.ts')])
        const req = soundRequest('voice', v.text ?? 'run', v, l.dir)
        const file = runSpec(runOf(l.root, req, req.run ? undefined : await brandSound(l.root)), { root: l.root, dir: req.dir }).file
        return existsSync(file) ? file : null
    } catch {
        return null
    }
}

/** the beats each shot places on spoken words, and how many are heard already: the check's lines */
export async function beatLines(l: Loaded): Promise<string[]> {
    const shots = l.t.shots.filter((s) => s.beats?.length)
    if (shots.length === 0) return []
    const w = await import('./sound/word-times.ts')
    return Promise.all(shots.map(async (s) => {
        const heard = await Promise.all(s.voices.map(async (v) => {
            const f = await keptVoiceFile(l, v)
            return f ? w.keptWords(f, wordsCache(l.root)) : null
        }))
        const copy = structuredClone(s)
        const r = w.placeBeats(copy, heard)
        const n = s.beats!.length
        if (r.errors.length) return `WARN shot ${s.name}: ${r.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ')}`
        return r.waiting === 0 ? `shot ${s.name}: ${n} beat(s) on spoken words, placed from the words heard` : `shot ${s.name}: ${n} beat(s) on spoken words, ${r.waiting} placed once the build hears its voices`
    }))
}

/** everything the stitch reads but its output: sources, titles, sounds (`sounds` when the caller started them), the look */
/** `draws`: the shots whose picture the stitch draws (default every one); any other gets no source and its take is
 *  never read, so a section preview renders while a shot elsewhere is not filmed */
async function stitchInput(l: Loaded, takes: readonly Take[], shots: readonly Shot[], silent: boolean, say: Say = () => undefined, sounds?: ReturnType<typeof soundsOf>, draws?: ReadonlySet<string>) {
    const { gridMask, splitMasks } = await import('./stitch.ts')
    const [{ bandHeight, bandPng, cardPng, titlePng, watermarkPng }, { lookOf }, { durationOf }, { trailerCache }] = await Promise.all([
        import('./titles.ts'),
        import('./look.ts'),
        import('./ffmpeg.ts'),
        import('./footage.ts'),
    ])
    const brand = await host().loadBrand(l.root)
    if (typeof brand === 'string') throw new Refused(brand)
    const look = lookOf(brand, await host().identityLogo(l.root))
    const titles = trailerCache(l.root, 'titles')
    const b = l.t.band
    const badge = l.t.watermark
    const mark = badge ? await watermarkPng(titles, badge, l.t.size, look, l.root) : null
    if (typeof mark === 'string') throw new Refused(mark)
    // the frames its shots span on the cut: from the first frame of `from` to the last of `to`
    const wmSpan = (): { a: number; b: number } => {
        const spans = frameSpans(l.t)
        const at = (name: string | null, d: number): number => (name === null ? d : l.t.shots.findIndex((x) => x.name === name))
        return { a: spans[at(badge!.from, 0)]!.a, b: spans[at(badge!.to, spans.length - 1)]!.b }
    }
    const base = {
        look,
        brand,
        ...(b ? { band: { file: bandPng(titles, b.text, l.t.size, look, l.root), h: bandHeight(l.t.size[1]), over: b.over } } : {}),
        ...(badge && mark ? { watermark: { ...mark, corner: badge.corner, ...wmSpan() } } : {}),
    }
    const pieces = trailerCache(l.root, 'pieces')
    const takeOf = (s: Shot): Take | undefined => takes.find((x) => x.shot === s) ?? takes.find((x) => x.shot.name === s.name)
    const sources = await Promise.all(shots.map(async (s): Promise<Source | null> => {
        if (draws && !draws.has(s.name)) return null
        const f = s.film!
        if (f.kind === 'grid' || f.kind === 'split') {
            const cells = gridCells(l.t, f.cells).map((c, j): GridCell => {
                const at = f.kind === 'grid' && c?.frameAt ? { at: c.frameAt } : {}
                if (c?.film?.kind === 'image') {
                    const file = fileOf(c.film.path, l)
                    if (!file) throw new Refused(`shot ${s.name}: its cell ${f.cells[j]} names ${c.film.path}, not there`)
                    return { footage: file, seconds: 0, still: true, from: 0, frame: c.frame, ...at }
                }
                const tk = c && takeOf(c)
                if (!c || !tk?.stamp) throw new Refused(`shot ${s.name}: its cell ${f.cells[j]} is not filmed`)
                if (tk.stamp.seconds === 0) return { footage: tk.file, seconds: 0, still: true, from: 0, frame: c.frame, ...at }
                return { footage: tk.file, seconds: tk.stamp.seconds, from: c.from, frame: c.frame, ...at }
            })
            if (f.kind === 'split') return { split: cells, angle: f.angle, slide: f.slide, masks: await splitMasks(pieces, cells.length, f.angle, l.t.size, look) }
            const k = f.grow ? GROW_RES : 1
            return { grid: cells, pop: f.pop, ...(f.grow ? { grow: f.grow } : {}), mask: await gridMask(pieces, cells.length, [l.t.size[0] * k, l.t.size[1] * k], look) }
        }
        if (f.kind === 'card') return { image: cardPng(titles, l.t.size, f.color ? { ...look, ground: [f.color, f.color] } : look) }
        if (f.kind === 'stage') {
            const { stageVideo } = await import('./stage.ts')
            await liftCutouts(l, s, say)
            const v = await timed('stage', () => stageVideo({ root: l.root, cache: trailerCache(l.root, 'footage'), t: l.t, shot: s, fileOf: (p) => fileOf(p, l), card: look.ground[0], say }))
            return { footage: v.file, seconds: s.length }
        }
        if (f.kind === 'image') return { image: fileOf(f.path, l)! }
        if (f.kind === 'clip') {
            const file = fileOf(f.path, l)!
            return { footage: file, seconds: await durationOf(file) }
        }
        const tk = takeOf(s)!
        return tk.stamp!.seconds === 0 ? { image: tk.file } : { footage: tk.file, seconds: tk.stamp!.seconds }
    }))
    // a wrapped shot's take shows in its envelope's box, the envelope drawn once over it
    for (const [i, s] of shots.entries()) {
        const src = sources[i]
        if (!s.wrap || !src || !('footage' in src || 'image' in src)) continue
        const { drawWrap } = await import('./wrap.ts')
        const on = s.wrap.on
        const f = s.film
        const url = (f?.kind === 'url' || f?.kind === 'page') && /^https?:\/\//.test(f.route) ? f.route : null
        const title = f?.kind === 'cast' && s.wrap.kind === 'window' ? basename(f.path).replace(/\.(cast|json)$/i, '') : null
        sources[i] = { ...src, wrap: await drawWrap(pieces, { wrap: s.wrap, size: l.t.size, ground: look.ground, picture: on && 'picture' in on ? fileOf(on.picture, l) : null, url, title }) }
    }
    const styleErrors = resolveStyles(l.t, brand?.trailer?.styles ?? {})
    if (styleErrors.length > 0) throw new Refused(styleErrors.map((e) => `${relative(l.root, l.file)}:${e.line}: ${e.message}`).join('\n'))
    const motions = titleMotions({ ...l.t, shots: [...shots] })
    const drawn = await timed('titles', () => Promise.all(shots.map((s, i) => Promise.all(s.titles.map(async (ti, j) => titlePng(titles, { ...titleRequest(l, ti, look, motions[i]![j]!), font: await titleFont(l, ti) }))))))
    if (silent) return { ...base, sources, titles: drawn, music: [], sfx: shots.map(() => []), voices: shots.map(() => []) }
    return { ...base, sources, titles: drawn, ...(await (sounds ?? soundsOf(l, shots, say))) }
}

/** a vertical cut finished: what the brand's vertical look draws over the stitched cut, the outro, the end card. The
 *  finish is cached on the pieces and the mix it reads, so a build that changed nothing encodes nothing */
async function finishVertical(l: Loaded, input: { look: TrailerLook; brand: BrandLike | null }, done: Stitched, cut: string, out: string, final: boolean): Promise<{ note: string; seconds: number }> {
    const [{ finishArgs, finishSeconds, verticalOf }, { drawEnd, drawMark, drawWear }, { cachedAs }, { duration, hasAudio }, { trailerCache }, { shortLook }] = await Promise.all([
        import('./vertical.ts'),
        import('./vertical-draw.ts'),
        import('./stitch.ts'),
        import('./ffmpeg.ts'),
        import('./footage.ts'),
        import('./look.ts'),
    ])
    const v = l.t.vertical!
    // the vertical's words wear the short's face and colours
    input = { ...input, look: shortLook(input.look) }
    const vl = verticalOf(input.brand, input.look, basename(l.root), v.mark)
    const dir = trailerCache(l.root, 'titles')
    const clip = typeof v.outro === 'object' ? fileOf(v.outro.clip, l)! : null
    const [wear, mark, end] = await Promise.all([
        drawWear(dir, l.root, input.look, vl, l.t.size, l.t.fps),
        clip ? drawMark(dir, l.root, input.look, vl, l.t.size) : null,
        v.outro === 'none' ? null : drawEnd(dir, l.root, input.look, vl, l.t.size),
    ])
    const a = {
        cut,
        seconds: duration(cut),
        size: l.t.size,
        fps: l.t.fps,
        wear,
        mark,
        outro: clip ? { clip, seconds: duration(clip), audio: hasAudio(clip) } : null,
        end: end && { ...end, seconds: vl.end!.seconds },
        encoder: final ? ('final' as const) : ('draft' as const),
        lead: coverLead(l.t),
    }
    const clipStat = clip ? [statSync(clip).size, statSync(clip).mtimeMs] : null
    // keyed on what the cut is (its pieces' and mix's keys), never on the cut's name: another cut of the same pieces
    // takes this finish
    const key = new Bun.CryptoHasher('sha1').update(JSON.stringify([finishArgs({ ...a, cut: 'cut.mp4' }, 'out.mp4'), done.pieces.map((p) => p.key), done.mixKey, clipStat])).digest('hex').slice(0, 16)
    const { files, made } = await cachedAs(join(trailerCache(l.root, 'pieces'), 'vertical'), `${l.t.name}-vertical`, key, ['mp4'], ([o]) => finishArgs(a, o!))
    copyFileSync(files[0]!, out)
    return { note: made ? 'the vertical finished' : 'the vertical cached', seconds: finishSeconds(a) }
}

/** trailer/<trailer>/out/, its own `.gitignore` holding `*`: a build output is never committed by accident */
function outDir(l: Loaded): string {
    const dir = join(l.dir, 'out')
    mkdirSync(dir, { recursive: true })
    if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n')
    return dir
}

/** each shot's take beside the cut, in cut order and by name (`out/<cut>-shots/07-town.mp4`): clones, free on APFS;
 *  never a hard link, which a take filmed again in place would turn into the new picture */
function shelve(l: Loaded, takes: readonly Take[]): void {
    const dir = join(outDir(l), `${l.t.name}-shots`)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    l.t.shots.forEach((s, i) => {
        const f = s.film
        const from = f?.kind === 'clip' || f?.kind === 'image' ? fileOf(f.path, l) : takes.find((x) => x.shot === s)?.file
        if (!from || !existsSync(from)) return
        copyFileSync(from, join(dir, `${String(i + 1).padStart(2, '0')}-${s.name}${extname(from)}`), constants.COPYFILE_FICLONE)
    })
}

/** the cache trimmed after a stitch, said in one line */
async function pruneAfter(root: string, say: Say): Promise<void> {
    const { pruneIfMoved, sayPruned } = await import('./prune.ts')
    // the cut is written: a prune that fails is said, never the build's failure
    try {
        const p = await pruneIfMoved(root)
        for (const line of p === null ? ['cache prune skipped: nothing it reads moved since the last one'] : sayPruned(p, false, true)) say(line)
    } catch (e) {
        say(`WARN the cache prune failed, the cut is written: ${(e as Error).message}`)
    }
}

/** where a video's end image goes: beside it, its name and `-endcard.png` */
export const endcardOf = (video: string): string => join(dirname(video), `${basename(video).replace(/\.[^.]+$/, '')}-endcard.png`)

/** `src` written at `out` in the format its extension names: cloned when it already is, else converted */
export async function imageAs(src: string, out: string): Promise<void> {
    const jpg = (f: string): boolean => /\.jpe?g$/i.test(f)
    if (jpg(src) === jpg(out)) return copyFileSync(src, out, constants.COPYFILE_FICLONE)
    const sharp = (await import('sharp')).default
    const part = `${out}.${process.pid}.part${extname(out)}`
    await (jpg(out) ? sharp(src).flatten({ background: '#000' }).jpeg({ quality: 92 }) : sharp(src).png()).toFile(part)
    ;(await import('node:fs')).renameSync(part, out)
}

/** the file that says the cut in out/ is a mock (`sk trailer --mock`); a full build removes it */
export const mockMark = (l: Pick<Loaded, 'dir' | 't'>): string => join(l.dir, 'out', `${l.t.name}.mock`)

/** the whole cut: out/<cut>.mp4, its strip, montage page and shelf of takes; the timeline and what was rendered, said.
 *  A failed build stops the sounds it makes (sound/run.ts) */
export async function build(l0: Loaded, o: BuildOptions): Promise<string> {
    const { stopSoundsOnFailure } = await import('./sound/run.ts')
    return stopSoundsOnFailure(() => buildCut(l0, o))
}

async function buildCut(l0: Loaded, o: BuildOptions): Promise<string> {
    const t0 = performance.now()
    // the beats on spoken words first: titles, stages and the mix read their times
    await timed('beats', () => placeBeatsIn(l0, o.say, !o.mock))
    // a mock makes no sound: the voice lines and effects that are no file are left out of this build, and said
    const quiet = o.mock ? (await import('./mock.ts')).mockSounds(l0.t, isFileWord) : null
    const l: Loaded = quiet ? { ...l0, t: quiet.t } : l0
    if (quiet && quiet.voices + quiet.sfx > 0) o.say(`  mock: ${quiet.voices} voice line(s) and ${quiet.sfx} sound effect(s) are not made: their words stand on the placeholders`)
    const [{ trailerCache }, { stitch, strip, rendered, renderMix }, { ffmpegMissing }] = await Promise.all([import('./footage.ts'), import('./stitch.ts'), import('./ffmpeg.ts')])
    const missing = ffmpegMissing()
    if (missing) throw new Refused(missing)
    // the sound reads no take: it is made and mixed while the takes film, off the stitch's path
    const sounds = soundsOf(l, l.t.shots, o.say)
    const mixing = timed('the sound mixed', async () => renderMix({ t: l.t, ...(await sounds), cache: trailerCache(l.root, 'pieces') }))
    // a take that fails throws first: the sound's own failure is said where the stitch awaits it
    mixing.catch(() => undefined)
    const world = await timed('world', () => worldOf(l))
    // a draft draws the picture of its own smaller trailer (draft.ts); the sound stays the cut's
    const small = o.draft ? (await import('./draft.ts')).draftOf(l.t, o.draft) : undefined
    const lv: Loaded = small ? { ...l, t: small } : l
    const takes = await timed('filming', () => filmAll(l, world, o.refilm, o.say, undefined, small, quiet?.says))
    // the shelf is what `keep` clones: a draft never writes it, nor a mock, whose placeholders are no takes
    if (!small && !o.mock) await timed('shelve', () => shelve(l, takes))
    const tFilm = performance.now()
    const input = await timed('stitch input (sources, titles, sounds)', () => stitchInput(lv, takes, lv.t.shots, false, o.say, sounds))
    const out = join(outDir(l), `${lv.t.name}.mp4`)
    // a vertical cut stitches into the cache, and its finish writes the mp4
    const cut = lv.t.vertical ? join(trailerCache(l.root, 'pieces'), `${lv.t.name}-cut.mp4`) : out
    const withStrip = !small || o.strip === true
    // the images the video opens and ends on, the project's files, beside it as `out/<cut>-thumbnail.jpg` and
    // `out/<cut>-endcard.png`: the keep takes both, the venues take them as uploads
    const image = (w: { file: string | null } | null): string | null => {
        if (!w?.file) return null
        const f = coverImageOf(l, w.file)
        if (!f) throw new Refused(`${relative(o.cwd, l.file)}: no ${w.file} beside it`)
        return f
    }
    const covers = { start: image(lv.t.thumbnail), end: image(lv.t.endcard) }
    const thumbFile = thumbnailOfVideo(out)
    for (const [f, at] of [[covers.start, thumbFile], [covers.end, endcardOf(out)]] as const) {
        if (f) await imageAs(f, at)
        else rmSync(at, { force: true })
    }
    const done = await timed('stitch', () => stitch({ ...input, t: lv.t, out: cut, cache: trailerCache(l.root, 'pieces'), encoder: o.final ? 'final' : 'draft', mixing, thumbs: withStrip, covers }))
    const finished = lv.t.vertical ? await finishVertical(lv, input, done, cut, out, o.final) : null
    const stripFile = join(outDir(l), `${lv.t.name}.strip.png`)
    if (withStrip) {
        // the strip is drawn from the pieces' thumbs: the same pieces draw the same strip, so a build that rendered no
        // section keeps it
        const stripKey = join(trailerCache(l.root, 'pieces'), `${lv.t.name}.strip.key`)
        const key = done.pieces.map((p) => p.thumbs).join('\n')
        const drawn = (): string => `${key}\n${statSync(stripFile).mtimeMs}`
        if (!existsSync(stripFile) || !existsSync(stripKey) || readFileSync(stripKey, 'utf8') !== drawn()) {
            await timed('strip', () => strip(done.pieces, stripFile))
            writeFileSync(stripKey, drawn())
        }
    }
    if (!small) writeFileSync(join(outDir(l), `${l.t.name}.montage.md`), montage(l.t, basename(l.file)))
    // the cut on disk says what made it: a mock holds placeholders and no shelf of its own (passage.ts keep)
    if (o.mock) writeFileSync(mockMark(l), '')
    else if (!small) rmSync(mockMark(l), { force: true })
    // a mock's plan is read from the takes on disk, so a placeholder still reads « not filmed »
    for (const line of await planTimeline(l, o.mock ? takesOfLoaded(l) : takes, world, o.cwd, !small && !o.mock)) o.say(line)
    const what = o.mock ? 'a mock, ' : small ? `a draft at ${small.size.join('x')}, ` : ''
    const opens = [done.cover ? `opening on ${relative(o.cwd, covers.start!)}` : '', done.end ? `ending on ${relative(o.cwd, covers.end!)}` : ''].filter(Boolean)
    const ends = opens.length ? `, ${opens.join(' and ')}, ${COVER_FRAMES} frames${opens.length > 1 ? ' each' : ''}` : ''
    o.say(`ok: ${out} (${what}${(finished?.seconds ?? total(lv.t) + coverLead(lv.t) + coverTail(lv.t)).toFixed(2)} s${ends}) in ${((performance.now() - t0) / 1000).toFixed(1)} s: filming ${((tFilm - t0) / 1000).toFixed(1)} s, ${rendered(done)}${finished ? `, ${finished.note}` : ''}`)
    if (withStrip) o.say(`ok: ${stripFile}`)
    // the vertical's finish can lay an outro's own sound after the mix: its mp4 is what is measured then
    const heard = finished ? out : done.mix
    if (heard) {
        const [{ loudness, loudnessKept }, { MIX_TRUE_PEAK }] = await Promise.all([import('./ffmpeg.ts'), import('./graph.ts')])
        const { lufs, truePeak } = await timed('the mix measured', () => (finished ? loudness(heard) : loudnessKept(heard)))
        const { master } = l.t
        const line = `the mix: ${lufs.toFixed(1)} LUFS integrated${master === null ? '' : ` (master ${master})`}, true peak ${truePeak.toFixed(1)} dBTP`
        if (truePeak > 0) refuse(`${line}, past 0 dBTP: it clips on a player. ${out} is written; lower the loudest sounds (a score's volume, a sfx or voice volume)`)
        const off = master === null ? 0 : lufs - master
        if (truePeak > MIX_TRUE_PEAK) o.say(`WARN ${line}, past the limiter's ${MIX_TRUE_PEAK} dBTP`)
        else if (Math.abs(off) > 0.5) o.say(`WARN ${line}, ${Math.abs(off).toFixed(1)} LU ${off < 0 ? 'under' : 'over'} its master, past what one gain into the ${MIX_TRUE_PEAK} dBTP limiter reaches (its loudest sound held down while the rest stays quiet)`)
        else o.say(`ok: ${line}`)
    }
    await timed('prune', () => pruneAfter(l.root, o.say))
    return out
}

/** one section with its window of the sound: out/<cut>-<section>.mp4; `start` the shots before the first section */
export async function previewSection(l: Loaded, name: string, o: BuildOptions): Promise<void> {
    const { stopSoundsOnFailure } = await import('./sound/run.ts')
    return stopSoundsOnFailure(() => renderSection(l, name, o))
}

async function renderSection(l: Loaded, name: string, o: BuildOptions): Promise<void> {
    const t0 = performance.now()
    const [{ trailerCache }, { stitchPiece, rendered }, { ffmpegMissing }, { pieces }] = await Promise.all([import('./footage.ts'), import('./stitch.ts'), import('./ffmpeg.ts'), import('./plan.ts')])
    const missing = ffmpegMissing()
    if (missing) throw new Refused(missing)
    const p = pieces(l.t).find((x) => x.name === name) ?? refuse(`no section ${name} in ${relative(o.cwd, l.file)}: ${pieces(l.t).map((x) => x.name).join(', ')}`)
    await placeBeatsIn(l, o.say)
    const drawn = withCells(l, l.t.shots.slice(p.chain, p.end).map((s) => s.name))
    const takes = await filmAll(l, await worldOf(l), null, o.say, drawn)
    const input = await stitchInput(l, takes, l.t.shots, false, o.say, undefined, drawn)
    const out = join(outDir(l), `${l.t.name}-${name}.mp4`)
    const done = await stitchPiece({ ...input, t: l.t, out, cache: trailerCache(l.root, 'pieces'), encoder: o.final ? 'final' : 'draft' }, name)
    await pruneAfter(l.root, o.say)
    o.say(`ok: ${out} (${((p.to - p.from) / l.t.fps).toFixed(2)} s, frames ${p.from} to ${p.to}) in ${((performance.now() - t0) / 1000).toFixed(1)} s (${rendered(done)})`)
}

/** the score alone, no picture: out/<cut>.score.wav, its waveform with a line at each section's start on
 *  out/<cut>.score.png, each section's level and the whole's loudness said */
export async function auditionScore(l: Loaded, o: BuildOptions): Promise<void> {
    const t0 = performance.now()
    const sc = l.score ?? refuse(`${relative(o.cwd, l.file)} has no score: score tempo <bpm> in the header, sections with their plays`)
    const { ffmpeg, ffmpegMissing } = await import('./ffmpeg.ts')
    const missing = ffmpegMissing()
    if (missing) throw new Refused(missing)
    const src = await scoreFile(l, sc.seconds, o.say)
    const wav = join(outDir(l), `${l.t.name}.score.wav`)
    copyFileSync(src, wav)
    const png = join(outDir(l), `${l.t.name}.score.png`)
    const [w, h] = [1600, 320]
    const { TAIL_S } = await import('./score/synth.ts')
    const span = Math.ceil(sc.seconds) + TAIL_S
    const line = (at: number, colour: string): string => `drawbox=x=${Math.round((at / span) * w)}:y=0:w=2:h=ih:color=${colour}@0.9:t=fill`
    const marks = [...sc.sections.map((x) => line(x.at, '0xff5050')), ...(sc.stop !== null ? [line(sc.stop, '0xffd040')] : [])]
    // the waveform over a dark ground, the spectrum under it (low notes at the bottom), a line at each section's start
    const graph = [
        `color=c=0x14171c:s=${w}x${h}[bg]`,
        `[0:a]asplit[a][b]`,
        `[a]showwavespic=s=${w}x${h}:split_channels=1:colors=0x9ad0ff|0x9ad0ff[wv]`,
        `[bg][wv]overlay=format=auto[top]`,
        `[b]showspectrumpic=s=${w}x${h}:legend=0:scale=log:fscale=log[sp]`,
        `[top][sp]vstack,${marks.join(',')}`,
    ].join(';')
    await ffmpeg(['-i', wav, '-filter_complex', graph, '-frames:v', '1', png])
    // the score as General MIDI, for a DAW or a soundfont (score/midi.ts), once it exists
    const midi = join(import.meta.dir, 'score', 'midi.ts')
    const mid = join(outDir(l), `${l.t.name}.score.mid`)
    if (existsSync(midi)) writeFileSync(mid, ((await import(midi)) as { scoreMidi(s: CompiledScore): Uint8Array }).scoreMidi(sc))
    o.say(`ok: ${wav} (${span.toFixed(1)} s) in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
    o.say(`ok: ${png} (the waveform over the spectrum; red: each section's start${sc.stop !== null ? ', yellow: the stop' : ''})`)
    if (existsSync(mid)) o.say(`ok: ${mid} (the score as General MIDI)`)
}

/** where a shot's preview is written: out/shot-<name>.mp4 for a folder's main cut, out/<cut>-shot-<name>.mp4 for any
 *  other, so two cuts of one folder with a shot of the same name never share a preview */
export const shotPreviewFile = (dir: string, cutFile: string, shot: string): string => {
    const stem = basename(cutFile).replace(/\.trailer$/, '')
    return join(dir, 'out', `${stem === 'main' ? '' : `${stem}-`}shot-${shot}.mp4`)
}

/** one shot alone with its titles, no sound: its preview file (shotPreviewFile) and its nine frames beside it, a png */
export async function previewShot(l: Loaded, name: string, o: BuildOptions): Promise<void> {
    const t0 = performance.now()
    const s = l.t.shots.find((x) => x.name === name) ?? refuse(`no shot ${name} in ${relative(o.cwd, l.file)}: ${l.t.shots.map((x) => x.name).join(', ')}`)
    const [{ trailerCache }, { stitch }, { sheetOf, ffmpegMissing }] = await Promise.all([import('./footage.ts'), import('./stitch.ts'), import('./ffmpeg.ts')])
    const missing = ffmpegMissing()
    if (missing) throw new Refused(missing)
    // its titles and its stage read the beats on its spoken words, though the preview plays no sound
    await placeBeatsIn({ ...l, t: { ...l.t, shots: [s], footage: [] } }, o.say)
    const one: Trailer = { ...l.t, name: `${l.t.name}-shot-${name}`, music: null, fadeIn: 0, shots: [{ ...s, cut: { line: s.line, kind: 'hard', seconds: 0 }, sfx: [], voices: [], music: null }] }
    const takes = await filmAll(l, await worldOf(l), o.refilm, o.say, withCells(l, [name]))
    const input = await stitchInput(l, takes, one.shots, true)
    outDir(l)
    const out = shotPreviewFile(l.dir, l.file, name)
    await stitch({ ...input, t: one, out, cache: trailerCache(l.root, 'pieces'), silent: true })
    const sheet = out.replace(/\.mp4$/, '.png')
    await sheetOf(out, s.length, sheet)
    await pruneAfter(l.root, o.say)
    o.say(`ok: ${out} (${s.length} s) in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
    o.say(`ok: ${sheet}`)
}
