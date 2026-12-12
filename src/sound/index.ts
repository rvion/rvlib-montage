// the trailer's sounds the repo's unit does not make: a line's own `run`, else the house preset its words name, made
// through the one sound run (run.ts). What the build calls when a sound is no file and no unit answers it, and what
// `sk trailer check` prints for each
import { existsSync } from 'node:fs'
import { isAbsolute, relative } from 'node:path'
import type { SoundRequest } from '../adapter.ts'
import type { SoundRun } from '../grammar.ts'
import { takesAs, type TrailerSoundInput } from './brand.ts'
import { paidChars, presetOf, recordedLine, type SoundAsk, type TakeFinder } from './presets.ts'
import { runSpec, soundRun } from './run.ts'
import { takeOf } from './takes.ts'
import { host } from '../host.ts'

/** the brand's sound section; `takes` forces his takes on or off on every recorded voice (undefined: as it says) */
export async function brandSound(root: string, takes?: boolean): Promise<TrailerSoundInput | undefined> {
    const b = await host().loadBrand(root)
    if (typeof b === 'string') throw new Error(b)
    return takes === undefined ? b?.trailer : takesAs(b?.trailer, takes)
}

/** the repo's takes, as a recorded voice reads them */
export const repoTakes = (root: string): TakeFinder => (voice, text) => {
    const t = takeOf(root, voice, text)
    return t ? { path: t.path, offset: t.offset, mask: t.mask } : null
}

/** the run a request makes: its own, else its preset; a file in the repo named by its repo relative path, so the key
 *  holds no checkout's place */
export function runOf(root: string, r: SoundRequest, brand: TrailerSoundInput | undefined): SoundRun {
    if (r.run) return r.run
    const inside = isAbsolute(r.text) && !relative(root, r.text).startsWith('..')
    return presetOf({ ...r, text: inside ? relative(root, r.text) : r.text }, brand, repoTakes(root))
}

/** the request's sound file, made when the cache misses */
export async function resolveSound(root: string, r: SoundRequest, say: (line: string) => void, takes?: boolean): Promise<string> {
    const run = runOf(root, r, r.run ? undefined : await brandSound(root, takes))
    return (await soundRun(run, { root, dir: r.dir, ...(r.seconds !== undefined ? { seconds: r.seconds } : {}) }, say)).file
}

export interface SoundState {
    line: number
    kind: SoundAsk['kind']
    cmd: string
    made: boolean
    /** a paid line not made yet: the characters it will cost */
    cost: number | null
    /** a line of a recorded voice he has not read yet: who, and who stands in */
    waiting?: { who: string; standin: string }
}

/** each request's command and whether it is made, for `sk trailer check`; an error is the line's */
export async function soundStates(root: string, rs: readonly SoundRequest[], takes?: boolean): Promise<(SoundState | { line: number; error: string })[]> {
    const brand = rs.some((r) => !r.run) ? await brandSound(root, takes) : undefined
    return rs.map((r) => {
        try {
            const run = runOf(root, r, brand)
            const spec = runSpec(run, { root, dir: r.dir, ...(r.seconds !== undefined ? { seconds: r.seconds } : {}) })
            const made = existsSync(spec.file)
            const rec = r.kind === 'voice' && !r.run ? recordedLine(r, brand, repoTakes(root)) : null
            const waiting = rec && !rec.kept ? { waiting: { who: rec.who, standin: rec.standin.name ?? "the brand's voice" } } : {}
            return { line: r.line, kind: r.kind, cmd: spec.cmd, made, cost: made ? null : paidChars(run, r.text), ...waiting }
        } catch (e) {
            return { line: r.line, error: e instanceof Error ? e.message : String(e) }
        }
    })
}

/** a state as the check prints it */
export const stateLine = (s: SoundState | { line: number; error: string }): string =>
    'error' in s
        ? `line ${s.line}: ${s.error}`
        : `line ${s.line} ${s.kind} ${s.made ? 'made' : `to make${s.cost !== null ? ` (ElevenLabs, about ${s.cost} characters)` : ''}`}${s.waiting ? `, waiting for ${s.waiting.who}'s take (the hub's trailer page, Voices), ${s.waiting.standin} reads it until then` : ''}: ${s.cmd}`

