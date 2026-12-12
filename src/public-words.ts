// a cut's public words through the host's guard: each title and each voice line of a shot that is cut in, held to the
// rules of a public word by the program that embeds the engine, never a word list of the trailer's own. A recorded voice is read through its transcript beside the clip
// (`<clip>.txt`); one with none is said, so no spoken line passes unread in silence. A film line is how a take is made,
// never on screen: what its words turn on is the repo's own knowledge, read by its trailer unit's `check`
import { readFileSync } from 'node:fs'
import type { Trailer, TrailerError } from './grammar.ts'

/** one word of the cut a stranger reads or hears, at its line, as the guard reads it */
export type CutWord = { line: number; what: 'title' | 'voice line'; input: { texts: string[] } }

/** a voice the guard cannot read: a clip with no transcript beside it, a line a command makes */
export type Unread = { line: number; why: string }

const transcriptPath = (file: string): string => file.replace(/\.[^./]+$/, '.txt')

/** every title and voice line of the shots that are cut in, in line order, and the voices it cannot read; `find` finds
 *  a file as the cut finds its clips */
export function cutWords(t: Pick<Trailer, 'shots'>, find: (path: string) => string | null): { words: CutWord[]; unread: Unread[] } {
    const words: CutWord[] = []
    const unread: Unread[] = []
    for (const s of t.shots) {
        for (const ti of s.titles) if (ti.text.trim() !== '') words.push({ line: ti.line, what: 'title', input: { texts: [ti.text] } })
        for (const v of s.voices) {
            if (v.text != null && v.text.trim() !== '') words.push({ line: v.line, what: 'voice line', input: { texts: [v.text] } })
            else if (v.file != null) {
                const at = find(transcriptPath(v.file))
                const said = at == null ? '' : readFileSync(at, 'utf8').trim()
                if (said !== '') words.push({ line: v.line, what: 'voice line', input: { texts: [said] } })
                else unread.push({ line: v.line, why: `voice file ${v.file}: no transcript beside it (${transcriptPath(v.file)}), so no guard read what it says` })
            } else if (v.run != null) unread.push({ line: v.line, why: 'a voice a command makes: no guard read what it says' })
        }
    }
    return { words: words.sort((a, b) => a.line - b.line), unread }
}

/** the guard's problems with a cut, each an error at its line; no guard, none */
export function cutProblems(guard: ((input: { texts: string[] }) => string[]) | null, words: readonly CutWord[]): TrailerError[] {
    return guard == null ? [] : words.flatMap((w) => guard(w.input).map((p) => ({ line: w.line, message: `the repo's guard refuses this ${w.what}: ${p}` })))
}
