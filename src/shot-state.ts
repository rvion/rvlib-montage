// each shot's state in plain words (wiki tools/trailer/index.md, Shot states): what the lanes plan for it (the cut's
// plan, written by `sk trailer plan`), what its take was when a build or a check last read it, and the owner's answer on
// the version that shows its new take. Pure: `sk trailer check` and the hub's trailer page say the same words from it. A
// take of an older world stays ready: a moved repo is a detail, never a reason a shot is not final
import { ageWords } from './util/words.ts'

export const PLAN_MARKS = ['queued', 'filming', 'waiting', 'ready'] as const
export type PlanMark = (typeof PLAN_MARKS)[number]

/** what a lane wrote about one shot */
export interface PlanEntry {
    mark: PlanMark
    /** the lane's name */
    by: string
    /** why, in plain words: "old studio UI", "new dress" */
    why?: string
    /** waiting: the version that shows the new take */
    card?: string
    /** when it was written, ISO */
    at: string
}

/** a cut's plan: one entry a shot that a lane spoke for; a shot with none is ready once filmed */
export interface CutPlan {
    shots: Record<string, PlanEntry>
}

/** how a shot is filmed: its own take, a file read in place, drawn (a card), or a grid or split of other takes */
export type FactKind = 'take' | 'file' | 'drawn' | 'grid'

/** one shot's take as a build or a check last read it */
export interface TakeFact {
    kind: FactKind
    filmed: boolean
    /** a take: when it was filmed, ISO */
    filmedAt?: string
    /** a take of an older world: the parts of the repo that moved since (empty when its stamp kept none) */
    moved?: string[]
    /** a grid or split: its cells, and how many are filmed */
    cells?: { of: number; filmed: number }
}

/** a cut's takes as last read: `at` the read, ISO */
export interface TakeFacts {
    at: string
    shots: Record<string, TakeFact>
}

export type ShotState = 'ready' | 'queued' | 'filming' | 'waiting' | 'unfilmed'

/** the owner's answer on a version, as the store folds it: null while he has not answered */
export interface ItemAnswer {
    status: string
    approved: boolean
}

/** one shot's state as the page and the check say it */
export interface ShotStatus {
    state: ShotState
    /** the state in plain words: "ready", "queued", "filming now", "new take waiting for your answer", "not filmed" */
    word: string
    by?: string
    why?: string
    item?: string
    /** dim details: when it was filmed, an older world, the plan's age */
    detail: string[]
}

export const STATE_WORD: Record<ShotState, string> = {
    ready: 'ready',
    queued: 'queued',
    filming: 'filming now',
    waiting: 'new take waiting for your answer',
    unfilmed: 'not filmed',
}

/** the dim words of a take: when it was filmed and on which world, how a shot is made otherwise */
export function factDetail(f: TakeFact | undefined, now = Date.now()): string[] {
    if (!f) return []
    if (f.kind === 'file') return ['a file']
    if (f.kind === 'drawn') return ['drawn']
    if (f.kind === 'grid') return f.cells ? [`a grid of ${f.cells.of}, ${f.cells.filmed} filmed`] : []
    if (!f.filmed) return []
    const when = f.filmedAt ? ` ${ageWords(Date.parse(f.filmedAt), now)}` : ''
    if (f.moved === undefined) return [`filmed${when}`]
    return [`filmed${when} on an older world${f.moved.length > 0 ? `: ${f.moved.slice(0, 4).join(', ')}${f.moved.length > 4 ? ` and ${f.moved.length - 4} more` : ''} moved` : ''}`]
}

/** one shot's state: the plan first, then the version's answer, then the take. Not filmed wins over ready; a plan that
 *  still says queued or filming after a newer take is said in the details */
export function shotStatus(entry: PlanEntry | undefined, fact: TakeFact | undefined, item: ItemAnswer | null = null, now = Date.now()): ShotStatus {
    const detail = factDetail(fact, now)
    const unfilmed = fact !== undefined && !fact.filmed
    const lane = entry ? { by: entry.by, ...(entry.why ? { why: entry.why } : {}) } : {}
    const of = (state: ShotState, more: Partial<ShotStatus> = {}): ShotStatus => ({ state, word: STATE_WORD[state], ...lane, ...more, detail: [...(more.detail ?? []), ...detail] })
    if (!entry) return of(unfilmed ? 'unfilmed' : 'ready')
    const marked = `marked ${ageWords(Date.parse(entry.at), now)}`
    if (entry.mark === 'waiting' && entry.card) {
        if (item === null) return of('waiting', { item: entry.card, detail: [marked] })
        // the answer settles it: a yes takes the take in, anything else sends the shot back to its lane
        if (item.approved) return of(unfilmed ? 'unfilmed' : 'ready', { item: entry.card, detail: [`taken on version ${entry.card}`] })
        return of('queued', { item: entry.card, why: `your answer on version ${entry.card}: ${item.status}${entry.why ? `; ${entry.why}` : ''}`, detail: [marked] })
    }
    if (entry.mark === 'ready') return of(unfilmed ? 'unfilmed' : 'ready', { detail: [`checked and kept, ${marked}`] })
    const after = fact?.filmedAt !== undefined && Date.parse(fact.filmedAt) > Date.parse(entry.at) ? ['a take was filmed after it was marked'] : []
    return of(entry.mark === 'waiting' ? 'queued' : entry.mark, { detail: [marked, ...after] })
}

/** the cut at a glance */
export interface Summary {
    total: number
    counts: Record<ShotState, number>
    /** the versions waiting for the owner's answer, each with its shots, in the cut's order */
    items: { item: string; shots: string[] }[]
}

export function summaryOf(shots: readonly { name: string; status: ShotStatus }[]): Summary {
    const counts: Record<ShotState, number> = { ready: 0, queued: 0, filming: 0, waiting: 0, unfilmed: 0 }
    const items = new Map<string, string[]>()
    for (const { name, status } of shots) {
        counts[status.state]++
        if (status.state === 'waiting' && status.item) items.set(status.item, [...(items.get(status.item) ?? []), name])
    }
    return { total: shots.length, counts, items: [...items].map(([item, s]) => ({ item, shots: s })) }
}

/** the summary as one line: "17 of 29 shots ready · 12 queued · 0 filming · versions waiting: none" */
export function summaryText(s: Summary): string {
    const c = s.counts
    return [
        `${c.ready} of ${s.total} shots ready`,
        `${c.queued} queued`,
        `${c.filming} filming`,
        ...(c.unfilmed > 0 ? [`${c.unfilmed} not filmed`] : []),
        `versions waiting: ${s.items.length === 0 ? 'none' : s.items.map((x) => `${x.item} (${x.shots.join(', ')})`).join(', ')}`,
    ].join(' · ')
}

/** a cut's shots as the hub's trailer page shows them: each shot's state by its name, the summary, the cut whose plan
 *  it reads (a kept version reads its cut's), when its takes were last read (null: never, so no take is known) */
export interface CutStates {
    states: Record<string, ShotStatus>
    summary: Summary
    plan: string
    read: string | null
}

export function cutStates(names: readonly string[], plan: CutPlan, planCut: string, facts: TakeFacts | null, answer: (item: string) => ItemAnswer | null, now = Date.now()): CutStates {
    const shots = names.map((name) => {
        const e = plan.shots[name]
        return { name, status: shotStatus(e, facts?.shots[name], e?.card ? answer(e.card) : null, now) }
    })
    return { states: Object.fromEntries(shots.map((s) => [s.name, s.status])), summary: summaryOf(shots), plan: planCut, read: facts?.at ?? null }
}

/** a state as the check prints it: the word, the lane and why, the version */
export function statusText(s: ShotStatus): string {
    const word = s.state === 'ready' ? 'ready' : s.word.toUpperCase()
    const lane = s.by ? ` by ${s.by}${s.why ? `: ${s.why}` : ''}` : s.why ? `: ${s.why}` : ''
    const item = s.state === 'waiting' && s.item ? ` on version ${s.item}` : ''
    return `${word}${item}${s.state === 'ready' ? '' : lane}`
}

/** a kept version's plan is its cut's: `v3-voice-v22` reads v3-voice's, `v7` main's */
export const planCutOf = (cut: string, version: boolean): string => (version ? (/^v\d+$/.test(cut) ? 'main' : cut.replace(/-v\d+$/, '')) : cut)

/** a plan read from its file's text: an entry with no known mark or lane is dropped, never trusted */
export function parsePlan(text: string): CutPlan {
    const raw = JSON.parse(text) as { shots?: Record<string, Partial<PlanEntry>> }
    const shots: Record<string, PlanEntry> = {}
    for (const [name, e] of Object.entries(raw.shots ?? {}))
        if (e && PLAN_MARKS.includes(e.mark as PlanMark) && typeof e.by === 'string' && typeof e.at === 'string')
            shots[name] = { mark: e.mark as PlanMark, by: e.by, at: e.at, ...(typeof e.why === 'string' && e.why ? { why: e.why } : {}), ...(typeof e.card === 'string' && e.card ? { card: e.card } : {}) }
    return { shots }
}

/** the plan with these shots marked (or their entries dropped, `mark` null) */
export function markShots(plan: CutPlan, shots: readonly string[], mark: Omit<PlanEntry, 'at'> | null, at: string): CutPlan {
    const next = { ...plan.shots }
    for (const s of shots) {
        if (mark === null) delete next[s]
        else next[s] = { ...mark, at }
    }
    return { shots: next }
}
