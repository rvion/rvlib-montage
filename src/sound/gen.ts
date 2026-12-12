// the house generators, the bodies of the `sk sound` verbs: a voice line (ElevenLabs, or comfy-ts cloning a clip or a
// designed voice), a sound effect and a music bed from a prompt (comfy-ts on the GPU box), a MIDI file through the
// soundfont. Each writes `out` trimmed and set at its level, then says its measures. A made file is the sound cache's
// to keep (run.ts), so nothing here caches but the reference clip of a designed voice
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { decode, envelope, finish, finishVoice, measure, measureLine, trimOf, waveformPng } from './audio.ts'
import type { TrailerVoice, VoiceTweak } from './brand.ts'
import { comfyModule, comfyRun } from './comfy.ts'
import { ELEVEN_SECRET, elevenAsk, elevenCredits, elevenKey, elevenSpeak } from './eleven.ts'
import { host } from '../host.ts'
import { fluidRender } from './fluid.ts'
import { channelLevels, ffmpeg } from '../ffmpeg.ts'
import { soundCache } from './run.ts'
import { atomicWrite } from '../util/atomic-write.ts'

type Say = (line: string) => void

/** a line read at this loudness, a bed and a MIDI song too */
const LINE_LUFS = -16
/** an sfx's sample peak */
const SFX_PEAK = -3

const scratch = <T>(f: (dir: string) => Promise<T>): Promise<T> => {
    const dir = mkdtempSync(join(tmpdir(), 'sk-gen-'))
    return f(dir).finally(() => rmSync(dir, { recursive: true, force: true }))
}

/** the file written whole or not at all, then its measures said and its waveform beside it as `<out>.png` */
async function land(tmp: string, out: string, say: Say): Promise<void> {
    mkdirSync(dirname(out), { recursive: true })
    renameSync(tmp, out)
    say(`ok: ${out}: ${measureLine(await measure(out))}`)
    await waveformPng(out, `${out}.png`)
}

/** a line for an engine that reads plain text: `[pause]` becomes a breath, the other tags drop */
export function plain(line: string): string {
    return line
        .replace(/[.…]*\s*\[pause\]\s*/g, '... ')
        .replace(/\[[^\]]+\]\s*/g, '')
        .replace(/’/g, "'")
        .trim()
}

/** comfy-ts takes these language names */
const LANGUAGE: Readonly<Record<string, string>> = { en: 'English', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Chinese' }
const comfyLanguage = (l: string | undefined): string | undefined => (l === undefined ? undefined : (LANGUAGE[l] ?? l))

/** the reference clip of a designed voice, made once: `.shipkit/cache/sound/design-<key>.wav` */
async function designedClip(root: string, comfy: string | undefined, v: Extract<TrailerVoice, { design: string }>, say: Say): Promise<{ clip: string; transcript: string }> {
    const line = v.line ?? 'Every story starts somewhere. This one starts right here, with you, and it is only getting better.'
    const module = comfyModule(comfy, 'tts-voice-design')
    const key = new Bun.CryptoHasher('sha1').update(JSON.stringify([module, v.design, line, v.seed ?? 7, v.language ?? null])).digest('hex').slice(0, 16)
    const clip = join(soundCache(root), `design-${key}.wav`)
    if (!existsSync(clip)) {
        say(`designing the voice "${v.design.slice(0, 60)}…" (comfy-ts ${module}, about 45 s)`)
        await scratch(async (dir) => {
            const raw = join(dir, 'design.flac')
            await comfyRun(module, { description: v.design, line, seed: v.seed ?? 7, language: comfyLanguage(v.language) }, raw)
            await finish(raw, join(dir, 'clip.wav'), trimOf(envelope(await decode(raw)), { tailDb: 45 }), { lufs: LINE_LUFS })
            mkdirSync(soundCache(root), { recursive: true })
            renameSync(join(dir, 'clip.wav'), clip)
        })
    }
    return { clip, transcript: line }
}

/** the ffmpeg filter that plays these ranges of a sound silent */
const maskFilter = (mask: readonly (readonly [number, number])[]): string[] => (mask.length === 0 ? [] : [`volume=0:enable='${mask.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+')}'`])

/** where a take's own 0 sits on the line's time when he never dragged it: its first sound, the masked ranges silent,
 *  0.05 s early (takes.ts TakeEdit) */
export async function autoOffset(take: string, mask: readonly (readonly [number, number])[]): Promise<number> {
    return scratch(async (dir) => {
        let src = take
        if (mask.length > 0) {
            src = join(dir, 'masked.wav')
            await ffmpeg(['-y', '-v', 'error', '-i', take, '-af', maskFilter(mask).join(','), '-ac', '2', '-ar', '48000', src])
        }
        const t = trimOf(envelope(await decode(src)), { tailDb: 40 })
        return -Math.max(0, t.start - 0.05)
    })
}

/** a take as one channel, centred after: the mean of the channels that carry his voice. A mono microphone that
 *  MediaRecorder writes as stereo leaves one side silent; a dead channel never halves the voice */
async function monoOf(take: string): Promise<string> {
    const levels = await channelLevels(take)
    const top = Math.max(...levels)
    const live = levels.flatMap((db, i) => (db > top - 30 ? [i] : []))
    if (live.length === 0) return 'pan=mono|c0=c0'
    return `pan=mono|c0=${live.map((i) => `${(1 / live.length).toFixed(4)}*c${i}`).join('+')}`
}

/** the filters of a light disguise, the length kept: a pitch move is rubberband with the formants preserved, the same
 *  move of both is rubberband with them shifted; a formant move alone is a resample (pitch, formants and length
 *  together), then rubberband takes the pitch and the length back */
export function tweakFilter(t: VoiceTweak | undefined): string[] {
    const p = 2 ** ((t?.pitch ?? 0) / 12)
    const f = 2 ** ((t?.formant ?? 0) / 12)
    const n = (x: number): string => x.toFixed(6)
    if (f === 1 && p === 1) return []
    if (f === 1) return [`rubberband=pitch=${n(p)}:formant=preserved`]
    if (f === p) return [`rubberband=pitch=${n(p)}:formant=shifted`]
    return ['aresample=48000', `asetrate=${n(48000 * f)}`, `rubberband=tempo=${n(1 / f)}:pitch=${n(p / f)}:formant=preserved`, 'aresample=48000']
}

/** a take he recorded of a line as the cut plays it: one channel, disguised by `tweak`, its masked ranges silent, its
 *  own 0 placed at his offset (else at its first sound), cut where the line starts, its tail trimmed, centred, -16
 *  LUFS like a made line */
export async function genTake(o: { take: string; offset: number | null; mask: readonly (readonly [number, number])[]; tweak?: VoiceTweak; out: string; say: Say }): Promise<void> {
    if (!existsSync(o.take)) throw new Error(`no take ${o.take}`)
    const offset = o.offset ?? (await autoOffset(o.take, o.mask))
    await scratch(async (dir) => {
        const placed = join(dir, 'placed.wav')
        const place = offset < 0 ? [`atrim=start=${(-offset).toFixed(3)}`, 'asetpts=PTS-STARTPTS'] : offset > 0 ? [`adelay=${Math.round(offset * 1000)}:all=1`] : []
        const af = [await monoOf(o.take), ...tweakFilter(o.tweak), ...maskFilter(o.mask), ...place, 'pan=stereo|c0=c0|c1=c0'].join(',')
        await ffmpeg(['-y', '-v', 'error', '-i', o.take, '-af', af, '-ar', '48000', '-c:a', 'pcm_s16le', placed])
        const t = trimOf(envelope(await decode(placed)), { tailDb: 40 })
        await finishVoice(placed, join(dir, 'out.wav'), { ...t, start: 0, end: t.end + 0.08 }, LINE_LUFS)
        await land(join(dir, 'out.wav'), o.out, o.say)
    })
}

/** one spoken line in a voice: silence trimmed at both ends, -16 LUFS */
export async function genVoice(o: { root: string; text: string; voice: TrailerVoice; seed: number; comfy?: string; elevenKey?: string[]; out: string; say: Say }): Promise<void> {
    const v = o.voice
    if ('record' in v) throw new Error(`${v.record} reads this voice: record the line on the hub's trailer page (Voices), then --take <file>`)
    await scratch(async (dir) => {
        let raw: string
        if ('eleven' in v) {
            // the env, else the argv the config names, else the host's secret store
            const key = process.env.ELEVENLABS_API_KEY?.trim() || (o.elevenKey?.length ? elevenKey(o.elevenKey) : await host().secret(ELEVEN_SECRET))
            if (!key) throw new Error('no ElevenLabs key: set ELEVENLABS_API_KEY, or name the argv that prints it as elevenKey in montage.config.ts')
            const line = { key, voice: v.eleven, text: o.text, seed: o.seed, model: v.model, stability: v.stability, similarity: v.similarity, speed: v.speed, language: v.language }
            // the paid answer is kept the moment it lands: a make killed after it never bills again
            raw = join(soundCache(o.root), `eleven-${elevenAsk(line)}.mp3`)
            if (existsSync(raw)) o.say('ElevenLabs: the answer kept from an earlier call, no new call')
            else {
                const r = await elevenSpeak(line)
                mkdirSync(soundCache(o.root), { recursive: true })
                atomicWrite(raw, r.audio)
                const c = await elevenCredits(key).catch((e: Error) => e)
                o.say(`ElevenLabs: ${r.chars} characters, ${c instanceof Error ? `the characters left unread (${c.message.slice(0, 80)})` : `${(c.limit - c.used).toLocaleString('en')} of ${c.limit.toLocaleString('en')} left this period`}`)
            }
        } else {
            const ref = 'clone' in v ? { clip: join(o.root, v.clone), transcript: v.transcript ?? readTranscript(join(o.root, v.clone)) } : await designedClip(o.root, o.comfy, v, o.say)
            raw = join(dir, 'line.flac')
            await comfyRun(comfyModule(o.comfy, 'tts-voice-clone'), { voice: ref.clip, transcript: ref.transcript, prompt: plain(o.text), seed: o.seed, engine: v.engine, language: comfyLanguage(v.language) }, raw)
        }
        const t = trimOf(envelope(await decode(raw)), { tailDb: 45 })
        await finish(raw, join(dir, 'out.wav'), { ...t, start: Math.max(0, t.start - 0.03), end: t.end + 0.05 }, { lufs: LINE_LUFS })
        await land(join(dir, 'out.wav'), o.out, o.say)
    })
}

function readTranscript(clip: string): string {
    const txt = clip.replace(/\.[a-z0-9]+$/i, '.txt')
    if (!existsSync(txt)) throw new Error(`the voice clip ${clip} has no transcript: write what it says into ${txt}, or give transcript in the brand`)
    return readFileSync(txt, 'utf8').trim()
}

/** a sound effect from a prompt: its silence before cut, its tail cut 45 dB under its peak (`hit`: its first hit
 *  alone), its peak at -3 dBFS */
export async function genSfx(o: { prompt: string; seconds: number; seed: number; hit: boolean; comfy?: string; out: string; say: Say }): Promise<void> {
    await scratch(async (dir) => {
        const raw = join(dir, 'sfx.flac')
        await comfyRun(comfyModule(o.comfy, 'stable-audio'), { category: 'SFX', prompt: o.prompt, seconds: o.seconds, seed: o.seed }, raw)
        await finish(raw, join(dir, 'out.wav'), trimOf(envelope(await decode(raw)), { tailDb: 45, hit: o.hit }), { peak: SFX_PEAK })
        await land(join(dir, 'out.wav'), o.out, o.say)
    })
}

/** a music bed or a song from a prompt: stable-audio plays it, ace-step sings its lyrics (lines after the first),
 *  else it plays instrumental. -16 LUFS, its tail trimmed and its end faded */
export async function genMusic(o: { prompt: string; engine: 'stable-audio' | 'ace-step'; seconds: number; seed: number; comfy?: string; out: string; say: Say }): Promise<void> {
    await scratch(async (dir) => {
        const raw = join(dir, 'music.flac')
        if (o.engine === 'ace-step') {
            const [caption = '', ...lyrics] = o.prompt.split('\n')
            const prompt = `${caption}\n${lyrics.join('\n').trim() || '[Instrumental]'}`
            await comfyRun(comfyModule(o.comfy, 'ace-step'), { prompt, seconds: Math.max(10, o.seconds), seed: o.seed }, raw)
        } else await comfyRun(comfyModule(o.comfy, 'stable-audio'), { category: 'Music', prompt: o.prompt, seconds: Math.min(300, o.seconds), seed: o.seed }, raw)
        const t = trimOf(envelope(await decode(raw)), { tailDb: 50 })
        await finish(raw, join(dir, 'out.wav'), { ...t, fade: 0.5 }, { lufs: LINE_LUFS })
        await land(join(dir, 'out.wav'), o.out, o.say)
    })
}

/** a MIDI file through the soundfont, fluidsynth's own room on: -16 LUFS, its tail trimmed */
export async function genMidi(o: { file: string; out: string; say: Say }): Promise<void> {
    await scratch(async (dir) => {
        const raw = join(dir, 'midi.wav')
        fluidRender(o.file, raw, { rate: 48000, room: true, gain: 0.8 })
        const t = trimOf(envelope(await decode(raw)), { tailDb: 50 })
        await finish(raw, join(dir, 'out.wav'), { ...t, start: 0, fade: 0.3 }, { lufs: LINE_LUFS })
        await land(join(dir, 'out.wav'), o.out, o.say)
    })
}
