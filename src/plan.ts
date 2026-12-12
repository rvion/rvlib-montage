// what a build does, as data: each shot's take and its key, which takes film, the pieces the stitch renders. Pure: the
// io (stamps on disk, the world's git stamp, ffmpeg) lives in footage.ts and stitch.ts, which read these answers
import type { Film, Shot, TakeLength, Trailer } from './grammar.ts'
import { starts } from './grammar.ts'

/** bump when the core films differently from the same line: every take films again */
export const FILM_VERSION = 2

/** the key of a take: what films (its version, its recipe, the frame, the rate, its seconds), never how the cut uses it */
export function footageKey(version: unknown, recipe: unknown, size: readonly [number, number], fps: number, seconds: number | null): string {
    return new Bun.CryptoHasher('sha1').update(JSON.stringify([version, recipe, size, fps, seconds])).digest('hex').slice(0, 12)
}

/** a film that writes a take of its own: the others are read where they lie (a clip, an image) or drawn (a card) */
export type TakeFilm = Extract<Film, { kind: 'run' | 'cli' | 'url' | 'page' | 'cast' }>
export const isTake = (f: Film | null): f is TakeFilm => f?.kind === 'run' || f?.kind === 'cli' || f?.kind === 'url' || f?.kind === 'page' || f?.kind === 'cast'

/** the take is one picture, held for the shot */
export const takeIsStill = (f: TakeFilm): boolean => (f.kind === 'cli' ? f.output === 'still' : f.kind === 'cast' ? false : f.still === true)

/** the seconds a clip take films: what the shot shows rounded up to 2 s (so a small edit never films again), exactly
 *  that, or none when it films as long as it plays; a still: none */
export function takeSeconds(s: Pick<Shot, 'from' | 'length'>, f: TakeFilm, length: TakeLength = defaultLength(f)): number | null {
    if (takeIsStill(f) || length === 'own') return null
    return length === 'exact' ? +(s.from + s.length).toFixed(3) : Math.ceil((s.from + s.length) / 2) * 2
}

const defaultLength = (f: TakeFilm): TakeLength => (f.kind === 'cli' && f.length === 'own' ? 'own' : 'steps')

/** the film line as its key reads it: the line it sits on is never part of what films, nor its row's marks (the
 *  spec's version and length key them) */
export function recipeOf(f: TakeFilm): unknown {
    if (f.kind === 'cli') {
        const { line: _l, version: _v, length: _n, ...recipe } = f
        return recipe
    }
    if (f.kind === 'cast') {
        // its file is where this machine found it: its content keys the take (specOf's files)
        const { line: _l, file: _f, ...recipe } = f
        return recipe
    }
    const { line: _line, ...recipe } = f
    return recipe
}

/** what one take is, past its words: its version, how long it films, a world of its own, what its key reads. A row
 *  gives the defaults, the repo's trailer unit refines one line (adapter.ts `take`) */
export interface TakeSpec {
    version: number | string | null
    length: TakeLength
    /** a fixed world (`rev:<commit>`): the take is never stale */
    world: string | null
    /** the paths its world is, when its row names them (over the unit's `stamp`) */
    stamp?: string[]
    recipe: unknown
}

/** a recipe file's text as its key reads it: comment lines (`#` first), trailing comments (a space, `#`, then a space or
 *  the line's end, outside double quotes) and blank lines left out; a `#` inside a value (`#ff0000`) is content */
export function recipeText(text: string): string {
    return text
        .split('\n')
        .map((l) => {
            if (l.trimStart().startsWith('#')) return ''
            let q = false
            for (let i = 0; i < l.length; i++) {
                if (l[i] === '"') q = !q
                else if (l[i] === '#' && !q && /\s/.test(l[i - 1] ?? '') && /^(\s|$)/.test(l.slice(i + 1, i + 2))) return l.slice(0, i).trim()
            }
            return l.trim()
        })
        .filter(Boolean)
        .join('\n')
}

/** the `@<file>` words of a film line */
export const recipeWords = (argv: readonly string[]): string[] => argv.filter((a) => /^@\S/.test(a))

/** a take's spec from its row alone; `files` the text of each `@<file>` word, as recipeText reads it */
export function specOf(f: TakeFilm, files: Readonly<Record<string, string>> = {}): TakeSpec {
    const read = Object.keys(files).length > 0 ? { files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Bun.CryptoHasher('sha1').update(v).digest('hex').slice(0, 12)])) } : {}
    return { version: f.kind === 'cli' ? (f.version ?? null) : null, length: defaultLength(f), world: null, recipe: { ...(recipeOf(f) as object), ...read }, ...(f.kind === 'cli' && f.stamp ? { stamp: f.stamp } : {}) }
}

/** the take's file name, by its key alone: shots on one film line, in one cut or in several, share one file */
export function takeName(s: Pick<Shot, 'from' | 'length'>, f: TakeFilm, t: Pick<Trailer, 'size' | 'fps'>, spec: TakeSpec = specOf(f)): string {
    // a fixed world is what films: two past commits are two takes, whatever the recipe keeps of their words
    const recipe = spec.world === null ? spec.recipe : { world: spec.world, recipe: spec.recipe }
    return `${footageKey([FILM_VERSION, spec.version ?? 0], recipe, t.size, t.fps, takeSeconds(s, f, spec.length))}.${takeIsStill(f) ? 'png' : 'mp4'}`
}

/** the world a take was filmed on, beside it */
export interface Stamp {
    /** the repo's state when it filmed (footage.ts worldStamp) */
    world: string
    filmedAt: string
    /** the take's own length, seconds; 0 for a still */
    seconds: number
    /** what the film said of it, its first line */
    note: string
    /** each frame's state, run length encoded (states.ts), when the film said it */
    states?: string
    /** its world was fixed by its spec (a film of a past commit): never stale */
    fixed?: true
    /** each part of its world by its hash (worldOfEntries), so a stale take says which part moved */
    parts?: Record<string, string>
}

/** the world the takes show: its id, and one hash per part (each stamp path, else each top level entry) */
export interface WorldState {
    id: string
    parts: Record<string, string>
}

const sha12 = (s: string): string => new Bun.CryptoHasher('sha1').update(s).digest('hex').slice(0, 12)

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }

/** an entry's path as the repo names it: git prints an odd name (non ASCII, a quote, a backslash) C quoted, its bytes
 *  in octal (`"src/\303\251.ts"`) */
export function entryPath(l: string): string {
    const q = l.slice(l.indexOf('\t') + 1)
    if (!q.startsWith('"') || !q.endsWith('"')) return q
    const bytes: number[] = []
    const s = q.slice(1, -1)
    for (let i = 0; i < s.length; i++) {
        if (s[i] !== '\\') {
            bytes.push(...new TextEncoder().encode(s[i]!))
            continue
        }
        const oct = /^[0-7]{3}/.exec(s.slice(i + 1))
        if (oct) {
            bytes.push(parseInt(oct[0], 8))
            i += 3
        } else bytes.push(ESCAPES[s[++i]!] ?? s.charCodeAt(i))
    }
    return new TextDecoder().decode(new Uint8Array(bytes))
}

/** a world from git's entries of the files it holds, `<mode> <sha> <stage>\t<path>` as `ls-files -s` prints them, in
 *  git's order: the id hashes them all as printed, each part its own. The working tree's staged entries and a
 *  commit's tree (ls-tree, made the same shape) give one world for one content */
export function worldOfEntries(lines: readonly string[], paths: readonly string[] | null): WorldState {
    const by = new Map<string, string[]>()
    for (const l of lines) {
        const path = entryPath(l)
        const part = paths ? paths.find((p) => path === p || path.startsWith(`${p}/`)) : path.split('/')[0]
        if (part === undefined) continue
        const g = by.get(part)
        if (g) g.push(l)
        else by.set(part, [l])
    }
    return { id: sha12(lines.map((l) => `${l}\n`).join('')), parts: Object.fromEntries([...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, ls]) => [p, sha12(ls.join('\n'))])) }
}

/** a commit's `ls-tree -r` line (`<mode> <type> <sha>\t<path>`) in the shape of a staged entry */
export const treeEntry = (l: string): string => {
    const tab = l.indexOf('\t')
    const [mode, , sha] = l.slice(0, tab).split(' ')
    return `${mode} ${sha} 0\t${l.slice(tab + 1)}`
}

export const fresh = (stamp: Stamp, world: WorldState): boolean => stamp.fixed === true || stamp.world === world.id

/** the parts of the world that moved since the take was filmed, null when its stamp kept none */
export function movedParts(stamp: Stamp, world: WorldState): string[] | null {
    const was = stamp.parts
    if (was === undefined) return null
    return [...new Set([...Object.keys(was), ...Object.keys(world.parts)])].filter((p) => was[p] !== world.parts[p]).sort()
}

/** a take as a build sees it: its shot, its file, its stamp when it was filmed */
export interface Take {
    shot: Shot
    film: TakeFilm
    file: string
    stamp: Stamp | null
    spec: TakeSpec
    /** the words the film runs: each `@<file>` as its repo relative path */
    argv?: string[]
}

/** `--refilm`: every stale take, or the takes of the named shots */
export type Refilm = 'stale' | ReadonlySet<string> | null

/** the takes to film, each group sharing one file and filmed once by its first shot: a missing take, a stale one under
 *  `--refilm`, or one whose shot `--refilm` names */
/** the world a take is measured against: one for the cut, or one a take (a row that names its own paths) */
export type World = WorldState | ((tk: Take) => WorldState)
export const worldFor = (w: World, tk: Take): WorldState => (typeof w === 'function' ? w(tk) : w)

export function takesToFilm(takes: readonly Take[], world: World, refilm: Refilm, only?: ReadonlySet<string>): Take[][] {
    const groups = new Map<string, Take[]>()
    for (const tk of takes) {
        if (only !== undefined && !only.has(tk.shot.name)) continue
        const g = groups.get(tk.file)
        if (g) g.push(tk)
        else groups.set(tk.file, [tk])
    }
    return [...groups.values()].filter((g) => {
        const first = g[0]!
        if (first.stamp === null) return true
        if (refilm === 'stale') return !fresh(first.stamp, worldFor(world, first))
        return refilm instanceof Set && g.some((tk) => refilm.has(tk.shot.name))
    })
}

/** the argv a project CLI film runs: its words (`argv`, the recipe files resolved), then the file and, for a clip, its
 *  seconds */
export function cliArgv(cli: readonly string[], f: Extract<Film, { kind: 'cli' }>, out: string, seconds: number | null, argv: readonly string[] = f.argv): string[] {
    return [...cli, ...argv, '--out', out, ...(seconds === null ? [] : ['--seconds', String(seconds)])]
}

/** a `film run` command with its marks filled: `{out}`, `{seconds}`, `{w}`, `{h}`, `{fps}` */
export function runCommand(f: Extract<Film, { kind: 'run' }>, o: { out: string; seconds: number | null; size: readonly [number, number]; fps: number }): string {
    const q = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`
    return f.cmd
        .replaceAll('{out}', q(o.out))
        .replaceAll('{seconds}', String(o.seconds ?? 0))
        .replaceAll('{w}', String(o.size[0]))
        .replaceAll('{h}', String(o.size[1]))
        .replaceAll('{fps}', String(o.fps))
}

/** another stem holding `key` among a folder's names (`<stem>-<key>.<ext>`): the key is what the render is, the stem
 *  only who uses it, so another cut's section or a renamed section is the same render */
export function twinStem(names: readonly string[], stem: string, key: string, ext: string): string | null {
    const end = `-${key}.${ext}`
    const hit = names.find((n) => n.endsWith(end) && n !== `${stem}${end}`)
    return hit === undefined ? null : hit.slice(0, -end.length)
}

/** the first frame at or after a time: a shot, a cut or a title starts on it */
export const frameAt = (seconds: number, fps: number): number => Math.ceil(seconds * fps - 1e-6) || 0

/** each shot's frames on the cut, [a, b): a cut's frames are those both shots hold; a hard cut's shots share none */
export function frameSpans(t: Pick<Trailer, 'shots' | 'fps'>): { a: number; b: number }[] {
    const st = starts(t)
    return t.shots.map((s, i) => ({ a: frameAt(st[i]!, t.fps), b: frameAt(st[i]! + s.length, t.fps) }))
}

/** a piece of the cut rendered alone: a section, or the shots before the first section (`start`) */
export interface Piece {
    name: string
    /** its shots, [first, end) */
    first: number
    end: number
    /** the first shot its graph draws: the shot before `first` when the cut into the section overlaps it */
    chain: number
    /** its frames on the cut, [from, to) */
    from: number
    to: number
}

export const START_PIECE = 'start'

/** the cut split at its sections; the pieces' frames tile the cut */
export function pieces(t: Pick<Trailer, 'shots' | 'fps'>): Piece[] {
    const spans = frameSpans(t)
    const opens = t.shots.flatMap((s, i) => (i > 0 && s.section ? [i] : []))
    const firsts = [0, ...opens]
    return firsts.map((first, k) => {
        const end = firsts[k + 1] ?? t.shots.length
        const from = spans[first]!.a
        const chain = first > 0 && spans[first - 1]!.b > from ? first - 1 : first
        return { name: k === 0 ? (t.shots[0]?.section?.name ?? START_PIECE) : t.shots[first]!.section!.name, first, end, chain, from, to: end < t.shots.length ? spans[end]!.a : spans.at(-1)!.b }
    })
}
