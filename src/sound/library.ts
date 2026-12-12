// the built-in sound effects: the common ones (a pop, a whoosh, a ding…) drawn by the engine from a few lines of
// maths, so `sfx pop at 0.25s` plays with no file, no network and no GPU, the same sound on every machine. Each is a
// pure function of the rate and its recipe; a recipe's file is kept by its words and this module's code, so a change
// here makes every one again. The one constraint a reader breaks first: noise is seeded, never Math.random, or the
// same recipe would sound different on each build
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { wavOf } from '../score/sound.ts'
import { atomicWrite } from '../util/atomic-write.ts'

const RATE = 48000
/** an effect's sample peak, as a made one (gen.ts) */
const PEAK_DB = -3

/** a built-in sound, its recipe's words: `pitch` moves it by semitones, `seed` draws its noise another way */
export interface SynthRecipe {
    synth: string
    pitch?: number
    seed?: number
}

type Draw = (o: { k: number; rnd: () => number }) => Float32Array

/** a seeded generator: the same seed, the same noise */
const seeded = (seed: number): (() => number) => {
    let s = (seed * 2654435761) >>> 0 || 1
    return () => {
        s ^= s << 13
        s ^= s >>> 17
        s ^= s << 5
        return ((s >>> 0) / 4294967296) * 2 - 1
    }
}

const buf = (seconds: number): Float32Array => new Float32Array(Math.round(seconds * RATE))
/** a sine whose frequency follows `f(t)`, laid into `out` from `at`, its level `amp(t)` */
function sweep(out: Float32Array, at: number, seconds: number, f: (t: number) => number, amp: (t: number) => number): void {
    let ph = 0
    const a = Math.round(at * RATE)
    for (let i = 0; i < seconds * RATE && a + i < out.length; i++) {
        const t = i / RATE
        ph += (2 * Math.PI * f(t)) / RATE
        out[a + i]! += Math.sin(ph) * amp(t)
    }
}
/** a bell: a few inharmonic partials, each fading at its own pace */
function bell(out: Float32Array, at: number, f: number, decay: number, level = 1): void {
    for (const [r, g, d] of [[1, 1, 1], [2.76, 0.45, 0.6], [5.4, 0.25, 0.35], [8.93, 0.12, 0.2]] as const) sweep(out, at, decay * 4 * d, () => f * r, (t) => level * g * Math.exp(-t / (decay * d)) * Math.min(1, t * 2000))
}
/** noise through a band pass whose centre follows `f(t)`, its level `amp(t)` (a state variable filter) */
function band(out: Float32Array, at: number, seconds: number, rnd: () => number, f: (t: number) => number, q: number, amp: (t: number) => number): void {
    let lo = 0
    let bp = 0
    const a = Math.round(at * RATE)
    for (let i = 0; i < seconds * RATE && a + i < out.length; i++) {
        const t = i / RATE
        const c = 2 * Math.sin((Math.PI * Math.min(f(t), RATE / 6)) / RATE)
        const hi = rnd() - lo - bp / q
        bp += c * hi
        lo += c * bp
        out[a + i]! += bp * amp(t)
    }
}

/** the library: each draws its sound at pitch factor `k` */
export const LIBRARY: Readonly<Record<string, { means: string; draw: Draw }>> = {
    pop: { means: 'a short round pop, a bubble or a thing that appears', draw: ({ k }) => {
        const o = buf(0.12)
        sweep(o, 0, 0.12, (t) => k * (300 + 700 * Math.exp(-t * 60)), (t) => Math.exp(-t * 45))
        return o
    } },
    click: { means: 'a dry click, a button pressed', draw: ({ k, rnd }) => {
        const o = buf(0.04)
        band(o, 0, 0.04, rnd, () => 3500 * k, 2, (t) => 3 * Math.exp(-t * 400))
        sweep(o, 0, 0.02, () => 2200 * k, (t) => 0.5 * Math.exp(-t * 300))
        return o
    } },
    tick: { means: "a clock's tick", draw: ({ k, rnd }) => {
        const o = buf(0.05)
        sweep(o, 0, 0.05, () => 1900 * k, (t) => Math.exp(-t * 180))
        band(o, 0, 0.01, rnd, () => 5000 * k, 3, (t) => 2 * Math.exp(-t * 900))
        return o
    } },
    ding: { means: 'a bright bell, one note', draw: ({ k }) => {
        const o = buf(1.6)
        bell(o, 0, 1320 * k, 0.4)
        return o
    } },
    boing: { means: 'a spring: a wobbling note that settles', draw: ({ k }) => {
        const o = buf(0.7)
        sweep(o, 0, 0.7, (t) => k * (220 + 90 * Math.sin(2 * Math.PI * 13 * t) * Math.exp(-t * 4) + 120 * t), (t) => Math.min(1, t * 400) * Math.exp(-t * 4.5))
        return o
    } },
    whoosh: { means: 'air rushing past, a thing flying by', draw: ({ k, rnd }) => {
        const o = buf(0.6)
        band(o, 0, 0.6, rnd, (t) => k * (500 + 2200 * Math.sin(Math.PI * Math.min(1, t / 0.6))), 1.4, (t) => 3 * Math.sin(Math.PI * Math.min(1, t / 0.6)) ** 2)
        return o
    } },
    swoosh: { means: 'a quick, high whoosh, a swipe', draw: ({ k, rnd }) => {
        const o = buf(0.3)
        band(o, 0, 0.3, rnd, (t) => k * (1500 + 4000 * (t / 0.3)), 1.8, (t) => 3 * Math.sin(Math.PI * Math.min(1, t / 0.3)) ** 1.5)
        return o
    } },
    sparkle: { means: 'a shower of tiny high chimes, magic or a find', draw: ({ k, rnd }) => {
        const o = buf(1.1)
        for (let n = 0; n < 16; n++) {
            const at = (n / 16) * 0.7 + Math.abs(rnd()) * 0.05
            sweep(o, at, 0.35, () => k * (2600 + Math.abs(rnd()) * 3600), (t) => 0.35 * (1 - n / 20) * Math.exp(-t * 14) * Math.min(1, t * 3000))
        }
        return o
    } },
    stamp: { means: 'a rubber stamp slammed on paper: a thump and a slap', draw: ({ k, rnd }) => {
        const o = buf(0.25)
        sweep(o, 0, 0.25, (t) => k * (55 + 70 * Math.exp(-t * 40)), (t) => Math.exp(-t * 22))
        band(o, 0, 0.05, rnd, () => 1200 * k, 0.8, (t) => 2.5 * Math.exp(-t * 90))
        return o
    } },
    kaching: { means: 'a till: a mechanical clack, then a bright ching', draw: ({ k, rnd }) => {
        const o = buf(1.3)
        band(o, 0, 0.05, rnd, () => 2500 * k, 1.5, (t) => 2.5 * Math.exp(-t * 120))
        bell(o, 0.07, 2480 * k, 0.3, 0.8)
        bell(o, 0.07, 3720 * k, 0.25, 0.5)
        return o
    } },
    applause: { means: 'a crowd clapping, about two seconds', draw: ({ k, rnd }) => {
        const o = buf(2.4)
        for (let n = 0; n < 260; n++) {
            const at = Math.abs(rnd()) * 2.1
            const swell = Math.min(1, at / 0.3) * Math.min(1, (2.2 - at) / 0.8)
            band(o, at, 0.03, rnd, () => k * (900 + Math.abs(rnd()) * 1600), 1.2, (t) => 0.9 * swell * Math.exp(-t * 160))
        }
        return o
    } },
    alarm: { means: 'an alarm clock ringing, about a second', draw: ({ k }) => {
        const o = buf(1.2)
        const gate = (t: number): number => (Math.floor(t * 32) % 2 === 0 ? 1 : 0.15) * Math.min(1, (1.2 - t) * 20)
        sweep(o, 0, 1.2, () => 2300 * k, (t) => 0.6 * gate(t))
        sweep(o, 0, 1.2, () => 3450 * k, (t) => 0.3 * gate(t))
        return o
    } },
}

/** the samples of a built-in sound, at its peak; a loud error for a name the library lacks */
export function synthSamples(r: SynthRecipe): Float32Array {
    const s = LIBRARY[r.synth] ?? (() => {
        throw new Error(`no built-in sound ${r.synth}: the library holds ${Object.keys(LIBRARY).join(', ')}`)
    })()
    const x = s.draw({ k: 2 ** ((r.pitch ?? 0) / 12), rnd: seeded(r.seed ?? 1) })
    let peak = 0
    for (const v of x) peak = Math.max(peak, Math.abs(v))
    const g = peak > 0 ? 10 ** (PEAK_DB / 20) / peak : 0
    for (let i = 0; i < x.length; i++) x[i]! *= g
    return x
}

/** where a built-in sound's wav is kept, made or not */
export function synthPath(r: SynthRecipe, dir: string): string {
    const key = new Bun.CryptoHasher('sha1').update(JSON.stringify([r.synth, r.pitch ?? 0, r.seed ?? 1])).update(readFileSync(import.meta.path)).digest('hex').slice(0, 16)
    return join(dir, `synth-${r.synth}-${key}.wav`)
}

/** the wav file of a built-in sound, made once in `dir` and kept by its recipe and this module's code */
export function synthFile(r: SynthRecipe, dir: string): string {
    const file = synthPath(r, dir)
    if (existsSync(file)) return file
    const x = synthSamples(r)
    mkdirSync(dir, { recursive: true })
    atomicWrite(file, wavOf({ rate: RATE, left: x, right: x }))
    return file
}
