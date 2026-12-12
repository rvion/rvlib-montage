// ElevenLabs, the paid voice: one line spoken by a voice id, a clip heard back to its words (Scribe), and the account's
// characters left. The key comes from
// ELEVENLABS_API_KEY, else from the argv the config names (`elevenKey`, a secret manager read), else the host's secret
// store, and is never printed
import { dayStamp } from '../util/day-stamp.ts'
const API = 'https://api.elevenlabs.io'
const FORMAT = 'mp3_44100_128'
export const ELEVEN_MODEL = 'eleven_v3'

/** the key: ELEVENLABS_API_KEY, else what `command` prints */
export function elevenKey(command: readonly string[] | undefined): string {
    const env = process.env.ELEVENLABS_API_KEY?.trim()
    if (env) return env
    if (!command?.length) throw new Error('no ElevenLabs key: set ELEVENLABS_API_KEY, or name the argv that prints it as elevenKey in montage.config.ts')
    const r = Bun.spawnSync([...command], { stdout: 'pipe', stderr: 'pipe' })
    const k = r.stdout.toString().trim()
    if (r.exitCode !== 0 || !k) throw new Error(`no ElevenLabs key: ${command.join(' ')} printed none (exit ${r.exitCode})`)
    return k
}

/** a call that has not answered in this long fails, loud */
const CALL_TIMEOUT_MS = 120_000

/** a fetch that gives up after CALL_TIMEOUT_MS with a line that says so */
async function call(url: string, init: RequestInit, what: string): Promise<Response> {
    try {
        return await fetch(url, { ...init, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) })
    } catch (e) {
        if ((e as Error).name === 'TimeoutError') throw new Error(`ElevenLabs ${what} did not answer in ${CALL_TIMEOUT_MS / 1000} s`)
        throw e
    }
}

async function ok(r: Response, what: string): Promise<Response> {
    if (!r.ok) throw new Error(`ElevenLabs ${what}: ${r.status} ${(await r.text()).slice(0, 300)}`)
    return r
}

export interface ElevenLine {
    key: string
    voice: string
    text: string
    seed: number
    model?: string
    stability?: number
    similarity?: number
    speed?: number
    /** the API's language_code: en, fr… */
    language?: string
}

/** what makes a line: the request's own words, the key of its kept answer */
export function elevenAsk(q: ElevenLine): string {
    const { key: _, ...ask } = q
    return new Bun.CryptoHasher('sha1').update(JSON.stringify({ ...ask, model: q.model ?? ELEVEN_MODEL })).digest('hex').slice(0, 16)
}

/** one line as mp3 bytes and the characters it cost */
export async function elevenSpeak(q: ElevenLine): Promise<{ audio: Uint8Array; chars: number }> {
    const settings = { ...(q.stability !== undefined ? { stability: q.stability } : {}), ...(q.similarity !== undefined ? { similarity_boost: q.similarity } : {}), ...(q.speed !== undefined ? { speed: q.speed } : {}) }
    const body = { text: q.text, model_id: q.model ?? ELEVEN_MODEL, seed: q.seed, ...(q.language ? { language_code: q.language } : {}), ...(Object.keys(settings).length ? { voice_settings: settings } : {}) }
    const r = await ok(
        await call(`${API}/v1/text-to-speech/${encodeURIComponent(q.voice)}?output_format=${FORMAT}`, { method: 'POST', headers: { 'xi-api-key': q.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'text to speech'),
        'text to speech',
    )
    return { audio: new Uint8Array(await r.arrayBuffer()), chars: Number(r.headers.get('character-cost') ?? q.text.length) }
}

/** the speech to text model: Scribe v3, batch, billed by the second of sound */
export const SCRIBE_MODEL = 'scribe_v3'

/** a clip (webm, ogg, mp4, wav: the API reads them as sent) to its words; lang `auto` lets the API find it */
export async function elevenHear(key: string, clip: Uint8Array<ArrayBuffer>, lang: string, mime = 'application/octet-stream'): Promise<{ text: string }> {
    const form = new FormData()
    form.append('model_id', SCRIBE_MODEL)
    if (lang !== 'auto') form.append('language_code', lang)
    form.append('tag_audio_events', 'false')
    form.append('timestamps_granularity', 'none')
    form.append('file', new Blob([clip], { type: mime }), 'clip')
    const r = await ok(await call(`${API}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': key }, body: form }, 'speech to text'), 'speech to text')
    return { text: ((await r.json()) as { text?: string }).text?.trim() ?? '' }
}

/** a clip's words with their times (Scribe, word timestamps), the gaps and sound events left out */
export async function elevenWords(key: string, clip: Uint8Array<ArrayBuffer>, lang: string): Promise<{ word: string; start: number; end: number }[]> {
    const form = new FormData()
    form.append('model_id', SCRIBE_MODEL)
    if (lang !== 'auto') form.append('language_code', lang)
    form.append('tag_audio_events', 'false')
    form.append('timestamps_granularity', 'word')
    form.append('file', new Blob([clip]), 'clip')
    const r = await ok(await call(`${API}/v1/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': key }, body: form }, 'speech to text'), 'speech to text')
    const words = ((await r.json()) as { words?: { text: string; type?: string; start?: number; end?: number }[] }).words ?? []
    return words.filter((w) => (w.type ?? 'word') === 'word' && typeof w.start === 'number').map((w) => ({ word: w.text.trim(), start: w.start!, end: w.end ?? w.start! }))
}

/** the live speech to text model: words while he speaks, billed by the second of sound sent */
export const SCRIBE_LIVE_MODEL = 'scribe_v2_realtime'

/** one live session's socket: pcm 16 kHz in as `input_audio_chunk`, `partial_transcript` and `committed_transcript`
 *  out, committed at each pause; the key goes in a header, from this process alone */
export const scribeLive = (key: string, lang: string): WebSocket =>
    new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${new URLSearchParams({ model_id: SCRIBE_LIVE_MODEL, audio_format: 'pcm_16000', commit_strategy: 'vad', ...(lang !== 'auto' ? { language_code: lang } : {}) })}`, { headers: { 'xi-api-key': key } } as never)

/** the house's name of the key, read in the process when no env and no brand argv gives one */
// sk-disable-next-line RV045 -- the voice reads the house's ElevenLabs key by this name when no env or brand gives one
export const ELEVEN_SECRET = 'rv/elevenlabs/api-key'

export type ElevenFetch = (url: string, init: RequestInit) => Promise<Response>
export type ElevenAccount = { ok: true; used: number; limit: number; resets: Date | null } | { ok: false; status: number; code: string | null; reason: string }

/** the account's characters this period, or the API's refusal in its own words: one free GET, no voice spent.
 *  The key needs the « User: Access » permission (user_read), else the refusal names it */
export async function elevenAccount(key: string, fetcher: ElevenFetch = (u, i) => call(u, i, 'subscription')): Promise<ElevenAccount> {
    const r = await fetcher(`${API}/v1/user/subscription`, { headers: { 'xi-api-key': key } })
    const text = await r.text()
    if (!r.ok) {
        let detail: { status?: string; message?: string } | undefined
        try {
            detail = (JSON.parse(text) as { detail?: { status?: string; message?: string } }).detail
        } catch {}
        const reason = (detail?.message ?? (text.trim() || r.statusText)).replaceAll(key, '••••').slice(0, 300)
        return { ok: false, status: r.status, code: detail?.status ?? null, reason }
    }
    const d = JSON.parse(text) as { character_count: number; character_limit: number; next_character_count_reset_unix?: number | null }
    return { ok: true, used: d.character_count, limit: d.character_limit, resets: d.next_character_count_reset_unix ? new Date(d.next_character_count_reset_unix * 1000) : null }
}

/** the one line `sk sound credits` and the probe print */
export function creditsLine(a: ElevenAccount): string {
    if (!a.ok) return `ElevenLabs refused (${a.status}${a.code ? ` ${a.code}` : ''}): ${a.reason}`
    const n = (x: number): string => x.toLocaleString('en')
    return `ElevenLabs: ${n(a.limit - a.used)} of ${n(a.limit)} characters left this period, resets ${a.resets ? dayStamp(a.resets) : 'on a date the API did not give'}`
}

/** the characters used and allowed this billing period */
export async function elevenCredits(key: string): Promise<{ used: number; limit: number }> {
    const a = await elevenAccount(key)
    if (!a.ok) throw new Error(creditsLine(a))
    return { used: a.used, limit: a.limit }
}
