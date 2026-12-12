// the score rendered offline, in Bun: every note an oscillator (or noise) through its envelope, filter and pan into the
// music bus, a send into the room (a convolution reverb), then the master chain (gain, compressor, limiter, soft
// ceiling). The same graph and settings as the browser synth the language comes from, computed sample by sample, so a
// score sounds alike in either. No browser, no audio device
import { applyEnvelope, biquad, compress, convolveInto, envPoints, softClip } from './dsp.ts'
import { type InstrumentDef, midiToHz } from './pattern.ts'
import type { Stem } from './gm-render.ts'
import type { CompiledScore, ScheduledNote } from './score.ts'

export const RATE = 48000
/** the master's gain into the compressor */
export const MASTER_GAIN = 0.45
/** what a render keeps past its end: the last notes' release and the room */
export const TAIL_S = 1.5
/** the fade that closes a render at its end */
const CLOSE_FADE_S = 1.2
/** a dead stop: the score and its room cut over this long */
const STOP_FADE_S = 0.01

export interface Rendered {
    rate: number
    left: Float32Array
    right: Float32Array
}

const TABLE = 2048
const HARMONICS = 64
/** one softened wave serves every note within a minor third */
const BAND_SEMIS = 3
const bandOf = (hz: number): number => Math.round((12 * Math.log2(Math.max(20, hz) / 440)) / BAND_SEMIS)
const bandHz = (band: number): number => 440 * 2 ** ((band * BAND_SEMIS) / 12)
/** the frequency above which a pulse, a saw or a wave loses its harmonics, unless the instrument sets its own */
const TONE_HZ = 3000
/** the pitch metal noise loops at, and the one drums and noise notes are relative to */
const NOISE_REF_HZ = midiToHz(60)

type Coefficients = { real: Float64Array; imag: Float64Array }

function pulseCoefficients(duty: number): Coefficients {
    const d = Math.max(0.05, Math.min(0.95, duty))
    const real = new Float64Array(HARMONICS + 1)
    const imag = new Float64Array(HARMONICS + 1)
    for (let k = 1; k <= HARMONICS; k++) {
        const c = (2 / (k * Math.PI)) * Math.sin(Math.PI * k * d)
        real[k] = c * Math.cos(Math.PI * k * d)
        imag[k] = c * Math.sin(Math.PI * k * d)
    }
    return { real, imag }
}

function waveCoefficients(samples: readonly number[]): Coefficients {
    const n = samples.length
    const h = Math.max(1, Math.min(32, Math.floor(n / 2)))
    const real = new Float64Array(h + 1)
    const imag = new Float64Array(h + 1)
    for (let k = 1; k <= h; k++) {
        let re = 0
        let im = 0
        for (let i = 0; i < n; i++) {
            const ph = (2 * Math.PI * k * i) / n
            re += (samples[i] ?? 0) * Math.cos(ph)
            im += (samples[i] ?? 0) * Math.sin(ph)
        }
        real[k] = (2 * re) / n
        imag[k] = (2 * im) / n
    }
    return { real, imag }
}

function sawCoefficients(): Coefficients {
    const real = new Float64Array(HARMONICS + 1)
    const imag = new Float64Array(HARMONICS + 1)
    for (let k = 1; k <= HARMONICS; k++) imag[k] = (2 / (k * Math.PI)) * (k % 2 === 1 ? 1 : -1)
    return { real, imag }
}

/** the browser's own square wave, which a score names by its web audio type; never softened */
function squareCoefficients(): Coefficients {
    const real = new Float64Array(HARMONICS + 1)
    const imag = new Float64Array(HARMONICS + 1)
    for (let k = 1; k <= HARMONICS; k += 2) imag[k] = 4 / (Math.PI * k)
    return { real, imag }
}

function triangleCoefficients(): Coefficients {
    const real = new Float64Array(HARMONICS + 1)
    const imag = new Float64Array(HARMONICS + 1)
    for (let k = 1; k <= HARMONICS; k += 2) imag[k] = (8 / (Math.PI * Math.PI * k * k)) * (k % 4 === 1 ? 1 : -1)
    return { real, imag }
}

/** one cycle, its harmonics past `top` Hz dropped (no alias), softened past `tone`, its peak brought to 1 as a browser
 *  periodic wave is */
function tableOf(c: Coefficients, hz: number, tone: number | null, rate: number): Float32Array {
    const top = hz * 2 ** (2 / 12)
    const out = new Float32Array(TABLE + 1)
    for (let k = 1; k < c.real.length; k++) {
        if (k * top >= rate / 2) break
        const g = tone === null ? 1 : 1 / (1 + ((k * hz) / tone) ** 2)
        const a = c.real[k]! * g
        const b = c.imag[k]! * g
        if (a === 0 && b === 0) continue
        for (let i = 0; i < TABLE; i++) {
            const ph = (2 * Math.PI * k * i) / TABLE
            out[i] = out[i]! + a * Math.cos(ph) + b * Math.sin(ph)
        }
    }
    let peak = 0
    for (let i = 0; i < TABLE; i++) peak = Math.max(peak, Math.abs(out[i]!))
    if (peak > 0) for (let i = 0; i < TABLE; i++) out[i] = out[i]! / peak
    out[TABLE] = out[0]!
    return out
}

/** white: one second of hiss; metal: a short 7 bit lfsr cycle that rings with a pitch, as the old sound chips' noise */
function noiseBuffer(rate: number, metal: boolean): Float32Array {
    if (!metal) {
        const d = new Float32Array(rate)
        let s = 0x1234
        for (let i = 0; i < d.length; i++) {
            s = (s * 1103515245 + 12345) & 0x7fffffff
            d[i] = s / 0x3fffffff - 1
        }
        return d
    }
    const period = 127
    const perStep = rate / (NOISE_REF_HZ * period)
    const len = Math.max(1, Math.round(period * perStep))
    const d = new Float32Array(len)
    let reg = 0x7f
    const bits: number[] = []
    for (let i = 0; i < period; i++) {
        const bit = (reg ^ (reg >> 1)) & 1
        reg = (reg >> 1) | (bit << 6)
        bits.push(reg & 1 ? 1 : -1)
    }
    for (let i = 0; i < len; i++) d[i] = bits[Math.floor(i / perStep) % period] ?? 0
    return d
}

/** the room: a stereo burst of noise decaying over `seconds` */
function impulse(seconds: number, rate: number): [Float32Array, Float32Array] {
    const key = Math.round(seconds * 10) / 10
    const len = Math.max(1, Math.floor(rate * Math.max(0.1, key)))
    const out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)]
    out.forEach((d, ch) => {
        let s = 777 + ch * 31
        for (let i = 0; i < len; i++) {
            s = (s * 1103515245 + 12345) & 0x7fffffff
            const decay = (1 - i / len) ** 2.5
            const early = i < rate * 0.012 ? 0.4 : 1
            d[i] = (s / 0x3fffffff - 1) * decay * early
        }
    })
    return out
}

/** a browser convolver's own normalization of its impulse, so the room's level matches it */
function impulseScale(ir: readonly Float32Array[], rate: number): number {
    let power = 0
    for (const d of ir) for (let i = 0; i < d.length; i++) power += d[i]! * d[i]!
    power = Math.sqrt(power / (ir.length * (ir[0]?.length ?? 1)))
    if (!Number.isFinite(power) || power < 0.000125) power = 0.000125
    return (1 / power) * 0.00125 * (44100 / rate)
}

/** the waves a render reads, made once each */
class Waves {
    private tables = new Map<string, Float32Array>()
    private waveIds = new Map<readonly number[], number>()
    readonly white: Float32Array
    readonly metal: Float32Array
    constructor(readonly rate: number) {
        this.white = noiseBuffer(rate, false)
        this.metal = noiseBuffer(rate, true)
    }
    table(inst: InstrumentDef, hz: number): Float32Array {
        const band = bandOf(hz)
        const osc = inst.osc === 'wave' && !(inst.wave && inst.wave.length > 1) ? 'triangle' : inst.osc
        const soft = osc === 'pulse' || osc === 'saw' || osc === 'wave'
        const tone = soft ? (inst.tone ?? TONE_HZ) : null
        let id = ''
        if (osc === 'pulse') id = `p${Math.round((inst.duty ?? 0.5) * 100) / 100}`
        else if (osc === 'wave') {
            let w = this.waveIds.get(inst.wave!)
            if (w === undefined) this.waveIds.set(inst.wave!, (w = this.waveIds.size))
            id = `w${w}`
        } else id = osc
        const key = `${id}:${band}:${tone}`
        let t = this.tables.get(key)
        if (!t) {
            const c =
                osc === 'pulse' ? pulseCoefficients(Math.round((inst.duty ?? 0.5) * 100) / 100)
                : osc === 'saw' ? sawCoefficients()
                : osc === 'wave' ? waveCoefficients(inst.wave!)
                : osc === 'triangle' ? triangleCoefficients()
                : osc === 'square' ? squareCoefficients()
                : { real: new Float64Array(2), imag: Float64Array.of(0, 1) }
            t = tableOf(c, bandHz(band), tone, this.rate)
            this.tables.set(key, t)
        }
        return t
    }
}

/** how a note's pitch moves from its start: held, swept (kicks, toms) or glided from the note before */
interface Pitch {
    from: number
    to: number
    /** seconds to go from `from` to `to`, exponentially; 0: held at `to` */
    over: number
}

const pitchAt = (p: Pitch, t: number): number => (p.over <= 0 || t >= p.over ? p.to : p.from * (p.to / p.from) ** (Math.max(0, t) / p.over))

/** a browser renders in blocks of this many frames */
const QUANTUM = 128
/** an oscillator's frequency before its first automation event: the browser's default */
const DEFAULT_HZ = 440

/** one oscillator voice added into `buf`: a table read at a moving pitch, its detune and vibrato in cents. `lead` is
 *  how far into its 128 frame block the note starts: in that first block a browser oscillator reads its frequency from
 *  the block's start, so it runs at the default 440 Hz for `lead` frames and its pitch curve lags by `lead` frames. That
 *  sets the phase every later frame carries, and two notes of one pitch that overlap add or cancel by it */
function oscillatorRun(buf: Float32Array, n: number, t0: number, rate: number, table: Float32Array, p: Pitch, cents: number, vib: InstrumentDef['vibrato'] | null, gain: number, lead: number): void {
    const LN = Math.LN2 / 1200
    const steady = p.over <= 0 && !vib
    const fixed = (p.to * Math.exp(cents * LN)) / rate
    const early = (DEFAULT_HZ * Math.exp(cents * LN)) / rate
    const first = lead > 0 ? QUANTUM - lead : 0
    let phase = Math.max(0, t0) * (p.over <= 0 ? p.to : p.from) * Math.exp(cents * LN)
    phase -= Math.floor(phase)
    for (let i = 0; i < n; i++) {
        const x = phase * TABLE
        const j = x | 0
        const v = table[j]!
        buf[i] = buf[i]! + gain * (v + (table[j + 1]! - v) * (x - j))
        const at = i < first ? i - lead : i
        let inc = fixed
        if (at < 0) inc = early
        else if (!steady) {
            const t = t0 + at / rate
            let c = cents
            if (vib) {
                const on = Math.max(0, vib.delay)
                const depth = t <= on ? 0 : vib.depth * 100 * Math.min(1, (t - on) / 0.12)
                c += depth * Math.sin(2 * Math.PI * vib.rate * t)
            }
            inc = (pitchAt(p, t) * Math.exp(c * LN)) / rate
        }
        phase += inc
        if (phase >= 1) phase -= Math.floor(phase)
    }
}

/** a noise buffer looped at a moving playback rate, added into `buf`. A browser buffer source's playbackRate is k-rate:
 *  held for each 128 frame block at the block's start. In the block the note starts inside (`lead` frames in) it is the
 *  default 1; the note's events take hold at the next block, so its sweep starts there and still ends at its own time */
function noiseRun(buf: Float32Array, n: number, t0: number, rate: number, src: Float32Array, p: Pitch, lead: number): void {
    const first = (QUANTUM - lead) % QUANTUM
    const sweep: Pitch = { from: p.from, to: p.to, over: p.over - first / rate }
    let pos = 0
    let inc = 1
    const len = src.length
    for (let i = 0; i < n; i++) {
        if (i >= first && (i - first) % QUANTUM === 0) inc = pitchAt(sweep, t0 + (i - first) / rate)
        const j = pos | 0
        const v = src[j % len]!
        buf[i] = buf[i]! + v + (src[(j + 1) % len]! - v) * (pos - j)
        pos += inc
        if (pos >= len) pos -= len
    }
}

/** the music bus a render writes: the dry mix and the room's send, both stereo */
interface Bus {
    l: Float32Array
    r: Float32Array
    sendL: Float32Array | null
    sendR: Float32Array | null
}

const scratch = { buf: new Float32Array(0) }

/** one note into the bus: its source (oscillators or noise), its envelope, filter and pan, its send to the room */
function playNote(bus: Bus, waves: Waves, inst: InstrumentDef, note: ScheduledNote): void {
    const rate = waves.rate
    const midi = note.midi ?? inst.pitch ?? 60
    const hz = midiToHz(midi)
    const peak = inst.vol * note.vol
    if (peak <= 0) return
    const pts = envPoints(inst.env, note.dur, peak)
    const length = (pts[pts.length - 1]?.[0] ?? note.dur) + 0.02
    // on its sample frame, as the game rounds a note's time: a hair past one (a sum's float noise) is that frame
    const start = Math.round(note.time * rate)
    const i0 = Math.max(0, start)
    const i1 = Math.min(bus.l.length, Math.ceil((start / rate + length) * rate))
    const n = i1 - i0
    if (n <= 0) return
    if (scratch.buf.length < n) scratch.buf = new Float32Array(n)
    const buf = scratch.buf
    buf.fill(0, 0, n)
    const t0 = (i0 - start) / rate
    if (inst.osc === 'noise') {
        const r0 = Math.max(0.05, Math.min(8, hz / NOISE_REF_HZ))
        const pitch: Pitch = inst.sweep ? { from: r0, to: Math.max(0.02, r0 * 2 ** (inst.sweep.semis / 12)), over: Math.max(1e-4, inst.sweep.time) } : { from: r0, to: r0, over: 0 }
        noiseRun(buf, n, t0, rate, inst.noise === 'metal' ? waves.metal : waves.white, pitch, i0 % QUANTUM)
    } else {
        const voices = Math.max(1, Math.min(4, inst.unison ?? (inst.detune ? 2 : 1)))
        const spread = inst.detune ?? 0
        const pitch: Pitch = inst.sweep
            ? { from: hz, to: Math.max(10, hz * 2 ** (inst.sweep.semis / 12)), over: Math.max(0.005, inst.sweep.time) }
            : inst.glide && note.from !== null && note.from !== note.midi
              ? { from: midiToHz(note.from), to: hz, over: inst.glide }
              : { from: hz, to: hz, over: 0 }
        const vib = inst.vibrato && inst.vibrato.depth > 0 ? inst.vibrato : null
        const table = waves.table(inst, hz)
        for (let v = 0; v < voices; v++) {
            const cents = voices === 1 ? spread : spread * ((2 * v) / (voices - 1) - 1)
            oscillatorRun(buf, n, t0, rate, table, pitch, cents, vib, 1 / Math.sqrt(voices), i0 % QUANTUM)
        }
    }
    applyEnvelope(buf, n, t0, rate, pts)
    if (inst.filter) biquad(buf, n, rate, inst.filter.type, inst.filter.freq, inst.filter.q ?? 0.8)
    const pan = inst.pan !== undefined && inst.pan !== 0 ? (Math.max(-1, Math.min(1, inst.pan)) + 1) / 2 : null
    const gl = pan === null ? 1 : Math.cos((pan * Math.PI) / 2)
    const gr = pan === null ? 1 : Math.sin((pan * Math.PI) / 2)
    const send = bus.sendL && inst.reverb && inst.reverb > 0 ? inst.reverb : 0
    mixRun(buf, n, i0, bus.l, bus.r, gl, gr)
    if (send > 0) mixRun(buf, n, i0, bus.sendL!, bus.sendR!, gl * send, gr * send)
}

function mixRun(buf: Float32Array, n: number, at: number, l: Float32Array, r: Float32Array, gl: number, gr: number): void {
    for (let i = 0; i < n; i++) {
        const x = buf[i]!
        l[at + i] = l[at + i]! + x * gl
        r[at + i] = r[at + i]! + x * gr
    }
}

/** a GM stem into the bus at its instrument's volume and pan, and its share into the room */
function mixStem(bus: Bus, st: Stem, inst: InstrumentDef | undefined): void {
    if (!inst) return
    const n = Math.min(bus.l.length, st.left.length)
    const pan = inst.pan !== undefined && inst.pan !== 0 ? (Math.max(-1, Math.min(1, inst.pan)) + 1) / 2 : null
    const gl = inst.vol * (pan === null ? 1 : Math.SQRT2 * Math.cos((pan * Math.PI) / 2))
    const gr = inst.vol * (pan === null ? 1 : Math.SQRT2 * Math.sin((pan * Math.PI) / 2))
    const send = bus.sendL && inst.reverb && inst.reverb > 0 ? inst.reverb : 0
    for (let i = 0; i < n; i++) {
        const l = st.left[i]! * gl
        const r = st.right[i]! * gr
        bus.l[i] = bus.l[i]! + l
        bus.r[i] = bus.r[i]! + r
        if (send > 0) {
            bus.sendL![i] = bus.sendL![i]! + l * send
            bus.sendR![i] = bus.sendR![i]! + r * send
        }
    }
}

/** the gain over the render: whole, then a dead stop or the closing fade at the end */
function closeRun(l: Float32Array, r: Float32Array, rate: number, end: number, fade: number): void {
    const a = Math.max(0, Math.floor(end * rate))
    const b = Math.ceil((end + fade) * rate)
    for (let i = a; i < l.length; i++) {
        const g = i >= b ? 0 : Math.cos(((i - a) / (b - a)) * (Math.PI / 2))
        l[i] = l[i]! * g
        r[i] = r[i]! * g
    }
}

/** `seconds` of the score from its start, rendered with a tail of TAIL_S: the notes starting before its end (and before
 *  its stop, if any) played, closed with a fade at the end, or cut dead at its stop */
export function renderScore(score: CompiledScore, seconds: number, rate = RATE, stems: readonly Stem[] = []): Rendered {
    const n = Math.ceil(rate * (seconds + TAIL_S))
    const room = score.reverb && score.reverb.mix > 0 ? score.reverb : null
    const bus: Bus = { l: new Float32Array(n), r: new Float32Array(n), sendL: room ? new Float32Array(n) : null, sendR: room ? new Float32Array(n) : null }
    const waves = new Waves(rate)
    const end = Math.min(seconds, score.stop ?? Number.POSITIVE_INFINITY)
    for (const note of score.notes) {
        if (note.time >= end) break
        const inst = score.instruments[note.instrument]
        if (inst && inst.osc !== 'gm') playNote(bus, waves, inst, note)
    }
    for (const st of stems) mixStem(bus, st, score.instruments[st.instrument])
    if (room) {
        const ir = impulse(room.seconds, rate)
        convolveInto(bus.sendL!, bus.sendR!, ir[0], ir[1], bus.l, bus.r, impulseScale(ir, rate) * Math.min(1, room.mix * 1.6))
    }
    if (score.stop !== null && score.stop < seconds) closeRun(bus.l, bus.r, rate, score.stop, STOP_FADE_S)
    else closeRun(bus.l, bus.r, rate, seconds, CLOSE_FADE_S)
    master(bus.l, bus.r, rate)
    return { rate, left: bus.l, right: bus.r }
}

/** the master chain: its gain, a gentle compressor, a fast limiter, then the soft ceiling */
function master(l: Float32Array, r: Float32Array, rate: number): void {
    for (let i = 0; i < l.length; i++) {
        l[i] = l[i]! * MASTER_GAIN
        r[i] = r[i]! * MASTER_GAIN
    }
    compress(l, r, rate, { threshold: -10, knee: 30, ratio: 4, attack: 0.003, release: 0.25 })
    compress(l, r, rate, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.05 })
    // a browser wave shaper clamps its input to [-1, 1] before its curve: the ceiling is softClip(1), never CEILING
    for (let i = 0; i < l.length; i++) {
        l[i] = softClip(Math.max(-1, Math.min(1, l[i]!)))
        r[i] = softClip(Math.max(-1, Math.min(1, r[i]!)))
    }
}

/** a sample this close to the ceiling is the soft clip working: distortion when it lasts */
export const HOT = softClip(1) - 0.01
