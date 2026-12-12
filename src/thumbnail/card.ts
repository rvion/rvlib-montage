// the card thumbnail, 1280x720 jpg under YouTube's 2 MB: the brand's ground lit round a column of words (its mark,
// the name in the display face, a line in the accent, a chip in a mono face), the frame as a tilted card ringed in the
// accent, a ribbon when one is asked. The helpers every thumbnail shares live here too: the display face, the fit of a
// text, the ribbon, the jpg.
//
// the one constraint a reader breaks first: a mark arrives as bytes, never as an Image, since an image of one copy of
// the canvas package does not draw on a canvas of another (a host that embeds montage loads its own)
import type { Image, SKRSContext2D } from '@napi-rs/canvas'
import { join } from 'node:path'
import { sharp } from '../util/sharp.ts'
import { googleFont, hasFamily, registerFont } from '../fonts.ts'
import { alpha, darker, HOUSE_FAMILIES, lifted, luminance } from '../look.ts'
import { createCanvas, loadImage } from '../util/canvas-lib.ts'


/** what a thumbnail reads of a brand: its name, line, palette and the trailer's face */
export interface ThumbBrand {
    name: string
    tagline?: string
    palette: { bg: string; accent: string; ink: string }
    trailer?: { font?: { file?: string; family?: string; weight?: number } }
}

export const THUMB_W = 1280
export const THUMB_H = 720
/** YouTube takes a custom thumbnail up to 2 MB */
export const THUMB_MAX_BYTES = 2_000_000
/** what a thumbnail weighs when its frame is a usual screen: a jpg past it is still taken, only slower to load */
export const THUMB_AIM_BYTES = 400_000

/** the picture YouTube shows for a video, 1280x720 */
export type ThumbnailCard = {
    /** the name, huge: the brand's name unless a video is about another */
    title: string
    /** one short line in the accent under it */
    line?: string
    /** a short code or command in a mono chip: an install line */
    chip?: string
    /** a ribbon word across the top right corner: pre-alpha */
    badge?: string
    /** the frame of the product, already cropped to its interesting part */
    frame: Buffer
}

export type Rect = { x: number; y: number; w: number; h: number }
export type Point = [number, number]
export type ThumbnailLayout = {
    mark: Rect | null
    title: Rect & { px: number; lines: string[] }
    line: (Rect & { px: number }) | null
    chip: (Rect & { px: number }) | null
    /** the frame's card before its tilt, and its four corners once tilted */
    card: Rect & { angle: number; corners: Point[] }
    badge: { px: number; at: Point; band: number } | null
}
/** a text's drawn width at a size, in the face its role takes */
export type Measure = (text: string, role: 'title' | 'line' | 'chip' | 'badge', px: number) => number

const T = { left: 60, gap: 20, cardMaxW: 640, cardMaxH: 520, cardRight: 1246, cardY: 352, tilt: (-3 * Math.PI) / 180, markW: 150, markH: 110, chipPad: 22, ribbon: 130, band: 54 }
/** each text from its size down to its smallest: smaller does not read at the size YouTube lists a video */
const SIZES = { title: [118, 64], line: [66, 40], chip: [32, 22], badge: [28, 18] } as const

const largest = (text: string, role: keyof typeof SIZES, maxW: number, measure: Measure, pad = 0): { px: number; w: number } | null => {
    const [from, to] = SIZES[role]
    for (let px = from; px >= to; px -= 2) {
        const w = measure(text, role, px) + pad
        if (w <= maxW) return { px, w }
    }
    return null
}

/** a thumbnail's text that does not fit at its smallest size; `flag` names the text */
export class TooLong extends Error {
    constructor(
        readonly flag: 'title' | 'line' | 'chip' | 'badge' | 'tag',
        message: string,
    ) {
        super(message)
    }
}

/** a name's line pitch, a share of its size */
export const TITLE_LEADING = 1.04

/** `text` at the largest size from `from` down to `to` that fits `maxW` on one line; else, a text of words, on two
 *  lines split where the longer one is shortest; null past the smallest size */
export function fitLines(text: string, [from, to]: readonly [number, number], maxW: number, width: (s: string, px: number) => number): { px: number; w: number; lines: string[] } | null {
    for (let px = from; px >= to; px -= 2) {
        const w = width(text, px)
        if (w <= maxW) return { px, w, lines: [text] }
    }
    const words = text.trim().split(/\s+/)
    const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])
    for (let px = from; px >= to; px -= 2) {
        const best = splits.map((lines) => ({ lines, w: Math.max(...lines.map((l) => width(l, px))) })).sort((a, b) => a.w - b.w)[0]
        if (best && best.w <= maxW) return { px, ...best }
    }
    return null
}

/** the height a name's lines take at their size */
export const titleHeight = (px: number, lines: number): number => Math.round(px * (1 + (lines - 1) * TITLE_LEADING))

const tooLong = (flag: TooLong['flag'], text: string, role: keyof typeof SIZES, maxW: number, measure: Measure, pad = 0): TooLong =>
    new TooLong(flag, `--${flag} "${text}" does not fit a thumbnail: at ${SIZES[role][1]} px it takes ${Math.round(measure(text, role, SIZES[role][1]) + pad)} px of the ${Math.round(maxW)} its place has; say it shorter`)

/** where each part of a thumbnail goes: the frame's card tilted on the right, the mark, the name, the line and the chip
 *  in a column on the left, each as large as the room left of the card allows, the column centred on the card. Throws
 *  on a text that does not fit at its smallest size, never cuts it */
export function thumbnailLayout(a: { title: string; line?: string; chip?: string; badge?: string; frame: { w: number; h: number }; mark: { w: number; h: number } | null; measure: Measure }): ThumbnailLayout {
    const aspect = a.frame.w / a.frame.h
    const cw = Math.min(T.cardMaxW, T.cardMaxH * aspect)
    const ch = cw / aspect
    const cx = T.cardRight - cw / 2
    const cos = Math.cos(T.tilt)
    const sin = Math.sin(T.tilt)
    const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]): Point => {
        const x = (sx * cw) / 2
        const y = (sy * ch) / 2
        return [cx + x * cos - y * sin, T.cardY + x * sin + y * cos]
    })
    const maxW = Math.min(...corners.map((c) => c[0])) - T.gap - T.left
    const title = fitLines(a.title, SIZES.title, maxW, (s, px) => a.measure(s, 'title', px))
    if (!title) throw tooLong('title', a.title, 'title', maxW, a.measure)
    const titleH = titleHeight(title.px, title.lines.length)
    const line = a.line ? largest(a.line, 'line', maxW, a.measure) : null
    if (a.line && !line) throw tooLong('line', a.line, 'line', maxW, a.measure)
    const chip = a.chip ? largest(a.chip, 'chip', maxW, a.measure, 2 * T.chipPad) : null
    if (a.chip && !chip) throw tooLong('chip', a.chip, 'chip', maxW, a.measure, 2 * T.chipPad)
    const mk = a.mark ? Math.min(T.markW / a.mark.w, T.markH / a.mark.h) : 0
    const markH = a.mark ? a.mark.h * mk : 0
    const chipH = chip ? Math.round(chip.px * 1.25) + 24 : 0
    const parts = [markH ? markH + 22 : 0, titleH, line ? 18 + Math.round(line.px * 1.1) : 0, chip ? 40 + chipH : 0]
    let y = Math.max(40, T.cardY - parts.reduce((s, p) => s + p, 0) / 2)
    const mark = a.mark ? { x: T.left, y, w: a.mark.w * mk, h: markH } : null
    y += parts[0]!
    const titleR = { x: T.left, y, w: title.w, h: titleH, px: title.px, lines: title.lines }
    y += titleH
    const lineR = line ? { x: T.left, y: y + 18, w: line.w, h: Math.round(line.px * 1.1), px: line.px } : null
    y += parts[2]!
    const chipR = chip ? { x: T.left, y: y + 40, w: chip.w, h: chipH, px: chip.px } : null
    const badge = a.badge ? ribbonLayout(a.badge, (s, px) => a.measure(s, 'badge', px)) : null
    return { mark, title: titleR, line: lineR, chip: chipR, card: { x: cx - cw / 2, y: T.cardY - ch / 2, w: cw, h: ch, angle: T.tilt, corners }, badge }
}

export const ogFont = (px: number, bold = false): string => `${bold ? 'bold ' : ''}${px}px ${HOUSE_FAMILIES}`
const sansBold = (px: number): string => `800 ${px}px ${HOUSE_FAMILIES}`

/** a Google Fonts face from the machine's cache, fetched once; null offline, where the house fonts stand in */
export async function houseFace(family: string, weight: number): Promise<string | null> {
    try {
        return registerFont(await googleFont(family, weight))
    } catch {
        return null
    }
}

/** the display face as a canvas font at a size: the trailer's face (its file, a family the machine has, else that
 *  Google Fonts family, as a title draws it), else `house` (a Google Fonts face), else the house fonts in bold */
export async function displayFace(brand: ThumbBrand, root: string, house?: { family: string; weight: number }): Promise<(px: number) => string> {
    const f = brand.trailer?.font
    const weight = f?.weight ?? house?.weight ?? 900
    if (f?.file) {
        const name = registerFont(join(root, f.file))
        return (px) => `${weight} ${px}px "${name}"`
    }
    if (f?.family && hasFamily(f.family)) return (px) => `${weight} ${px}px ${/[,"']/.test(f.family!) ? f.family : `"${f.family}"`}`
    // a family the brand names fails loud, as a title does: a misspelled one never draws in another face
    const named = f?.family && !/[,"']/.test(f.family) ? registerFont(await googleFont(f.family, weight)) : house ? await houseFace(house.family, house.weight) : null
    if (named) return (px) => `${weight} ${px}px "${named}"`
    return (px) => ogFont(px, true)
}

/** a mark whose corner is opaque is a full bleed tile: it reads as an app icon only inside its squircle */
export function isTile(mark: Image): boolean {
    const c = createCanvas(16, 16)
    const ctx = c.getContext('2d')
    ctx.drawImage(mark, 0, 0, 16, 16)
    return ctx.getImageData(0, 0, 1, 1).data[3]! > 200
}

/** a mark at its place: a tile inside its squircle, a cut out as it is */
export function drawMark(ctx: SKRSContext2D, mark: Image, x: number, y: number, s: number): void {
    if (!isTile(mark)) return void ctx.drawImage(mark, x, y, s, s)
    ctx.save()
    ctx.beginPath()
    const i = s * 0.035
    ctx.roundRect(x + i, y + i, s - 2 * i, s - 2 * i, s * 0.2)
    ctx.clip()
    ctx.drawImage(mark, x, y, s, s)
    ctx.restore()
}

/** a mark's mean colour over its opaque pixels, as hex */
function meanOf(mark: Image): string {
    const c = createCanvas(32, 32)
    const x = c.getContext('2d')
    x.drawImage(mark, 0, 0, 32, 32)
    const d = x.getImageData(0, 0, 32, 32).data
    const sum = [0, 0, 0, 0]
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3]! / 255
        sum[0]! += d[i]! * a
        sum[1]! += d[i + 1]! * a
        sum[2]! += d[i + 2]! * a
        sum[3]! += a
    }
    const n = sum[3]! || 1
    return `#${[sum[0]!, sum[1]!, sum[2]!].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`
}

/** the WCAG contrast of two colours, 1 to 21 */
const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
    return (hi + 0.05) / (lo + 0.05)
}

/** the card thumbnail; `mark` the brand's mark as image bytes, none to draw the words alone */
export async function renderCard(brand: ThumbBrand, root: string, t: ThumbnailCard, o: { mark?: Buffer | null } = {}): Promise<Buffer> {
    const { bg, accent, ink } = brand.palette
    const display = await displayFace(brand, root, { family: 'Inter', weight: 800 })
    const monoName = await houseFace('JetBrains Mono', 700)
    const mono = (px: number): string => (monoName ? `700 ${px}px "${monoName}"` : `700 ${px}px Menlo, "DejaVu Sans Mono", monospace`)
    // a cutout's edge keeps faint alpha: a low threshold trims nothing
    const trimmed = o.mark ? await sharp(o.mark).trim({ threshold: 40 }).png().toBuffer().catch(() => null) : null
    const mark = trimmed ? await loadImage(trimmed) : null
    const frame = await loadImage(await sharp(t.frame).rotate().png().toBuffer())
    const c = createCanvas(THUMB_W, THUMB_H)
    const ctx = c.getContext('2d')
    const spacing = { title: -0.025, line: -0.015, chip: 0, badge: 0.08 } as const
    const font = (role: keyof typeof spacing, px: number): void => {
        ctx.font = role === 'chip' ? mono(px) : role === 'badge' ? sansBold(px) : display(px)
        ctx.letterSpacing = `${Math.round(px * spacing[role] * 10) / 10}px`
    }
    const measure: Measure = (text, role, px) => {
        font(role, px)
        return ctx.measureText(text).width
    }
    const title = t.title.trim()
    const line = t.line?.trim() || undefined
    const chip = t.chip?.trim() || undefined
    const badge = t.badge?.trim() || undefined
    const L = thumbnailLayout({ title, line, chip, badge, frame: { w: frame.width, h: frame.height }, mark: mark ? { w: mark.width, h: mark.height } : null, measure })

    // the ground: the brand's ground, lit in its own hue behind the column, deeper at the edges
    ctx.save()
    ctx.scale(1, THUMB_H / THUMB_W)
    const g = ctx.createRadialGradient(THUMB_W * 0.28, THUMB_W * 0.42, 0, THUMB_W * 0.28, THUMB_W * 0.42, THUMB_W * 0.92)
    g.addColorStop(0, lifted(bg, 0.16))
    g.addColorStop(0.55, bg)
    g.addColorStop(1, darker(bg, 0.45))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, THUMB_W, THUMB_W)
    ctx.restore()

    const k = L.card
    ctx.save()
    ctx.translate(k.x + k.w / 2, k.y + k.h / 2)
    ctx.rotate(k.angle)
    const r = 18
    ctx.beginPath()
    ctx.roundRect(-k.w / 2, -k.h / 2, k.w, k.h, r)
    ctx.shadowColor = 'rgba(0,0,0,0.65)'
    ctx.shadowBlur = 80
    ctx.shadowOffsetY = 30
    ctx.fillStyle = bg
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.save()
    ctx.clip()
    ctx.drawImage(frame, -k.w / 2, -k.h / 2, k.w, k.h)
    ctx.restore()
    ctx.beginPath()
    ctx.roundRect(-k.w / 2 - 2, -k.h / 2 - 2, k.w + 4, k.h + 4, r + 2)
    ctx.lineWidth = 4
    ctx.strokeStyle = alpha(accent, 0.75)
    ctx.stroke()
    ctx.restore()

    if (mark && L.mark) {
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.5)'
        ctx.shadowBlur = 30
        ctx.shadowOffsetY = 12
        if (contrast(meanOf(mark), bg) < 3) {
            const m = L.mark
            const halo = ctx.createRadialGradient(m.x + m.w / 2, m.y + m.h / 2, 0, m.x + m.w / 2, m.y + m.h / 2, Math.max(m.w, m.h) * 0.75)
            halo.addColorStop(0, alpha(ink, 0.32))
            halo.addColorStop(1, alpha(ink, 0))
            ctx.fillStyle = halo
            ctx.fillRect(m.x - m.w, m.y - m.h, m.w * 3, m.h * 3)
        }
        if (isTile(mark)) drawMark(ctx, mark, L.mark.x, L.mark.y, Math.min(L.mark.w, L.mark.h))
        else ctx.drawImage(mark, L.mark.x, L.mark.y, L.mark.w, L.mark.h)
        ctx.restore()
    }

    const text = (s: string, role: keyof typeof spacing, at: Rect & { px: number }, color: string, base: number): void => {
        ctx.save()
        font(role, at.px)
        ctx.fillStyle = color
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        ctx.shadowColor = 'rgba(0,0,0,0.6)'
        ctx.shadowBlur = role === 'title' ? 24 : 18
        ctx.shadowOffsetY = role === 'title' ? 6 : 4
        ctx.fillText(s, at.x, at.y + at.px * base)
        ctx.restore()
    }
    L.title.lines.forEach((l, i) => text(l, 'title', { ...L.title, y: L.title.y + i * L.title.px * TITLE_LEADING }, ink, 0.86))
    if (line && L.line) text(line, 'line', L.line, accent, 0.9)
    if (chip && L.chip) {
        const p = L.chip
        ctx.beginPath()
        ctx.roundRect(p.x, p.y, p.w, p.h, 14)
        ctx.fillStyle = alpha(darker(bg, 0.45), 0.88)
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = accent
        ctx.stroke()
        font('chip', p.px)
        ctx.fillStyle = accent
        ctx.textBaseline = 'middle'
        ctx.fillText(chip, p.x + T.chipPad, p.y + p.h / 2 + 1)
    }
    if (badge && L.badge) {
        font('badge', L.badge.px)
        drawRibbon(ctx, badge, L.badge, accent, bg)
    }
    return thumbnailJpg(ctx)
}

/** the ribbon across the top right corner, its word in capitals, in the font already set */
export function drawRibbon(ctx: SKRSContext2D, word: string, b: NonNullable<ThumbnailLayout['badge']>, fill: string, ink: string): void {
    ctx.save()
    ctx.translate(b.at[0], b.at[1])
    ctx.rotate(Math.PI / 4)
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 16
    ctx.shadowOffsetY = 4
    ctx.fillStyle = fill
    ctx.fillRect(-THUMB_W / 2, -b.band / 2, THUMB_W, b.band)
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(word.toUpperCase(), 0, 1)
    ctx.restore()
}

/** where the ribbon goes and its word's size, or a TooLong */
export function ribbonLayout(word: string, measure: (s: string, px: number) => number): NonNullable<ThumbnailLayout['badge']> {
    const room = 2 * (T.ribbon - T.band / 2)
    const b = fitLines(word.toUpperCase(), SIZES.badge, room, measure)
    if (!b || b.lines.length > 1) throw new TooLong('badge', `--badge "${word}" does not fit the ribbon: say it shorter`)
    return { px: b.px, at: [THUMB_W - T.ribbon / Math.SQRT2, T.ribbon / Math.SQRT2], band: T.band }
}

/** the canvas as a jpg under YouTube's 2 MB, from the raw pixels: mozjpeg would save a few percent for ten times the encode */
export async function thumbnailJpg(ctx: SKRSContext2D): Promise<Buffer> {
    const raw = sharp(Buffer.from(ctx.getImageData(0, 0, THUMB_W, THUMB_H).data.buffer), { raw: { width: THUMB_W, height: THUMB_H, channels: 4 } }).removeAlpha()
    for (let q = 88; ; q -= 6) {
        const jpg = await raw.clone().jpeg({ quality: q, chromaSubsampling: q >= 82 ? '4:4:4' : '4:2:0' }).toBuffer()
        if (jpg.length <= THUMB_MAX_BYTES || q <= 52) return jpg
    }
}
