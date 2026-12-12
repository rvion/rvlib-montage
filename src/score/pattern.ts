// the score's note grammar and its instruments: one token a grid row, an instrument as plain data the synth plays.
// Pure: no audio here (synth.ts renders)

/** oscillator families: chiptune roots (pulse, wave, noise) plus the smoother modern ones; `gm` a General MIDI
 *  program the soundfont plays (gm.ts) */
export type Osc = 'pulse' | 'saw' | 'triangle' | 'square' | 'sine' | 'wave' | 'noise' | 'gm'

export interface InstrumentDef {
    osc: Osc
    /** 0..1 */
    vol: number
    /** ADSR in seconds, sustain as a 0..1 level */
    env: { a: number; d: number; s: number; r: number }
    /** pulse only: duty cycle 0.05..0.95 */
    duty?: number
    /** wave only: one cycle of samples in -1..1, any length */
    wave?: number[]
    /** pulse, saw and wave: the frequency in Hz above which the harmonics fall away, default 3000; higher is brighter */
    tone?: number
    /** noise only: 'white' hiss or 'metal' (short period, pitched) */
    noise?: 'white' | 'metal'
    /** detune in cents, and extra unison voices spread by it */
    detune?: number
    unison?: number
    filter?: { type: 'lowpass' | 'highpass' | 'bandpass'; freq: number; q?: number }
    /** depth in semitones, rate in Hz, delay in seconds from the note start */
    vibrato?: { delay: number; depth: number; rate: number }
    /** portamento between consecutive notes, seconds */
    glide?: number
    /** -1 left .. 1 right */
    pan?: number
    /** 0..1 send to the score's reverb */
    reverb?: number
    /** pitch slide from each note start: `semis` over `time` seconds (kicks, toms, zaps) */
    sweep?: { semis: number; time: number }
    /** the midi note a drum letter plays this instrument at, default 60 */
    pitch?: number
    /** gm only: the program, or a drum key of a kit, the soundfont plays */
    gm?: { program: number; drum?: number }
    /** what the score's .mid writes it as: a GM program, a drum's key for a drum instrument */
    midi?: number
}

// one token a row, whitespace separated, '|' ignored:
//   C4 C#4 Db4    note (octave 0..8)       .    hold the previous note
//   -             silence                  k    drum letter (from `drums`)
//   D4+F4+A4      a chord: its notes start and hold together
// zero length modifiers glued before a row token: `@lead:C4` switches instrument, `v8:C4` sets the volume 0..15
// (15 = the instrument's vol) from that note on
type Row = { kind: 'note'; midi: number; chord?: number[] } | { kind: 'hold' } | { kind: 'off' } | { kind: 'drum'; letter: string }

export interface RowEvent {
    row: Row
    instrument?: string
    vol?: number
}

const NOTE_RE = /^([A-G])([#b]?)(\d)$/
const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

export function noteToMidi(token: string): number | null {
    const m = NOTE_RE.exec(token)
    if (!m) return null
    const [, letter, acc, oct] = m
    const base = SEMI[letter ?? '']
    if (base === undefined || oct === undefined) return null
    return 12 * (Number(oct) + 1) + base + (acc === '#' ? 1 : acc === 'b' ? -1 : 0)
}

export function midiToHz(midi: number): number {
    return 440 * 2 ** ((midi - 69) / 12)
}

export function parsePattern(text: string, drums: Record<string, string> = {}): RowEvent[] {
    const out: RowEvent[] = []
    for (const raw of text.split(/\s+/)) {
        if (raw === '' || raw === '|') continue
        const parts = raw.split(':')
        const body = parts.pop() ?? ''
        const ev: RowEvent = { row: { kind: 'off' } }
        for (const mod of parts) {
            if (mod.startsWith('@')) ev.instrument = mod.slice(1)
            else if (/^v\d{1,2}$/.test(mod)) ev.vol = Number(mod.slice(1))
            else throw new Error(`pattern token "${raw}": unknown modifier "${mod}"`)
        }
        if (body === '.') ev.row = { kind: 'hold' }
        else if (body === '-') ev.row = { kind: 'off' }
        else if (drums[body] !== undefined) ev.row = { kind: 'drum', letter: body }
        else {
            const ms = body.split('+').map(noteToMidi)
            if (ms.some((m) => m === null)) throw new Error(`pattern token "${raw}": not a note, a chord (D4+F4+A4), a drum letter, '.' or '-'`)
            const [midi, ...more] = ms as number[]
            ev.row = more.length > 0 ? { kind: 'note', midi: midi!, chord: more } : { kind: 'note', midi: midi! }
        }
        out.push(ev)
    }
    return out
}
