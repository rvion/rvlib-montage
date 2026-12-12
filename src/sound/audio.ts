// what a made sound is, as numbers and one picture, since nobody hears a build: its length, peak, loudness, onsets
// and its waveform png; and the trims a generator applies (the silence before, the tail, the first hit). ffmpeg does
// the reading and the writing (trailer/ffmpeg.ts)
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg, loudness } from '../ffmpeg.ts'

export const SOUND_RATE = 48000
/** the envelope's window */
const WIN_S = 0.01

/** the file's samples, both channels, at SOUND_RATE */
export async function decode(file: string): Promise<{ left: Float32Array; right: Float32Array }> {
    const dir = mkdtempSync(join(tmpdir(), 'sk-sound-'))
    try {
        const raw = join(dir, 'pcm.f32')
        await ffmpeg(['-y', '-v', 'error', '-i', file, '-ac', '2', '-ar', String(SOUND_RATE), '-f', 'f32le', raw])
        const b = readFileSync(raw)
        const all = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4))
        const n = all.length >> 1
        const left = new Float32Array(n)
        const right = new Float32Array(n)
        for (let i = 0; i < n; i++) {
            left[i] = all[i * 2]!
            right[i] = all[i * 2 + 1]!
        }
        return { left, right }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const db = (x: number): number => (x > 1e-9 ? 20 * Math.log10(x) : -180)

/** each window's RMS in dBFS, the louder channel */
export function envelope(s: { left: Float32Array; right: Float32Array }): number[] {
    const w = Math.round(WIN_S * SOUND_RATE)
    const out: number[] = []
    for (let a = 0; a < s.left.length; a += w) {
        let l = 0
        let r = 0
        const b = Math.min(s.left.length, a + w)
        for (let i = a; i < b; i++) {
            l += s.left[i]! ** 2
            r += s.right[i]! ** 2
        }
        out.push(db(Math.sqrt(Math.max(l, r) / Math.max(1, b - a))))
    }
    return out
}

/** the sample peak in dBFS */
export function peakOf(s: { left: Float32Array; right: Float32Array }): number {
    let p = 0
    for (let i = 0; i < s.left.length; i++) p = Math.max(p, Math.abs(s.left[i]!), Math.abs(s.right[i]!))
    return db(p)
}

/** the windows a new sound starts on: a rise of 9 dB over the 50 ms before, within 35 dB of the loudest window, 80 ms
 *  after the last onset at least */
export function onsets(env: readonly number[]): number[] {
    const top = Math.max(...env)
    const out: number[] = []
    for (let i = 0; i < env.length; i++) {
        if (env[i]! < top - 35) continue
        const before = i === 0 ? -180 : Math.min(...env.slice(Math.max(0, i - 5), i))
        if (env[i]! - before < 9) continue
        if (out.length > 0 && i - out.at(-1)! < 8) continue
        out.push(i)
    }
    return out
}

export interface Trim {
    start: number
    end: number
    /** seconds of fade at the end */
    fade: number
}

/** where a made sound starts and ends: the silence before cut (40 dB under its loudest window), the tail cut where it
 *  stays `tailDb` under it; `hit`: only its first hit, also cut just before the next onset, its fade a share of it */
export function trimOf(env: readonly number[], o: { tailDb: number; hit?: boolean }): Trim {
    const top = Math.max(...env)
    const first = Math.max(0, env.findIndex((x) => x >= top - 40) - 1)
    let last = env.length - 1
    while (last > first && env[last]! < top - o.tailDb) last--
    if (!o.hit) return { start: first * WIN_S, end: (last + 1) * WIN_S, fade: 0.03 }
    const next = onsets(env).find((i) => i > first + 2)
    if (next !== undefined) last = Math.min(last, next - 2)
    // the quiet floor between the hit and the next one is tail too
    while (last > first && env[last]! < top - o.tailDb) last--
    const len = (last + 1 - first) * WIN_S
    return { start: first * WIN_S, end: (last + 1) * WIN_S, fade: Math.min(0.12, Math.max(0.02, len * 0.15)) }
}

/** the trimmed sound written as a 48 kHz 16 bit stereo wav */
export async function writeTrimmed(src: string, out: string, t: Trim): Promise<void> {
    const len = Math.max(0.02, t.end - t.start)
    const fade = Math.min(t.fade, len / 2)
    const af = [`atrim=${t.start.toFixed(3)}:${t.end.toFixed(3)}`, 'asetpts=PTS-STARTPTS', `afade=t=out:st=${(len - fade).toFixed(3)}:d=${fade.toFixed(3)}`].join(',')
    await ffmpeg(['-y', '-v', 'error', '-i', src, '-af', af, '-ac', '2', '-ar', String(SOUND_RATE), '-c:a', 'pcm_s16le', out])
}

/** the true peak no made sound passes */
const CEILING_DBTP = -1.5

/** a voice recorded on a microphone written at its loudness: the trimmed take raised toward `lufs`, its body evened by
 *  a gentle compressor (a generated voice comes compressed already), its peaks held by a true peak limiter at 4x the
 *  rate, measured and made again until it lands within 0.3 LU (four passes at most). A raw take is peaky: plain gain
 *  under the ceiling stopped it 5 to 8 LU short of a made line, so it sat under the music */
export async function finishVoice(src: string, out: string, t: Trim, lufs: number): Promise<void> {
    const trimmed = `${out}.trim.wav`
    try {
        await writeTrimmed(src, trimmed, t)
        const m0 = await loudness(trimmed)
        if (m0.lufs <= -70) return void (await ffmpeg(['-y', '-v', 'error', '-i', trimmed, '-c:a', 'pcm_s16le', out]))
        const limit = (10 ** ((CEILING_DBTP - 0.5) / 20)).toFixed(4)
        // above the compressor's knee a dB of gain moves the loudness by less: each pass steps by what the last dB moved
        let gain = lufs - m0.lufs
        let last: { gain: number; lufs: number } | null = null
        for (let pass = 0; pass < 6; pass++) {
            const af = [`volume=${gain.toFixed(2)}dB`, 'acompressor=threshold=0.1:ratio=3:attack=5:release=80:knee=3', `aresample=${SOUND_RATE * 4}`, `alimiter=limit=${limit}:attack=1:release=50:level=disabled`, `aresample=${SOUND_RATE}`].join(',')
            await ffmpeg(['-y', '-v', 'error', '-i', trimmed, '-af', af, '-c:a', 'pcm_s16le', out])
            const m = await loudness(out)
            if (Math.abs(m.lufs - lufs) <= 0.3) break
            const slope = last && Math.abs(gain - last.gain) > 0.01 ? Math.max(0.15, Math.min(1, (m.lufs - last.lufs) / (gain - last.gain))) : 1
            last = { gain, lufs: m.lufs }
            gain += Math.max(-12, Math.min(12, (lufs - m.lufs) / slope))
        }
    } finally {
        rmSync(trimmed, { force: true })
    }
}

/** the trimmed sound written at its level: `lufs` its integrated loudness (a sound too short to measure, under 0.4 s,
 *  set by its peak at -3 dBFS), `peak` its sample peak; never past -1.5 dBTP. A measured static gain, so a short line
 *  lands where a long one does */
export async function finish(src: string, out: string, t: Trim, level: { lufs: number } | { peak: number }): Promise<void> {
    const trimmed = `${out}.trim.wav`
    try {
        await writeTrimmed(src, trimmed, t)
        const peak = peakOf(await decode(trimmed))
        const m = await loudness(trimmed)
        const gain = 'peak' in level ? Math.min(level.peak - peak, CEILING_DBTP - m.truePeak) : m.lufs > -70 && t.end - t.start >= 0.4 ? Math.min(level.lufs - m.lufs, CEILING_DBTP - m.truePeak) : -3 - peak
        await ffmpeg(['-y', '-v', 'error', '-i', trimmed, '-af', `volume=${gain.toFixed(2)}dB`, '-c:a', 'pcm_s16le', out])
    } finally {
        rmSync(trimmed, { force: true })
    }
}

export interface Measures {
    seconds: number
    peak: number
    lufs: number
    /** seconds of each onset */
    onsets: number[]
}

/** a sound as numbers */
export async function measure(file: string): Promise<Measures> {
    const s = await decode(file)
    const env = envelope(s)
    const { lufs } = await loudness(file)
    return { seconds: +(s.left.length / SOUND_RATE).toFixed(3), peak: +peakOf(s).toFixed(1), lufs: +lufs.toFixed(1), onsets: onsets(env).map((i) => +(i * WIN_S).toFixed(2)) }
}

/** the measures as one line */
export const measureLine = (m: Measures): string =>
    `${m.seconds.toFixed(2)} s, peak ${m.peak.toFixed(1)} dBFS, ${Number.isFinite(m.lufs) ? m.lufs.toFixed(1) : '-inf'} LUFS, ${m.onsets.length} onset${m.onsets.length === 1 ? '' : 's'}${m.onsets.length ? ` at ${m.onsets.slice(0, 8).join(', ')}${m.onsets.length > 8 ? ' …' : ''} s` : ''}`

/** the waveform as a png, 1200 by 240 */
export async function waveformPng(file: string, png: string): Promise<void> {
    await ffmpeg(['-y', '-v', 'error', '-i', file, '-filter_complex', 'showwavespic=s=1200x240:split_channels=1:colors=#f0c674|#81a2be', '-frames:v', '1', png])
}
