// an envelope around a shot: `wrap browser|window|phone [words]` puts the take in a Chrome like window (its tabs and
// address bar), a desktop window (its title bar and three lights) or a phone (its frame, its status bar), over the
// brand's ground or a colour or a picture. The take fills the envelope's box; one picture, drawn once and kept, lays the
// ground, the shadow and the chrome over it with the box cut out. A page or a cast wrapped films at the box's shape.
//
// the one constraint a reader breaks first: the box is in the frame's pixels and even on every side, since the take is
// scaled into it and the drawn picture is laid over it at 0,0; both come from `wrapGeometry` alone
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { canvasLib } from './util/canvas-lib.ts'

export const WRAP_KINDS = ['browser', 'window', 'phone'] as const
export type WrapKind = (typeof WRAP_KINDS)[number]

export interface Wrap {
    line: number
    kind: WrapKind
    /** the browser's address bar */
    url: string | null
    /** the browser's tab, the window's title bar */
    title: string | null
    /** what lies under the envelope: a colour, a picture (its path as written), or the brand's ground (null) */
    on: { color: string } | { picture: string } | null
    /** the envelope's height, a share of the frame's */
    scale: number
    /** the shadow's strength, 0 to 1 */
    shadow: number
    light: boolean
}

/** the envelope's height, a share of the frame's, when the line names none */
export const WRAP_SCALE: Readonly<Record<WrapKind, number>> = { browser: 0.86, window: 0.84, phone: 0.9 }
const WRAP_SHADOW = 0.5

export class WrapError extends Error {}
const bad = (m: string): never => {
    throw new WrapError(m)
}

/** `wrap <kind> [url "<text>"] [title "<text>"] [on <#colour|picture>] [scale <n>] [shadow <n>] [light]` */
export function wrapLine(rest: readonly { text: string; quoted: boolean }[], line: number): Wrap {
    const kind = rest[0]?.text ?? ''
    if (rest[0]?.quoted || !(WRAP_KINDS as readonly string[]).includes(kind)) bad(`wrap wants ${WRAP_KINDS.join(', ')}, got ${kind || 'nothing'}`)
    const k = kind as WrapKind
    const w: Wrap = { line, kind: k, url: null, title: null, on: null, scale: WRAP_SCALE[k], shadow: WRAP_SHADOW, light: false }
    const seen = new Set<string>()
    const num = (key: string, v: { text: string } | undefined, min: number, max: number): number => {
        const n = Number(v?.text)
        if (!v || !Number.isFinite(n) || n < min || n > max) bad(`wrap ${key} wants a number, ${min} to ${max}${v ? `, got ${v.text}` : ''}`)
        return n
    }
    const takes = k === 'browser' ? 'url, title, on, scale, shadow, light' : k === 'window' ? 'title, on, scale, shadow, light' : 'on, scale, shadow, light'
    for (let i = 1; i < rest.length; i++) {
        const word = rest[i]!
        if (word.quoted) bad(`wrap ${k}: a quoted text "${word.text}" where a word was expected`)
        if (seen.has(word.text)) bad(`wrap ${k}: ${word.text} given twice`)
        seen.add(word.text)
        const v = rest[i + 1]
        switch (word.text) {
            case 'url':
            case 'title':
                if (word.text === 'url' ? k !== 'browser' : k === 'phone') bad(`wrap ${k}: unknown word ${word.text} (wrap ${k} takes ${takes})`)
                if (!v?.quoted) bad(`wrap ${k} ${word.text} wants a quoted text`)
                w[word.text] = v!.text
                i++
                break
            case 'on': {
                if (!v || v.quoted) bad(`wrap ${k} on wants a colour (#rgb, #rrggbb) or a picture (.png, .jpg, .webp)`)
                if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v!.text)) w.on = { color: v!.text }
                else if (/\.(png|jpe?g|webp)$/i.test(v!.text)) w.on = { picture: v!.text }
                else bad(`wrap ${k} on wants a colour (#rgb, #rrggbb) or a picture (.png, .jpg, .webp), got ${v!.text}`)
                i++
                break
            }
            case 'scale':
                w.scale = num('scale', v, 0.3, 1)
                i++
                break
            case 'shadow':
                w.shadow = num('shadow', v, 0, 1)
                i++
                break
            case 'light':
                w.light = true
                break
            default:
                bad(`wrap ${k}: unknown word ${word.text} (wrap ${k} takes ${takes})`)
        }
    }
    return w
}

export interface Rect {
    x: number
    y: number
    w: number
    h: number
}

/** where the envelope stands in a frame W by H: its body, its corner radius, the box the take fills (its bottom
 *  corners rounded by `r`), and its own parts */
export interface WrapGeometry {
    body: Rect
    radius: number
    box: Rect
    /** the box's bottom corners; its top ones are square under the chrome */
    r: number
    /** the height of the chrome over the box: the tabs and toolbar, the title bar, the status bar */
    top: number
    /** a phone's frame, its thickness */
    bezel: number
}

const even = (x: number): number => 2 * Math.round(x / 2)

export function wrapGeometry(w: Pick<Wrap, 'kind' | 'scale'>, [W, H]: readonly [number, number]): WrapGeometry {
    if (w.kind === 'phone') {
        const ph = H * w.scale
        // a modern phone's shape, its frame included: about 19.5 by 9 behind the glass
        const pw = Math.min(W * 0.96, ph * 0.488)
        const bezel = Math.max(4, pw * 0.035)
        const radius = pw * 0.15
        const top = ph * 0.052
        const body = { x: (W - pw) / 2, y: (H - ph) / 2, w: pw, h: ph }
        const x = even(body.x + bezel)
        const y = even(body.y + bezel + top)
        return { body, radius, box: { x, y, w: even(body.x + pw - bezel) - x, h: even(body.y + ph - bezel) - y }, r: radius - bezel, top, bezel }
    }
    const bh = H * w.scale
    const bw = Math.min(W * 0.96, W * w.scale)
    const u = bh / 100
    const top = w.kind === 'browser' ? 11.6 * u : 5 * u
    const body = { x: (W - bw) / 2, y: (H - bh) / 2, w: bw, h: bh }
    const radius = 1.6 * u
    const x = even(body.x)
    const y = even(body.y + top)
    return { body, radius, box: { x, y, w: even(body.x + bw) - x, h: even(body.y + bh) - y }, r: radius, top, bezel: 0 }
}

/** the size a page or a cast films at to fill the box: a phone's page 390 css pixels wide, a desktop page 1280, a
 *  terminal at the box itself */
export function wrapViewport(w: Pick<Wrap, 'kind' | 'scale'>, size: readonly [number, number], film: 'page' | 'cast'): [number, number] {
    const { box } = wrapGeometry(w, size)
    if (film === 'cast') return [box.w, box.h]
    const css = w.kind === 'phone' ? 390 : 1280
    return [css, Math.round((css * box.h) / box.w)]
}

const CHROME = {
    dark: { strip: '#202124', tab: '#35363a', bar: '#35363a', field: '#202124', ink: '#e8eaed', dim: '#9aa0a6', title: '#2a2a2e', titleInk: '#c8c8cc', status: '#000000', statusInk: '#ffffff', rim: 'rgba(255,255,255,0.10)' },
    light: { strip: '#dee1e6', tab: '#ffffff', bar: '#ffffff', field: '#f1f3f4', ink: '#202124', dim: '#5f6368', title: '#ececec', titleInk: '#4d4d4d', status: '#ffffff', statusInk: '#000000', rim: 'rgba(0,0,0,0.12)' },
} as const

/** bump when the same envelope draws differently */
const WRAP_VERSION = 1

type Ctx = ReturnType<ReturnType<ReturnType<typeof canvasLib>['createCanvas']>['getContext']>

const rounded = (g: Ctx, x: number, y: number, w: number, h: number, r: number | [number, number, number, number]): void => {
    const [a, b, c, d] = typeof r === 'number' ? [r, r, r, r] : r
    g.beginPath()
    g.moveTo(x + a, y)
    g.lineTo(x + w - b, y)
    g.quadraticCurveTo(x + w, y, x + w, y + b)
    g.lineTo(x + w, y + h - c)
    g.quadraticCurveTo(x + w, y + h, x + w - c, y + h)
    g.lineTo(x + d, y + h)
    g.quadraticCurveTo(x, y + h, x, y + h - d)
    g.lineTo(x, y + a)
    g.quadraticCurveTo(x, y, x + a, y)
    g.closePath()
}

const SANS = 'Helvetica Neue, Helvetica, Arial, sans-serif'

/** a text cut to `max` pixels wide, an ellipsis at its end */
const fitText = (g: Ctx, text: string, max: number): string => {
    if (g.measureText(text).width <= max) return text
    let t = text
    while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1)
    return `${t}…`
}

function lights(g: Ctx, x: number, cy: number, d: number): void {
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
        g.fillStyle = c
        g.beginPath()
        g.arc(x + d / 2 + i * d * 1.75, cy, d / 2, 0, Math.PI * 2)
        g.fill()
    })
}

export interface WrapDraw {
    wrap: Wrap
    size: readonly [number, number]
    /** the brand's ground, middle then edge */
    ground: readonly [string, string]
    /** the picture `on` names, found; null with none */
    picture: string | null
    /** the address bar's and the title's words when the line gives none */
    url: string | null
    title: string | null
}

/** the envelope as one picture, the box cut out: drawn once into `dir` and kept, so its file never moves a piece's key */
export async function drawWrap(dir: string, d: WrapDraw): Promise<{ file: string; box: Rect }> {
    const [W, H] = d.size
    const geo = wrapGeometry(d.wrap, d.size)
    const url = d.wrap.url ?? d.url
    const title = d.wrap.title ?? d.title
    const pic = d.picture ? new Bun.CryptoHasher('sha1').update(readFileSync(d.picture)).digest('hex') : null
    const key = new Bun.CryptoHasher('sha1').update(JSON.stringify([WRAP_VERSION, { ...d.wrap, line: 0 }, d.size, d.ground, pic, url, title])).digest('hex').slice(0, 16)
    const file = join(dir, 'wrap', `${d.wrap.kind}-${W}x${H}-${key}.png`)
    if (existsSync(file)) return { file, box: geo.box }
    const { createCanvas, loadImage } = canvasLib()
    const c = createCanvas(W, H)
    const g = c.getContext('2d')
    // the ground
    const on = d.wrap.on
    if (on && 'color' in on) {
        g.fillStyle = on.color
        g.fillRect(0, 0, W, H)
    } else if (on && d.picture) {
        const img = await loadImage(d.picture)
        const k = Math.max(W / img.width, H / img.height)
        g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k)
    } else {
        const grad = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.6)
        grad.addColorStop(0, d.ground[0])
        grad.addColorStop(1, d.ground[1])
        g.fillStyle = grad
        g.fillRect(0, 0, W, H)
    }
    const C = d.wrap.light ? CHROME.light : CHROME.dark
    const { body, radius } = geo
    // the shadow, soft and below
    if (d.wrap.shadow > 0) {
        g.save()
        g.shadowColor = `rgba(0,0,0,${(0.65 * d.wrap.shadow).toFixed(3)})`
        g.shadowBlur = H * 0.06
        g.shadowOffsetY = H * 0.022
        g.fillStyle = '#000'
        rounded(g, body.x, body.y, body.w, body.h, radius)
        g.fill()
        g.restore()
    }
    const u = body.h / 100
    if (d.wrap.kind === 'phone') {
        // the frame: a dark band with a fine rim, the glass inside it, its side buttons
        g.fillStyle = '#1b1b1f'
        rounded(g, body.x, body.y, body.w, body.h, radius)
        g.fill()
        g.strokeStyle = 'rgba(255,255,255,0.18)'
        g.lineWidth = Math.max(1, geo.bezel * 0.12)
        rounded(g, body.x + g.lineWidth / 2, body.y + g.lineWidth / 2, body.w - g.lineWidth, body.h - g.lineWidth, radius)
        g.stroke()
        g.fillStyle = '#2a2a30'
        const bw = Math.max(2, geo.bezel * 0.35)
        g.fillRect(body.x - bw, body.y + body.h * 0.2, bw, body.h * 0.06)
        g.fillRect(body.x - bw, body.y + body.h * 0.29, bw, body.h * 0.1)
        g.fillRect(body.x + body.w, body.y + body.h * 0.25, bw, body.h * 0.14)
        const sx = body.x + geo.bezel
        const sy = body.y + geo.bezel
        const sw = body.w - 2 * geo.bezel
        // the status bar: the time, the island, the signal, the wifi and the battery
        g.fillStyle = C.status
        rounded(g, sx, sy, sw, geo.top + geo.r, [geo.r, geo.r, 0, 0])
        g.fill()
        const cy = sy + geo.top * 0.55
        g.fillStyle = C.statusInk
        g.font = `600 ${geo.top * 0.42}px ${SANS}`
        g.textBaseline = 'middle'
        g.textAlign = 'center'
        g.fillText('9:41', sx + sw * 0.19, cy)
        g.fillStyle = '#000'
        const iw = sw * 0.3
        const ih = geo.top * 0.62
        rounded(g, sx + (sw - iw) / 2, cy - ih / 2, iw, ih, ih / 2)
        g.fill()
        g.fillStyle = C.statusInk
        const bx = sx + sw * 0.84
        const bh = geo.top * 0.26
        for (let i = 0; i < 4; i++) g.fillRect(bx - sw * 0.16 + i * bh * 0.45, cy + bh / 2 - bh * (0.4 + i * 0.2), bh * 0.3, bh * (0.4 + i * 0.2))
        g.beginPath()
        g.arc(bx - sw * 0.035, cy + bh * 0.45, bh * 0.95, -Math.PI * 0.75, -Math.PI * 0.25)
        g.lineTo(bx - sw * 0.035, cy + bh * 0.45)
        g.closePath()
        g.fill()
        g.strokeStyle = C.statusInk
        g.lineWidth = Math.max(1, bh * 0.1)
        rounded(g, bx, cy - bh * 0.5, bh * 2.1, bh, bh * 0.3)
        g.stroke()
        rounded(g, bx + bh * 0.2, cy - bh * 0.3, bh * 1.5, bh * 0.6, bh * 0.15)
        g.fill()
    } else {
        g.fillStyle = d.wrap.kind === 'browser' ? C.strip : C.title
        rounded(g, body.x, body.y, body.w, body.h, radius)
        g.fill()
        const pad = 1.6 * u
        if (d.wrap.kind === 'window') {
            lights(g, body.x + pad, body.y + geo.top / 2, 1.25 * u)
            if (title) {
                g.fillStyle = C.titleInk
                g.font = `500 ${1.9 * u}px ${SANS}`
                g.textAlign = 'center'
                g.textBaseline = 'middle'
                g.fillText(fitText(g, title, body.w * 0.6), body.x + body.w / 2, body.y + geo.top / 2)
            }
        } else {
            const strip = 5.2 * u
            lights(g, body.x + pad, body.y + strip / 2, 1.15 * u)
            // the active tab, its top corners round
            const tx = body.x + pad + 7.5 * u
            const tw = Math.min(body.w * 0.32, 34 * u)
            g.fillStyle = C.tab
            rounded(g, tx, body.y + strip * 0.22, tw, strip * 0.78 + 1, [0.9 * u, 0.9 * u, 0, 0])
            g.fill()
            g.fillStyle = C.ink
            g.font = `500 ${1.7 * u}px ${SANS}`
            g.textAlign = 'left'
            g.textBaseline = 'middle'
            const host = (() => {
                try {
                    return url ? new URL(/^[a-z]+:\/\//.test(url) ? url : `https://${url}`).host : null
                } catch {
                    return null
                }
            })()
            g.fillText(fitText(g, title ?? host ?? 'New Tab', tw - 4 * u), tx + 1.6 * u, body.y + strip * 0.61)
            g.fillStyle = C.dim
            g.font = `400 ${2.2 * u}px ${SANS}`
            g.fillText('+', tx + tw + 1.4 * u, body.y + strip * 0.6)
            // the toolbar: back, forward, reload, then the address field
            g.fillStyle = C.bar
            g.fillRect(body.x, body.y + strip, body.w, geo.top - strip)
            const by = body.y + strip + (geo.top - strip) / 2
            g.strokeStyle = C.dim
            g.lineWidth = Math.max(1, 0.22 * u)
            g.lineCap = 'round'
            const arrow = (x: number, dir: number): void => {
                g.beginPath()
                g.moveTo(x + dir * 0.8 * u, by)
                g.lineTo(x - dir * 0.8 * u, by)
                g.moveTo(x - dir * 0.1 * u, by - 0.7 * u)
                g.lineTo(x - dir * 0.8 * u, by)
                g.lineTo(x - dir * 0.1 * u, by + 0.7 * u)
                g.stroke()
            }
            arrow(body.x + pad + 1 * u, 1)
            arrow(body.x + pad + 4.4 * u, -1)
            g.beginPath()
            g.arc(body.x + pad + 8 * u, by, 0.75 * u, -Math.PI * 0.2, Math.PI * 1.55)
            g.stroke()
            const fx = body.x + pad + 10.6 * u
            const fh = (geo.top - strip) * 0.66
            g.fillStyle = C.field
            rounded(g, fx, by - fh / 2, body.x + body.w - pad - fx, fh, fh / 2)
            g.fill()
            if (url) {
                g.fillStyle = C.ink
                g.font = `400 ${1.75 * u}px ${SANS}`
                g.fillText(fitText(g, url.replace(/^https?:\/\//, ''), body.x + body.w - pad - fx - 4 * u), fx + 2 * u, by)
            }
        }
        g.strokeStyle = C.rim
        g.lineWidth = 1
        rounded(g, body.x + 0.5, body.y + 0.5, body.w - 1, body.h - 1, radius)
        g.stroke()
    }
    // the box cut out: the take shows through it
    const { box, r } = geo
    g.save()
    g.globalCompositeOperation = 'destination-out'
    rounded(g, box.x, box.y, box.w, box.h, [0, 0, r, r])
    g.fill()
    g.restore()
    mkdirSync(dirname(file), { recursive: true })
    const part = `${file}.${process.pid}.part.png`
    await Bun.write(part, await c.encode('png'))
    renameSync(part, file)
    return { file, box }
}
