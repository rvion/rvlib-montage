// each shot's state in plain words: the lanes' plan over its take, the owner's answer on an item, the summary line. A
// take of an older world stays ready; not filmed wins over a plan that says ready
import { expect, test } from 'bun:test'
import { cutStates, markShots, parsePlan, planCutOf, shotStatus, summaryOf, summaryText, type PlanEntry, type TakeFact } from '../src/shot-state.ts'

const NOW = Date.parse('2026-11-08T12:00:00Z')
const at = '2026-11-08T11:00:00Z'
const take = (o: Partial<TakeFact> = {}): TakeFact => ({ kind: 'take', filmed: true, filmedAt: '2026-11-08T10:00:00Z', ...o })
const plan = (mark: PlanEntry['mark'], o: Partial<PlanEntry> = {}): PlanEntry => ({ mark, by: 'trailer', at, ...o })

test('no plan: a filmed take is ready even on an older world, a missing one is not filmed', () => {
    expect(shotStatus(undefined, take({ moved: ['src'] }), null, NOW)).toEqual({ state: 'ready', word: 'ready', detail: ['filmed 2h ago on an older world: src moved'] })
    expect(shotStatus(undefined, take({ filmed: false, filmedAt: undefined }), null, NOW).state).toBe('unfilmed')
    expect(shotStatus(undefined, { kind: 'file', filmed: true }, null, NOW)).toMatchObject({ state: 'ready', detail: ['a file'] })
    // no take read yet: what the render shows is ready
    expect(shotStatus(undefined, undefined, null, NOW).state).toBe('ready')
})

test('a plan: queued and filming carry the lane and why; a take filmed after the mark is said', () => {
    expect(shotStatus(plan('queued', { why: 'old studio UI' }), take(), null, NOW)).toMatchObject({ state: 'queued', word: 'queued', by: 'trailer', why: 'old studio UI', detail: ['marked 1h ago', 'filmed 2h ago'] })
    expect(shotStatus(plan('filming'), take({ filmedAt: '2026-11-08T11:30:00Z' }), null, NOW).detail).toContain('a take was filmed after it was marked')
    expect(shotStatus(plan('ready'), take({ filmed: false, filmedAt: undefined }), null, NOW).state).toBe('unfilmed')
})

test('a version: waiting until he answers, ready on a yes, queued again on anything else', () => {
    const e = plan('waiting', { card: '20261108-110000-dress', why: 'new dress' })
    expect(shotStatus(e, take(), null, NOW)).toMatchObject({ state: 'waiting', word: 'new take waiting for your answer', item: '20261108-110000-dress' })
    expect(shotStatus(e, take(), { status: 'approved', approved: true }, NOW).state).toBe('ready')
    expect(shotStatus(e, take(), { status: 'rework', approved: false }, NOW)).toMatchObject({ state: 'queued', why: 'your answer on version 20261108-110000-dress: rework; new dress' })
})

test('the summary line, and a cut\'s states as the hub reads them', () => {
    const p = markShots(markShots({ shots: {} }, ['a', 'b'], { mark: 'queued', by: 'trailer' }, at), ['c'], { mark: 'waiting', by: 'trailer', card: '20261108-110000-c' }, at)
    const s = cutStates(['a', 'b', 'c', 'd', 'e'], p, 'v3-voice', { at, shots: { e: take({ filmed: false, filmedAt: undefined }) } }, () => null, NOW)
    expect(summaryText(s.summary)).toBe('1 of 5 shots ready · 2 queued · 0 filming · 1 not filmed · versions waiting: 20261108-110000-c (c)')
    expect(summaryText(summaryOf([]))).toBe('0 of 0 shots ready · 0 queued · 0 filming · versions waiting: none')
    expect(s.read).toBe(at)
})

test('a kept version reads its cut\'s plan; a plan entry with no lane or no known mark is dropped', () => {
    expect([planCutOf('v3-voice-v22', true), planCutOf('v7', true), planCutOf('v3-voice', false)]).toEqual(['v3-voice', 'main', 'v3-voice'])
    expect(parsePlan(JSON.stringify({ shots: { a: { mark: 'queued', by: 'x', at }, b: { mark: 'later', by: 'x', at }, c: { mark: 'ready', at } } })).shots).toEqual({ a: { mark: 'queued', by: 'x', at } })
})
