// what a repo adds to the trailer core, all optional (wiki tools/trailer/index.md, The trailer unit). Filming is never here:
// a film line calls the project CLI's film rows (vocab.ts). A `trailer({...})` unit in any `<name>.shipkit.ts`
// resolves the sounds that are not files, names the paths a take's world is, checks the content the language cannot
// know, refines one film line's take, and turns on the guards that read the repo's own words. Discovered like every
// unit file (load-unit.ts)
import type { SoundRun, TakeLength } from './grammar.ts'
import { type Words, wordsProblem } from './words.ts'

/** the repo's sounds by id; null: not the repo's, the house makes it (src/trailer/sound/, design call 9) */
export interface TrailerSounds {
    /** a music id to an audio file of at least `seconds`, cached by the repo */
    music?(id: string, o: { take?: string; seconds: number }): Promise<string | null>
    /** an sfx id to an audio file */
    sfx?(id: string): Promise<string | null>
    /** a voice line, found by its text, to an audio file */
    voice?(text: string): Promise<string | null>
}

/** a sound line the house makes (`resolveSound` and `soundStates` of src/trailer/sound/index.ts, the shape it reads):
 *  the line read, the prompt, or a `.mid` file's path (`text`), how it is made (`seed`, `by`, `for`, `hit`), what a music
 *  cue covers (`seconds`), or the line's own `run` command */
export interface SoundRequest {
    kind: 'music' | 'sfx' | 'voice'
    text: string
    seed?: number
    by?: string
    for?: number
    hit?: boolean
    seconds?: number
    line: number
    run?: SoundRun
    /** the cut's folder: a `reads` file is found beside it first, then from the repo root */
    dir: string
    /** the text is a quoted prompt, never an id */
    prompt?: boolean
    /** music: the take of a song id */
    take?: string
}

/** a film line of the project CLI as the unit sees it: its words as written, the text of each `@<file>` word */
export interface TrailerFilmLine {
    line: number
    /** the shot or footage block it films */
    shot: string
    argv: string[]
    output: 'still' | 'clip'
    files: Record<string, string>
}

/** what `check` reads: the cut's film lines and the sounds it names by id */
export interface TrailerCheckInput {
    file: string
    dir: string
    size: [number, number]
    fps: number
    films: TrailerFilmLine[]
    /** each music cue that names an id; `opening`: the header's, the one the cut starts on */
    music: { line: number; id: string; take?: string; from: number; opening: boolean }[]
    sfx: { line: number; id: string }[]
    voices: { line: number; text: string }[]
}

/** an error at its line; `warn`: said, never blocking */
export interface TrailerFinding {
    line: number
    message: string
    warn?: true
}

/** one film line's take over its row's defaults: its version, how long it films, a fixed world, what its key reads */
export interface TakeAnswer {
    version?: number | string
    length?: TakeLength
    /** the take's world for good (`rev:<commit>`): never stale */
    world?: string
    /** what the key reads instead of the words */
    recipe?: unknown
}

export interface TrailerDef {
    sound?: TrailerSounds
    /** the paths a take's world is (`['src', 'public']`); default the whole tree, trailer/ and .shipkit/ left out */
    stamp?: string[]
    /** the commit a take's world is read at, the one the filmed page serves (`main`, or a served worktree's own HEAD,
     *  `worktrees/<name>/HEAD`): an uncommitted edit moves nothing; default the working tree */
    ref?: string
    /** in process, before filming, in a few ms: the content the language cannot know */
    check?(c: TrailerCheckInput): TrailerFinding[] | Promise<TrailerFinding[]>
    /** one film line's take, when its words change what its row says */
    take?(f: TrailerFilmLine & { version: number | string | null; length: TakeLength }): TakeAnswer | undefined
    /** the `states` a film prints: parts a cut may land on (`ignore`), parts a shot never opens or ends on (`underWay`) */
    states?: { ignore?: string[]; underWay?: string[] }
    /** a clip take that drops its picture for a few frames is filmed again once, then refused (holes.ts) */
    holes?: boolean
    /** the words a `film page` of this repo takes (words.ts): each checked at its line, its query made plain */
    page?: { words: Words }
}

export type TrailerUnit = TrailerDef & { kind: 'trailer' }

export function trailer(d: TrailerDef): TrailerUnit {
    for (const [k, f] of Object.entries(d.sound ?? {})) if (typeof f !== 'function') throw new Error(`trailer: sound.${k} is a function returning an audio file`)
    for (const k of ['check', 'take'] as const) if (d[k] !== undefined && typeof d[k] !== 'function') throw new Error(`trailer: ${k} is a function`)
    if (d.page !== undefined) {
        const why = wordsProblem(d.page.words) ?? Object.entries(d.page.words).flatMap(([k, w]) => (w.arg !== undefined ? [`page word ${k} declares arg: a page word has a key (it is the url's query)`] : []))[0] ?? null
        if (why !== null) throw new Error(`trailer: ${why}`)
    }
    if (d.stamp !== undefined && (!Array.isArray(d.stamp) || d.stamp.some((p) => typeof p !== 'string' || p === '' || p.startsWith('/')))) throw new Error('trailer: stamp is a list of repo relative paths')
    if (d.ref !== undefined && (typeof d.ref !== 'string' || !/^[^\s:-][^\s:]*$/.test(d.ref))) throw new Error('trailer: ref is a commit, a branch or a tag (main, HEAD, v1.2), never a tree path')
    return { ...d, kind: 'trailer' }
}
