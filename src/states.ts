// what each frame of a take holds that a cut must not land on (wiki tools/trailer/index.md, Film lines): a film command may
// print `states <rle>`, each run of one state and its frames (`dialog*12,-*30`, `-` a plain frame, parts joined by `+`).
// The stamp keeps it; the timeline names a shot whose edges cut into a change. Pure: no page, no file

/** a frame with nothing on it a cut must mind */
export const FREE = '-'

/** `dialog*12,-*30`: each run of one state and its length */
export function encodeStates(states: readonly string[]): string {
    const runs: string[] = []
    let i = 0
    while (i < states.length) {
        let j = i
        while (j < states.length && states[j] === states[i]) j++
        runs.push(`${states[i]}*${j - i}`)
        i = j
    }
    return runs.join(',')
}

export function decodeStates(text: string): string[] {
    const out: string[] = []
    for (const run of text.split(',').filter(Boolean)) {
        const at = run.lastIndexOf('*')
        const n = Number(run.slice(at + 1))
        if (at <= 0 || !Number.isInteger(n) || n < 1) throw new Error(`states: ${run} is no <state>*<frames>`)
        for (let k = 0; k < n; k++) out.push(run.slice(0, at))
    }
    return out
}

/** the states a film's output says, its `states <rle>` word (on its own line or after ` · `); null when it says none */
export function statesOf(said: string): string | null {
    return /(?:^|\s·\s|\n)states (\S+)/.exec(said)?.[1] ?? null
}

/** frames at each edge of a shot where a change shows: a box rising or a change still playing reads as a flash */
export const EDGE_FRAMES = 6

export interface StatesRule {
    /** parts that open on their own way in, never a change a cut minds */
    ignore?: readonly string[]
    /** parts that are a change under way: a shot never opens or ends on one */
    underWay?: readonly string[]
}

/** what changes within EDGE_FRAMES of the shot's first or last frame (`first`, `last`: frames of the take), and a change
 *  under way the shot opens or ends on: one line each, none when the edges are settled */
export function edgeChanges(states: readonly string[], first: number, last: number, rule: StatesRule = {}): string[] {
    const ignore = new Set(rule.ignore ?? [])
    const parts = (s: string): string[] => (s === FREE ? [] : s.split('+').filter((x) => !ignore.has(x)))
    const change = (from: string, to: string): string => {
        const a = parts(from)
        const b = parts(to)
        return [...b.filter((x) => !a.includes(x)).map((x) => `${x} in`), ...a.filter((x) => !b.includes(x)).map((x) => `${x} out`)].join(', ')
    }
    const end = Math.min(last, states.length - 1)
    if (first > end || first < 0) return []
    const out: string[] = []
    const seen = new Set<number>()
    const at = (i: number): void => {
        if (seen.has(i)) return
        seen.add(i)
        const after = i - first
        const before = end - i + 1
        out.push(`${change(states[i - 1]!, states[i]!)} ${after <= before ? `${after} frame${after === 1 ? '' : 's'} after its start` : `${before} frame${before === 1 ? '' : 's'} before its end`}`)
    }
    const moved = (i: number): boolean => change(states[i - 1]!, states[i]!) !== ''
    for (let i = first + 1; i <= Math.min(end, first + EDGE_FRAMES); i++) if (moved(i)) at(i)
    for (let i = Math.max(first + 1, end - EDGE_FRAMES + 1); i <= end; i++) if (moved(i)) at(i)
    for (const u of rule.underWay ?? []) {
        if (parts(states[first]!).includes(u)) out.unshift(`opens on a ${u}`)
        if (end > first && parts(states[end]!).includes(u)) out.push(`ends on a ${u}`)
    }
    return out
}
