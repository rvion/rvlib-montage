// the score as a Standard MIDI File: `scoreMidi` writes the whole score for a DAW (a track per score track, the
// sections' tempos and meters), `stemMidi` one GM instrument's notes at a fixed clock for FluidSynth to render.
// Pure: bytes out, no file here
import type { ScheduledNote, CompiledScore } from './score.ts'
import type { InstrumentDef } from './pattern.ts'
import { SCORE_LEAD } from '../grammar.ts'

interface Ev {
    tick: number
    /** a sort key inside one tick: note offs first, then meta and program changes, then note ons */
    order: number
    data: number[]
}

const vlq = (n: number): number[] => {
    const out = [n & 0x7f]
    for (let v = n >> 7; v > 0; v >>= 7) out.unshift((v & 0x7f) | 0x80)
    return out
}

const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]

function chunk(type: string, body: number[]): number[] {
    return [...Buffer.from(type, 'latin1'), ...u32(body.length), ...body]
}

function trackChunk(events: Ev[], name: string | null, end: number): number[] {
    const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order)
    const body: number[] = []
    let at = 0
    if (name !== null) {
        const bytes = [...Buffer.from(name, 'utf8')]
        body.push(0, 0xff, 0x03, ...vlq(bytes.length), ...bytes)
    }
    for (const e of sorted) {
        body.push(...vlq(Math.max(0, e.tick - at)), ...e.data)
        at = Math.max(at, e.tick)
    }
    body.push(...vlq(Math.max(0, end - at)), 0xff, 0x2f, 0x00)
    return chunk('MTrk', body)
}

/** a type 1 file: the conductor track, then each track */
function smf(ppq: number, conductor: Ev[], tracks: { name: string; events: Ev[] }[], end: number): Uint8Array {
    const head = chunk('MThd', [0, 1, 0, tracks.length + 1, (ppq >> 8) & 0xff, ppq & 0xff])
    return new Uint8Array([...head, ...trackChunk(conductor, null, end), ...tracks.flatMap((t) => trackChunk(t.events, t.name, end))])
}

const velocity = (vol: number): number => Math.max(1, Math.min(127, Math.round(127 * vol)))

/** what a synth instrument of the default palette is written as: its nearest GM program, a drum's key */
const NEAREST: Readonly<Record<string, number>> = {
    lead: 80, lead25: 80, flute: 73, ocarina: 79, reed: 71, keys: 4, glock: 9, cello: 42, bell: 14, pluck: 45, arp: 81, harmony: 81,
    pad: 89, strings: 48, brass: 61, bass: 33, bassPulse: 38, bassSaw: 39, sub: 38,
}
const NEAREST_DRUM: Readonly<Record<string, number>> = { kick: 36, snare: 38, clap: 39, hat: 42, openhat: 46, crash: 49, tom: 45, shaker: 70 }

/** a note as the file writes it: a drum on channel 10 at its key, else a program */
function gmOf(name: string, inst: InstrumentDef | undefined, drum: boolean): { drum: true; key: number; kit: number } | { drum: false; program: number } {
    if (inst?.gm) return inst.gm.drum !== undefined ? { drum: true, key: inst.gm.drum, kit: inst.gm.program } : { drum: false, program: inst.gm.program }
    if (drum || inst?.osc === 'noise') return { drum: true, key: inst?.midi ?? NEAREST_DRUM[name] ?? 38, kit: 0 }
    return { drum: false, program: inst?.midi ?? NEAREST[name] ?? 80 }
}

const PPQ = 480

/** the whole score as a .mid: each score track a MIDI track, the sections' tempos and meters on the conductor track,
 *  the score's time from its first section on; a note past the stop is cut there */
export function scoreMidi(score: CompiledScore): Uint8Array {
    const secs = score.sections
    // each section's first tick, the score clock starting at the first section
    const starts: { at: number; tick: number; bpm: number }[] = []
    let tick = 0
    for (const s of secs) {
        starts.push({ at: s.at, tick, bpm: s.bpm })
        tick += Math.round((s.seconds * s.bpm * PPQ) / 60)
    }
    const tickOf = (time: number): number => {
        let k = 0
        while (k + 1 < starts.length && starts[k + 1]!.at <= time + 1e-9) k++
        const s = starts[k] ?? { at: SCORE_LEAD, tick: 0, bpm: 120 }
        return Math.max(0, s.tick + Math.round(((time - s.at) * s.bpm * PPQ) / 60))
    }
    const stop = score.stop ?? Number.POSITIVE_INFINITY
    const end = Math.min(tick, tickOf(stop))
    const conductor: Ev[] = []
    let meter = 0
    let bpm = 0
    for (const [i, s] of secs.entries()) {
        const t = starts[i]!.tick
        if (s.bpm !== bpm) conductor.push({ tick: t, order: 1, data: [0xff, 0x51, 0x03, ...u32(Math.round(60_000_000 / s.bpm)).slice(1)] })
        if (s.meter !== meter) conductor.push({ tick: t, order: 1, data: [0xff, 0x58, 0x04, s.meter, 2, 24, 8] })
        bpm = s.bpm
        meter = s.meter
    }
    const byTrack = new Map<string, ScheduledNote[]>()
    for (const n of score.notes) {
        if (n.time >= stop) continue
        byTrack.set(n.track, [...(byTrack.get(n.track) ?? []), n])
    }
    let next = 0
    const tracks = [...byTrack.entries()].map(([name, notes]) => {
        const channel = next === 9 ? ++next : next
        next = Math.min(15, channel + 1)
        const events: Ev[] = []
        const program = new Map<number, number>()
        for (const n of notes) {
            const inst = score.instruments[n.instrument]
            const g = gmOf(n.instrument, inst, n.midi === null)
            const ch = g.drum ? 9 : channel
            const want = g.drum ? g.kit : g.program
            const a = tickOf(n.time)
            if (program.get(ch) !== want && !(g.drum && want === 0 && !program.has(ch))) events.push({ tick: a, order: 1, data: [0xc0 | ch, want] })
            program.set(ch, want)
            const key = g.drum ? g.key : n.midi!
            const b = Math.max(a + 1, Math.min(end, tickOf(Math.min(stop, n.time + n.dur))))
            events.push({ tick: a, order: 2, data: [0x90 | ch, key, velocity(n.vol)] })
            events.push({ tick: b, order: 0, data: [0x80 | ch, key, 0] })
        }
        return { name, events }
    })
    return smf(PPQ, conductor, tracks, end)
}

/** the clock a stem is written at: 120 bpm, so a tick is 1/1920 s */
const STEM_PPQ = 960
const STEM_TPS = (120 * STEM_PPQ) / 60

/** one GM instrument's notes as a .mid at a fixed clock, its time the render's (lead counted), cut at `end` seconds */
export function stemMidi(notes: readonly ScheduledNote[], v: { program: number; drum?: number }, end: number): Uint8Array {
    const ch = v.drum !== undefined ? 9 : 0
    const t = (s: number): number => Math.round(Math.min(s, end) * STEM_TPS)
    const events: Ev[] = [{ tick: 0, order: 1, data: [0xc0 | ch, v.program] }]
    for (const n of notes) {
        if (n.time >= end) continue
        const key = v.drum ?? n.midi ?? 60
        const a = t(n.time)
        events.push({ tick: a, order: 2, data: [0x90 | ch, key, velocity(n.vol)] })
        events.push({ tick: Math.max(a + 1, t(n.time + n.dur)), order: 0, data: [0x80 | ch, key, 0] })
    }
    const conductor: Ev[] = [{ tick: 0, order: 1, data: [0xff, 0x51, 0x03, ...u32(500_000).slice(1)] }]
    return smf(STEM_PPQ, conductor, [{ name: 'stem', events }], t(end))
}
