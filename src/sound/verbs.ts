// the sound verbs, one function each, the same whichever command line calls them: a voice line, a sound effect, a
// music bed, a MIDI file through the soundfont, a sound measured, the General MIDI names, the ElevenLabs credits. Each
// writes `out` and says its measures; a cut's `voice`, `sfx` and `music` words run them through its sound cache
import { resolve } from 'node:path'
import { host } from '../host.ts'
import type { TrailerSoundInput } from './brand.ts'

type Say = (line: string) => void
interface Where {
    root: string
    cwd: string
    say: Say
}

/** the brand's sound section, when the repo has a brand */
async function brandSound(root: string): Promise<TrailerSoundInput | undefined> {
    const b = await host().loadBrand(root)
    if (typeof b === 'string') throw new Error(b)
    return b?.trailer
}

/** `out`, which every making verb needs */
function outOf(out: string | undefined): string {
    if (out === undefined) throw new Error('--out <file>: the file it writes')
    return out
}

/** a number flag, `fallback` when it is not given */
export const num = (name: string, v: string | undefined, fallback: number): number => {
    if (v === undefined) return fallback
    const n = Number(v)
    if (!Number.isFinite(n)) throw new Error(`${name} takes a number, got ${v}`)
    return n
}

const strip = <T extends Record<string, unknown>>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

export interface VoiceFlags {
    text: string
    by?: string
    eleven?: string
    model?: string
    stability?: string
    similarity?: string
    speed?: string
    clone?: string
    transcript?: string
    design?: string
    designLine?: string
    designSeed?: string
    engine?: string
    language?: string
    comfy?: string
    seed?: string
    take?: string
    offset?: string
    mask?: string
    tweak?: string
    out?: string
}

/** one spoken line: ElevenLabs, comfy-ts cloning a clip or a designed voice, or a recording of one's own */
export async function soundVoice(w: Where, f: VoiceFlags): Promise<void> {
    const [{ genVoice, genTake }, { voiceOf, isRecord, standinOf, DEFAULT_VOICE }] = await Promise.all([import('./gen.ts'), import('./brand.ts')])
    const given = [f.eleven, f.clone, f.design, f.take].filter((x) => x !== undefined).length
    if (given > 1) throw new Error('one voice: --eleven, --clone, --design or --take')
    if (f.take !== undefined) {
        const { maskOf, tweakOf } = await import('./presets.ts')
        return genTake({ take: resolve(w.root, f.take), offset: f.offset === undefined ? null : num('--offset', f.offset, 0), mask: maskOf(f.mask), tweak: tweakOf(f.tweak), out: resolve(w.cwd, outOf(f.out)), say: w.say })
    }
    const brand = await brandSound(w.root)
    const n = (k: string, v: string | undefined): number | undefined => (v === undefined ? undefined : num(k, v, 0))
    const lang = f.language !== undefined ? { language: f.language } : {}
    const eng = f.engine !== undefined ? { engine: f.engine } : {}
    let voice
    if (f.eleven !== undefined) voice = { eleven: f.eleven, ...(f.model ? { model: f.model } : {}), ...strip({ stability: n('--stability', f.stability), similarity: n('--similarity', f.similarity), speed: n('--speed', f.speed) }), ...lang }
    else if (f.clone !== undefined) voice = { clone: f.clone, ...(f.transcript !== undefined ? { transcript: f.transcript } : {}), ...eng, ...lang }
    else if (f.design !== undefined) voice = { design: f.design, ...(f.designLine !== undefined ? { line: f.designLine } : {}), ...strip({ seed: n('--design-seed', f.designSeed) }), ...eng, ...lang }
    else {
        // a recorded voice says its line through its standin here: the take comes by --take
        const v = voiceOf(brand, f.by)
        voice = isRecord(v) ? standinOf(brand, v, f.by ?? DEFAULT_VOICE).voice : v
    }
    const own = 'comfy' in voice && typeof voice.comfy === 'string' ? voice.comfy : undefined
    await genVoice({ root: w.root, text: f.text, voice, seed: num('--seed', f.seed, 1), comfy: f.comfy ?? own ?? brand?.comfy, elevenKey: brand?.elevenKey, out: resolve(w.cwd, outOf(f.out)), say: w.say })
}

/** a sound effect from a prompt: comfy-ts stable-audio, trimmed, its peak at -3 dBFS */
export async function soundSfx(w: Where, f: { prompt: string; seconds?: string; seed?: string; hit?: boolean; comfy?: string; out?: string }): Promise<void> {
    const { genSfx } = await import('./gen.ts')
    const comfy = f.comfy ?? (await brandSound(w.root))?.comfy
    await genSfx({ prompt: f.prompt, seconds: num('--seconds', f.seconds, 2), seed: num('--seed', f.seed, 1), hit: f.hit === true, comfy, out: resolve(w.cwd, outOf(f.out)), say: w.say })
}

/** a music bed or a song from a prompt: comfy-ts stable-audio or ace-step, -16 LUFS */
export async function soundMusic(w: Where, f: { prompt: string; engine?: string; seconds?: string; seed?: string; comfy?: string; out?: string }): Promise<void> {
    const { genMusic } = await import('./gen.ts')
    const engine = f.engine ?? 'stable-audio'
    if (engine !== 'stable-audio' && engine !== 'ace-step') throw new Error(`--engine ${engine}: stable-audio or ace-step`)
    const comfy = f.comfy ?? (await brandSound(w.root))?.comfy
    await genMusic({ prompt: f.prompt.replaceAll('\\n', '\n'), engine, seconds: num('--seconds', f.seconds, 30), seed: num('--seed', f.seed, 1), comfy, out: resolve(w.cwd, outOf(f.out)), say: w.say })
}

/** a MIDI file through the soundfont: FluidSynth, -16 LUFS */
export async function soundMidi(w: Where, f: { file: string; out?: string }): Promise<void> {
    const { genMidi } = await import('./gen.ts')
    await genMidi({ file: resolve(w.cwd, f.file), out: resolve(w.cwd, outOf(f.out)), say: w.say })
}

/** a sound as numbers and a picture: length, peak, loudness, onsets, the waveform png at `<file>.png` */
export async function soundMeasure(w: Where, f: { file: string }): Promise<void> {
    const { measure, measureLine, waveformPng } = await import('./audio.ts')
    const file = resolve(w.cwd, f.file)
    w.say(`${f.file}: ${measureLine(await measure(file))}`)
    await waveformPng(file, `${file}.png`)
    w.say(`ok: ${file}.png`)
}

/** the General MIDI programs, drums and kits a score's gm: instruments take */
export async function soundGm(w: Where): Promise<void> {
    const { gmTable } = await import('../score/gm.ts')
    for (const l of gmTable()) w.say(l)
}

/** the ElevenLabs characters left this period, or why the key is refused */
export async function soundCredits(w: Where): Promise<void> {
    const { elevenAccount, elevenKey, creditsLine, ELEVEN_SECRET } = await import('./eleven.ts')
    const argv = (await brandSound(w.root))?.elevenKey
    const key = process.env.ELEVENLABS_API_KEY?.trim() || (argv?.length ? elevenKey(argv) : await host().secret(ELEVEN_SECRET))
    if (!key) throw new Error('no ElevenLabs key: set ELEVENLABS_API_KEY, or name the argv that prints it as elevenKey in montage.config.ts')
    const a = await elevenAccount(key)
    if (!a.ok) throw new Error(creditsLine(a))
    w.say(creditsLine(a))
}
