// a beat on a word a voice says (`at "<words>"`, `said("<words>")` in a stage's expression): each voice of a shot is
// heard once, its words with their times kept by the sound's content, so a file never holds a second measured by hand.
// The one constraint a reader breaks first: every beat is placed before anything reads its time (a title drawn, a
// stage drawn, the mix), and placing is pure (placeBeats), the hearing alone does io
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Beat, Shot, TrailerError } from '../grammar.ts'
import { SAID_CALL } from '../layer.ts'
import { atomicWrite } from '../util/atomic-write.ts'

/** a word as a voice says it: its text, and its start and end in the sound's own seconds */
export interface SaidWord {
    word: string
    start: number
    end: number
}

/** a sound file to its words: ElevenLabs Scribe by default (hearing), a test's fake */
export type Hear = (file: string) => Promise<SaidWord[]>

/** a text as words are matched: lower case, accents and punctuation gone, split where a letter run ends (« l'assistant »
 *  is two words, « l » and « assistant ») */
const tokens = (text: string): string[] =>
    text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean)

/** the second a voice starts saying `phrase`: the first run of its words that says it; null when it never does */
export function findSaid(words: readonly SaidWord[], phrase: string): number | null {
    const heard = words.flatMap((w) => tokens(w.word).map((t) => ({ t, start: w.start })))
    const want = tokens(phrase)
    if (want.length === 0) return null
    for (let i = 0; i + want.length <= heard.length; i++) if (want.every((x, k) => heard[i + k]!.t === x)) return heard[i]!.start
    return null
}

/** a stage value with every `said("<words>")` of one phrase replaced by its second */
function sayIn(v: unknown, phrase: string, at: number): void {
    if (v === null || typeof v !== 'object') return
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === 'expr' && typeof x === 'string') (v as Record<string, unknown>)[k] = x.replace(SAID_CALL, (m, a, b) => ((a ?? b) === phrase ? `(${+at.toFixed(4)})` : m))
        else sayIn(x, phrase, at)
    }
}

/** the value a beat sets: the place its path names on the shot */
function setAt(s: Shot, b: Beat, at: number): void {
    if (b.expr) return sayIn((s.layers ?? [])[b.into[1] as number], b.said, at)
    let o: Record<string | number, unknown> = s as unknown as Record<string, unknown>
    for (const k of b.into.slice(0, -1)) o = o[k] as Record<string | number, unknown>
    o[b.into.at(-1)!] = +at.toFixed(4)
}

/** what each voice of a shot says, for an error: its first words */
const saysLine = (s: Shot, heard: readonly (readonly SaidWord[] | null)[]): string =>
    s.voices
        .map((v, k) => {
            const w = heard[k]
            const text = w ? w.map((x) => x.word).join(' ') : null
            return `line ${v.line} ${text === null ? 'is not heard yet' : `says « ${text.length > 70 ? `${text.slice(0, 70)}…` : text} »`}`
        })
        .join('; ')

/**
 * every beat of a shot placed on the words its voices say, `heard[k]` the words of its k-th voice (null: not heard).
 * A beat on a voice's own `at` searches the voices written above it, so a line can follow a word of the one before;
 * every other beat searches the shot's voices in order and takes the first that says it. A beat whose voices are not
 * all heard stays where it is and is said in `waiting`
 */
export function placeBeats(s: Shot, heard: readonly (readonly SaidWord[] | null)[]): { errors: TrailerError[]; waiting: number } {
    const errors: TrailerError[] = []
    let waiting = 0
    const beats = s.beats ?? []
    // the voices' own beats first, in the order written, so a beat after them reads their placed time
    const order = [...beats.filter((b) => b.into[0] === 'voices').sort((a, b) => (a.into[1] as number) - (b.into[1] as number)), ...beats.filter((b) => b.into[0] !== 'voices')]
    for (const b of order) {
        const own = b.into[0] === 'voices' ? (b.into[1] as number) : s.voices.length
        let at: number | null = null
        let unheard = false
        for (let k = 0; k < own && at === null; k++) {
            const words = heard[k]
            if (!words) {
                unheard = true
                continue
            }
            const w = findSaid(words, b.said)
            if (w !== null) at = s.voices[k]!.at + w + b.offset
        }
        if (at === null) {
            if (unheard) waiting++
            else errors.push({ line: b.line, message: `"${b.said}": ${own === 0 ? `no voice is written above it in shot ${s.name}` : `no voice of shot ${s.name}${b.into[0] === 'voices' ? ' above it' : ''} says it (${saysLine({ ...s, voices: s.voices.slice(0, own) }, heard)})`}` })
            continue
        }
        if (at < 0 || (!b.expr && at >= s.length)) {
            errors.push({ line: b.line, message: `"${b.said}"${b.offset ? `${b.offset > 0 ? '+' : ''}${+b.offset.toFixed(3)}s` : ''} lands at ${+at.toFixed(3)} s, outside shot ${s.name}'s ${+s.length.toFixed(3)} s` })
            continue
        }
        setAt(s, b, at)
    }
    return { errors, waiting }
}

/** a stage expression that still asks a word no voice was heard saying reads 0 there: a mock's, or a check's */
export function silenceBeats(s: Shot): void {
    for (const b of s.beats ?? []) if (b.expr) sayIn((s.layers ?? [])[b.into[1] as number], b.said, 0)
}

const keyOf = (file: string): string => createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 16)

/** the words kept for a sound file, null when it was never heard: what a check reads, with no call */
export function keptWords(file: string, cache: string): SaidWord[] | null {
    if (!existsSync(file)) return null
    const kept = join(cache, `words-${keyOf(file)}.json`)
    return existsSync(kept) ? (JSON.parse(readFileSync(kept, 'utf8')) as SaidWord[]) : null
}

/** the words of a sound file: heard once, then kept in `cache` by its content (`words-<sha>.json`) */
export async function wordsOf(file: string, cache: string, hear: Hear): Promise<SaidWord[]> {
    const kept = join(cache, `words-${keyOf(file)}.json`)
    if (existsSync(kept)) return JSON.parse(readFileSync(kept, 'utf8')) as SaidWord[]
    const words = await hear(file)
    mkdirSync(cache, { recursive: true })
    atomicWrite(kept, JSON.stringify(words))
    return words
}

/** the hearer a build uses: ElevenLabs Scribe with word times, its key as a made line's (ELEVENLABS_API_KEY, the
 *  config's `elevenKey` argv, else the host's secret); a test sets its own */
export const hearing: { of: (key: () => Promise<string>) => Hear } = {
    of: (key) => async (file) => {
        const { elevenWords } = await import('./eleven.ts')
        return elevenWords(await key(), new Uint8Array(readFileSync(file)), 'auto')
    },
}
