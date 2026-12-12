// a trailer's score: its `code` block and `play` lines made one module, each section's tracks read in the pattern
// grammar and timed at the section's own tempo, into the notes the synth plays. A track's instrument, volume and held
// note carry across sections. The module is loaded synchronously (require), so a check reads every error at its line
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Score, SCORE_LEAD, type Section, type TrailerError } from '../grammar.ts'
import { gm, gmName } from './gm.ts'
import { INST } from './palette.ts'
import { host } from '../host.ts'
import { type InstrumentDef, parsePattern, type RowEvent } from './pattern.ts'

export interface ScheduledNote {
    track: string
    /** the grid row it starts on, counted over the whole score */
    row: number
    rows: number
    /** null for a drum hit, which plays its instrument's `pitch` */
    midi: number | null
    instrument: string
    /** 0..1, the v modifier times the track volume */
    vol: number
    /** the track's note before, for glide */
    from: number | null
    /** seconds from the render's start, its lead counted */
    time: number
    dur: number
}

export interface CompiledScore {
    instruments: Record<string, InstrumentDef>
    reverb?: { seconds: number; mix: number }
    /** every note sorted by time */
    notes: ScheduledNote[]
    /** the score's length, its lead counted */
    seconds: number
    /** where it cuts dead, its lead counted; null: it rings out */
    stop: number | null
    /** each section's span in the render, its lead counted */
    sections: { name: string; at: number; seconds: number; notes: number; bpm: number; meter: number }[]
}

const here = import.meta.dir
// the helpers every `code` block and `play` line reads without importing them
const PRELUDE = [
    `import { arp, bass, chart, chords, mel, midiToNote, parseChord, rep, seq, transpose, voice } from ${JSON.stringify(join(here, 'compose.ts'))}`,
    `import { additive, INST, KIT } from ${JSON.stringify(join(here, 'palette.ts'))}`,
    `import { gm } from ${JSON.stringify(join(here, 'gm.ts'))}`,
    "const rest = (n: number): string => Array.from({ length: n }, () => '-').join(' ')",
    'export const __plays: (() => unknown)[] = []',
    'const __play = (i: number, f: () => unknown): void => void (__plays[i] = f)',
]

type Play = Section['plays'][number]

/** the score as one module: the prelude, the code block, each play as a function; `lineOf` maps its lines to the file's */
export function scoreModule(s: Score, sections: readonly Section[]): { text: string; lineOf: number[]; plays: Play[] } {
    const out: string[] = []
    const lineOf: number[] = []
    const push = (text: string, line: number): void => {
        out.push(text)
        lineOf.push(line)
    }
    for (const l of PRELUDE) push(l, s.line)
    // the code's lines from its own line on, the blank ones kept: a template string may hold one
    for (const [i, l] of (s.code?.text.split('\n') ?? []).entries()) if (i >= (s.code?.line ?? 0)) push(l, i + 1)
    const plays = sections.flatMap((sec) => sec.plays)
    plays.forEach((pl, i) => {
        // a plain quoted string is a melody
        const expr = /^"[^"\\]*"$/.test(pl.expr) ? `mel(${pl.expr})` : pl.expr
        const [first, ...more] = expr.split('\n')
        push(`__play(${i}, () => (${first ?? ''}`, pl.line)
        for (const [k, l] of more.entries()) push(l, pl.line + 1 + k)
        push('))', pl.line)
    })
    return { text: `${out.join('\n')}\n`, lineOf, plays }
}

/** the module's line a load error names: a syntax error carries its place, a throw at the top level its stack */
function errorLine(e: unknown, file: string): number | null {
    const errs = (e as { errors?: { position?: { line?: number } }[] }).errors
    const pos = errs?.[0]?.position?.line ?? (e as { position?: { line?: number } }).position?.line
    if (pos !== undefined) return pos
    const m = new RegExp(`${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`).exec((e as Error).stack ?? '')
    return m ? Number(m[1]) : null
}

const firstLine = (e: unknown): string => {
    const errs = (e as { errors?: unknown[] }).errors
    return String(errs?.[0] ?? e).split('\n')[0]!.replace(/^(BuildMessage|Error): /, '')
}

/** the file a score's module text is kept in */
export const scoreModuleFile = (text: string, dir: string): string => join(dir, `${Bun.hash(text).toString(36)}.ts`)

/** the score's notes, or every error on its line; `dir` keeps the module files, each named by its text */
export function compileScore(s: Score, sections: readonly Section[], dir: string): { score: CompiledScore | null; errors: TrailerError[] } {
    const errors: TrailerError[] = []
    const { text, lineOf, plays } = scoreModule(s, sections)
    mkdirSync(dir, { recursive: true })
    const file = scoreModuleFile(text, dir)
    if (!existsSync(file)) writeFileSync(file, text)
    let mod: { instruments?: unknown; __plays: (() => unknown)[] }
    try {
        mod = require(file)
    } catch (e) {
        const at = errorLine(e, file)
        const line = at !== null ? (lineOf[at - 1] ?? s.line) : (s.code?.line ?? s.line)
        return { score: null, errors: [{ line, message: `the score's TypeScript fails: ${firstLine(e)}` }] }
    }
    const instruments = mod.instruments ?? INST
    if (typeof instruments !== 'object' || instruments === null)
        return { score: null, errors: [{ line: s.code?.line ?? s.line, message: 'the code block\'s instruments is no record: export const instruments = { … }' }] }
    const inst: Record<string, InstrumentDef> = { ...(instruments as Record<string, InstrumentDef>) }
    const names = (): string => `${Object.keys(inst).filter((k) => !gmName(k)).join(', ')}, or gm:<name> (${host().soundCommand} gm)`
    // a `gm:<name>` track or drum is the General MIDI instrument of that name
    for (const name of [...s.tracks.map((tr) => tr.instrument), ...Object.values(s.drums), ...sections.flatMap((sec) => Object.values(sec.drums))]) {
        const g = gmName(name)
        if (g === null || inst[name]) continue
        try {
            inst[name] = gm(g)
        } catch {
            // an unknown name stays missing: the checks below name it at its line
        }
    }
    const values = new Map(plays.map((pl, i) => [pl, mod.__plays[i]]))

    const tracks = s.tracks
    for (const tr of tracks) if (!inst[tr.instrument]) errors.push({ line: tr.line, message: `track ${tr.name}: no instrument ${tr.instrument} (${names()})` })
    for (const [letter, name] of Object.entries(s.drums)) if (!inst[name]) errors.push({ line: s.line, message: `drums ${letter}=${name}: no instrument ${name} (${names()})` })

    const state = new Map(tracks.map((tr) => [tr.name, { instrument: tr.instrument, vol: 15, open: [] as ScheduledNote[], prev: null as number | null }]))
    const notes: ScheduledNote[] = []
    const spans: CompiledScore['sections'] = []
    let row0 = 0
    const close = (st: { open: ScheduledNote[] }, time: number, row: number): void => {
        for (const n of st.open) {
            n.dur = time - n.time
            n.rows = row - n.row
        }
        st.open = []
    }
    for (const sec of sections) {
        const { bpm, grid, meter } = sec.clock ?? s.clock
        const rowsExact = (sec.seconds * bpm * grid) / 60
        const rows = Math.round(rowsExact)
        const spr = 60 / bpm / grid
        const bars = (n: number): string => `${+(n / grid / meter).toFixed(3)} bars`
        const before = notes.length
        spans.push({ name: sec.name, at: SCORE_LEAD + sec.at, seconds: sec.seconds, notes: 0, bpm, meter })
        if (Math.abs(rowsExact - rows) > 1e-6) {
            errors.push({ line: sec.line, message: `section ${sec.name}: ${+sec.seconds.toFixed(4)} s is ${+rowsExact.toFixed(3)} rows of its grid (${grid} a beat), never a whole number` })
            continue
        }
        if (s.stop && sec.at >= s.stop.at - 1e-9 && sec.plays.length > 0) {
            for (const pl of sec.plays) errors.push({ line: pl.line, message: `play ${pl.track}: section ${sec.name} starts after the score stops (line ${s.stop.line}), so it is never heard` })
            continue
        }
        const drums = { ...s.drums, ...sec.drums }
        for (const [letter, name] of Object.entries(sec.drums)) if (!inst[name]) errors.push({ line: sec.line, message: `drums ${letter}=${name}: no instrument ${name} (${names()})` })
        const byTrack = new Map<string, { line: number; text: string }>()
        for (const pl of sec.plays) {
            let v: unknown
            try {
                v = values.get(pl)?.()
            } catch (e) {
                errors.push({ line: pl.line, message: `play ${pl.track}: ${firstLine(e)}` })
                continue
            }
            if (pl.track === '*') {
                if (typeof v !== 'object' || v === null || Object.values(v).some((x) => typeof x !== 'string')) {
                    errors.push({ line: pl.line, message: 'play * wants a record of tracks, each its rows as text' })
                    continue
                }
                for (const [k, x] of Object.entries(v as Record<string, string>)) {
                    if (!state.has(k)) errors.push({ line: pl.line, message: `play *: no track ${k} (${tracks.map((x) => x.name).join(', ')})` })
                    else if (byTrack.has(k)) errors.push({ line: pl.line, message: `play *: section ${sec.name} already plays ${k}` })
                    else byTrack.set(k, { line: pl.line, text: x })
                }
            } else if (typeof v !== 'string') errors.push({ line: pl.line, message: `play ${pl.track}: wants its rows as text, got ${typeof v}` })
            else if (byTrack.has(pl.track)) errors.push({ line: pl.line, message: `play ${pl.track}: section ${sec.name} already plays it` })
            else byTrack.set(pl.track, { line: pl.line, text: v })
        }
        for (const tr of tracks) {
            const st = state.get(tr.name)!
            const src = byTrack.get(tr.name)
            let events: RowEvent[]
            try {
                events = src ? parsePattern(src.text, drums) : Array.from({ length: rows }, (): RowEvent => ({ row: { kind: 'off' } }))
            } catch (e) {
                errors.push({ line: src!.line, message: `play ${tr.name}: ${firstLine(e)}` })
                continue
            }
            if (events.length !== rows) {
                errors.push({ line: src!.line, message: `play ${tr.name}: ${events.length} rows, ${bars(events.length)}; section ${sec.name} is ${rows} rows, ${bars(rows)}` })
                continue
            }
            events.forEach((ev, r) => {
                const time = SCORE_LEAD + sec.at + r * spr
                if (ev.instrument !== undefined) {
                    if (!inst[ev.instrument]) errors.push({ line: src!.line, message: `play ${tr.name}: no instrument ${ev.instrument} (${names()})` })
                    st.instrument = ev.instrument
                }
                if (ev.vol !== undefined) st.vol = Math.max(0, Math.min(15, ev.vol))
                const k = ev.row
                if (k.kind === 'hold') return
                close(st, time, row0 + r)
                if (k.kind === 'off') return
                const vol = (st.vol / 15) * tr.volume
                if (k.kind === 'drum') st.open = [{ track: tr.name, row: row0 + r, rows: 1, midi: null, instrument: drums[k.letter] ?? st.instrument, vol, from: null, time, dur: spr }]
                else {
                    const one = (midi: number, from: number | null): ScheduledNote => ({ track: tr.name, row: row0 + r, rows: 1, midi, instrument: st.instrument, vol, from, time, dur: spr })
                    st.open = [one(k.midi, st.prev), ...(k.chord ?? []).map((m) => one(m, null))]
                    st.prev = k.midi
                }
                notes.push(...st.open)
            })
        }
        spans.at(-1)!.notes = notes.length - before
        row0 += rows
    }
    const last = sections.at(-1)
    const seconds = SCORE_LEAD + (last ? last.at + last.seconds : 0)
    for (const st of state.values()) close(st, seconds, row0)
    if (errors.length > 0) return { score: null, errors: dedupe(errors) }
    notes.sort((a, b) => a.time - b.time)
    return { score: { instruments: inst, ...(s.reverb ? { reverb: s.reverb } : {}), notes, seconds, stop: s.stop ? SCORE_LEAD + s.stop.at : null, sections: spans }, errors: [] }
}

const dedupe = (es: TrailerError[]): TrailerError[] => [...new Map(es.map((e) => [`${e.line} ${e.message}`, e])).values()]
