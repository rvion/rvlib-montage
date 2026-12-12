// composition helpers for a score's `code` and `play` lines: they only build pattern strings in the grammar of
// pattern.ts, so a score stays plain note data once evaluated. Chords are written per bar, bars split by '|', a bar
// holding several chords splits evenly: 'C | Am | F G | C'.

import { noteToMidi } from './pattern.ts'

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export function midiToNote(midi: number): string {
    const oct = Math.floor(midi / 12) - 1
    if (oct < 0 || oct > 8) throw new Error(`note ${midi} outside octaves 0..8`)
    return `${NAMES[midi % 12]}${oct}`
}

/** joins pattern fragments into one row string */
export function seq(...parts: string[]): string {
    return parts.join(' ')
}

export function rep(part: string, n: number): string {
    return Array.from({ length: n }, () => part).join(' ')
}

function splitMods(tok: string): { mods: string; body: string } {
    const i = tok.lastIndexOf(':')
    return i === -1 ? { mods: '', body: tok } : { mods: tok.slice(0, i + 1), body: tok.slice(i + 1) }
}

/** shifts every note token by `semis` (plain rows or `mel` shorthand), modifiers, holds, rests and drums kept */
export function transpose(text: string, semis: number): string {
    return text
        .split(/\s+/)
        .filter((t) => t !== '')
        .map((tok) => {
            const { mods, body } = splitMods(tok)
            const [note = '', len] = body.split('/')
            const midis = note.split('+').map(noteToMidi)
            if (midis.some((m) => m === null)) return tok
            return mods + midis.map((m) => midiToNote(m! + semis)).join('+') + (len === undefined ? '' : `/${len}`)
        })
        .join(' ')
}

/**
 * durations shorthand: `E5/4` is E5 held 4 rows, `-/2` two rows of silence,
 * a bare token lasts `unit` rows. Modifiers glue before the note:
 * `v10:E5/4`, `@bell:C6/2`. Drum letters work the same way.
 */
export function mel(text: string, unit = 1): string {
    const out: string[] = []
    for (const tok of text.split(/\s+/)) {
        if (tok === '' || tok === '|') continue
        const slash = tok.lastIndexOf('/')
        const head = slash === -1 ? tok : tok.slice(0, slash)
        const len = slash === -1 ? unit : Number(tok.slice(slash + 1))
        if (!Number.isInteger(len) || len < 1) throw new Error(`mel token "${tok}": bad length`)
        const { body } = splitMods(head)
        out.push(head)
        for (let i = 1; i < len; i++) out.push(body === '-' ? '-' : '.')
    }
    return out.join(' ')
}

// chord qualities as semitone stacks above the root
const QUALITIES: Record<string, number[]> = {
    '': [0, 4, 7],
    m: [0, 3, 7],
    '7': [0, 4, 7, 10],
    m7: [0, 3, 7, 10],
    maj7: [0, 4, 7, 11],
    dim: [0, 3, 6],
    dim7: [0, 3, 6, 9],
    aug: [0, 4, 8],
    sus4: [0, 5, 7],
    sus2: [0, 2, 7],
    add9: [0, 4, 7, 14],
    m9: [0, 3, 7, 10, 14],
    '6': [0, 4, 7, 9],
    m6: [0, 3, 7, 9],
    '5': [0, 7],
}

export interface Chord {
    /** pitch class 0..11 of the bass note (the slash note when given) */
    bass: number
    root: number
    tones: number[]
}

/** 'C', 'F#m7', 'Bbmaj7', 'G/B' */
export function parseChord(sym: string): Chord {
    const [main = '', slash] = sym.split('/')
    const m = /^([A-G])([#b]?)(.*)$/.exec(main)
    if (!m) throw new Error(`chord "${sym}": no root`)
    const pc = (l: string, a: string) => ((noteToMidi(`${l}${a}4`) ?? 0) + 120) % 12
    const root = pc(m[1] ?? 'C', m[2] ?? '')
    const q = QUALITIES[m[3] ?? '']
    if (!q) throw new Error(`chord "${sym}": unknown quality "${m[3]}"`)
    let bass = root
    if (slash !== undefined) {
        const s = /^([A-G])([#b]?)$/.exec(slash)
        if (!s) throw new Error(`chord "${sym}": bad slash bass`)
        bass = pc(s[1] ?? 'C', s[2] ?? '')
    }
    return { root, bass, tones: q }
}

interface Seg {
    chord: Chord
    rows: number
}

/** the chord chart as segments; `bar` is rows per bar */
export function chart(text: string, bar = 16): Seg[] {
    const segs: Seg[] = []
    for (const b of text.split('|')) {
        const syms = b.split(/\s+/).filter((s) => s !== '')
        if (syms.length === 0) continue
        if (bar % syms.length !== 0) throw new Error(`chart bar "${b}" does not split ${bar} rows evenly`)
        for (const s of syms) segs.push({ chord: parseChord(s), rows: bar / syms.length })
    }
    return segs
}

/** lowest midi of pitch class `pc` at or above the C of `oct` */
function at(pc: number, oct: number): number {
    return 12 * (oct + 1) + pc
}

export type BassStyle =
    | 'hold' // root held the whole segment
    | 'half' // root, then fifth at half
    | 'quarter' // root on every beat
    | 'octave' // eighths bouncing root, octave
    | 'drive' // straight eighths on the root, octave jump on the last
    | 'gallop' // eighth + two sixteenths per beat
    | 'walk' // quarters root, third, fifth, a step to the next root
    | 'waltz' // root on the beat, chord fifth on beats 2 and 3 (3 beat bars)
    | 'pulse' // root on beats 1 and 3, rests between

/** a bass line over a chart, in octave `oct` (2 = the usual register) */
export function bass(text: string, style: BassStyle, oct = 2, bar = 16, beat = 4): string {
    const segs = chart(text, bar)
    const out: string[] = []
    segs.forEach((seg, i) => {
        const r = at(seg.chord.bass, oct)
        const fifth = at(seg.chord.root, oct) + 7
        const third = at(seg.chord.root, oct) + (seg.chord.tones[1] ?? 4)
        const next = segs[(i + 1) % segs.length]?.chord.bass ?? seg.chord.bass
        const rows: string[] = []
        const put = (row: number, midi: number | '-') => {
            rows[row] = midi === '-' ? '-' : midiToNote(midi)
        }
        for (let k = 0; k < seg.rows; k++) rows.push('.')
        switch (style) {
            case 'hold':
                put(0, r)
                break
            case 'half':
                put(0, r)
                if (seg.rows >= 2) put(seg.rows / 2, fifth > r + 9 ? fifth - 12 : fifth)
                break
            case 'quarter':
                for (let k = 0; k < seg.rows; k += beat) put(k, r)
                break
            case 'octave':
                for (let k = 0; k < seg.rows; k += beat / 2) put(k, (k / (beat / 2)) % 2 === 0 ? r : r + 12)
                break
            case 'drive':
                for (let k = 0; k < seg.rows; k += beat / 2) put(k, k === seg.rows - beat / 2 && seg.rows >= bar ? r + 12 : r)
                break
            case 'gallop':
                for (let k = 0; k < seg.rows; k += beat) {
                    put(k, r)
                    if (k + 2 < seg.rows) put(k + 2, r)
                    if (k + 3 < seg.rows) put(k + 3, k + beat >= seg.rows ? r + 12 : r)
                }
                break
            case 'walk': {
                const target = at(next, oct)
                const approach = target > r ? target - 1 : target + 1
                const steps = [r, third, fifth > r + 9 ? fifth - 12 : fifth, approach]
                for (let k = 0, j = 0; k < seg.rows; k += beat, j++) put(k, steps[Math.min(j, 3)] ?? r)
                if (seg.rows <= beat * 2) {
                    rows.fill('.')
                    put(0, r)
                    if (seg.rows > beat) put(beat, approach)
                }
                break
            }
            case 'waltz':
                for (let k = 0; k < seg.rows; k += beat) put(k, k === 0 ? r : fifth > r + 9 ? fifth - 12 : fifth)
                break
            case 'pulse':
                for (let k = 0; k < seg.rows; k += beat * 2) {
                    put(k, r)
                    if (k + beat < seg.rows) put(k + beat, '-')
                }
                break
        }
        out.push(...rows)
    })
    return out.join(' ')
}

/**
 * an arpeggio over a chart: `shape` indexes the chord tones upward (0 root,
 * 1 third, 2 fifth, 3 the root an octave up for a triad...), one index per
 * step of `step` rows, cycling through the segment.
 */
export function arp(text: string, shape: number[], oct = 4, step = 2, bar = 16): string {
    const out: string[] = []
    for (const seg of chart(text, bar)) {
        const n = seg.chord.tones.length
        for (let k = 0, j = 0; k < seg.rows; k += step, j++) {
            const idx = shape[j % shape.length] ?? 0
            const iv = (seg.chord.tones[idx % n] ?? 0) + 12 * Math.floor(idx / n)
            out.push(midiToNote(at(seg.chord.root, oct) + iv))
            for (let h = 1; h < step && k + h < seg.rows; h++) out.push('.')
        }
    }
    return out.join(' ')
}

/**
 * one voice of a held chord: tone `which` of each chord, placed at or above
 * `floor` (a midi note), re-struck per segment. Stack two or three pad tracks
 * on different tones for a full chord.
 */
export function voice(text: string, which: number, floor: number, bar = 16, restrike = 0): string {
    const out: string[] = []
    for (const seg of chart(text, bar)) {
        const n = seg.chord.tones.length
        const iv = (seg.chord.tones[which % n] ?? 0) + 12 * Math.floor(which / n)
        let m = seg.chord.root + iv
        while (m < floor) m += 12
        const note = midiToNote(m)
        for (let k = 0; k < seg.rows; k++) out.push(k === 0 || (restrike > 0 && k % restrike === 0) ? note : '.')
    }
    return out.join(' ')
}

/**
 * each chord of a chart whole, as one chord token (`D4+F4+A4`): every tone placed at or above `floor` (a midi note),
 * stacked upward, re-struck per segment and every `restrike` rows. For strings, brass, an organ or a stab.
 */
export function chords(text: string, floor: number, bar = 16, restrike = 0): string {
    const out: string[] = []
    for (const seg of chart(text, bar)) {
        let m = seg.chord.root
        while (m < floor) m += 12
        const tok = seg.chord.tones.map((iv) => midiToNote(m + iv)).join('+')
        for (let k = 0; k < seg.rows; k++) out.push(k === 0 || (restrike > 0 && k % restrike === 0) ? tok : '.')
    }
    return out.join(' ')
}
