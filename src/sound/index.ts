// the trailer's sounds the repo's unit does not make: a line's own `run`, else the house preset its words name, made
// through the one sound run (run.ts). What the build calls when a sound is no file and no unit answers it, and what
// `sk trailer check` prints for each
import { existsSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import type { SoundRequest } from '../adapter.ts'
import type { SoundRun } from '../grammar.ts'
import { namedSound, takesAs, type TrailerSoundInput } from './brand.ts'
import { LIBRARY, synthFile, synthPath } from './library.ts'
import { paidChars, presetOf, recordedLine, type SoundAsk, type TakeFinder } from './presets.ts'
import { runSpec, soundCache, soundRun } from './run.ts'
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
    const brand = r.run ? undefined : await brandSound(root, takes)
    const n = named(root, r, brand)
    if (n && 'file' in n) return n.file
    const run = runOf(root, n ?? r, brand)
    return (await soundRun(run, { root, dir: r.dir, ...(r.seconds !== undefined ? { seconds: r.seconds } : {}) }, say)).file
}

/** an sfx by name (`sfx pop`): the project's sound (`sounds` of montage.config.ts), else the built-in library's: its
 *  file (a built-in one drawn here at once), or the request its prompt makes; null for any other request */
function named(root: string, r: SoundRequest, brand: TrailerSoundInput | undefined, make = true): { file: string; made: boolean; what: string } | SoundRequest | null {
    if (r.kind !== 'sfx' || r.prompt || r.run || isAbsolute(r.text) || /[./]/.test(r.text)) return null
    const d = namedSound(r.text, brand, Object.keys(LIBRARY))
    if (!d) return null
    if ('file' in d) {
        const file = isAbsolute(d.file) ? d.file : join(root, d.file)
        if (!existsSync(file)) throw new Error(`sfx ${r.text}: sounds.${r.text} names ${d.file}, not there`)
        return { file, made: true, what: d.file }
    }
    if ('prompt' in d) return { ...r, text: d.prompt, prompt: true, ...(d.seconds !== undefined ? { for: d.seconds } : {}), ...(d.hit ? { hit: true } : {}), ...(r.seed ?? d.seed) !== undefined ? { seed: r.seed ?? d.seed } : {} }
    const recipe = { ...d, ...(r.seed !== undefined ? { seed: r.seed } : {}) }
    const dir = join(soundCache(root), 'synth')
    const file = make ? synthFile(recipe, dir) : synthPath(recipe, dir)
    return { file, made: existsSync(file), what: `built-in ${d.synth}${d.pitch ? ` pitch ${d.pitch}` : ''}` }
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
            const n = named(root, r, brand, false)
            if (n && 'file' in n) return { line: r.line, kind: r.kind, cmd: n.what, made: n.made, cost: null }
            if (n) r = n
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

