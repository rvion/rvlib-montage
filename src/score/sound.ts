// a score as a wav in the cache, keyed on its notes, instruments, room and the synth's own code, and what it sounds
// like as numbers: each section's loudness and peak, and where a phone would hear it fall away (heard.ts), since nobody
// hears a build. Silence under notes refuses
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fluidIdentity } from '../sound/fluid.ts'
import { gmInstruments, gmStems } from './gm-render.ts'
import { type Dip, heardCurve, heardDips } from './heard.ts'
import type { CompiledScore } from './score.ts'
import { HOT, RATE, type Rendered, renderScore } from './synth.ts'
import { atomicWrite } from '../util/atomic-write.ts'

/** the synth's sources: an edit to any renders every score again */
const SYNTH = ['synth.ts', 'dsp.ts', 'pattern.ts'].map((f) => join(import.meta.dir, f))
/** what renders a GM track besides: read only by a score that has one */
const GM = ['gm-render.ts', 'midi.ts', '../sound/fluid.ts'].map((f) => join(import.meta.dir, f))

/** where the render stops playing notes: its length, or the stop before it */
const endOf = (score: CompiledScore, seconds: number): number => Math.min(Math.ceil(seconds), score.stop ?? Number.POSITIVE_INFINITY)

export interface Level {
    name: string
    /** seconds in the render */
    at: number
    seconds: number
    notes: number
    /** dBFS, the louder channel */
    rms: number
    peak: number
    /** the share of its samples at the soft ceiling */
    hot: number
}

/** below this RMS a section is silence */
export const SILENT_DB = -60
/** past this share of samples at the ceiling, a section distorts */
const HOT_SHARE = 0.002

const db = (x: number): number => (x > 0 ? 20 * Math.log10(x) : -120)

/** each span's RMS, peak and share of samples at the ceiling */
export function levels(r: Rendered, spans: readonly { name: string; at: number; seconds: number; notes: number }[]): Level[] {
    return spans.map((s) => {
        const a = Math.max(0, Math.floor(s.at * r.rate))
        const b = Math.min(r.left.length, Math.ceil((s.at + s.seconds) * r.rate))
        const m = spanStats(r.left, r.right, a, b)
        return { ...s, rms: +db(m.rms).toFixed(1), peak: +db(m.peak).toFixed(1), hot: +m.hot.toFixed(4) }
    })
}

function spanStats(l: Float32Array, r: Float32Array, a: number, b: number): { rms: number; peak: number; hot: number } {
    let sl = 0
    let sr = 0
    let peak = 0
    let hot = 0
    for (let i = a; i < b; i++) {
        const x = l[i]!
        const y = r[i]!
        sl += x * x
        sr += y * y
        const p = Math.max(Math.abs(x), Math.abs(y))
        if (p > peak) peak = p
        if (p >= HOT) hot++
    }
    const n = Math.max(1, b - a)
    return { rms: Math.sqrt(Math.max(sl, sr) / n), peak, hot: hot / n }
}

/** a level as one line; `bad` names what is wrong with it */
export function levelLine(x: Level): { line: string; bad: 'silent' | 'hot' | null } {
    const bad = x.notes > 0 && x.rms < SILENT_DB ? 'silent' : x.hot > HOT_SHARE ? 'hot' : null
    const why = bad === 'silent' ? `: SILENT, ${x.notes} notes nobody hears` : bad === 'hot' ? `: HOT, ${(x.hot * 100).toFixed(1)}% of it at the ceiling, lower the score's volume or its loudest tracks` : ''
    return { line: `score ${x.name.padEnd(14)} ${x.at.toFixed(2).padStart(6)} s ${x.seconds.toFixed(2).padStart(6)} s  ${String(x.notes).padStart(4)} notes  rms ${x.rms.toFixed(1).padStart(6)} dBFS  peak ${x.peak.toFixed(1).padStart(6)} dBFS${why}`, bad }
}

/** 16 bit stereo PCM */
export function wavOf(r: Rendered): Buffer {
    const n = r.left.length
    const out = new Int16Array(n * 2)
    for (let i = 0; i < n; i++) {
        out[i * 2] = Math.round(Math.max(-1, Math.min(1, r.left[i]!)) * 32767)
        out[i * 2 + 1] = Math.round(Math.max(-1, Math.min(1, r.right[i]!)) * 32767)
    }
    const pcm = Buffer.from(out.buffer)
    const h = Buffer.alloc(44)
    h.write('RIFF', 0)
    h.writeUInt32LE(36 + pcm.length, 4)
    h.write('WAVEfmt ', 8)
    h.writeUInt32LE(16, 16)
    h.writeUInt16LE(1, 20)
    h.writeUInt16LE(2, 22)
    h.writeUInt32LE(r.rate, 24)
    h.writeUInt32LE(r.rate * 4, 28)
    h.writeUInt16LE(4, 32)
    h.writeUInt16LE(16, 34)
    h.write('data', 36)
    h.writeUInt32LE(pcm.length, 40)
    return Buffer.concat([h, pcm])
}

/** the file the score's wav of `seconds` (rounded up) is kept in: its notes, instruments, room and the synth's code */
export function scoreWavFile(score: CompiledScore, seconds: number, dir: string): string {
    const h = new Bun.CryptoHasher('sha1').update(JSON.stringify([score.instruments, score.reverb ?? null, score.notes, score.stop, score.sections, Math.ceil(seconds), RATE]))
    for (const f of SYNTH) h.update(readFileSync(f))
    if (gmInstruments(score, endOf(score, seconds)).length > 0) {
        h.update(fluidIdentity())
        for (const f of GM) h.update(readFileSync(f))
    }
    return join(dir, `score-${h.digest('hex').slice(0, 16)}.wav`)
}

/** what a render sounds like as numbers: each section's level, and the heard level's median and dips */
export type Sounding = { levels: Level[]; heard: { median: number; dips: Dip[] } }

/** the score's wav of `seconds` (rounded up) in `dir`, rendered when missing; what it sounds like kept beside it */
export function scoreWav(score: CompiledScore, seconds: number, dir: string): { file: string; made: boolean; ms: number } & Sounding {
    const s = Math.ceil(seconds)
    const file = scoreWavFile(score, seconds, dir)
    // what reads the render is keyed too: a change of heard.ts reads every score again
    const meta = `${file}.sounding-${Bun.hash(readFileSync(join(import.meta.dir, 'heard.ts'))).toString(36)}.json`
    if (existsSync(file) && existsSync(meta)) return { file, made: false, ...(JSON.parse(readFileSync(meta, 'utf8')) as Sounding), ms: 0 }
    const t0 = performance.now()
    const r = renderScore(score, s, RATE, gmStems(score, endOf(score, s), RATE))
    const sounding: Sounding = { levels: levels(r, score.sections), heard: heardDips(heardCurve(r.left, r.right, r.rate), score.sections, score.stop) }
    mkdirSync(dir, { recursive: true })
    writeFileSync(meta, JSON.stringify(sounding))
    atomicWrite(file, wavOf(r))
    return { file, made: true, ...sounding, ms: performance.now() - t0 }
}
