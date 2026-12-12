// a page filmed by the browser montage drives itself (browser.ts): a still, a clip stepped frame by frame through
// `window[step](t)`, or a live clip of the page as it plays. The default host films `film url` and `film page` with
// it; a host with its own browser keeps its own (`setHost({ filmUrl })`).
//
// the page's ready mark: `<meta name="shot-ready" content="wait">` while it settles, `content="ready"` once drawn. A
// page with the meta is filmed the moment it says ready; a page without it, `wait` after its load
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { launchBrowser, type Page } from './browser.ts'
import { ffmpeg } from './ffmpeg.ts'
import type { UrlFilm, UrlTake } from './host.ts'

export interface PageShot {
    url: string
    /** css pixels */
    viewport: readonly [number, number]
    /** device pixels a css pixel: the take is the viewport times it */
    scale?: number
    mobile?: boolean
    /** a .png for a still, a .mp4 for a clip */
    out: string
    /** null: a still */
    seconds: number | null
    fps: number
    /** the hook a stepped page draws a time with; null: the page plays on its own clock */
    step: string | null
    /** a stepped still: the time it is drawn at */
    at?: number
    /** seconds after the load, for a page with no ready mark (default 0.5) */
    wait?: number
    say?: (line: string) => void
}

/** IN THE PAGE: what a page says went wrong (`window.__fault`), null when nothing did */
const READ_FAULT = `(() => (typeof window.__fault === 'string' ? window.__fault : null))()`

const READY_CAP_MS = 30_000

/** IN THE PAGE: the ready mark, '' when the meta has no content, null with no meta */
const READ_MARK = `(() => { const m = document.querySelector('meta[name="shot-ready"]'); return m ? (m.getAttribute('content') ?? '') : null })()`

/** the page settled: ready by its mark, or `waitMs` after its load when it has none */
async function settled(p: Page, waitMs: number): Promise<void> {
    const t0 = performance.now()
    for (;;) {
        const mark = await p.evaluate<string | null>(READ_MARK)
        const spent = performance.now() - t0
        if (mark === null && spent >= waitMs) return
        if (mark !== null && mark.trim().toLowerCase() === 'ready') return
        if (mark !== null && spent > READY_CAP_MS) throw new Error(`the page has <meta name="shot-ready"> and never set content="ready" in ${READY_CAP_MS / 1000} s`)
        await Bun.sleep(16)
    }
}

/** IN THE PAGE: the hook asked to draw time t, then two painted frames; false when the page has no such hook */
const stepExpr = (hook: string, t: number): string =>
    `(async () => { const f = window[${JSON.stringify(hook)}]; if (typeof f !== 'function') return false; await f(${t}); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true })()`

/** the frames a clip holds, each one's time */
export const frameTimes = (seconds: number, fps: number): number[] => Array.from({ length: Math.max(1, Math.round(seconds * fps)) }, (_, i) => +(i / fps).toFixed(6))

/** for each frame time, the newest capture at or before it (the first before any) */
export function framesAt(captures: readonly number[], times: readonly number[]): number[] {
    let j = 0
    return times.map((t) => {
        while (j + 1 < captures.length && captures[j + 1]! <= t) j++
        return j
    })
}

/** film a page; the line that says what was filmed */
export async function filmPage(o: PageShot): Promise<string> {
    mkdirSync(dirname(o.out), { recursive: true })
    const browser = await launchBrowser()
    const frames = `${o.out}.frames`
    try {
        const page = await browser.open({ url: o.url, viewport: o.viewport, ...(o.scale ? { scale: o.scale } : {}), ...(o.mobile ? { mobile: true } : {}) })
        await settled(page, (o.wait ?? 0.5) * 1000)
        const fault = await page.evaluate<string | null>(READ_FAULT)
        if (fault) throw new Error(`the page failed: ${fault.split('\n')[0]}`)
        const step = async (t: number): Promise<void> => {
            if (!(await page.evaluate<boolean>(stepExpr(o.step!, t)))) throw new Error(`the page has no window.${o.step}(t): a stepped page draws the time it is given there`)
            await settled(page, 0)
        }
        const px = `${Math.round(o.viewport[0] * (o.scale ?? 1))}x${Math.round(o.viewport[1] * (o.scale ?? 1))}`
        if (o.seconds === null) {
            if (o.step && o.at !== undefined) await step(o.at)
            writeFileSync(o.out, await page.screenshot('png'))
            return `a still of ${o.url}, ${px}`
        }
        rmSync(frames, { recursive: true, force: true })
        mkdirSync(frames, { recursive: true })
        const times = frameTimes(o.seconds, o.fps)
        const t0 = performance.now()
        if (o.step) {
            for (let i = 0; i < times.length; i++) {
                await step(times[i]!)
                writeFileSync(join(frames, `${String(i).padStart(6, '0')}.jpg`), await page.screenshot('jpeg'))
            }
        } else {
            // a live page: shot as fast as it answers for the clip's seconds, each frame the newest shot at its time
            const shots: { t: number; jpeg: Uint8Array }[] = []
            const start = performance.now()
            while (performance.now() - start < o.seconds * 1000) shots.push({ t: (performance.now() - start) / 1000, jpeg: await page.screenshot('jpeg') })
            framesAt(shots.map((s) => s.t), times).forEach((j, i) => writeFileSync(join(frames, `${String(i).padStart(6, '0')}.jpg`), shots[j]!.jpeg))
        }
        const s = (performance.now() - t0) / 1000
        await ffmpeg(['-y', '-loglevel', 'error', '-framerate', String(o.fps), '-i', join(frames, '%06d.jpg'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', String(o.fps), o.out])
        return `${times.length} frames ${px} at ${o.fps} fps of ${o.url}, ${o.step ? `each stepped through window.${o.step}(t)` : 'live'} (${((s / times.length) * 1000).toFixed(0)} ms a frame)`
    } finally {
        rmSync(frames, { recursive: true, force: true })
        await browser.close()
    }
}

/** a page film's words as a query: a key and its value, a declared flag alone */
export function queryOf(words: readonly string[], flags: ReadonlySet<string> = new Set()): string {
    const q = new URLSearchParams()
    for (let i = 0; i < words.length; i++) {
        const k = words[i]!
        if (flags.has(k)) q.append(k, '')
        else q.append(k, words[++i] ?? '')
    }
    return q.toString()
}

/** the url a page film reaches with no host: an http url as written, its words the query. A route (`/pricing`) is
 *  the dev url of a host that serves the repo */
export function pageUrl(f: UrlFilm): string {
    const query = f.kind === 'page' && f.query.length > 0 ? queryOf(f.query, new Set(f.flags ?? [])) : ''
    if (!/^https?:\/\//.test(f.route)) throw new Error(`film ${f.kind} ${f.route}: a route is the dev url of a host that serves the repo; the bare command films an http url (film ${f.kind} http://localhost:5173${f.route})`)
    return query ? `${f.route}${f.route.includes('?') ? '&' : '?'}${query}` : f.route
}

/** the css size of a page and its device scale, the take the frame's width: a line's viewport, else a desktop page
 *  1920 css pixels wide (a phone page 430 wide in an upright frame), never below one device pixel a css pixel */
export function viewportOf([W, H]: readonly [number, number], viewport?: readonly [number, number]): { viewport: [number, number]; scale: number } {
    if (viewport) return { viewport: [viewport[0], viewport[1]], scale: +Math.min(4, Math.max(1, W / viewport[0])).toFixed(4) }
    const scale = +Math.min(4, Math.max(1, W / (H > W ? 430 : 1920))).toFixed(4)
    return { viewport: [Math.round(W / scale), Math.round(H / scale)], scale }
}

/** the default host's `filmUrl`: the page filmed by montage's own browser */
export async function filmUrlHere(f: UrlFilm, o: UrlTake): Promise<string> {
    const url = pageUrl(f)
    const v = viewportOf(o.size, f.viewport)
    return filmPage({
        url,
        viewport: v.viewport,
        scale: v.scale,
        // an upright page is a phone's
        mobile: v.viewport[1] > v.viewport[0],
        out: o.out,
        seconds: o.seconds,
        fps: o.fps,
        step: f.kind === 'page' ? f.step : null,
        ...(f.kind === 'page' && f.at !== undefined ? { at: f.at } : {}),
        ...(f.wait !== undefined ? { wait: f.wait } : {}),
        say: o.say,
    })
}
