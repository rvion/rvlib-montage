import { describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { musicCues, parseTrailer, SCORE, SCORE_LEAD } from '../src/grammar.ts'
import { compileScore } from '../src/score/score.ts'
import { levelLine, levels } from '../src/score/sound.ts'
import { compress, softClip } from '../src/score/dsp.ts'
import { renderScore } from '../src/score/synth.ts'
import { SCORED_CUT as CUT } from './_score-fixture.ts'
import { memoryDisk } from 'rvlib-shipkit/testing'

memoryDisk()

// the score module is a file the compile loads with require: the one file this suite writes
const dir = mkdtempSync(join(tmpdir(), 'sk-score-'))
const parsed = parseTrailer(CUT)
const compiled = compileScore(parsed.trailer.score!, parsed.trailer.sections, dir)
// a low rate keeps the render cheap; the levels compare alike at any rate
const RATE = 12000

describe('the score', () => {
    test('sections at their tempo, a mark, a stop, the notes timed by their own section', () => {
        expect(parsed.errors).toEqual([])
        expect(compiled.errors).toEqual([])
        const t = parsed.trailer
        expect(t.sections.map((s) => [s.name, s.at, s.seconds])).toEqual([['intro', 0, 4], ['drop', 4, 3.2], ['end', 7.2, 1.6]])
        // the first shot is fitted so the drop lands on its section
        expect(t.shots.map((s) => s.length)).toEqual([4, 3.2, 2])
        const sc = compiled.score!
        expect(sc.stop).toBeCloseTo(SCORE_LEAD + 7.2 + 0.4, 6)
        // the drop's hats: every 2 rows at 150 bpm, 0.2 s apart
        const hats = sc.notes.filter((n) => n.instrument === 'hat').map((n) => +(n.time - SCORE_LEAD).toFixed(4))
        expect(hats.slice(0, 3)).toEqual([4.2, 4.6, 5])
        expect(sc.sections.map((s) => s.notes > 0)).toEqual([true, true, true])
        expect(musicCues(t).map((c) => [c.cue.song, c.at])).toEqual([[SCORE, 0]])
    })

    test('every error at its line: a play of the wrong length, an unknown instrument, the code failing', () => {
        const bad = CUT.replace('play keys "A4/8 E5/8 | C5/16"', 'play keys "A4/8 E5/8 | C5/14"').replace('track beat kick', 'track beat kik').replace("const CHART = 'Am | F'", "const CHART = 'Am | F'\n  const oops = (")
        const p = parseTrailer(bad)
        expect(p.errors).toEqual([])
        // the line the TypeScript stops reading at: the open bracket's next line
        expect(compileScore(p.trailer.score!, p.trailer.sections, dir).errors).toEqual([{ line: 13, message: 'the score\'s TypeScript fails: Unexpected export' }])
        const q = parseTrailer(bad.replace('  const oops = (\n', ''))
        expect(compileScore(q.trailer.score!, q.trailer.sections, dir).errors.map((e) => [e.line, e.message.split(':')[0]])).toEqual([
            [6, 'track beat'],
            [27, 'play keys'],
        ])
    })

    test('a section that plays after the stop is an error at its play; an empty one after it is legal', () => {
        // why we think it is actually a bug, and not just meaning spec should change: such notes are never rendered, and
        // the build blamed a volume 0 for the silence it then measured
        const early = CUT.replace('  mark hit at 1bar', '  mark hit at 1bar\n  stop at 1bar').replace('  stop at 1beat\n', '')
        const p = parseTrailer(early)
        expect(p.errors).toEqual([])
        const errs = compileScore(p.trailer.score!, p.trailer.sections, dir).errors
        expect(errs.map((e) => e.line)).toEqual([24, 28, 34, 35])
        expect(errs[0]!.message).toBe('play *: section drop starts after the score stops (line 18), so it is never heard')
        const empty = parseTrailer(early.replace(/section drop[\s\S]*?shot drop/, 'section drop 2bars tempo 150\nshot drop').replace(/section end[\s\S]*?shot out/, 'section end 1bar\nshot out'))
        expect(compileScore(empty.trailer.score!, empty.trailer.sections, dir).errors).toEqual([])
    })

    test('the render: every section heard, nothing at the ceiling, silence after the stop', () => {
        const sc = compiled.score!
        const r = renderScore(sc, sc.seconds, RATE)
        for (const x of levels(r, sc.sections)) {
            expect(x.rms).toBeGreaterThan(-35)
            expect(x.peak).toBeLessThan(-0.5)
            expect(x.hot).toBe(0)
        }
        // the stop's 10 ms fade, the master's 6 ms lookahead, then nothing
        const after = levels(r, [{ name: 'after', at: sc.stop! + 0.025, seconds: 1, notes: 0 }])[0]!
        expect(after.peak).toBeLessThan(-90)
    })

    test('a section whose notes make no sound is named silent; a quiet one and an empty one are not', () => {
        const one = (inst: string, play: string): string => `trailer s\nscore tempo 120\ntrack a pad\ncode\n  export const instruments = { pad: ${inst} }\nsection a 1bar\n  play a ${play}\nshot a 2s\n  film card\n`
        const verdict = (text: string): (string | null)[] => {
            const p = parseTrailer(text)
            const sc = compileScore(p.trailer.score!, p.trailer.sections, dir).score!
            return levels(renderScore(sc, 2, RATE), sc.sections).map((x) => levelLine(x).bad)
        }
        expect(verdict(one('{ ...INST.pad, vol: 0.0001 }', '"A4/16"'))).toEqual(['silent'])
        expect(verdict(one('{ ...INST.pad, vol: 0.02 }', '"A4/16"'))).toEqual([null])
        expect(verdict(one('INST.pad', 'rest(16)'))).toEqual([null])
    })
})

// numbers the game's own synth gave in headless Chromium (.shipkit/repros/20261103-score-browser-parity, `fixture`):
// a score sounds as the browser synth it comes from, so they are the spec
// why we think it is actually a bug, and not just meaning spec should change: trailer-score.md promises the browser synth's graph and settings computed sample by sample, and a cut moved off the game's render must sound the same
describe('the browser synth, number for number', () => {
    const at48 = (inst: object, times: number[], midi: number): Float32Array => {
        const notes = times.map((time) => ({ track: 't', row: 0, rows: 1, midi, instrument: 'i', vol: 1, from: null, time, dur: 1 }))
        return renderScore({ instruments: { i: inst } as never, notes, seconds: 2, stop: null, sections: [] }, 2, 48000).left.subarray(48000, 48024)
    }
    const env = { a: 0.01, d: 0.05, s: 1, r: 0.05 }

    test('a note starting inside a 128 frame block carries the phase the browser gives it, so two of one pitch sum alike', () => {
        const browser = [-0.12819, -0.13065, -0.13309, -0.13551, -0.13792, -0.14031, -0.14268, -0.14504, -0.14738, -0.1497, -0.15201, -0.1543, -0.15657, -0.15882, -0.16106, -0.16327, -0.16547, -0.16765, -0.1698, -0.17194, -0.17406, -0.17616, -0.17824, -0.18029]
        const ours = at48({ osc: 'sine', vol: 0.3, env }, [0.5, 0.5 + 128 / 48000], 40)
        browser.forEach((x, i) => expect(Math.abs(ours[i]! - x)).toBeLessThan(3e-3))
    })

    // why we think it is actually a bug, and not just meaning spec should change: the game rounds a note's time to its sample frame, so a time a hair past one (14.450000000000001) starts on that frame there; starting it a frame later here made every such snare or hat another waveform
    test('a note a hair past a sample frame starts on that frame, as the game rounds it', () => {
        const v = new DataView(new ArrayBuffer(8))
        v.setFloat64(0, 0.5)
        v.setBigUint64(0, v.getBigUint64(0) + 1n)
        const hat = { osc: 'noise', vol: 0.5, env: { a: 0.002, d: 0.01, s: 0.5, r: 0.005 } }
        expect(Array.from(at48(hat, [v.getFloat64(0)], 60))).toEqual(Array.from(at48(hat, [0.5], 60)))
    })

    // why we think it is actually a bug, and not just meaning spec should change: a buffer source's playbackRate is k-rate, held for each 128 frame block at the block's start; reading it per sample made main4's risers and whooshes another noise (err +3 dB) and four of its sections another waveform
    test('a swept noise note holds its rate for each 128 frame block, the default 1 in the block it starts inside', () => {
        const browser = [-0.01022, 0.01082, 0.0719, 0.06699, -0.06762, 0.16236, -0.03815, -0.07448, -0.01496, -0.10447, -0.12517, -0.01141, -0.15499, -0.00386, -0.14607, -0.06603, -0.11062, 0.03644, 0.11297, 0.14364, 0.062, 0.0063, 0.00542, 0.08627]
        const ours = at48({ osc: 'noise', vol: 0.3, env, sweep: { semis: 24, time: 1 } }, [0.5], 60)
        browser.forEach((x, i) => expect(Math.abs(ours[i]! - x)).toBeLessThan(3e-3))
    })

    test("osc 'square' is the browser's own square wave, never a sine", () => {
        const browser = [-0.09526, -0.09579, -0.09667, -0.09538, -0.09589, -0.09677, -0.09489, -0.09659, -0.09627, -0.09478, -0.09743, -0.09497, -0.09603, -0.09666, -0.09518, -0.09606, -0.09691, -0.09436, -0.09729, -0.09588, -0.09446, -0.09847, -0.09373, -0.09668]
        const ours = at48({ osc: 'square', vol: 0.2, env }, [0.5], 69)
        const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, x) => s + x, 0) / a.length
        expect(Math.abs(mean(ours) / mean(browser) - 1)).toBeLessThan(0.01)
        browser.forEach((x, i) => expect(Math.abs(ours[i]! - x)).toBeLessThan(5e-3))
    })

    test("the master's compressor and limiter attack and release as the browser's: a loud tone, then a quiet one", () => {
        const browser = [-200, -200, -200, -200, -200, -8.087, -4.086, -4.061, -4.04, -4.006, -3.997, -3.997, -3.997, -3.997, -3.997, -3.997, -3.997, -3.997, -3.997, -3.997, -5.962, -14.164, -12.255, -11.686, -11.558, -11.495, -11.481, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48, -11.48]
        const rate = 48000
        const l = new Float32Array(0.8 * rate)
        for (let i = 0; i < l.length; i++) l[i] = (i < 0.1 * rate ? 0 : i < 0.4 * rate ? 1.5 : 0.3) * Math.sin((2 * Math.PI * 1000 * i) / rate)
        const r = l.slice()
        compress(l, r, rate, { threshold: -10, knee: 30, ratio: 4, attack: 0.003, release: 0.25 })
        compress(l, r, rate, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.05 })
        browser.forEach((want, k) => {
            let s = 0
            for (let i = k * 960; i < (k + 1) * 960; i++) s += softClip(Math.max(-1, Math.min(1, l[i]!))) ** 2
            expect(Math.abs(10 * Math.log10(s / 960 + 1e-20) - want)).toBeLessThan(0.02)
        })
    })
})
