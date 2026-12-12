// a score's General MIDI tracks as stems: each GM instrument's notes written as a .mid, rendered by FluidSynth with
// its own room off, read back for the synth to mix into the score's bus (its pan, its send to the room, the master)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fluidRender, readWav } from '../sound/fluid.ts'
import { stemMidi } from './midi.ts'
import type { CompiledScore } from './score.ts'

/** fluidsynth's gain for a stem: a GM instrument at vol 0.8 then sits near a synth one of the palette (measured on one
 *  arpeggio: GM piano -26.9 dBFS at gain 1, the palette's keys -19.5) */
const STEM_GAIN = 2.2

export interface Stem {
    instrument: string
    left: Float32Array
    right: Float32Array
}

/** the score's GM instruments that play a note before `end` */
export const gmInstruments = (score: CompiledScore, end: number): string[] =>
    [...new Set(score.notes.filter((n) => n.time < end && score.instruments[n.instrument]?.osc === 'gm').map((n) => n.instrument))]

/** one stem a GM instrument, `rate` samples a second, its notes up to `end` seconds of the render */
export function gmStems(score: CompiledScore, end: number, rate: number): Stem[] {
    const names = gmInstruments(score, end)
    if (names.length === 0) return []
    const dir = mkdtempSync(join(tmpdir(), 'sk-gm-'))
    try {
        return names.map((name, i) => {
            const v = score.instruments[name]!.gm!
            const mid = join(dir, `${i}.mid`)
            const wav = join(dir, `${i}.wav`)
            writeFileSync(mid, stemMidi(score.notes.filter((n) => n.instrument === name), v, end))
            fluidRender(mid, wav, { rate, room: false, gain: STEM_GAIN })
            const w = readWav(wav)
            if (w.rate !== rate) throw new Error(`fluidsynth rendered ${name} at ${w.rate} Hz, not ${rate}`)
            return { instrument: name, left: w.left, right: w.right }
        })
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}
