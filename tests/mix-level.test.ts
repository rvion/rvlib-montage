import { describe, expect, test } from 'bun:test'
import { bestMixPass, MIX_TRUE_PEAK, type MixLevel, mixArgs, nextMixLevel } from '../src/graph.ts'
import { parseTrailer } from '../src/grammar.ts'

const flat = { gain: 0, trim: 0 }
const pass = (gain: number, trim: number, lufs: number, truePeak: number) => ({ level: { gain, trim }, m: { lufs, truePeak } })
const one = (master: number | null, m: { lufs: number; truePeak: number }, level: MixLevel = flat) => nextMixLevel(master, [{ level, m }])

describe('the mix level, pass by pass', () => {
    test('no master: only an overshoot of the ceiling moves it, by the trim', () => {
        expect(one(null, { lufs: -30, truePeak: -1.5 })).toBeNull()
        expect(one(null, { lufs: -9, truePeak: MIX_TRUE_PEAK + 0.4 })).toEqual({ gain: 0, trim: -0.5 })
    })

    test('a master: the gain moves by the gap and holds inside the tolerance; the trim still answers the ceiling', () => {
        expect(one(-14, { lufs: -18.1, truePeak: -1.4 })).toEqual({ gain: 4.1, trim: 0 })
        expect(one(-14, { lufs: -14.2, truePeak: -1.1 }, { gain: 4.7, trim: 0 })).toBeNull()
        expect(one(-14, { lufs: -9.9, truePeak: -1.1 })).toEqual({ gain: -4.1, trim: 0 })
    })

    test('a gap measured on the tolerance holds: ebur128 says tenths, the float difference is not a gap', () => {
        // -14.1 - -14.4 is 0.30000000000000071 in floats: the loop went on four more passes
        expect(one(-14.1, { lufs: -14.4, truePeak: -1.3 })).toBeNull()
    })

    test('the trim lowers the loudness dB for dB: the gain makes up what it takes in the same pass', () => {
        // lowered 0.4 under its ceiling, -14.1 lands at -14.5: the gain rises by the 0.5 the master then misses
        expect(one(-14, { lufs: -14.1, truePeak: -0.7 }, { gain: 3, trim: 0 })).toEqual({ gain: 3.5, trim: -0.4 })
        // a trim that keeps it inside the tolerance leaves the gain
        expect(one(-14, { lufs: -13.9, truePeak: -0.8 }, { gain: 3, trim: 0 })).toEqual({ gain: 3, trim: -0.3 })
    })

    test('the gain moves by the gap over what a dB moved the loudness last time: the limiter takes part of it', () => {
        // 4.1 dB moved it 3.5: a dB is 0.854 here, so the 0.6 left is 0.7 of gain
        expect(nextMixLevel(-14, [pass(0, 0, -18.1, -1.4), pass(4.1, 0, -14.6, -1.2)])).toEqual({ gain: 4.8, trim: 0 })
        // a dB that moved nothing is held at a quarter: never a step past four times the gap
        expect(nextMixLevel(-14, [pass(0, 0, -15, -1.1), pass(1, 0, -15, -1.1)])).toEqual({ gain: 5, trim: 0 })
    })

    test('a mix that never holds keeps its pass under the ceiling nearest its master, else its lowest peak', () => {
        expect(bestMixPass(-14.1, [pass(0, 0, -14, -0.7), pass(0, -0.4, -14.4, -1.3), pass(0.3, -0.4, -14.2, -0.8), pass(0.7, -1.1, -14.6, -1.4)]).m).toEqual({ lufs: -14.4, truePeak: -1.3 })
        expect(bestMixPass(-14, [pass(0, 0, -13, 0.4), pass(0, -0.5, -13.5, -0.2)]).m).toEqual({ lufs: -13.5, truePeak: -0.2 })
    })

    test('the gain sits on the sum before the limiter, and a flat level writes the graph of a cut with no master', () => {
        const { trailer: t } = parseTrailer('trailer x\nmusic m.wav\nshot a 2s\n  film card\n', {})
        const graph = (level?: { gain: number; trim: number }): string => mixArgs({ t, music: ['m.wav'], sfx: [[]], voices: [[]] }, 'o.m4a', level).join(' ')
        expect(graph(flat)).toBe(graph())
        expect(graph()).not.toContain('dB')
        expect(graph({ gain: 4.1, trim: -0.4 })).toMatch(/atrim=duration=2,volume=4\.1dB,aresample=192000,alimiter=.*,aresample=48000,volume=-0\.4dB\[aout\]/)
    })
})
