// the house generators as presets of the one sound run: each short form of a .trailer (`voice "<line>"`,
// `sfx "<prompt>"`, `music "<prompt>"`, `music <file>.mid`) becomes the `sk sound` command that makes it, every input
// written in its words, so the key holds the voice, the seed and the length (and a .mid's soundfont)
import { DEFAULT_VOICE, isRecord, standinOf, type TrailerSoundInput, type TrailerVoice, voiceOf, type VoiceTweak } from './brand.ts'
import type { SoundRun } from '../grammar.ts'
import { ELEVEN_MODEL } from './eleven.ts'
import type { TakeEdit } from './takes.ts'
import { fluidIdentity } from './fluid.ts'
import { host } from '../host.ts'

/** what a line of the trailer asks for */
export interface SoundAsk {
    kind: 'voice' | 'sfx' | 'music'
    /** the line read, the prompt, or a .mid file */
    text: string
    /** a retake: another seed is another take (default 1) */
    seed?: number
    /** voice: a voice of the brand; music: the engine */
    by?: string
    /** seconds made: an sfx's length, a music's length */
    for?: number
    /** sfx: its first hit alone */
    hit?: boolean
    /** music: what its cue covers */
    seconds?: number
}

export const SFX_SECONDS = 2
export const MUSIC_ENGINES = ['stable-audio', 'ace-step'] as const

const q = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`
const num = (n: number): string => String(+n.toFixed(3))
const isMidi = (w: string): boolean => /\.midi?$/i.test(w)

/** a music cue's length as the generator makes it: rounded up to 30 s, so a small edit of the cut makes nothing again */
export const musicSeconds = (s: number | undefined): number => Math.min(300, Math.max(30, Math.ceil((s ?? 0) / 30) * 30))

/** the flags that name a voice for `sk sound voice` */
export function voiceFlags(v: TrailerVoice): { flags: string[]; reads: string[] } {
    const opt = (k: string, x: string | number | undefined): string[] => (x === undefined ? [] : [`--${k}`, typeof x === 'number' ? num(x) : q(x)])
    if ('eleven' in v)
        return { flags: ['--eleven', q(v.eleven), '--model', q(v.model ?? ELEVEN_MODEL), ...opt('stability', v.stability), ...opt('similarity', v.similarity), ...opt('speed', v.speed), ...opt('language', v.language)], reads: [] }
    if ('clone' in v) {
        const txt = v.clone.replace(/\.[a-z0-9]+$/i, '.txt')
        return { flags: ['--clone', q(v.clone), ...opt('transcript', v.transcript), ...opt('engine', v.engine), ...opt('language', v.language)], reads: v.transcript === undefined ? [v.clone, txt] : [v.clone] }
    }
    if (isRecord(v)) throw new Error(`${v.record}'s voice has no flags: a line reads his take (--take) or its standin`)
    return { flags: ['--design', q(v.design), ...opt('design-line', v.line), ...opt('design-seed', v.seed), ...opt('engine', v.engine), ...opt('language', v.language)], reads: [] }
}

/** his take of a line's words (repo relative) and how far he dragged it, or null: what a recorded voice reads
 *  (takes.ts takeOf) */
export type TakeFinder = (voice: string, text: string) => Take | null
export type Take = { path: string } & TakeEdit

/** a line of a recorded voice: his take when he made one and the voice plays takes, else who stands in for him;
 *  `kept` is his take whether it plays or not */
export function recordedLine(a: Pick<SoundAsk, 'by' | 'text'>, brand: TrailerSoundInput | undefined, takes: TakeFinder | undefined): { voice: string; who: string; on: boolean; kept: Take | null; take: Take | null; tweak: VoiceTweak | undefined; standin: { name: string | undefined; voice: TrailerVoice } } | null {
    const voice = voiceOf(brand, a.by)
    if (!isRecord(voice)) return null
    const name = a.by ?? DEFAULT_VOICE
    const on = voice.takes !== false
    const kept = takes?.(name, a.text) ?? null
    return { voice: name, who: voice.record, on, kept, take: on ? kept : null, tweak: voice.tweak, standin: standinOf(brand, voice, name) }
}

/** the run its standin makes for a line of a recorded voice, whether it plays or not: the paid line kept beside his
 *  take, so a switch back costs nothing */
export function standinPreset(a: SoundAsk, brand: TrailerSoundInput | undefined): SoundRun | null {
    const voice = voiceOf(brand, a.by)
    if (!isRecord(voice)) return null
    const s = standinOf(brand, voice, a.by ?? DEFAULT_VOICE)
    return voicePreset(a, s.voice, brand)
}

/** how a take is levelled (audio.ts finishVoice), in its words as a comment: a new leveller makes every take again */
export const TAKE_LEVEL = 'level 3'

/** his take of a line as a made sound, its masks silent, placed at his offset, levelled, disguised by the voice's
 *  `tweak`: the build's run, and the hub's the moment it lands or he edits it */
export const takeRun = (text: string, take: Take, tweak?: VoiceTweak): SoundRun => {
    const tw = tweakWords(tweak)
    return {
        cmd: [`${host().soundCommand} voice`, q(text), '--take', q(take.path), ...(take.offset !== null ? [`--offset=${num(take.offset)}`] : []), ...(take.mask.length > 0 ? ['--mask', take.mask.map(([a, b]) => `${num(a)}-${num(b)}`).join(',')] : []), ...(tw ? ['--tweak', tw] : []), '--out {out}', `# ${TAKE_LEVEL}`].join(' '),
        reads: [take.path],
        light: true,
    }
}

/** a tweak in its flag's words, `pitch=-1.5,formant=0`; none when it moves nothing */
export function tweakWords(t: VoiceTweak | undefined): string | null {
    const pitch = t?.pitch ?? 0
    const formant = t?.formant ?? 0
    return pitch === 0 && formant === 0 ? null : `pitch=${num(pitch)},formant=${num(formant)}`
}

/** `--tweak pitch=-1.5,formant=0.5` as a tweak, in semitones */
export function tweakOf(words: string | undefined): VoiceTweak {
    if (words === undefined || words.trim() === '') return {}
    const out: VoiceTweak = {}
    for (const w of words.split(',')) {
        const m = /^\s*(pitch|formant)=(-?[\d.]+)\s*$/.exec(w)
        if (!m) throw new Error(`--tweak takes pitch=<semitones>,formant=<semitones>; got ${w}`)
        const v = Number(m[2])
        if (Math.abs(v) > 12) throw new Error(`--tweak ${m[1]} ${v}: at most 12 semitones either way`)
        out[m[1] as 'pitch' | 'formant'] = v
    }
    return out
}

/** `--mask 0.01-0.12,1.5-1.6` as ranges */
export function maskOf(words: string | undefined): [number, number][] {
    if (words === undefined || words.trim() === '') return []
    return words.split(',').map((w) => {
        const m = /^\s*([\d.]+)-([\d.]+)\s*$/.exec(w)
        if (!m) throw new Error(`--mask takes ranges in seconds, a-b,c-d; got ${w}`)
        return [Number(m[1]), Number(m[2])] as [number, number]
    })
}

/** a line read by a voice that speaks */
function voicePreset(a: SoundAsk, voice: TrailerVoice, brand: TrailerSoundInput | undefined): SoundRun {
    // the comfy-ts folder is in the words, so another folder makes the sound again
    const folder = ('comfy' in voice ? voice.comfy : undefined) ?? brand?.comfy
    const comfy = folder ? ['--comfy', q(folder)] : []
    const v = voiceFlags(voice)
    return { cmd: [`${host().soundCommand} voice`, q(a.text), ...v.flags, ...('eleven' in voice ? [] : comfy), '--seed', String(a.seed ?? 1), '--out {out}'].join(' '), ...(v.reads.length ? { reads: v.reads } : {}), remote: true }
}

/** the run that makes what the line asks for; `fluid` the machine's fluidsynth and soundfont, a suite's words */
export function presetOf(a: SoundAsk, brand: TrailerSoundInput | undefined, takes?: TakeFinder, fluid: () => string = fluidIdentity): SoundRun {
    const seed = ['--seed', String(a.seed ?? 1)]
    // the comfy-ts folder is in the words, so another folder makes the sound again
    const comfy = brand?.comfy ? ['--comfy', q(brand.comfy)] : []
    if (a.kind === 'voice') {
        const rec = recordedLine(a, brand, takes)
        // his take is trimmed and levelled like any line, on this machine; no take yet, or takes off: the standin
        if (rec?.take) return takeRun(a.text, rec.take, rec.tweak)
        return voicePreset(a, rec ? rec.standin.voice : voiceOf(brand, a.by), brand)
    }
    if (a.kind === 'sfx') return { cmd: [`${host().soundCommand} sfx`, q(a.text), '--seconds', num(a.for ?? SFX_SECONDS), ...seed, ...(a.hit ? ['--hit'] : []), ...comfy, '--out {out}'].join(' '), remote: true }
    // the soundfont and fluidsynth are in the words as a comment: another one renders the file again
    if (isMidi(a.text)) return { cmd: `${host().soundCommand} midi ${q(a.text)} --out {out} # fluid ${new Bun.CryptoHasher('sha1').update(fluid()).digest('hex').slice(0, 12)}`, reads: [a.text] }
    const engine = a.by ?? 'stable-audio'
    if (!(MUSIC_ENGINES as readonly string[]).includes(engine)) throw new Error(`music by ${engine}: the engines are ${MUSIC_ENGINES.join(', ')}`)
    return { cmd: [`${host().soundCommand} music`, q(a.text), '--engine', engine, '--seconds', num(a.for ?? musicSeconds(a.seconds)), ...seed, ...comfy, '--out {out}'].join(' '), remote: true }
}

/** a paid run: the characters its line costs, else null */
export function paidChars(r: SoundRun, text: string): number | null {
    return r.cmd.includes(' --eleven ') ? text.length : null
}
