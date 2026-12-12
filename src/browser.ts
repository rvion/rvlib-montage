// a headless Chrome montage drives itself over the DevTools protocol, with no dependency: the browser of the machine
// (MONTAGE_CHROME names one; else a Playwright headless shell or Chromium in its cache; else Chrome or Chromium where
// the system keeps them). One browser a process, launched at the first page and closed when the process asks.
//
// the one constraint a reader breaks first: every page reads the time the engine gives it (a stepped page) or its own
// clock (a live page); a page is never left open between two takes, so a take never inherits another's state
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

/** the playwright cache folder of this machine */
const playwrightCache = (): string =>
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    (platform() === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright') : platform() === 'win32' ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright') : join(homedir(), '.cache', 'ms-playwright'))

/** the browsers of a playwright cache, the newest first: each headless shell, then each chromium */
function cachedBrowsers(dir: string): string[] {
    if (!existsSync(dir)) return []
    const names = readdirSync(dir).sort((a, b) => Number(b.split('-').at(-1)) - Number(a.split('-').at(-1)))
    const inside: Record<string, string[]> = {
        chromium_headless_shell: ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-mac/headless_shell', 'chrome-linux/headless_shell'],
        chromium: ['chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux64/chrome', 'chrome-linux/chrome'],
    }
    return ['chromium_headless_shell', 'chromium'].flatMap((kind) => names.filter((n) => n.startsWith(`${kind}-`)).flatMap((n) => inside[kind]!.map((p) => join(dir, n, p)))).filter((p) => existsSync(p))
}

const SYSTEM: Record<string, string[]> = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'],
    linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
    win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'],
}

/** the browser montage films with, null when the machine has none */
export function findChrome(): string | null {
    const named = process.env.MONTAGE_CHROME
    if (named) return existsSync(named) ? named : (Bun.which(named) ?? null)
    const cached = cachedBrowsers(playwrightCache())[0]
    if (cached) return cached
    for (const p of SYSTEM[platform()] ?? []) {
        const found = p.includes('/') || p.includes('\\') ? (existsSync(p) ? p : null) : Bun.which(p)
        if (found) return found
    }
    return null
}

export const NO_CHROME = 'no Chrome or Chromium on this machine: install Google Chrome, or `bunx playwright install chromium-headless-shell`, or name a browser with MONTAGE_CHROME'

type Pending = { ok: (v: Record<string, unknown>) => void; ko: (e: Error) => void; method: string }

/** a DevTools connection: a command and its answer, events by name */
class Cdp {
    private id = 0
    private pending = new Map<number, Pending>()
    private listeners = new Map<string, Set<(params: Record<string, unknown>, session?: string) => void>>()
    constructor(private ws: WebSocket) {
        ws.addEventListener('message', (m) => {
            const msg = JSON.parse(String(m.data)) as { id?: number; result?: Record<string, unknown>; error?: { message: string }; method?: string; params?: Record<string, unknown>; sessionId?: string }
            if (msg.id !== undefined) {
                const p = this.pending.get(msg.id)
                if (!p) return
                this.pending.delete(msg.id)
                if (msg.error) p.ko(new Error(`${p.method}: ${msg.error.message}`))
                else p.ok(msg.result ?? {})
            } else if (msg.method) for (const f of this.listeners.get(msg.method) ?? []) f(msg.params ?? {}, msg.sessionId)
        })
        ws.addEventListener('close', () => {
            for (const p of this.pending.values()) p.ko(new Error(`${p.method}: the browser closed`))
            this.pending.clear()
        })
    }
    send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
        const id = ++this.id
        return new Promise((ok, ko) => {
            this.pending.set(id, { ok, ko, method })
            this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
        })
    }
    on(method: string, f: (params: Record<string, unknown>, session?: string) => void): () => void {
        const set = this.listeners.get(method) ?? new Set()
        set.add(f)
        this.listeners.set(method, set)
        return () => set.delete(f)
    }
}

/** a page of the browser, its size in css pixels and its device scale */
export interface Page {
    /** a JavaScript expression's value, its promise awaited */
    evaluate<T = unknown>(expression: string): Promise<T>
    /** the page's pixels as jpeg or png bytes */
    screenshot(format?: 'jpeg' | 'png'): Promise<Uint8Array>
    close(): Promise<void>
}

export interface PageOptions {
    url: string
    /** css pixels */
    viewport: readonly [number, number]
    /** device pixels a css pixel; the shot is the viewport times it */
    scale?: number
    mobile?: boolean
    /** how long the load may take, ms */
    timeout?: number
}

export interface Browser {
    open(o: PageOptions): Promise<Page>
    close(): Promise<void>
}

/** launch the machine's browser, headless; throws NO_CHROME when it has none */
export async function launchBrowser(): Promise<Browser> {
    const exe = findChrome()
    if (!exe) throw new Error(NO_CHROME)
    const profile = mkdtempSync(join(tmpdir(), 'montage-chrome-'))
    const args = [
        exe,
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--mute-audio',
        '--force-color-profile=srgb',
        '--font-render-hinting=none',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        'about:blank',
    ]
    const proc = Bun.spawn(args, { stdout: 'ignore', stderr: 'pipe' })
    const drop = (): void => {
        proc.kill()
        rmSync(profile, { recursive: true, force: true })
    }
    let said = ''
    const endpoint = await (async (): Promise<string> => {
        const reader = proc.stderr.getReader()
        const dec = new TextDecoder()
        const cap = Date.now() + 20_000
        while (Date.now() < cap) {
            const r = await Promise.race([reader.read(), Bun.sleep(cap - Date.now()).then(() => null)])
            if (!r || r.done) break
            said += dec.decode(r.value)
            const m = /DevTools listening on (ws:\/\/\S+)/.exec(said)
            if (m) {
                reader.releaseLock()
                // the rest of its stderr drained, so a chatty browser never blocks on a full pipe
                void proc.stderr.pipeTo(new WritableStream()).catch(() => undefined)
                return m[1]!
            }
        }
        drop()
        throw new Error(`the browser ${exe} did not open its DevTools port${said ? `:\n${said.trim().split('\n').slice(-4).join('\n')}` : ''}`)
    })()
    const ws = new WebSocket(endpoint)
    await new Promise<void>((ok, ko) => {
        ws.addEventListener('open', () => ok(), { once: true })
        ws.addEventListener('error', () => ko(new Error(`the browser's DevTools socket ${endpoint} did not open`)), { once: true })
    })
    const cdp = new Cdp(ws)
    return {
        async open(o) {
            const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
            const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
            const s = (m: string, p: Record<string, unknown> = {}): Promise<Record<string, unknown>> => cdp.send(m, p, sessionId)
            await Promise.all([s('Page.enable'), s('Runtime.enable')])
            await s('Emulation.setDeviceMetricsOverride', { width: o.viewport[0], height: o.viewport[1], deviceScaleFactor: o.scale ?? 1, mobile: o.mobile ?? false })
            if (o.mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
            const loaded = new Promise<void>((ok) => {
                const off = cdp.on('Page.loadEventFired', (_p, sid) => {
                    if (sid !== sessionId) return
                    off()
                    ok()
                })
            })
            const nav = (await s('Page.navigate', { url: o.url })) as { errorText?: string }
            if (nav.errorText) throw new Error(`${o.url}: ${nav.errorText}`)
            const timeout = o.timeout ?? 30_000
            const late = await Promise.race([loaded.then(() => false), Bun.sleep(timeout).then(() => true)])
            if (late) throw new Error(`${o.url} did not load in ${timeout / 1000} s`)
            return {
                async evaluate<T>(expression: string): Promise<T> {
                    const r = (await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string }; text?: string } }
                    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'an exception'}`)
                    return r.result?.value as T
                },
                async screenshot(format = 'jpeg') {
                    const r = (await s('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 92 } : {}), optimizeForSpeed: true })) as { data: string }
                    return Buffer.from(r.data, 'base64')
                },
                async close() {
                    await cdp.send('Target.closeTarget', { targetId }).catch(() => undefined)
                },
            }
        },
        async close() {
            await cdp.send('Browser.close').catch(() => undefined)
            ws.close()
            await Promise.race([proc.exited, Bun.sleep(3000)])
            drop()
        },
    }
}
