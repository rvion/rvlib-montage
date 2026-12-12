import type { InstrumentDef } from './pattern.ts'

/** one cycle of a wave from its harmonic levels (the fundamental first), for an instrument's `wave` */
export function additive(levels: number[], samples = 64): number[] {
    return Array.from({ length: samples }, (_, i) =>
        levels.reduce((sum, level, k) => sum + level * Math.sin((2 * Math.PI * (k + 1) * i) / samples), 0),
    )
}

// the default instrument palette; a score spreads one and overrides what it needs: `lead: { ...INST.lead, duty: 0.25 }`.
// With no `export const instruments` in its code, a score plays these
export const INST = {
    lead: {
        osc: 'pulse',
        duty: 0.5,
        vol: 0.4,
        env: { a: 0.015, d: 0.15, s: 0.65, r: 0.1 },
        vibrato: { delay: 0.18, depth: 0.12, rate: 5.5 },
        reverb: 0.2,
    },
    lead25: {
        osc: 'pulse',
        duty: 0.25,
        vol: 0.38,
        env: { a: 0.015, d: 0.12, s: 0.6, r: 0.1 },
        vibrato: { delay: 0.2, depth: 0.12, rate: 5.5 },
        reverb: 0.2,
    },
    flute: {
        osc: 'triangle',
        vol: 0.55,
        env: { a: 0.03, d: 0.2, s: 0.75, r: 0.15 },
        vibrato: { delay: 0.25, depth: 0.15, rate: 5 },
        reverb: 0.35,
    },
    ocarina: {
        osc: 'triangle',
        vol: 0.5,
        env: { a: 0.045, d: 0.2, s: 0.8, r: 0.2 },
        vibrato: { delay: 0.3, depth: 0.12, rate: 4.8 },
        reverb: 0.35,
    },
    // odd harmonics, as a clarinet's
    reed: {
        osc: 'wave',
        wave: additive([1, 0.05, 0.45, 0.04, 0.2, 0.02, 0.08]),
        tone: 2600,
        vol: 0.4,
        env: { a: 0.03, d: 0.2, s: 0.75, r: 0.14 },
        vibrato: { delay: 0.3, depth: 0.1, rate: 5 },
        reverb: 0.3,
    },
    // a soft electric piano: a round body, a touch of the fourth harmonic for the tine
    keys: {
        osc: 'wave',
        wave: additive([1, 0.4, 0.1, 0.14, 0.03]),
        vol: 0.34,
        env: { a: 0.004, d: 0.55, s: 0.1, r: 0.3 },
        reverb: 0.3,
    },
    glock: {
        osc: 'wave',
        wave: additive([1, 0, 0, 0.25]),
        vol: 0.3,
        env: { a: 0.002, d: 0.9, s: 0, r: 0.6 },
        reverb: 0.45,
    },
    cello: {
        osc: 'saw',
        tone: 1500,
        vol: 0.26,
        env: { a: 0.09, d: 0.3, s: 0.85, r: 0.3 },
        detune: 7,
        unison: 2,
        vibrato: { delay: 0.35, depth: 0.1, rate: 5 },
        reverb: 0.35,
    },
    bell: { osc: 'sine', vol: 0.4, env: { a: 0.002, d: 0.6, s: 0.1, r: 0.5 }, reverb: 0.4 },
    pluck: { osc: 'pulse', duty: 0.125, vol: 0.3, env: { a: 0.002, d: 0.12, s: 0.15, r: 0.05 }, reverb: 0.2 },
    arp: { osc: 'pulse', duty: 0.25, vol: 0.22, env: { a: 0.002, d: 0.08, s: 0.3, r: 0.03 }, pan: 0.25, reverb: 0.15 },
    harmony: {
        osc: 'pulse',
        duty: 0.25,
        vol: 0.28,
        env: { a: 0.01, d: 0.15, s: 0.55, r: 0.1 },
        pan: -0.3,
        reverb: 0.25,
    },
    pad: {
        osc: 'saw',
        vol: 0.16,
        env: { a: 0.35, d: 0.4, s: 0.7, r: 0.6 },
        detune: 8,
        unison: 2,
        filter: { type: 'lowpass', freq: 1400, q: 0.7 },
        reverb: 0.5,
    },
    strings: {
        osc: 'saw',
        vol: 0.2,
        env: { a: 0.12, d: 0.3, s: 0.8, r: 0.3 },
        detune: 6,
        unison: 2,
        filter: { type: 'lowpass', freq: 2600, q: 0.8 },
        vibrato: { delay: 0.3, depth: 0.08, rate: 5 },
        reverb: 0.4,
    },
    brass: {
        osc: 'saw',
        vol: 0.3,
        env: { a: 0.03, d: 0.2, s: 0.7, r: 0.12 },
        filter: { type: 'lowpass', freq: 2200, q: 1.2 },
        vibrato: { delay: 0.25, depth: 0.1, rate: 5.5 },
        reverb: 0.25,
    },
    bass: { osc: 'triangle', vol: 0.65, env: { a: 0.002, d: 0.06, s: 0.9, r: 0.05 } },
    bassPulse: {
        osc: 'pulse',
        duty: 0.5,
        vol: 0.3,
        env: { a: 0.002, d: 0.1, s: 0.7, r: 0.04 },
        filter: { type: 'lowpass', freq: 900 },
    },
    bassSaw: {
        osc: 'saw',
        vol: 0.32,
        env: { a: 0.002, d: 0.12, s: 0.6, r: 0.05 },
        filter: { type: 'lowpass', freq: 700, q: 2 },
    },
    kick: {
        osc: 'sine',
        vol: 0.75,
        env: { a: 0, d: 0.16, s: 0, r: 0.03 },
        sweep: { semis: -24, time: 0.07 },
        pitch: 52,
    },
    snare: {
        osc: 'noise',
        noise: 'white',
        vol: 0.35,
        env: { a: 0, d: 0.12, s: 0, r: 0.04 },
        filter: { type: 'bandpass', freq: 1800, q: 0.8 },
        reverb: 0.15,
    },
    hat: {
        osc: 'noise',
        noise: 'white',
        vol: 0.1,
        env: { a: 0, d: 0.03, s: 0, r: 0.012 },
        filter: { type: 'highpass', freq: 6500 },
    },
    openhat: {
        osc: 'noise',
        noise: 'white',
        vol: 0.09,
        env: { a: 0, d: 0.18, s: 0, r: 0.06 },
        filter: { type: 'highpass', freq: 5500 },
    },
    crash: {
        osc: 'noise',
        noise: 'white',
        vol: 0.18,
        env: { a: 0, d: 0.9, s: 0, r: 0.3 },
        filter: { type: 'highpass', freq: 4000 },
        reverb: 0.3,
    },
    tom: { osc: 'sine', vol: 0.55, env: { a: 0, d: 0.18, s: 0, r: 0.05 }, sweep: { semis: -7, time: 0.15 } },
    shaker: {
        osc: 'noise',
        noise: 'white',
        vol: 0.08,
        env: { a: 0.005, d: 0.04, s: 0, r: 0.01 },
        filter: { type: 'highpass', freq: 8000 },
    },
    // a pure sine under the bass register, felt more than heard; play it in octave 1 or 2
    sub: { osc: 'sine', vol: 0.7, env: { a: 0.01, d: 0.2, s: 0.85, r: 0.12 } },
    clap: {
        osc: 'noise',
        noise: 'white',
        vol: 0.3,
        env: { a: 0.002, d: 0.14, s: 0, r: 0.06 },
        filter: { type: 'bandpass', freq: 1200, q: 1.4 },
        reverb: 0.3,
    },
} satisfies Record<string, InstrumentDef>

/** the drum kit letters most songs use */
export const KIT = { k: 'kick', s: 'snare', h: 'hat', o: 'openhat', c: 'crash', x: 'shaker' }
