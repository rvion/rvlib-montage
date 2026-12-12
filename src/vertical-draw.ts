// what the vertical short draws itself, full frame pngs ffmpeg lays over the cut (vertical.ts): the lockup at each
// scale of its pop with the watermark, the watermark alone for the outro, the end card and its image apart (it hops
// in). In the look's colours and face, sized by the frame's width; each cached on what it draws
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas'
import { createCanvas, loadImage } from './util/canvas-lib.ts'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { alpha, luminance, type TrailerLook } from './look.ts'
import { face, lookFiles, registerFace } from './titles.ts'
import { POP_S, popScale, SAFE_BOTTOM, SAFE_TOP, type VerticalLook } from './vertical.ts'

/** bump when a drawing changes: every cached frame draws again */
const DRAWING = 1
/** a wordmark's width in the lockup at 1080 px wide: small, and still read on a phone */
const LOCKUP_W = 560
const WATERMARK = { margin: 40, height: 72 } as const

type Images = Map<string, Image>

/** the images a look names, loaded once; a path the brand names that is not in the repo fails loud */
async function images(root: string, vl: VerticalLook): Promise<Images> {
    const out: Images = new Map()
    for (const p of [vl.lockup?.image, vl.lockup?.logo, vl.watermark?.image, vl.end?.image]) {
        if (!p || out.has(p)) continue
        const abs = join(root, p)
        if (!existsSync(abs)) throw new Error(`the brand's vertical look names ${p}, which is not in the repo (brand.look.vertical in montage.config.ts, or the host's brand)`)
        out.set(p, await loadImage(abs))
    }
    return out
}

const key = (parts: unknown): string => new Bun.CryptoHasher('sha1').update(JSON.stringify([DRAWING, parts])).digest('hex').slice(0, 16)

/** what the drawings read from disk, as it stands: a new image draws again */
const files = (root: string, look: TrailerLook, vl: VerticalLook): unknown[] => [
    lookFiles(look, root),
    ...[vl.lockup?.image, vl.watermark?.image, vl.end?.image].map((p) => (p && existsSync(join(root, p)) ? [p, statSync(join(root, p)).size, statSync(join(root, p)).mtimeMs] : p)),
]

const png = (c: Canvas, file: string): string => {
    writeFileSync(file, c.toBuffer('image/png'))
    return file
}

/** a line of words in the face and `fill`, `*word*` in the accent, centred on x */
function words(g: SKRSContext2D, look: TrailerLook, text: string, cx: number, cy: number, px: number, fill: string): void {
    face(g, look, px, 900)
    const parts = text.split('*').map((t, i) => ({ t, key: i % 2 === 1 }))
    let x = cx - g.measureText(parts.map((p) => p.t).join('')).width / 2
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    for (const p of parts) {
        g.fillStyle = p.key ? look.accent : fill
        g.fillText(p.t, x, cy)
        x += g.measureText(p.t).width
    }
}

/** a name as the `logo` title draws it: the edge under it, light into the accent down its height */
function name(g: SKRSContext2D, look: TrailerLook, text: string, x: number, cy: number, px: number, align: 'left' | 'center'): void {
    face(g, look, px, 900)
    g.textAlign = align
    g.textBaseline = 'middle'
    g.save()
    g.lineJoin = 'round'
    g.lineWidth = px * 0.14
    g.strokeStyle = look.edge
    g.shadowColor = alpha(look.edge, 0.55)
    g.shadowBlur = px * 0.25
    g.shadowOffsetY = px * 0.06
    g.strokeText(text, x, cy)
    g.restore()
    const grad = g.createLinearGradient(0, cy - px / 2, 0, cy + px / 2)
    grad.addColorStop(0.1, look.light)
    grad.addColorStop(0.6, look.accent)
    g.fillStyle = grad
    g.fillText(text, x, cy)
}

/** the lockup from `top` at `scale`, centred: the wordmark, else the logo and the name in a row; its tag under it.
 *  Returns where it ends */
function lockup(g: SKRSContext2D, look: TrailerLook, lk: NonNullable<VerticalLook['lockup']>, img: Images, W: number, top: number, scale: number): number {
    const k = (W / 1080) * scale
    let y = top
    const mark = lk.image ? img.get(lk.image) : undefined
    if (mark) {
        const w = LOCKUP_W * k
        const h = (w * mark.height) / mark.width
        g.drawImage(mark, (W - w) / 2, y, w, h)
        y += h + 10 * k
    } else {
        const logo = lk.logo ? img.get(lk.logo) : undefined
        const iconH = logo ? 112 * k : 0
        const iconW = logo ? (iconH * logo.width) / logo.height : 0
        const gap = logo ? 26 * k : 0
        face(g, look, 88 * k, 900)
        const room = W * 0.84 - iconW - gap
        const px = 88 * k * Math.min(1, room / Math.max(1, g.measureText(lk.name).width))
        face(g, look, px, 900)
        const tw = g.measureText(lk.name).width
        const rowH = Math.max(iconH, px * 1.15)
        const x0 = (W - (iconW + gap + tw)) / 2
        if (logo) {
            g.save()
            g.shadowColor = alpha(look.edge, 0.6)
            g.shadowBlur = 20 * k
            g.drawImage(logo, x0, y + (rowH - iconH) / 2, iconW, iconH)
            g.restore()
        }
        name(g, look, lk.name, x0 + iconW + gap, y + rowH / 2, px, 'left')
        y += rowH + 14 * k
    }
    if (!lk.tag) return y
    const size = 30 * k
    face(g, look, size, 900)
    const tag = lk.tag.toUpperCase()
    const spacing = 3 * k
    const tw = [...tag].reduce((n, ch) => n + g.measureText(ch).width + spacing, -spacing)
    const [pw, ph] = [tw + size * 1.2, Math.round(size * 1.5)]
    const x = (W - pw) / 2
    g.fillStyle = look.chip.fill
    g.strokeStyle = look.edge
    g.lineWidth = 4 * k
    g.beginPath()
    g.roundRect(x, y, pw, ph, ph / 2)
    g.fill()
    g.stroke()
    g.fillStyle = look.chip.ink
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    let tx = x + size * 0.6
    for (const ch of tag) {
        g.fillText(ch, tx, y + ph / 2 + 2 * k)
        tx += g.measureText(ch).width + spacing
    }
    return y + ph
}

/** the watermark in its bottom corner: the image, the word beside it */
function watermark(g: SKRSContext2D, look: TrailerLook, badge: NonNullable<VerticalLook['watermark']>, img: Images, [W, H]: readonly [number, number]): void {
    const k = W / 1080
    const h = WATERMARK.height * k
    const m = WATERMARK.margin * k
    const pic = badge.image ? img.get(badge.image) : undefined
    const pw = pic ? (h * pic.width) / pic.height : 0
    const px = h * 0.46
    face(g, look, px, 900)
    const tw = badge.text ? g.measureText(badge.text).width : 0
    const gap = pic && badge.text ? 12 * k : 0
    const width = pw + gap + tw
    const x = badge.corner === 'left' ? m : W - m - width
    const top = H - m - h
    g.save()
    g.globalAlpha = 0.92
    g.shadowColor = alpha(look.edge, 0.5)
    g.shadowBlur = 12 * k
    if (pic) g.drawImage(pic, x, top, pw, h)
    if (badge.text) {
        g.textAlign = 'left'
        g.textBaseline = 'middle'
        g.fillStyle = look.light
        g.fillText(badge.text, x + pw + gap, top + h / 2)
    }
    g.restore()
}

/** what the short wears, frame by frame of the lockup's pop (one frame when it has no lockup), the watermark drawn
 *  in: `wear-<key>-NN.png`; null when it wears nothing */
export async function drawWear(dir: string, root: string, look: TrailerLook, vl: VerticalLook, size: readonly [number, number], fps: number): Promise<{ pattern: string; frames: number } | null> {
    if (!vl.lockup && !vl.watermark) return null
    const frames = vl.lockup ? Math.round(POP_S * fps) + 1 : 1
    const stem = `wear-${key([size, fps, look, vl.lockup, vl.watermark, files(root, look, vl)])}`
    const pattern = join(dir, `${stem}-%02d.png`)
    const at = (f: number): string => join(dir, `${stem}-${String(f).padStart(2, '0')}.png`)
    if (existsSync(at(frames - 1))) return { pattern, frames }
    mkdirSync(dir, { recursive: true })
    registerFace(look, root)
    const img = await images(root, vl)
    const [W, H] = size
    const top = Math.round(H * SAFE_TOP) + 8 * (W / 1080)
    const probe = createCanvas(W, H).getContext('2d')
    const h1 = vl.lockup ? lockup(probe, look, vl.lockup, img, W, 0, 1) : 0
    for (let f = 0; f < frames; f++) {
        const c = createCanvas(W, H)
        const g = c.getContext('2d')
        if (vl.lockup) {
            // a soft shade from the top, then the lockup scaled about its middle: the pop grows in place
            const shade = g.createLinearGradient(0, 0, 0, top + h1 + 120)
            shade.addColorStop(0, alpha(look.edge, 0.5))
            shade.addColorStop(1, alpha(look.edge, 0))
            g.fillStyle = shade
            g.fillRect(0, 0, W, top + h1 + 120)
            const s = popScale(f / fps)
            const hk = lockup(probe, look, vl.lockup, img, W, 0, s)
            lockup(g, look, vl.lockup, img, W, top + (h1 - hk) / 2, s)
        }
        if (vl.watermark) watermark(g, look, vl.watermark, img, size)
        png(c, at(f))
    }
    return { pattern, frames }
}

/** the watermark alone, laid over the outro; null without one */
export async function drawMark(dir: string, root: string, look: TrailerLook, vl: VerticalLook, size: readonly [number, number]): Promise<string | null> {
    if (!vl.watermark) return null
    const file = join(dir, `mark-${key([size, look, vl.watermark, files(root, look, vl)])}.png`)
    if (existsSync(file)) return file
    mkdirSync(dir, { recursive: true })
    registerFace(look, root)
    const c = createCanvas(size[0], size[1])
    watermark(c.getContext('2d'), look, vl.watermark, await images(root, vl), size)
    return png(c, file)
}

/** the end card: the look's ground, a seam round it, a glow where its image lands, the name, a rule, the lines; the
 *  image apart, which ffmpeg hops in at `at` */
export async function drawEnd(dir: string, root: string, look: TrailerLook, vl: VerticalLook, size: readonly [number, number]): Promise<{ card: string; hero: { file: string; x: number; y: number } | null } | null> {
    const end = vl.end
    if (!end) return null
    const stem = `end-${key([size, look, end, files(root, look, vl)])}`
    const [cardFile, heroFile, whereFile] = ['card.png', 'hero.png', 'json'].map((x) => join(dir, `${stem}.${x}`)) as [string, string, string]
    if (existsSync(cardFile) && existsSync(whereFile)) return { card: cardFile, hero: JSON.parse(await Bun.file(whereFile).text()) as { file: string; x: number; y: number } | null }
    mkdirSync(dir, { recursive: true })
    registerFace(look, root)
    const img = await images(root, vl)
    const [W, H] = size
    const k = W / 1080
    const c = createCanvas(W, H)
    const g = c.getContext('2d')
    const ground = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.6)
    ground.addColorStop(0, look.ground[0])
    ground.addColorStop(1, look.ground[1])
    g.fillStyle = ground
    g.fillRect(0, 0, W, H)
    const pic = end.image ? img.get(end.image) : undefined
    let [pw, ph] = pic ? [520 * k, (520 * k * pic.height) / pic.width] : [0, 0]
    if (ph > H * 0.24) [pw, ph] = [(pw * H * 0.24) / ph, H * 0.24]
    // the lines as large as the card's width allows, read on a phone
    let linePx = 64 * k
    for (; linePx > 40 * k; linePx -= 2 * k) {
        face(g, look, linePx, 900)
        if (Math.max(0, ...end.lines.map((l) => g.measureText(l.replaceAll('*', '')).width)) <= W - 200 * k) break
    }
    const lineStep = Math.round(linePx * 1.5)
    face(g, look, 120 * k, 900)
    const namePx = 120 * k * Math.min(1, (W * 0.72) / Math.max(1, g.measureText(end.name).width))
    const block = (pic ? ph + 40 * k : 0) + namePx * 1.1 + 24 * k + 8 * k + (end.lines.length ? 50 * k + end.lines.length * lineStep : 0)
    const top = Math.round(H * SAFE_TOP + (H * (1 - SAFE_TOP - SAFE_BOTTOM) - block) / 2)
    const at = { x: Math.round((W - pw) / 2), y: top }
    if (pic) {
        const glow = g.createRadialGradient(W / 2, top + ph * 0.55, 20 * k, W / 2, top + ph * 0.55, 460 * k)
        glow.addColorStop(0, alpha(look.accent, 0.38))
        glow.addColorStop(1, alpha(look.accent, 0))
        g.fillStyle = glow
        g.fillRect(0, 0, W, H)
    }
    g.setLineDash([22 * k, 14 * k])
    g.lineWidth = 6 * k
    g.strokeStyle = alpha(look.accent, 0.75)
    g.beginPath()
    g.roundRect(44 * k, 44 * k, W - 88 * k, H - 88 * k, 56 * k)
    g.stroke()
    g.setLineDash([])
    // the lines in the plate's ink on a light ground, else in the light
    const ink = luminance(look.ground[0]) > 0.5 ? look.plate.ink : look.light
    let y = top + (pic ? ph + 40 * k : 0)
    name(g, look, end.name, W / 2, y + (namePx * 1.1) / 2, namePx, 'center')
    y += namePx * 1.1 + 24 * k
    g.fillStyle = look.accent
    g.beginPath()
    g.roundRect(W / 2 - 60 * k, y, 120 * k, 8 * k, 4 * k)
    g.fill()
    y += 8 * k + 50 * k
    for (const l of end.lines) {
        words(g, look, l, W / 2, y + lineStep / 2, linePx, ink)
        y += lineStep
    }
    png(c, cardFile)
    let hero: { file: string; x: number; y: number } | null = null
    if (pic) {
        const hc = createCanvas(Math.round(pw), Math.round(ph))
        hc.getContext('2d').drawImage(pic, 0, 0, Math.round(pw), Math.round(ph))
        hero = { file: png(hc, heroFile), ...at }
    }
    writeFileSync(whereFile, JSON.stringify(hero))
    return { card: cardFile, hero }
}
