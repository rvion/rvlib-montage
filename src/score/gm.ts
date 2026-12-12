// the General MIDI instruments a score track plays through the soundfont: the 128 programs and the drum keys by name,
// and `gm()`, the instrument data a `gm:<name>` track or a code block names. Pure: FluidSynth renders them (gm-render.ts)
import type { InstrumentDef } from './pattern.ts'
import { host } from '../host.ts'

/** the 128 programs in order, each a short kebab name */
export const GM_PROGRAMS = [
    'acoustic-grand', 'bright-acoustic', 'electric-grand', 'honky-tonk', 'electric-piano-1', 'electric-piano-2', 'harpsichord', 'clavinet',
    'celesta', 'glockenspiel', 'music-box', 'vibraphone', 'marimba', 'xylophone', 'tubular-bells', 'dulcimer',
    'drawbar-organ', 'percussive-organ', 'rock-organ', 'church-organ', 'reed-organ', 'accordion', 'harmonica', 'tango-accordion',
    'nylon-guitar', 'steel-guitar', 'jazz-guitar', 'clean-guitar', 'muted-guitar', 'overdrive-guitar', 'distortion-guitar', 'guitar-harmonics',
    'acoustic-bass', 'finger-bass', 'pick-bass', 'fretless-bass', 'slap-bass-1', 'slap-bass-2', 'synth-bass-1', 'synth-bass-2',
    'violin', 'viola', 'cello', 'contrabass', 'tremolo-strings', 'pizzicato-strings', 'harp', 'timpani',
    'strings', 'slow-strings', 'synth-strings-1', 'synth-strings-2', 'choir-aahs', 'voice-oohs', 'synth-choir', 'orchestra-hit',
    'trumpet', 'trombone', 'tuba', 'muted-trumpet', 'french-horn', 'brass-section', 'synth-brass-1', 'synth-brass-2',
    'soprano-sax', 'alto-sax', 'tenor-sax', 'baritone-sax', 'oboe', 'english-horn', 'bassoon', 'clarinet',
    'piccolo', 'flute', 'recorder', 'pan-flute', 'blown-bottle', 'shakuhachi', 'whistle', 'ocarina',
    'square-lead', 'saw-lead', 'calliope-lead', 'chiff-lead', 'charang-lead', 'voice-lead', 'fifths-lead', 'bass-lead',
    'new-age-pad', 'warm-pad', 'polysynth-pad', 'choir-pad', 'bowed-pad', 'metallic-pad', 'halo-pad', 'sweep-pad',
    'rain-fx', 'soundtrack-fx', 'crystal-fx', 'atmosphere-fx', 'brightness-fx', 'goblins-fx', 'echoes-fx', 'sci-fi-fx',
    'sitar', 'banjo', 'shamisen', 'koto', 'kalimba', 'bagpipe', 'fiddle', 'shanai',
    'tinkle-bell', 'agogo', 'steel-drums', 'woodblock', 'taiko-drum', 'melodic-tom', 'synth-drum', 'reverse-cymbal',
    'guitar-fret-noise', 'breath-noise', 'seashore', 'bird-tweet', 'telephone-ring', 'helicopter', 'applause', 'gunshot',
] as const

/** the drum keys of channel 10 (35 to 81), by name */
export const GM_DRUMS: Readonly<Record<string, number>> = {
    'kick-2': 35, kick: 36, 'side-stick': 37, snare: 38, clap: 39, 'electric-snare': 40, 'low-floor-tom': 41, 'closed-hat': 42,
    'high-floor-tom': 43, 'pedal-hat': 44, 'low-tom': 45, 'open-hat': 46, 'low-mid-tom': 47, 'high-mid-tom': 48, crash: 49, 'high-tom': 50,
    ride: 51, china: 52, 'ride-bell': 53, tambourine: 54, splash: 55, cowbell: 56, 'crash-2': 57, vibraslap: 58,
    'ride-2': 59, 'high-bongo': 60, 'low-bongo': 61, 'mute-high-conga': 62, 'open-high-conga': 63, 'low-conga': 64, 'high-timbale': 65, 'low-timbale': 66,
    'high-agogo': 67, 'low-agogo': 68, cabasa: 69, maracas: 70, 'short-whistle': 71, 'long-whistle': 72, 'short-guiro': 73, 'long-guiro': 74,
    claves: 75, 'high-woodblock': 76, 'low-woodblock': 77, 'mute-cuica': 78, 'open-cuica': 79, 'mute-triangle': 80, 'open-triangle': 81,
}

/** the drum kits of bank 128 by program: standard 0, room 8, power 16, electronic 24, 808 25, jazz 32, brush 40, orchestra 48 */
export const GM_KITS = { standard: 0, room: 8, power: 16, electronic: 24, tr808: 25, jazz: 32, brush: 40, orchestra: 48 } as const

/** a GM program or a drum of a kit */
export interface GmVoice {
    program: number
    /** a drum: its key on channel 10, `program` its kit */
    drum?: number
}

export interface GmOptions {
    /** 0..1, default 0.8 */
    vol?: number
    pan?: number
    reverb?: number
    /** a drum's kit: a number or a name of GM_KITS */
    kit?: number | keyof typeof GM_KITS
}

/** a program or a drum by name or number: `acoustic-grand`, 48, `kick`; null when no such name */
export function gmVoice(name: string | number, kit: GmOptions['kit'] = 0): GmVoice | null {
    const k = typeof kit === 'number' ? kit : GM_KITS[kit]
    if (typeof name === 'number' || /^\d+$/.test(name)) {
        const n = Number(name)
        return Number.isInteger(n) && n >= 0 && n < 128 ? { program: n } : null
    }
    const p = (GM_PROGRAMS as readonly string[]).indexOf(name)
    if (p >= 0) return { program: p }
    const d = GM_DRUMS[name]
    return d === undefined || k === undefined ? null : { program: k, drum: d }
}

/** the instrument a track plays through the soundfont: `gm('strings', { vol: 0.7, pan: -0.3 })`, `gm(48)`, `gm('kick', { kit: 'brush' })` */
export function gm(name: string | number, o: GmOptions = {}): InstrumentDef {
    const v = gmVoice(name, o.kit)
    if (!v) throw new Error(`gm ${name}: no General MIDI program or drum of that name (${host().soundCommand} gm lists them)`)
    return {
        osc: 'gm',
        gm: v,
        vol: o.vol ?? 0.8,
        env: { a: 0, d: 0, s: 1, r: 0 },
        ...(o.pan !== undefined ? { pan: o.pan } : {}),
        ...(o.reverb !== undefined ? { reverb: o.reverb } : {}),
    }
}

/** the GM name an instrument name `gm:<name>` holds, else null */
export const gmName = (instrument: string): string | null => (instrument.startsWith('gm:') ? instrument.slice(3) : null)

/** the programs and drums as lines: what `sk sound gm` prints */
export function gmTable(): string[] {
    const rows = GM_PROGRAMS.map((n, i) => `${String(i).padStart(3)} ${n}`)
    const drums = Object.entries(GM_DRUMS).map(([n, k]) => `${String(k).padStart(3)} ${n}`)
    const kits = Object.entries(GM_KITS).map(([n, k]) => `${String(k).padStart(3)} ${n}`)
    return ['programs (track x gm:<name>, gm(<name or number>)):', ...rows, '', 'drums (drums k=gm:<name>, gm(<name>, { kit })):', ...drums, '', 'kits (gm(<drum>, { kit: <name or number> })):', ...kits]
}
