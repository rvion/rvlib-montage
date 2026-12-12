// the score's heard level (score/heard.ts): what a phone plays of it, above 150 Hz, beside its full band, and the guard
// on its dips, with its samples: a stretch whose heard level falls far under its median while the full band holds is a
// dip (comfy-ts v14's calm sections, a held sub under pads); a section quiet in every band, a short dip, an even score,
// a silence after the score's stop and a section with no notes are not
import { describe, expect, test } from 'bun:test'
import { DIP_DB, DIP_S, type Heard, heardCurve, heardDips } from '../src/score/heard.ts'

const spans = [
    { name: 'busy', at: 0, seconds: 20, notes: 100 },
    { name: 'sparse', at: 20, seconds: 10, notes: 30 },
    { name: 'end', at: 30, seconds: 10, notes: 20 },
]
/** a curve every 0.5 s over 40 s: heard -23 dB and full band -15 dB, the heard level `low` dB lower over [a, b) and the
 *  full band `fullLow` dB lower there (by default it holds, a sub-bass carrying the stretch) */
const curve = (low = 0, a = 0, b = 0, fullLow = 0): Heard[] =>
    Array.from({ length: 75 }, (_, i) => {
        const at = 1.5 + i * 0.5
        const inside = at >= a && at < b
        const wobble = i % 2 ? 0.4 : -0.4
        return { at, db: inside ? -23 - low : -23 + wobble, full: inside ? -15 - fullLow : -15 + wobble }
    })

describe("the score's heard level", () => {
    test('a sub-bass is heard far under a tone of the same amplitude: the level reads what a phone plays', () => {
        const rate = 8000
        const sine = (hz: number): Float32Array => Float32Array.from({ length: rate * 4 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / rate))
        const level = (hz: number): number => heardCurve(sine(hz), sine(hz), rate)[1]!.db
        expect(level(1000) - level(50)).toBeGreaterThan(15)
    })

    test(`a dip: ${DIP_DB} dB or more under the median for ${DIP_S} s or more while the full band holds, its span and sections named`, () => {
        const { median, dips } = heardDips(curve(6, 20, 27, -2), spans, null)
        expect(median).toBeCloseTo(-23.4, 1)
        expect(dips).toHaveLength(1)
        expect(dips[0]).toMatchObject({ under: 5.6, full: 1.6, sections: ['sparse'] })
        expect(dips[0]!.from).toBeCloseTo(18.5, 1)
        expect(dips[0]!.to).toBeCloseTo(28, 1)
    })

    test('no dip: a section quiet in every band, an even score, a short dip, a shallow one, a silence after the stop, a section with no notes', () => {
        expect(heardDips(curve(6, 20, 27, 6), spans, null).dips).toEqual([])
        expect(heardDips(curve(6, 20, 27, 4), spans, null).dips).toEqual([])
        expect(heardDips(curve(), spans, null).dips).toEqual([])
        expect(heardDips(curve(8, 22, 24), spans, null).dips).toEqual([])
        expect(heardDips(curve(2.5, 20, 30), spans, null).dips).toEqual([])
        expect(heardDips(curve(40, 33, 41), spans, 33).dips).toEqual([])
        expect(heardDips(curve(40, 20, 30), spans.map((s) => (s.name === 'sparse' ? { ...s, notes: 0 } : s)), null).dips).toEqual([])
    })
})
