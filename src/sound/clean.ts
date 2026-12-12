// a recorded voice take made clean before it plays (`voice file <take> clean [from <t>] [to <t>]`): the part kept, a
// highpass under the voice's own range, the silences around it trimmed (unless from/to name the part), then levelled
// to the made lines' loudness and limited. Kept by the take's bytes and the words, beside the other sounds
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ffmpeg } from '../ffmpeg.ts'
import { decode, envelope, finishVoice, trimOf } from './audio.ts'

/** the loudness a made line lands at (gen.ts): a clean take sits with them */
export const CLEAN_LUFS = -16
/** under this the room's rumble and a desk's thumps live, never a voice */
export const CLEAN_HIGHPASS_HZ = 70
/** a take starts this far under its loudest window, so a breath, a click or the room before the first word is cut and
 *  the word lands on its `at` (a made sound's 40 dB kept up to half a second of them) */
export const CLEAN_ONSET_DB = 20
/** the air kept before the first word */
export const CLEAN_LEAD_S = 0.08

/** the silence before a recorded voice: its first word, less a breath of air */
export function voiceStart(env: readonly number[], winS: number): number {
    const top = Math.max(...env)
    const on = Math.max(0, env.findIndex((x) => x >= top - CLEAN_ONSET_DB))
    return Math.max(0, on * winS - CLEAN_LEAD_S)
}

/** where a take's clean version is kept, by its bytes and the part kept; there or not */
export function cleanFile(file: string, part: { from: number; to: number | null }, dir: string): string {
    const key = createHash('sha1').update(readFileSync(file)).update(JSON.stringify([3, part.from, part.to, CLEAN_LUFS, CLEAN_HIGHPASS_HZ])).digest('hex').slice(0, 16)
    return join(dir, `clean-${key}.wav`)
}

export async function cleanVoice(file: string, part: { from: number; to: number | null }, dir: string): Promise<string> {
    const out = cleanFile(file, part, dir)
    if (existsSync(out)) return out
    mkdirSync(dir, { recursive: true })
    const raw = `${out}.${process.pid}.raw.wav`
    const made = `${out}.${process.pid}.part.wav`
    try {
        const cut = [...(part.from > 0 ? ['-ss', part.from.toFixed(3)] : []), ...(part.to !== null ? ['-to', part.to.toFixed(3)] : [])]
        await ffmpeg([...cut, '-i', file, '-af', `highpass=f=${CLEAN_HIGHPASS_HZ},afade=t=in:d=0.02`, '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', raw])
        const named = part.from > 0 || part.to !== null
        const s = await decode(raw)
        const env = envelope(s)
        const trim = named ? { start: 0, end: s.left.length / 48000, fade: 0.02 } : { ...trimOf(env, { tailDb: 42 }), start: voiceStart(env, 0.01) }
        if (trim.end - trim.start < 0.2) throw new Error(`voice file ${file}: no voice left after the ${named ? 'cut' : 'trim'}`)
        await finishVoice(raw, made, trim, CLEAN_LUFS)
        renameSync(made, out)
        return out
    } finally {
        rmSync(raw, { force: true })
        rmSync(made, { force: true })
    }
}
