// the voices a project declares for its cuts (`voice` and `voices` of montage.config.ts, or a host's brand under
// `trailer`): an ElevenLabs voice, a clip comfy-ts clones, a voice comfy-ts designs from words, or the owner's own
// takes. Pure
export type TrailerVoice =
    /** ElevenLabs, paid: a voice id of the account or its library */
    | { eleven: string; model?: string; stability?: number; similarity?: number; speed?: number; language?: string }
    /** comfy-ts clones a clean 5 to 10 s clip (repo relative); its transcript, default the text of `<clip>.txt` */
    | { clone: string; transcript?: string; engine?: string; language?: string; comfy?: string }
    /** comfy-ts designs the voice once from its description (the reference reads `line`), then clones it, free;
     *  `comfy` its own module folder, over the brand's */
    | { design: string; line?: string; seed?: number; engine?: string; language?: string; comfy?: string }
    /** the owner reads it himself (`record` is his name, as the hub says it): each line plays his take of its words,
     *  recorded on the hub's trailer page (takes.ts); until he records one, the `standin` voice reads it (default the
     *  brand's voice). `takes: false` plays the standin on every line, his takes kept for when it is true again;
     *  `tweak` disguises every take lightly */
    | { record: string; standin?: string; takes?: boolean; tweak?: VoiceTweak }

/** a light disguise of his takes, in semitones: `pitch` moves the voice's pitch with its formants kept, `formant` moves
 *  the formants (the vocal tract) with the pitch kept; the length never changes */
export interface VoiceTweak {
    pitch?: number
    formant?: number
}

/** the tweak a recorded voice of the brand asks for, by its name; none when it asks none */
export function voiceTweak(brand: TrailerSoundInput | undefined, name: string): VoiceTweak | undefined {
    return recordVoices(brand).find((v) => v.name === name)?.voice.tweak
}

export interface TrailerSoundInput {
    /** the comfy-ts module folder the free generators run (its tts-voice-clone, tts-voice-design, stable-audio,
     *  ace-step): `comfy-ts run <comfy>/<module>` */
    comfy?: string
    /** argv printing the ElevenLabs key on stdout, as a secret manager read (ELEVENLABS_API_KEY wins); never the key */
    elevenKey?: string[]
    /** the voice every `voice "<line>"` reads */
    voice?: TrailerVoice
    /** more voices, by name, for `voice "<line>" by <name>` */
    voices?: Record<string, TrailerVoice>
    /** sound effects by name, for `sfx <name>`: over the built-in library's of the same name */
    sounds?: Record<string, SoundDef>
}

/** a sound effect a project names once: a file (repo relative), a prompt made on the GPU box, or a built-in sound of
 *  the library with its pitch moved (library.ts) */
export type SoundDef = string | { file: string } | { prompt: string; seconds?: number; hit?: boolean; seed?: number } | { synth: string; pitch?: number; seed?: number }

/** what `sfx <name>` plays: the project's sound of that name, else the built-in one; null when neither has it */
export function namedSound(id: string, brand: TrailerSoundInput | undefined, builtIn: readonly string[]): Exclude<SoundDef, string> | null {
    const own = brand?.sounds?.[id]
    if (own !== undefined) return typeof own === 'string' ? { file: own } : own
    return builtIn.includes(id) ? { synth: id } : null
}

/** a repo with no voice: the house narrator, designed by comfy-ts */
export const HOUSE_VOICE: TrailerVoice = {
    design: 'a warm, clear narrator in their thirties, natural and unhurried, close to the microphone, studio quality',
    line: 'Every story starts somewhere. This one starts right here, with you, and it is only getting better.',
    seed: 7,
}

const kinds = (v: TrailerVoice): string[] => ['eleven', 'clone', 'design', 'record'].filter((k) => k in v && typeof (v as Record<string, unknown>)[k] === 'string')

export type RecordVoice = Extract<TrailerVoice, { record: string }>
export const isRecord = (v: TrailerVoice): v is RecordVoice => 'record' in v

/** the brand with every recorded voice's `takes` set to `on`: the cut heard in his voice or in its standin's, whatever
 *  the brand plays (the trailer page's voice toggle) */
export function takesAs(brand: TrailerSoundInput | undefined, on: boolean): TrailerSoundInput | undefined {
    if (!brand) return brand
    const set = (v: TrailerVoice): TrailerVoice => (isRecord(v) ? { ...v, takes: on } : v)
    return {
        ...brand,
        ...(brand.voice ? { voice: set(brand.voice) } : {}),
        ...(brand.voices ? { voices: Object.fromEntries(Object.entries(brand.voices).map(([k, v]) => [k, set(v)])) } : {}),
    }
}

/** the name a take of the default voice is kept under, when the brand's own `voice` is a recorded one */
export const DEFAULT_VOICE = 'voice'

/** the brand's recorded voices by name, its default `voice` under DEFAULT_VOICE */
export function recordVoices(brand: TrailerSoundInput | undefined): { name: string; voice: RecordVoice }[] {
    const all: [string, TrailerVoice | undefined][] = [[DEFAULT_VOICE, brand?.voice], ...Object.entries(brand?.voices ?? {})]
    return all.flatMap(([name, v]) => (v && isRecord(v) ? [{ name, voice: v }] : []))
}

/** the voice a line reads with: `by` one of the brand's voices, else its voice, else the house narrator */
export function voiceOf(brand: TrailerSoundInput | undefined, by?: string): TrailerVoice {
    const v = by === undefined ? (brand?.voice ?? HOUSE_VOICE) : brand?.voices?.[by]
    if (!v) {
        const names = Object.keys(brand?.voices ?? {})
        throw new Error(`no voice ${by} in the brand: ${names.length ? `its voices are ${names.join(', ')}` : 'it names none (voices in montage.config.ts)'}`)
    }
    const k = kinds(v)
    if (k.length !== 1) throw new Error(`the brand's voice${by ? ` ${by}` : ''} names ${k.length ? k.join(' and ') : 'nothing'}: one of eleven (a voice id), clone (a clip), design (a description) or record (your own takes)`)
    return v
}

/** who reads a line of a recorded voice while it has no take: its standin, which is no recorded voice itself */
export function standinOf(brand: TrailerSoundInput | undefined, v: RecordVoice, by: string): { name: string | undefined; voice: TrailerVoice } {
    const name = v.standin
    const voice = name !== undefined ? voiceOf(brand, name) : by === DEFAULT_VOICE ? HOUSE_VOICE : voiceOf(brand)
    if (isRecord(voice)) throw new Error(`the recorded voice ${by} stands in with ${name ?? "the brand's voice"}, recorded too: name a voice that speaks (eleven, clone or design)`)
    return { name, voice }
}
