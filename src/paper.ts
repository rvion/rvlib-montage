// the stage's things in the paper cut out look: a paper ground with its grain, words on torn paper, an ink stamp, a
// speech bubble, a name badge, a post-it, a picture cut out with a white paper edge, rays and confetti. Each thing is
// drawn once at its own size with its soft shadow baked in; the stage places it. Pure drawing: no clock, no file but
// the cut out's own cache
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { SKRSContext2D } from '@napi-rs/canvas'
import type { PaperThing, Thing } from './layer.ts'
import { rnd } from './stage-kit.ts'
import { canvasLib } from './util/canvas-lib.ts'

type Canvas = import('@napi-rs/canvas').Canvas
type Src = { src: unknown; w: number; h: number }

const rgb = (hex: string): [number, number, number] => {
    const h = hex.slice(1)
    const f = h.length === 3 ? h.split('').map((c) => c + c) : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)]
    return f.map((x) => Number.parseInt(x, 16)) as [number, number, number]
}

/** a paper of one colour, its grain a soft noise of a few percent, the same on every build */
const grounds = new Map<string, Canvas>()
export function paperGround(color: string, [W, H]: readonly [number, number]): Canvas {
    const k = `${color}:${W}x${H}`
    const got = grounds.get(k)
    if (got) return got
    const m = canvasLib()
    const [r, g, b] = rgb(color)
    // the grain at half size, smoothed up by the scale
    const w = Math.ceil(W / 2)
    const h = Math.ceil(H / 2)
    const small = m.createCanvas(w, h)
    const sg = small.getContext('2d')
    const img = sg.createImageData(w, h)
    let seed = 3
    const next = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
    }
    for (let i = 0; i < w * h; i++) {
        // a normal deviate from two uniforms, about 3.5 % of the colour
        const n = Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())
        const f = 1 + 0.035 * n
        img.data[i * 4] = Math.min(255, r * f)
        img.data[i * 4 + 1] = Math.min(255, g * f)
        img.data[i * 4 + 2] = Math.min(255, b * f)
        img.data[i * 4 + 3] = 255
    }
    sg.putImageData(img, 0, 0)
    const c = m.createCanvas(W, H)
    const cg = c.getContext('2d')
    cg.imageSmoothingEnabled = true
    cg.drawImage(small, 0, 0, W, H)
    grounds.set(k, c)
    return c
}

/** a picture as an image layer sizes it: `cover` the frame as a ground does, `fit` into a box, then a paper `frame`
 *  around it (its bottom as wide as its second number, a print's); else as it is */
export function framed(img: { width: number; height: number }, th: Extract<Thing, { kind: 'image' }>, [W, H]: readonly [number, number]): { src: unknown; w: number; h: number } {
    if (!th.cover && !th.fit && !th.frame) return { src: img, w: img.width, h: img.height }
    const m = canvasLib()
    if (th.cover) {
        const k = Math.max(W / img.width, H / img.height)
        const [w, h] = [Math.round(img.width * k), Math.round(img.height * k)]
        const c = m.createCanvas(W, H)
        const g = c.getContext('2d')
        g.imageSmoothingQuality = 'high'
        g.drawImage(img as Canvas, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h)
        return { src: c, w: W, h: H }
    }
    const k = th.fit ? Math.min(th.fit[0] / img.width, th.fit[1] / img.height) : 1
    const [w, h] = [Math.round(img.width * k), Math.round(img.height * k)]
    const [side, bottom] = th.frame ?? [0, 0]
    const c = m.createCanvas(w + side * 2, h + side + bottom)
    const g = c.getContext('2d')
    g.fillStyle = th.paper ?? '#fdfcf8'
    if (th.frame) g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img as Canvas, side, side, w, h)
    return { src: c, w: c.width, h: c.height }
}

/** `sp` on a canvas padded for its shadow: dx, dy down right, a blur, an opacity; the shadow a warm dark */
export function withShadow<T extends Src>(sp: T, [dx, dy, blur, op]: readonly [number, number, number, number]): { src: Canvas; w: number; h: number } {
    if (op <= 0) return { src: sp.src as Canvas, w: sp.w, h: sp.h }
    const pad = Math.ceil(blur * 2 + Math.max(Math.abs(dx), Math.abs(dy)))
    const c = canvasLib().createCanvas(sp.w + pad * 2, sp.h + pad * 2)
    const g = c.getContext('2d')
    g.shadowColor = `rgba(30,20,10,${op})`
    g.shadowBlur = blur * 2
    g.shadowOffsetX = dx
    g.shadowOffsetY = dy
    g.drawImage(sp.src as Canvas, pad, pad, sp.w, sp.h)
    return { src: c, w: c.width, h: c.height }
}

/** a torn edge around a w by h box: points along each side, each pulled in by up to `jag` */
function torn(w: number, h: number, seed: unknown, jag = 6): [number, number][] {
    let k = 0
    const r = (): number => rnd('torn', seed, k++) * jag
    const pts: [number, number][] = []
    const n = Math.max(6, Math.floor(w / 40))
    const m = Math.max(4, Math.floor(h / 40))
    for (let i = 0; i <= n; i++) pts.push([(i * w) / n, r()])
    for (let i = 1; i <= m; i++) pts.push([w - r(), (i * h) / m])
    for (let i = n; i >= 0; i--) pts.push([(i * w) / n, h - r()])
    for (let i = m - 1; i > 0; i--) pts.push([r(), (i * h) / m])
    return pts
}

const DEFAULT_FONT: Record<PaperThing, [string, number]> = {
    label: ['Marker Felt', 700],
    stamp: ['Futura', 800],
    bubble: ['Marker Felt', 700],
    badge: ['Marker Felt', 700],
    note: ['Marker Felt', 700],
}
const fontOf = (family: string, weight: number, px: number): string => `${weight} ${px}px "${family}"`

/** a text's box as drawn: its width and how far it rises above and falls below its baseline */
const measure = (g: SKRSContext2D, s: string): { w: number; left: number; up: number; down: number } => {
    const m = g.measureText(s)
    return { w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, left: m.actualBoundingBoxLeft, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent }
}

/** words on paper, drawn once at their own size, the shadow baked in */
export function paperThing(th: Extract<Thing, { kind: PaperThing }>, text: string, shadow: readonly [number, number, number, number] | null, seed: string): { src: Canvas; w: number; h: number } {
    const m = canvasLib()
    const [family, weight] = [th.font ?? DEFAULT_FONT[th.kind][0], th.weight ?? DEFAULT_FONT[th.kind][1]]
    const size = th.size
    const scratch = m.createCanvas(4, 4).getContext('2d')
    scratch.font = fontOf(family, weight, size)
    const lines = text.split('\\n').flatMap((x) => x.split('\n'))
    const boxes = lines.map((l) => measure(scratch, l))
    const lw = Math.max(1, ...boxes.map((b) => b.w))
    const draw = (w: number, h: number, paint: (g: SKRSContext2D) => void, sh: readonly [number, number, number, number]): { src: Canvas; w: number; h: number } => {
        const c = m.createCanvas(Math.ceil(w), Math.ceil(h))
        const g = c.getContext('2d')
        paint(g)
        return withShadow({ src: c, w: c.width, h: c.height }, shadow ?? sh)
    }
    const words = (g: SKRSContext2D, cx: number, top: number, lh: number, ink: string, px = size, fam = family, wt = weight): void => {
        g.font = fontOf(fam, wt, px)
        g.fillStyle = ink
        g.textBaseline = 'alphabetic'
        lines.forEach((l, i) => {
            const b = measure(g, l)
            // each line centred on its own ink, its cap height centred in its row
            g.fillText(l, cx - b.w / 2 + b.left, top + i * lh + lh / 2 + (b.up - b.down) / 2)
        })
    }
    switch (th.kind) {
        case 'label': {
            const [px, py] = th.pad ?? [30, 16]
            const lh = size * 1.18
            const w = lw + px * 2
            const h = lh * lines.length + py * 2
            return draw(w + 4, h + 4, (g) => {
                g.fillStyle = th.paper ?? '#fffbee'
                g.beginPath()
                for (const [x, y] of torn(w, h, [seed, text])) g.lineTo(x + 2, y + 2)
                g.closePath()
                g.fill()
                words(g, 2 + w / 2, 2 + py, lh, th.ink ?? '#2d231e')
            }, [6, 8, 5, 0.35])
        }
        case 'stamp': {
            const lh = size * 1.1
            const w = lw + 70
            const h = lh * lines.length + 50
            const ink = th.ink ?? '#cd232d'
            const c = m.createCanvas(Math.ceil(w), Math.ceil(h))
            const g = c.getContext('2d')
            g.strokeStyle = ink
            g.lineWidth = 9
            g.beginPath()
            g.roundRect(8.5, 8.5, w - 17, h - 17, 14)
            g.stroke()
            words(g, w / 2, 25, lh, ink)
            // the ink's wear: one pixel in eight shows little ink
            const img = g.getImageData(0, 0, c.width, c.height)
            for (let i = 3; i < img.data.length; i += 4) if (rnd('wear', seed, text, i) < 0.13) img.data[i] = img.data[i]! * 0.15
            g.putImageData(img, 0, 0)
            return withShadow({ src: c, w: c.width, h: c.height }, shadow ?? [0, 0, 0, 0])
        }
        case 'bubble': {
            const lh = size * 1.2
            const w = lw + 80
            const h = lh * lines.length + 56
            const left = th.tail === 'left'
            const tx = w * (left ? 0.28 : 0.72)
            const tip: [number, number] = [tx + (left ? -30 : 30), h + 60]
            return draw(w + 20, h + 70, (g) => {
                g.fillStyle = '#ffffff'
                g.strokeStyle = '#1e1e1e'
                g.lineWidth = 5
                g.beginPath()
                g.moveTo(tx - 26, h - 10)
                g.lineTo(tx + 26, h - 10)
                g.lineTo(tip[0], tip[1])
                g.closePath()
                g.fill()
                g.stroke()
                g.beginPath()
                g.ellipse(6 + w / 2, 6 + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
                g.fill()
                g.stroke()
                // the tail's root painted over the ellipse's line, so tail and bubble are one shape
                g.beginPath()
                g.moveTo(tx - 21, h - 16)
                g.lineTo(tx + 21, h - 16)
                g.lineTo(tip[0], tip[1] - 9)
                g.closePath()
                g.fill()
                words(g, 6 + w / 2, 6 + 28, lh, th.ink ?? '#1e1919')
            }, [5, 7, 5, 0.3])
        }
        case 'badge': {
            const w = Math.max(lw + 34, 150)
            const h = size * 1.9
            const paper = th.paper ?? '#d72d37'
            return draw(w, h, (g) => {
                g.fillStyle = '#ffffff'
                g.strokeStyle = paper
                g.lineWidth = 3
                g.beginPath()
                g.roundRect(1.5, 1.5, w - 3, h - 3, 10)
                g.fill()
                g.stroke()
                g.fillStyle = paper
                g.beginPath()
                g.roundRect(0, 0, w, h * 0.33, [10, 10, 0, 0])
                g.fill()
                g.font = fontOf('Futura', 700, size * 0.42)
                const head = th.head ?? 'HELLO'
                const hb = measure(g, head)
                g.fillStyle = '#ffffff'
                g.fillText(head, w / 2 - hb.w / 2 + hb.left, h * 0.165 + (hb.up - hb.down) / 2)
                g.font = fontOf(family, weight, size)
                const b = measure(g, lines[0] ?? '')
                g.fillStyle = th.ink ?? '#1e1e3c'
                g.fillText(lines[0] ?? '', w / 2 - b.w / 2 + b.left, h * 0.33 + (h * 0.67) / 2 + (b.up - b.down) / 2)
            }, [3, 4, 3, 0.3])
        }
        case 'note': {
            const w = Math.max(250, lw + 60)
            const lh = size * 1.18
            const h = Math.max(170, 30 + lh * lines.length + 20)
            const [r, gg, b] = rgb(th.paper ?? '#ffe65a')
            return draw(w, h, (g) => {
                g.fillStyle = `rgb(${r},${gg},${b})`
                g.fillRect(0, 0, w, h)
                g.fillStyle = `rgb(${Math.max(0, r - 25)},${Math.max(0, gg - 25)},${Math.max(0, b - 25)})`
                g.fillRect(0, 0, w, 26)
                words(g, w / 2, 30 + (h - 30 - lh * lines.length) / 2, lh, th.ink ?? '#28233c')
            }, [5, 7, 4, 0.3])
        }
    }
}

/** light rays from (cx, cy), turning `spin` radians a second */
export function rays(g: SKRSContext2D, cx: number, cy: number, t: number, th: Extract<Thing, { kind: 'rays' }>, reach: number): void {
    g.fillStyle = th.color
    const half = 1.44 / th.count
    for (let k = 0; k < th.count; k++) {
        const a = (k * 2 * Math.PI) / th.count + t * th.spin
        g.beginPath()
        g.moveTo(cx, cy)
        g.lineTo(cx + reach * Math.cos(a - half), cy + reach * Math.sin(a - half))
        g.lineTo(cx + reach * Math.cos(a + half), cy + reach * Math.sin(a + half))
        g.closePath()
        g.fill()
    }
}

/** paper confetti over the frame: still where they lie, or falling `fall` pixels a second from `u` = 0, each turning
 *  and flattening as it falls */
export function confetti(g: SKRSContext2D, u: number, th: Extract<Thing, { kind: 'confetti' }>, [W, H]: readonly [number, number], seed: string): void {
    for (let i = 0; i < th.count; i++) {
        const r = (k: string): number => rnd('confetti', th.seed, seed, i, k)
        const sz = th.size[0] + r('size') * (th.size[1] - th.size[0])
        const col = th.colors[Math.floor(r('colour') * th.colors.length) % th.colors.length]!
        let x: number
        let y: number
        let a: number
        let flat = r('flat') * 0.4 + 0.2
        if (th.fall > 0) {
            const tt = u - r('delay') * 0.8
            if (tt <= 0) continue
            const v = th.fall * (0.75 + r('speed') * 0.5)
            y = tt * v - 40
            if (y > H + 40) continue
            const ph = r('phase') * 6.3
            x = 40 + r('x') * (W - 80) + Math.sin(tt * 3 + ph) * 50
            a = tt * 4 + ph
            flat = 0.55 * Math.abs(Math.cos(a * 1.3)) + 0.1
        } else {
            x = 40 + r('x') * (W - 80)
            y = 20 + r('y') * (H - 320)
            a = r('angle') * 6.3
        }
        g.save()
        g.translate(x, y)
        g.rotate(a)
        g.fillStyle = col
        if (th.round) {
            g.beginPath()
            g.arc(0, 0, sz, 0, Math.PI * 2)
            g.fill()
        } else g.fillRect(-sz, -sz * flat, sz * 2, sz * flat * 2)
        g.restore()
    }
}

/** the box of the head and shoulders in an alpha mask: the head's width from the widest rows of its top band, its
 *  middle from the top rows' middles, then three head widths across and 3.1 down from just above its top */
export function bustBox(alpha: Uint8Array, w: number, h: number, nudge: [number, number] = [0, 0], head = 1): [number, number, number, number] {
    const rows: number[] = []
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++)
            if (alpha[y * w + x]! > 128) {
                rows.push(y)
                break
            }
    }
    if (rows.length === 0) return [0, 0, w, h]
    const y0 = rows[0]!
    const widths: number[] = []
    const centers: number[] = []
    for (let y = y0; y < Math.min(h, y0 + Math.max(4, Math.floor(rows.length * 0.5))); y++) {
        let a = -1
        let b = -1
        for (let x = 0; x < w; x++)
            if (alpha[y * w + x]! > 128) {
                if (a < 0) a = x
                b = x
            }
        if (a < 0) continue
        widths.push(b - a)
        centers.push((a + b) / 2)
    }
    const band = widths.slice(0, Math.max(3, Math.floor(widths.length * 0.22))).sort((p, q) => p - q)
    let hw = band[Math.min(band.length - 1, Math.floor(0.9 * (band.length - 1) + 0.5))]! * head
    const mids = centers.slice(0, Math.max(3, Math.floor(centers.length * 0.15))).sort((p, q) => p - q)
    const cx = mids[Math.floor(mids.length / 2)]! + nudge[0] * hw
    hw = Math.max(hw, 1)
    const top = y0 - hw * 0.12 + nudge[1] * hw
    return [Math.floor(cx - hw * 1.5), Math.floor(top), Math.floor(cx + hw * 1.5), Math.floor(top + hw * 3.1)]
}

/** a picture with an alpha as a paper cut out, a png kept by its bytes and words: `bust` cropped to head and
 *  shoulders, scaled to `height`, its colour lifted, its alpha made sharp, a white paper edge `edge` pixels wide */
export async function cutoutPng(file: string, th: { bust: boolean; edge: number; height: number; nudge: [number, number]; head: number }, dir: string): Promise<string> {
    const key = createHash('sha1').update(readFileSync(file)).update(JSON.stringify([1, th.bust, th.edge, th.height, th.nudge, th.head])).digest('hex').slice(0, 16)
    const out = join(dir, `cutout-${key}.png`)
    if (existsSync(out)) return out
    mkdirSync(dir, { recursive: true })
    const sharp = (await import('sharp')).default
    const src = sharp(file).ensureAlpha()
    const { data, info } = await src.raw().toBuffer({ resolveWithObject: true })
    const [W, H] = [info.width, info.height]
    let box: [number, number, number, number] = [0, 0, W, H]
    if (th.bust) {
        const a = new Uint8Array(W * H)
        for (let i = 0; i < W * H; i++) a[i] = data[i * 4 + 3]!
        box = bustBox(a, W, H, th.nudge, th.head)
    }
    // the box may reach past the picture: it is padded with clear pixels first
    const [l, t, r, b] = box
    const padL = Math.max(0, -l)
    const padT = Math.max(0, -t)
    const padR = Math.max(0, r - W)
    const padB = Math.max(0, b - H)
    // sharp extracts before it extends in one pipeline: two pipelines, so the crop reads the padded picture
    const padded = await sharp(data, { raw: { width: W, height: H, channels: 4 } })
        .extend({ left: padL, top: padT, right: padR, bottom: padB, background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
    const crop = await sharp(padded)
        .extract({ left: l + padL, top: t + padT, width: r - l, height: b - t })
        .png()
        .toBuffer()
    const scale = th.height / (b - t)
    const cw = Math.max(1, Math.round((r - l) * scale))
    const sized = await sharp(crop).resize(cw, th.height, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true })
    const lifted = await sharp(sized.data, { raw: { width: cw, height: th.height, channels: 4 } })
        .modulate({ saturation: 1.25 })
        .linear(1.08, -0.04 * 128)
        .sharpen({ sigma: 1 })
        .raw()
        .toBuffer()
    // the body: its alpha cut sharp; the paper: that alpha grown by the edge, a white a shade warm
    const pad = th.edge + 10
    const PW = cw + pad * 2
    const PH = th.height + pad * 2
    const body = new Uint8Array(PW * PH)
    for (let y = 0; y < th.height; y++) for (let x = 0; x < cw; x++) body[(y + pad) * PW + x + pad] = sized.data[(y * cw + x) * 4 + 3]! > 110 ? 255 : 0
    const grown = dilate(body, PW, PH, th.edge)
    const px = new Uint8Array(PW * PH * 4)
    for (let i = 0; i < PW * PH; i++) {
        if (body[i]) {
            const y = Math.floor(i / PW) - pad
            const x = (i % PW) - pad
            const j = (y * cw + x) * 4
            px[i * 4] = lifted[j]!
            px[i * 4 + 1] = lifted[j + 1]!
            px[i * 4 + 2] = lifted[j + 2]!
            px[i * 4 + 3] = 255
        } else if (grown[i]) {
            px[i * 4] = 252
            px[i * 4 + 1] = 250
            px[i * 4 + 2] = 244
            px[i * 4 + 3] = 255
        }
    }
    const part = `${out}.${process.pid}.part.png`
    await sharp(px, { raw: { width: PW, height: PH, channels: 4 } }).png().toFile(part)
    renameSync(part, out)
    return out
}

/** `m` grown by a disc of radius `r`: a pixel is set when any set pixel lies within r */
function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
    if (r <= 0) return m
    // two passes of a square grow, then the corners cut back by the distance: a round edge, as a paper cut has
    const out = new Uint8Array(w * h)
    const offs: [number, number][] = []
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) offs.push([dx, dy])
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            if (!m[y * w + x]) continue
            // only an edge pixel grows: a pixel with a clear neighbour
            if (x > 0 && x < w - 1 && y > 0 && y < h - 1 && m[y * w + x - 1] && m[y * w + x + 1] && m[(y - 1) * w + x] && m[(y + 1) * w + x]) {
                out[y * w + x] = 1
                continue
            }
            for (const [dx, dy] of offs) {
                const X = x + dx
                const Y = y + dy
                if (X >= 0 && X < w && Y >= 0 && Y < h) out[Y * w + X] = 1
            }
        }
    return out
}
