// the poster thumbnail: the frame of the world fills the picture, a soft shade on the side the words take, the name
// huge (or the game's own lettering), a line, a row of labels, the figures cut out on the other side with a warm rim of
// light, the ribbon, the studio's mark in a free corner. A viewer reads WHAT it is from the world and its characters,
// never from a screenshot card.
// The one constraint: a figure never stands on the words' side, so `place center` takes none
import type { Image } from '@napi-rs/canvas'
import { sharp } from '../util/sharp.ts'
import { alpha, darker, lifted, mixed } from '../look.ts'
import { createCanvas, loadImage } from '../util/canvas-lib.ts'
import { displayFace, drawRibbon, fitLines, ribbonLayout, THUMB_H, THUMB_W, thumbnailJpg, TITLE_LEADING, titleHeight, TooLong, type Rect, type ThumbBrand } from './card.ts'



export type Place = 'left' | 'right' | 'center'
export type Size = { w: number; h: number }
/** a text's drawn width at a size, in the face and spacing its role takes */
export type PosterMeasure = (text: string, role: 'title' | 'line' | 'tag', px: number) => number

export type PosterLayout = {
    place: Place
    /** a wordmark's box (no lines), or the name's lines centred in it */
    title: Rect & { px: number; lines: string[] }
    line: (Rect & { px: number }) | null
    tags: (Rect & { px: number; text: string })[]
    /** in the order drawn, the ones behind first; `index` into the figures given */
    figures: (Rect & { index: number })[]
    studio: Rect | null
    /** the words' column, its centre and width */
    column: { cx: number; w: number }
}

const M = 48
const SIZES = { title: [150, 72], line: [48, 28], tag: [26, 18] } as const
/** a figure's spot in the free side: `u` from the words' edge (0) to the far edge (1), its box as shares of the side's
 *  width and the picture's height, its feet as a share of the height */
type Spot = { u: number; w: number; h: number; feet: number }
/** one alone, large; two side by side, the first in front; three, the first in the middle and in front, larger */
const SPOTS: Record<number, { order: number[]; spots: Spot[] }> = {
    1: { order: [0], spots: [{ u: 0.5, w: 1, h: 0.96, feet: 1 }] },
    2: { order: [1, 0], spots: [{ u: 0.28, w: 0.54, h: 0.78, feet: 1 }, { u: 0.76, w: 0.5, h: 0.72, feet: 0.97 }] },
    3: { order: [1, 2, 0], spots: [{ u: 0.5, w: 0.56, h: 0.78, feet: 1 }, { u: 0.18, w: 0.4, h: 0.56, feet: 0.94 }, { u: 0.84, w: 0.4, h: 0.56, feet: 0.94 }] },
}
const STUDIO = { w: 120, h: 72, margin: 24 }

const one = (flag: TooLong['flag'], text: string, sizes: readonly [number, number], maxW: number, width: (s: string, px: number) => number): { px: number; w: number } => {
    for (let px = sizes[0]; px >= sizes[1]; px -= 2) {
        const w = width(text, px)
        if (w <= maxW) return { px, w }
    }
    throw new TooLong(flag, `--${flag} "${text}" does not fit a thumbnail: at ${sizes[1]} px it takes ${Math.round(width(text, sizes[1]))} px of the ${Math.round(maxW)} its place has; say it shorter`)
}

/** where each part of a poster goes; throws on a text past its smallest size and on a figure with no free side */
export function posterLayout(a: { title: string; line?: string; tags?: readonly string[]; place: Place; wordmark: Size | null; figures: readonly Size[]; studio: Size | null; measure: PosterMeasure }): PosterLayout {
    const n = a.figures.length
    if (n > 0 && a.place === 'center') throw new Error('a figure needs --place left or right: the words take one side, the figures the other')
    if (n > 3) throw new Error(`${n} figures: three at most stand on the free side`)
    const cx = a.place === 'left' ? THUMB_W * 0.29 : a.place === 'right' ? THUMB_W * 0.71 : THUMB_W / 2
    const colW = a.place === 'center' ? THUMB_W * 0.78 : THUMB_W * 0.5
    const line = a.line ? one('line', a.line, SIZES.line, colW, (s, px) => a.measure(s, 'line', px)) : null
    const lineH = line ? Math.round(line.px * 1.2) : 0
    const tags = a.tags ?? []
    let tagPx = 0
    const pillW = (t: string, px: number): number => a.measure(t, 'tag', px) + px * 1.6
    for (let px = SIZES.tag[0]; px >= SIZES.tag[1] && tags.length > 0; px -= 2) {
        const total = tags.reduce((s, t) => s + pillW(t, px), 0) + px * 0.6 * (tags.length - 1)
        if (total <= colW && tags.every((t) => pillW(t, px) <= colW * 0.6)) {
            tagPx = px
            break
        }
    }
    if (tags.length > 0 && tagPx === 0) {
        const longest = [...tags].sort((x, y) => y.length - x.length)[0]!
        throw new TooLong('tag', `--tag "${longest}" does not fit a thumbnail beside its labels: say it shorter`)
    }
    const tagH = tagPx ? Math.round(tagPx * 1.75) : 0
    const rest = (line ? 16 + lineH : 0) + (tagH ? 26 + tagH : 0)
    // the studio's corner: the free side when nothing stands there, else under the words, which then stop above it
    const studioLow = a.studio && n > 0 ? STUDIO.h + STUDIO.margin + 12 : 0
    const room = THUMB_H - 2 * M - studioLow
    let title: { w: number; h: number; px: number; lines: string[] }
    if (a.wordmark) {
        const k = Math.min(colW / a.wordmark.w, Math.min(THUMB_H * 0.62, room - rest) / a.wordmark.h)
        title = { w: a.wordmark.w * k, h: a.wordmark.h * k, px: 0, lines: [] }
    } else {
        const t = fitLines(a.title, SIZES.title, colW, (s, px) => a.measure(s, 'title', px))
        if (!t) throw new TooLong('title', `--title "${a.title}" does not fit a thumbnail, even on two lines at ${SIZES.title[1]} px: say it shorter`)
        title = { w: t.w, h: titleHeight(t.px, t.lines.length), px: t.px, lines: t.lines }
    }
    const stack = title.h + rest
    let y = Math.min(Math.max(M, THUMB_H * 0.47 - stack / 2), THUMB_H - M - studioLow - stack)
    const titleR = { x: cx - title.w / 2, y, ...title }
    y += title.h
    const lineR = line ? { x: cx - line.w / 2, y: y + 16, w: line.w, h: lineH, px: line.px } : null
    y += line ? 16 + lineH : 0
    const tagRs: PosterLayout['tags'] = []
    if (tagPx) {
        const total = tags.reduce((s, t) => s + pillW(t, tagPx), 0) + tagPx * 0.6 * (tags.length - 1)
        let x = cx - total / 2
        for (const t of tags) {
            const w = pillW(t, tagPx)
            tagRs.push({ x, y: y + 26, w, h: tagH, px: tagPx, text: t })
            x += w + tagPx * 0.6
        }
    }
    // the free side, from the words' edge to the far edge of the picture
    const near = a.place === 'left' ? cx + colW / 2 + 12 : cx - colW / 2 - 12
    const far = a.place === 'left' ? THUMB_W : 0
    const Z = Math.abs(far - near)
    const plan = SPOTS[n]
    const figures: PosterLayout['figures'] = plan
        ? plan.order.map((i) => {
              const s = plan.spots[i]!
              const f = a.figures[i]!
              const k = Math.min((s.w * Z) / f.w, (s.h * THUMB_H) / f.h)
              const w = f.w * k
              const h = f.h * k
              const mid = near + Math.sign(far - near) * s.u * Z
              const lo = Math.min(near, far)
              const x = Math.min(Math.max(mid - w / 2, lo), lo + Z - w)
              return { x, y: s.feet * THUMB_H - h, w, h, index: i }
          })
        : []
    let studio: Rect | null = null
    if (a.studio) {
        const k = Math.min(STUDIO.w / a.studio.w, STUDIO.h / a.studio.h)
        const w = a.studio.w * k
        const h = a.studio.h * k
        const wordsLeft = a.place !== 'right'
        const left = n > 0 ? wordsLeft : !wordsLeft
        studio = { x: left ? STUDIO.margin : THUMB_W - STUDIO.margin - w, y: THUMB_H - STUDIO.margin - h, w, h }
    }
    return { place: a.place, title: titleR, line: lineR, tags: tagRs, figures, studio, column: { cx, w: colW } }
}

/** what a poster draws: the frame of the world, the words, and the pictures that stand in it */
export type PosterCard = {
    title: string
    line?: string
    tags?: readonly string[]
    badge?: string
    place?: Place
    /** the world, any size: it covers the picture, centred */
    frame: Buffer
    /** the name as a picture, the game's own lettering, drawn in place of the name's words */
    wordmark?: Buffer
    /** cut outs (a png with alpha), trimmed to their pixels; `flip` mirrors one to turn it toward the words */
    figures?: readonly { image: Buffer; flip?: boolean }[]
    /** the studio's mark, small, in a free bottom corner */
    studio?: Buffer
}

const trimmed = async (png: Buffer): Promise<Image> => loadImage(await sharp(png).rotate().trim({ threshold: 10 }).png().toBuffer().catch(() => sharp(png).png().toBuffer()))

/** a poster thumbnail, 1280x720 jpg under YouTube's 2 MB, in the brand's ground, accent, ink and display face */
export async function renderPoster(brand: ThumbBrand, root: string, t: PosterCard): Promise<Buffer> {
    const { bg, accent, ink } = brand.palette
    const display = await displayFace(brand, root, { family: 'Inter', weight: 800 })
    const c = createCanvas(THUMB_W, THUMB_H)
    const ctx = c.getContext('2d')
    const spacing = { title: -0.02, line: 0.14, tag: 0.18 } as const
    const font = (role: keyof typeof spacing, px: number): void => {
        ctx.font = display(px)
        ctx.letterSpacing = `${Math.round(px * spacing[role] * 10) / 10}px`
    }
    const measure: PosterMeasure = (text, role, px) => {
        font(role, px)
        return ctx.measureText(text).width
    }
    const place = t.place ?? 'left'
    const line = t.line?.trim().toUpperCase() || undefined
    const tags = (t.tags ?? []).map((x) => x.trim().toUpperCase()).filter((x) => x !== '')
    const [frame, wordmark, studio, ...figures] = await Promise.all([
        loadImage(await sharp(t.frame).rotate().png().toBuffer()),
        t.wordmark ? trimmed(t.wordmark) : null,
        t.studio ? trimmed(t.studio) : null,
        ...(t.figures ?? []).map((f) => trimmed(f.image)),
    ])
    const size = (i: Image | null): Size | null => (i ? { w: i.width, h: i.height } : null)
    const L = posterLayout({ title: t.title.trim(), line, tags, place, wordmark: size(wordmark), figures: figures.map((f) => size(f)!), studio: size(studio), measure })
    const ribbon = t.badge?.trim() ? ribbonLayout(t.badge.trim(), (s, px) => measure(s, 'tag', px)) : null

    // the world covers the picture
    const k = Math.max(THUMB_W / frame.width, THUMB_H / frame.height)
    ctx.drawImage(frame, (THUMB_W - frame.width * k) / 2, (THUMB_H - frame.height * k) / 2, frame.width * k, frame.height * k)
    // a soft shade where the words sit, so they read on any world; a light vignette round it
    const shade = darker(bg, 0.35)
    if (place === 'center') {
        const g = ctx.createRadialGradient(L.column.cx, THUMB_H * 0.47, 0, L.column.cx, THUMB_H * 0.47, THUMB_W * 0.5)
        g.addColorStop(0, alpha(shade, 0.62))
        g.addColorStop(1, alpha(shade, 0))
        ctx.fillStyle = g
    } else {
        const g = place === 'left' ? ctx.createLinearGradient(0, 0, THUMB_W * 0.64, 0) : ctx.createLinearGradient(THUMB_W, 0, THUMB_W * 0.36, 0)
        g.addColorStop(0, alpha(shade, 0.86))
        g.addColorStop(0.55, alpha(shade, 0.5))
        g.addColorStop(1, alpha(shade, 0))
        ctx.fillStyle = g
    }
    ctx.fillRect(0, 0, THUMB_W, THUMB_H)
    const v = ctx.createRadialGradient(THUMB_W / 2, THUMB_H / 2, THUMB_H * 0.45, THUMB_W / 2, THUMB_H / 2, THUMB_W * 0.75)
    v.addColorStop(0, alpha(shade, 0))
    v.addColorStop(1, alpha(shade, 0.45))
    ctx.fillStyle = v
    ctx.fillRect(0, 0, THUMB_W, THUMB_H)

    // the figures, a warm rim of light round each to part it from the world
    const rim = alpha(mixed(lifted(ink, 0.2), accent, 0.3), 0.75)
    for (const f of L.figures) {
        const img = figures[f.index]!
        ctx.save()
        ctx.shadowColor = rim
        ctx.shadowBlur = 28
        if (t.figures?.[f.index]?.flip) {
            ctx.translate(f.x + f.w, f.y)
            ctx.scale(-1, 1)
            ctx.drawImage(img, 0, 0, f.w, f.h)
        } else ctx.drawImage(img, f.x, f.y, f.w, f.h)
        ctx.restore()
    }

    // the name: the lettering as it is, or the words outlined in the deep ground so they read at any size
    if (wordmark) {
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.55)'
        ctx.shadowBlur = 30
        ctx.shadowOffsetY = 10
        ctx.drawImage(wordmark, L.title.x, L.title.y, L.title.w, L.title.h)
        ctx.restore()
    }
    const words = (s: string, role: keyof typeof spacing, px: number, x: number, baseline: number, fill: string, outline: number): void => {
        ctx.save()
        font(role, px)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'alphabetic'
        ctx.lineJoin = 'round'
        ctx.shadowColor = 'rgba(0,0,0,0.55)'
        ctx.shadowBlur = px * 0.25
        ctx.shadowOffsetY = px * 0.06
        if (outline > 0) {
            ctx.lineWidth = px * outline
            ctx.strokeStyle = darker(bg, 0.55)
            ctx.strokeText(s, x, baseline)
            ctx.shadowColor = 'transparent'
        }
        ctx.fillStyle = fill
        ctx.fillText(s, x, baseline)
        ctx.restore()
    }
    L.title.lines.forEach((l, i) => words(l, 'title', L.title.px, L.column.cx, L.title.y + L.title.px * (0.86 + i * TITLE_LEADING), ink, 0.12))
    if (line && L.line) words(line, 'line', L.line.px, L.column.cx, L.line.y + L.line.px * 0.92, ink, 0)
    for (const p of L.tags) {
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.5)'
        ctx.shadowBlur = p.px * 0.6
        ctx.shadowOffsetY = p.px * 0.15
        const g = ctx.createLinearGradient(0, p.y, 0, p.y + p.h)
        g.addColorStop(0, lifted(accent, 0.12))
        g.addColorStop(1, darker(accent, 0.12))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.roundRect(p.x, p.y, p.w, p.h, p.h / 2)
        ctx.fill()
        ctx.shadowColor = 'transparent'
        font('tag', p.px)
        ctx.fillStyle = darker(bg, 0.4)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        // letter spacing trails the last letter: half of it back keeps the word centred
        ctx.fillText(p.text, p.x + p.w / 2 + p.px * spacing.tag * 0.5, p.y + p.h / 2 + p.px * 0.06)
        ctx.restore()
    }
    if (ribbon) {
        font('tag', ribbon.px)
        drawRibbon(ctx, t.badge!.trim(), ribbon, accent, darker(bg, 0.4))
    }
    if (studio && L.studio) {
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.5)'
        ctx.shadowBlur = 14
        ctx.drawImage(studio, L.studio.x, L.studio.y, L.studio.w, L.studio.h)
        ctx.restore()
    }
    return thumbnailJpg(ctx)
}
