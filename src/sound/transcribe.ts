// dictation into a text box, live: the page posts its microphone as 16 kHz pcm every quarter second, and each answer
// carries the words heard so far. Each press is one session here, one ElevenLabs Scribe live socket on the owner's key,
// read in this process and never sent to a browser. The hub, the home and the users' port answer one route with it
// (transcribeAnswer), so a person's page reaches its own address only. The sound is passed on and kept nowhere
import { host } from '../host.ts'
import { ELEVEN_SECRET, scribeLive } from './eleven.ts'

/** the most one post may weigh: a few seconds of pcm, a page that fell behind included */
export const CHUNK_MAX = 1024 * 1024
/** a session no post reached in this long is closed: the page left, or its network did */
export const IDLE_MS = 20_000
/** the longest one press runs: past it the session ends with the words heard */
export const LIVE_MAX_MS = 10 * 60_000
/** how long the last post waits for the words of the sound it ended */
export const END_WAIT_MS = 3_000

/** a live transcriber's socket, as a session uses it: Scribe, or a test's fake */
export interface Upstream {
    send(msg: string): void
    close(): void
    onmessage: ((e: { data: unknown }) => void) | null
    onclose: ((e: { code: number; reason: string }) => void) | null
    onerror: ((e: unknown) => void) | null
}
export type Open = (lang: string) => Promise<Upstream>

/** the owner's ElevenLabs key: ELEVENLABS_API_KEY, else the vault */
const elevenKeyHere = async (): Promise<string> => {
    const k = process.env.ELEVENLABS_API_KEY?.trim() || (await host().secret(ELEVEN_SECRET))
    if (!k) throw new Error(`no ElevenLabs key: set ELEVENLABS_API_KEY`)
    return k
}

/** the transcriber the route opens: Scribe live, or a test's fake */
export const hearing: { open: Open } = { open: async (lang) => scribeLive(await elevenKeyHere(), lang) as unknown as Upstream }

type Session = { up: Upstream; partial: string; done: string[]; error: string; closed: boolean; last: number; born: number; waiters: (() => void)[] }
const sessions = new Map<string, Session>()

const drop = (id: string, s: Session): void => {
    sessions.delete(id)
    s.closed = true
    try {
        s.up.close()
    } catch {}
}
const sweep = (): void => {
    const now = Date.now()
    for (const [id, s] of sessions) if (now - s.last > IDLE_MS || now - s.born > LIVE_MAX_MS) drop(id, s)
}

/** the words of a session since its last answer: the committed ones taken, the partial one shown */
const words = (s: Session): { done: string[]; partial: string } => ({ done: s.done.splice(0), partial: s.partial })

async function start(lang: string): Promise<{ id: string } | { error: string }> {
    sweep()
    let up: Upstream
    try {
        up = await hearing.open(lang)
    } catch (e) {
        return { error: `live speech to text failed: ${(e as Error).message}` }
    }
    const s: Session = { up, partial: '', done: [], error: '', closed: false, last: Date.now(), born: Date.now(), waiters: [] }
    const wake = (): void => s.waiters.splice(0).forEach((w) => w())
    up.onmessage = (e) => {
        let m: { message_type?: string; text?: string; error?: string }
        try {
            m = JSON.parse(String(e.data)) as typeof m
        } catch {
            return
        }
        if (m.message_type === 'partial_transcript') s.partial = m.text ?? ''
        else if (m.message_type === 'committed_transcript') {
            if ((m.text ?? '').trim() !== '') s.done.push(m.text!.trim())
            s.partial = ''
            wake()
        } else if (m.message_type !== 'session_started' && m.error !== undefined) {
            s.error = `speech to text: ${m.message_type} ${m.error}`.slice(0, 300)
            wake()
        }
    }
    up.onerror = () => {
        s.error ||= 'the speech service closed the line'
        wake()
    }
    up.onclose = (e) => {
        if (!s.closed && e.code !== 1000) s.error ||= `the speech service closed the line (${e.code}${e.reason ? ` ${e.reason.slice(0, 120)}` : ''})`
        s.closed = true
        wake()
    }
    // the socket opens before the first sound goes: a refusal (the key, the quota) answers the press itself
    const opened = await new Promise<string>((ok) => {
        const u = up as unknown as { readyState?: number; onopen: (() => void) | null }
        if (u.readyState === 1 || u.readyState === undefined) return ok('')
        u.onopen = () => ok('')
        const was = up.onclose
        up.onclose = (e) => (was?.(e), ok(s.error || 'the speech service refused the line'))
        setTimeout(() => ok('the speech service did not answer in 5 s'), 5_000)
    })
    if (opened !== '') return (drop('', s), { error: opened })
    const id = crypto.randomUUID()
    sessions.set(id, s)
    return { id }
}

/** the pcm of a post, as Scribe takes it */
const chunk = (pcm: Uint8Array, commit: boolean): string => JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: Buffer.from(pcm).toString('base64'), commit, sample_rate: 16000 })

/** `POST ?live=start&lang=fr|en|auto` → `{ id }`; `POST ?live=<id>` with pcm → `{ done, partial }`; `?end=1` on the last
 *  post commits what is left and answers its words once heard. Any failure → `{ error }` in words */
export async function transcribeAnswer(req: Request, headers: Record<string, string> = {}): Promise<Response> {
    const h = { ...headers, 'cache-control': 'no-store' }
    const json = (x: object, status = 200): Response => Response.json(x, { status, headers: h })
    if (req.method !== 'POST') return json({ error: 'POST ?live=start&lang=fr|en|auto, then the sound to ?live=<id>' }, 405)
    const q = new URL(req.url).searchParams
    const live = q.get('live') ?? ''
    if (live === 'start') {
        const lang = /^(fr|en|auto)$/.test(q.get('lang') ?? '') ? q.get('lang')! : 'auto'
        const t0 = performance.now()
        const r = await start(lang)
        if ('error' in r) console.error(`WARN dictate: a live session (${lang}) failed in ${Math.round(performance.now() - t0)} ms: ${r.error}`)
        else console.log(`dictate: a live session (${lang}) opened in ${Math.round(performance.now() - t0)} ms`)
        return json(r, 'error' in r ? 503 : 200)
    }
    const s = sessions.get(live)
    if (s === undefined) return json({ error: 'this dictation ended: press the microphone again' }, 410)
    const pcm = new Uint8Array(await req.arrayBuffer())
    if (pcm.byteLength > CHUNK_MAX) return json({ error: 'too much sound in one post' }, 413)
    s.last = Date.now()
    const end = q.get('end') === '1'
    if (!s.closed && (pcm.byteLength > 0 || end)) s.up.send(chunk(pcm, end))
    if (end) {
        // the words of the last sound: its commit's answer, else what was heard so far
        if (!s.closed && s.error === '') await new Promise<void>((ok) => (s.waiters.push(ok), setTimeout(ok, END_WAIT_MS)))
        const w = words(s)
        const out = { done: w.partial.trim() !== '' ? [...w.done, w.partial.trim()] : w.done, partial: '' }
        console.log(`dictate: a live session ended, ${Math.round((Date.now() - s.born) / 1000)} s${s.error ? `, ${s.error}` : ''}`)
        drop(live, s)
        return s.error !== '' && out.done.length === 0 ? json({ error: s.error }, 502) : json(out)
    }
    if (s.error !== '') {
        const w = words(s)
        drop(live, s)
        return json({ error: s.error, done: w.partial.trim() !== '' ? [...w.done, w.partial.trim()] : w.done }, 502)
    }
    return json(words(s))
}
