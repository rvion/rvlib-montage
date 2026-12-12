// the trailer's drawn frames: one transparent PNG per title cut to what it draws, the frames of its entrance and exit
// beside it, and the card's ground, in the repo's look (look.ts). Seven styles (logo, big, caption, corner, line, and a
// short's words: short, progress), every word of text drawn by one painter (`ink`) that takes a title's face, size,
// fill, outline, shadow and glow, and moves letter by letter. Cached on what they draw, so a title edit draws one title
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas'
import { canvasLib, createCanvas, loadImage } from './util/canvas-lib.ts'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { hasFamily, registerFont } from './fonts.ts'
import type { Title, TitleFx, TitlePlace, TitleStyle } from './grammar.ts'
import { alpha, darker, shortLook, type TrailerLook } from './look.ts'
import { type Glyph, inFrame, inFrames, outFrame, outFrames, STILL, type TitleFrame, type TitleMotion, type Whole } from './motion.ts'

/** bump when a style's drawing changes: every cached title draws again */
const DRAWING = 4

export { placeOf, type TitlePlace } from './grammar.ts'

/** a short's words centred on these shares of the height, inside the phones' safe zone: under the lockup (`top`), the
 *  frame's middle, where the end card's lines stand (`bottom`) */
export const SHORT_Y: Record<TitlePlace, number> = { top: 0.31, middle: 0.5, bottom: 0.645 }

/** a title's PNG cut to what it draws, and where it sits on the frame: the stitch blends that box, never the whole
 *  frame. `in` and `out` count the frames of its entrance and exit, drawn beside it (motion.ts `inFrames`,
 *  `outFrames`) in the same box */
export interface TitleImage {
    file: string
    x: number
    y: number
    w: number
    h: number
    in?: number
    out?: number
}

const registered = new Set<string>()
/** the look's font files registered once under their families; a family the machine lacks fails loud */
export function registerFace(look: TrailerLook, root: string): void {
    for (const f of [look.font, look.short.font]) {
        if (f.file && !registered.has(f.file)) {
            const abs = join(root, f.file)
            if (!existsSync(abs)) throw new Error(`the brand's trailer font ${f.file} is not in the repo`)
            canvasLib().GlobalFonts.registerFromPath(abs, f.family)
            registered.add(f.file)
        }
        if (!hasFamily(f.family)) throw new Error(`the brand's trailer font family ${f.family} is not on this machine: give its file (trailer.font.file)`)
    }
}

/** a variable face takes its weight on its axis, a static one ignores it */
const axis = (g: SKRSContext2D, weight: number): void => {
    ;(g as unknown as { fontVariationSettings: string }).fontVariationSettings = `"wght" ${weight}`
}

export const face = (g: SKRSContext2D, look: TrailerLook, px: number, weight = look.font.weight): void => {
    const fam = look.font.family.includes(',') ? look.font.family : `"${look.font.family}"`
    g.font = `${weight} ${Math.round(px)}px ${fam}`
    axis(g, weight)
}

/** how one run of words is painted: its face, its fill (a colour, or stops top to bottom, each `colour[@share]`), the
 *  accent of its `*word*`, and the passes under the fill: a glow, a drop (a solid copy below the words, the shadow under
 *  it), an outline (the shadow under it when there is no drop), an inner stroke */
export interface Paint {
    family: string
    weight: number
    px: number
    fill: string | string[]
    key: string
    drop?: { dy: number; color: string } | null
    outline: { w: number; color: string; dy?: number } | null
    inner: { w: number; color: string } | null
    shadow: { blur: number; dy: number; color: string } | null
    glow: { blur: number; color: string } | null
    spacing: number
}

/** the draw in progress: letter by letter when a letter move plays (`glyph`), the plates' and bands' alpha, and the
 *  count of letters drawn so far */
interface Ctx {
    glyph?: (i: number, n: number) => Glyph
    n: number
    i: number
    decor: number
}
const restCtx = (): Ctx => ({ n: 0, i: 0, decor: 1 })

/** a plate, a band, a glow or the logo image: faded with the title's decor */
/** a paint at `s` times its size, every stroke and blur with it */
function scaled(p: Paint, s: number): Paint {
    return {
        ...p,
        px: p.px * s,
        spacing: p.spacing * s,
        drop: p.drop ? { ...p.drop, dy: p.drop.dy * s } : (p.drop ?? null),
        outline: p.outline ? { ...p.outline, w: p.outline.w * s, ...(p.outline.dy !== undefined ? { dy: p.outline.dy * s } : {}) } : null,
        inner: p.inner ? { ...p.inner, w: p.inner.w * s } : null,
        shadow: p.shadow ? { ...p.shadow, blur: p.shadow.blur * s, dy: p.shadow.dy * s } : null,
        glow: p.glow ? { ...p.glow, blur: p.glow.blur * s } : null,
    }
}

function decor(cx: Ctx, g: SKRSContext2D, draw: () => void): void {
    g.save()
    g.globalAlpha *= cx.decor
    draw()
    g.restore()
}

function setFace(g: SKRSContext2D, p: Paint): void {
    const fam = p.family.includes(',') ? p.family : `"${p.family}"`
    g.font = `${p.weight} ${Math.round(p.px)}px ${fam}`
    axis(g, p.weight)
    ;(g as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(p.spacing)}px`
}

/** the top and bottom of a line of `px` letters standing on `y` as the context's baseline reads it */
function lineBox(g: SKRSContext2D, y: number, px: number): [number, number] {
    const b = g.textBaseline
    return b === 'top' ? [y, y + px] : b === 'middle' ? [y - px / 2, y + px / 2] : [y - px * 0.8, y + px * 0.2]
}

/** THE painter: a line of words at (x, y), `*word*` in the accent; at rest as runs (the face's kerning whole), under a
 *  letter move letter by letter, each about its own middle. Every pass covers every letter before the next pass, so an
 *  outline never lies over a neighbour's fill */
function ink(cx: Ctx, g: SKRSContext2D, p: Paint, text: string, x: number, y: number, align: 'center' | 'left' = 'center'): void {
    setFace(g, p)
    g.textAlign = 'left'
    const parts = text.split('*').map((t, n) => ({ text: t, key: n % 2 === 1 })).filter((q) => q.text !== '')
    const plain = parts.map((q) => q.text).join('')
    const width = g.measureText(plain).width
    const x0 = align === 'center' ? x - width / 2 : x
    const at = (j: number): number => (j === 0 ? 0 : g.measureText(plain.slice(0, j)).width)
    const units: { text: string; x: number; w: number; key: boolean; i: number | null }[] = []
    let j = 0
    for (const part of parts) {
        if (cx.glyph) {
            for (const ch of [...part.text]) {
                units.push({ text: ch, x: x0 + at(j), w: g.measureText(ch).width, key: part.key, i: /\s/.test(ch) ? null : cx.i++ })
                j += ch.length
            }
        } else {
            units.push({ text: part.text, x: x0 + at(j), w: g.measureText(part.text).width, key: part.key, i: null })
            cx.i += [...part.text.replace(/\s/g, '')].length
            j += part.text.length
        }
    }
    const [top, bottom] = lineBox(g, y, p.px)
    const fill = (key: boolean, on: SKRSContext2D = g): string | ReturnType<SKRSContext2D['createLinearGradient']> => {
        if (key) return p.key
        if (typeof p.fill === 'string') return p.fill
        const grad = on.createLinearGradient(0, top, 0, bottom)
        p.fill.forEach((c, k) => {
            const [colour = c, at] = c.split('@')
            grad.addColorStop(at === undefined ? 0.1 + (0.9 * k) / Math.max(1, p.fill.length - 1) : Number(at), colour)
        })
        return grad
    }
    const pass = (draw: (u: (typeof units)[number]) => void, on: SKRSContext2D = g): void => {
        for (const u of units) {
            if (u.text.trim() === '') continue
            const s = u.i !== null && cx.glyph ? cx.glyph(u.i, cx.n) : null
            if (s && s.a <= 0) continue
            on.save()
            if (s) {
                on.globalAlpha *= s.a
                const mx = u.x + u.w / 2
                const my = (top + bottom) / 2
                on.translate(mx + s.dx, my + s.dy)
                on.scale(s.s, s.s)
                on.translate(-mx, -my)
            }
            draw(u)
            on.restore()
        }
    }
    const shadowed = (sh: Paint['shadow']): void => {
        if (!sh) return
        g.shadowColor = sh.color
        g.shadowBlur = sh.blur
        g.shadowOffsetY = sh.dy
    }
    g.lineJoin = 'round'
    if (p.glow) {
        const gl = p.glow
        pass((u) => {
            g.shadowColor = gl.color
            g.shadowBlur = gl.blur
            g.fillStyle = gl.color
            g.fillText(u.text, u.x, y)
            g.fillText(u.text, u.x, y)
        })
    }
    if (p.drop) {
        const o = p.drop
        pass((u) => {
            shadowed(p.shadow)
            g.fillStyle = o.color
            g.fillText(u.text, u.x, y + o.dy)
        })
    }
    if (p.outline) {
        const o = p.outline
        pass((u) => {
            if (!p.drop) shadowed(p.shadow)
            g.lineWidth = o.w
            g.strokeStyle = o.color
            g.strokeText(u.text, u.x, y + (o.dy ?? 0))
        })
    }
    if (!p.inner) {
        pass((u) => {
            if (!p.outline && !p.drop) shadowed(p.shadow)
            g.fillStyle = fill(u.key) as string
            g.fillText(u.text, u.x, y)
        })
        return
    }
    // the inner stroke lies inside the letters only, drawn atop their fill on a layer: a stroke centred on the contour
    // reaches into every counter by half its width, and closes the holes of e, a, o at display sizes
    const o = p.inner
    const layer = createCanvas(g.canvas.width, g.canvas.height)
    const h = layer.getContext('2d')
    h.setTransform(g.getTransform())
    setFace(h, p)
    h.textAlign = 'left'
    h.textBaseline = g.textBaseline
    h.lineJoin = 'round'
    pass((u) => {
        h.fillStyle = fill(u.key, h) as string
        h.fillText(u.text, u.x, y)
    }, h)
    h.globalCompositeOperation = 'source-atop'
    pass((u) => {
        h.lineWidth = o.w
        h.strokeStyle = o.color
        h.strokeText(u.text, u.x, y)
    }, h)
    g.save()
    g.resetTransform()
    if (!p.outline && !p.drop) shadowed(p.shadow)
    g.drawImage(layer, 0, 0)
    g.restore()
}

/** a title's own words over its style's paint: `k` scales the pixels a line writes (at a frame 1080 tall); a `font`
 *  word's face draws at 400 unless its `weight` says */
export function paintWith(base: Paint, fx: TitleFx | undefined, look: TrailerLook, k: number, family: string | null): Paint {
    const p: Paint = { ...base }
    if (family) {
        p.family = family
        p.weight = 400
    }
    if (!fx) return p
    const c = (w: string | undefined, fallback: string): string => (w === undefined ? fallback : w === 'light' ? look.light : w === 'edge' ? look.edge : w === 'accent' ? look.accent : w)
    if (fx.weight !== undefined) p.weight = fx.weight
    if (fx.color !== undefined) p.fill = c(fx.color, look.light)
    if (fx.gradient)
        p.fill = fx.gradient.map((x) => {
            const [colour, at] = x.split('@')
            return at === undefined ? c(colour, look.light) : `${c(colour, look.light)}@${at}`
        })
    // an outline word keeps the style's offset under the words
    if (fx.outline) p.outline = fx.outline.px === 0 ? null : { w: fx.outline.px * k, color: c(fx.outline.color, base.outline?.color ?? look.edge), ...(base.outline?.dy ? { dy: base.outline.dy } : {}) }
    // an inner stroke keeps its share of the outline it sits in, so a thinner outline still shows its edge
    if (fx.outline && base.inner && base.outline) p.inner = p.outline ? { ...base.inner, w: (base.inner.w * p.outline.w) / base.outline.w } : null
    if (fx.inner) p.inner = fx.inner.px === 0 ? null : { w: fx.inner.px * k, color: c(fx.inner.color, base.inner?.color ?? look.accent) }
    if (fx.drop) p.drop = fx.drop.px === 0 ? null : { dy: fx.drop.px * k, color: c(fx.drop.color, base.outline?.color ?? look.edge) }
    if (fx.shadow) p.shadow = fx.shadow.px === 0 ? null : { blur: fx.shadow.px * k, dy: (fx.shadow.dy ?? fx.shadow.px / 3) * k, color: c(fx.shadow.color, alpha(look.edge, 0.6)) }
    if (fx.glow) p.glow = fx.glow.px === 0 ? null : { blur: fx.glow.px * k, color: c(fx.glow.color, look.accent) }
    return p
}

/** the text cut into lines no wider than `max` with the context's face; `\n` breaks a line; a no break space (U+00A0,
 *  U+202F) holds its words together; `*` marks take no room */
function wrap(g: SKRSContext2D, text: string, max: number): string[] {
    const out: string[] = []
    for (const para of text.split('\\n')) {
        let line = ''
        for (const w of para.split(/[^\S  ]+/).filter(Boolean)) {
            const next = line ? `${line} ${w}` : w
            if (line && g.measureText(next.replaceAll('*', '')).width > max) {
                out.push(line)
                line = w
            } else line = next
        }
        out.push(line)
    }
    return out
}

/** a caption's lines: the writer's `\n` kept, each part wrapped at two thirds of the frame */
export const captionLines = (g: SKRSContext2D, text: string, W: number): string[] => wrap(g, text, W * 0.66)

/** a rounded plate with a soft drop under it */
function plate(g: SKRSContext2D, x: number, y: number, w: number, h: number, r: number, k: number, fill: string, line: string, shadow: string): void {
    g.save()
    g.shadowColor = shadow
    g.shadowBlur = 18 * k
    g.shadowOffsetY = 6 * k
    g.fillStyle = fill
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
    g.restore()
    g.lineWidth = 3 * k
    g.strokeStyle = line
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.stroke()
}

/** a soft band of the look's shade across the frame, behind words */
function band(cx: Ctx, g: SKRSContext2D, look: TrailerLook, y0: number, y1: number, W: number, a: number): void {
    decor(cx, g, () => {
        const b = g.createLinearGradient(0, y0, 0, y1)
        b.addColorStop(0, alpha(look.band, 0))
        b.addColorStop(0.5, alpha(look.band, a))
        b.addColorStop(1, alpha(look.band, 0))
        g.fillStyle = b
        g.fillRect(0, y0, W, y1 - y0)
    })
}

/** what a title draws: its words, style, place, look, logo, step, its own look words and the family its `font` word
 *  registered (null: the look's face) */
export interface TitleDraw {
    text: string
    style: TitleStyle
    place: TitlePlace
    look: TrailerLook
    logo: Image | null
    step?: Title['step']
    fx?: TitleFx
    family: string | null
}

/** one title over a transparent frame, at rest or under a letter move (`cx`). A title's `\n` breaks its line; a logo's
 *  second line is its subtitle */
function drawInto(g: SKRSContext2D, d: TitleDraw, [W, H]: readonly [number, number], cx: Ctx): void {
    const { text, style, look } = d
    const top = d.place === 'top'
    const k = Math.min(H, W) / 1080
    const own = (p: Paint): Paint => paintWith(p, d.fx, look, k, d.family)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const [first = '', ...more] = text.split('\\n')
    const base = (px: number, weight: number, l: TrailerLook = look): Paint => ({ family: l.font.family, weight, px, fill: l.light, key: l.accent, outline: null, inner: null, shadow: null, glow: null, spacing: 0 })
    if (style === 'short' || style === 'progress') {
        const sl = shortLook(look)
        const ks = W / 1080
        const size = (d.fx?.size ?? (style === 'short' ? 100 : 84)) * ks
        const p = paintWith({ ...base(size, sl.font.weight, sl), outline: { w: Math.round(size * 0.16), color: sl.edge }, shadow: { blur: 18 * ks, dy: 4 * ks, color: alpha(sl.edge, 0.5) } }, d.fx, sl, ks, d.family)
        const y = SHORT_Y[d.place]
        g.textBaseline = 'top'
        setFace(g, p)
        const lead = Math.round(size * 1.14)
        if (style === 'short') {
            const lines = text.split('\\n').flatMap((part) => wrap(g, part, W - 100 * ks))
            const t0 = y * H - (lines.length * lead) / 2
            band(cx, g, sl, t0 - 140 * ks, t0 + lines.length * lead + 140 * ks, W, 0.42)
            lines.forEach((line, i) => ink(cx, g, p, line, W / 2, t0 + i * lead))
        } else {
            const [i, n] = [d.step?.i ?? 1, d.step?.n ?? 1]
            const [width, gap, notch, under] = [700 * ks, 14 * ks, 28 * ks, 24 * ks]
            const t0 = y * H - (lead + under + notch) / 2
            band(cx, g, sl, t0 - 110 * ks, t0 + lead + under + notch + 110 * ks, W, 0.36)
            ink(cx, g, p, text, W / 2, t0)
            const nw = (width - gap * (n - 1)) / n
            const bar = t0 + lead + under
            decor(cx, g, () => {
                for (let j = 0; j < n; j++) {
                    const nx = (W - width) / 2 + j * (nw + gap)
                    g.save()
                    if (j === i - 1) {
                        g.shadowColor = alpha(look.short.lit, 0.9)
                        g.shadowBlur = 22 * ks
                    }
                    g.beginPath()
                    g.roundRect(nx, bar, nw, notch, notch / 2)
                    g.fillStyle = j < i ? sl.accent : alpha(sl.light, 0.32)
                    g.fill()
                    g.restore()
                    g.lineWidth = 5 * ks
                    g.strokeStyle = sl.edge
                    g.beginPath()
                    g.roundRect(nx, bar, nw, notch, notch / 2)
                    g.stroke()
                }
            })
        }
    } else if (style === 'logo') {
        // the logo image over the word, the word in a light to accent ramp over a dropped edge, the subtitle spaced
        // under; the block's middle at 0.48 of the height, or the word's at its `middle`, a soft shade round that anchor
        const fx = d.fx
        const S = fx?.size ?? 170
        const markH = d.logo ? Math.min(H * 0.3, W * 0.3) : 0
        setFace(g, own(base(S * k, 900)))
        const kl = Math.min(1, (W * (fx?.fit ?? 0.78)) / (g.measureText(first.replaceAll('*', '')).width + 16 * k))
        const px = S * k * kl
        const subPx = S * (fx?.sub ?? 0.2) * k * Math.max(kl, 0.7)
        const gap = fx?.gap !== undefined ? fx.gap * px : subPx / 2
        const markGap = markH ? px * 0.25 : 0
        const block = markH + markGap + (first ? px : 0) + (more.length ? gap + subPx * 1.5 : 0)
        const anchor = fx?.middle !== undefined ? H * fx.middle : H * 0.48
        let y = fx?.middle !== undefined ? anchor - px / 2 - markGap - markH : anchor - block / 2
        const shade = fx?.shade ?? 0.45
        if (shade > 0)
            decor(cx, g, () => {
                const glow = g.createRadialGradient(W / 2, anchor, 0, W / 2, anchor, Math.max(W, H) * shade)
                glow.addColorStop(0, alpha(look.edge, 0.45))
                glow.addColorStop(1, alpha(look.edge, 0))
                g.fillStyle = glow
                g.fillRect(0, 0, W, H)
            })
        const logo = d.logo
        if (logo) {
            const w = (logo.width / logo.height) * markH
            const at = y
            decor(cx, g, () => {
                g.shadowColor = alpha(look.edge, 0.6)
                g.shadowBlur = 30 * k
                g.drawImage(logo, W / 2 - w / 2, at, w, markH)
            })
            y += markH + markGap
        }
        if (first) {
            // the word's own words scale with it as it shrinks to fit
            const kw = k * kl
            const p = paintWith({ ...base(px, 900), fill: [look.light, look.accent, darker(look.accent, 0.2)], outline: { w: 16 * kw, color: look.edge, dy: 3 * kw }, shadow: { blur: 30 * kw, dy: 12 * kw, color: alpha(look.edge, 0.6) } }, fx, look, kw, d.family)
            ink(cx, g, p, first, W / 2, y + px / 2)
            y += px
        }
        if (more.length) {
            const sub: Paint = { ...base(subPx, fx?.weight ?? (d.family ? 400 : 800)), ...(d.family ? { family: d.family } : {}), fill: look.subtitle.color, spacing: subPx * 0.42, shadow: { blur: subPx * 0.42, dy: 0, color: alpha(look.subtitle.glow, 0.9) } }
            ink(cx, g, sub, more.join(' ').toUpperCase(), W / 2 + (subPx * 0.42) / 2, y + gap + subPx / 2)
        }
    } else if (style === 'big') {
        // a strong display line in the upper third: light words in a thick edge outline, an accent stroke inside it
        const p = own({ ...base((d.fx?.size ?? 112) * k, 900), outline: { w: 22 * k, color: look.edge }, inner: { w: 8 * k, color: look.accent }, shadow: { blur: 26 * k, dy: 10 * k, color: alpha(look.edge, 0.55) } })
        // `place middle` centres the block on both axes; `sub` draws the lines after the first break that much smaller,
        // `shade` lays a soft dark ellipse round the words (its alpha at the middle) so they read over a busy picture
        const fx = d.fx
        const small = fx?.sub !== undefined && more.length > 0 ? scaled(p, fx.sub) : null
        setFace(g, p)
        const rows: { l: string; p: Paint }[] = (small ? wrap(g, first, W * 0.82) : wrap(g, text, W * 0.82)).map((l) => ({ l, p }))
        if (small) {
            setFace(g, small)
            rows.push(...wrap(g, more.join('\\n'), W * 0.82).map((l) => ({ l, p: small })))
        }
        const block = rows.reduce((s, r) => s + r.p.px * 1.12, 0)
        const cy = d.place === 'middle' ? H * 0.5 : H * 0.26
        if (fx?.shade)
            decor(cx, g, () => {
                const wide = Math.max(...rows.map((r) => (setFace(g, r.p), g.measureText(r.l.replaceAll('*', '')).width)))
                const [rx, ry] = [wide / 2 + 160 * k, block / 2 + 110 * k]
                g.save()
                g.translate(W / 2, cy)
                g.scale(rx / ry, 1)
                const a = Math.min(1, fx.shade!)
                const s = g.createRadialGradient(0, 0, 0, 0, 0, ry)
                s.addColorStop(0, alpha(look.edge, a))
                s.addColorStop(0.55, alpha(look.edge, a * 0.75))
                s.addColorStop(1, alpha(look.edge, 0))
                g.fillStyle = s
                g.fillRect(-ry, -ry, ry * 2, ry * 2)
                g.restore()
            })
        let y = cy - block / 2
        for (const r of rows) {
            setFace(g, r.p)
            ink(cx, g, r.p, r.l, W / 2, y + (r.p.px * 1.12) / 2)
            y += r.p.px * 1.12
        }
    } else if (style === 'line') {
        // a tagline: light words centred low on a soft dark band, no plate, the frame stays the picture
        const p = own({ ...base((d.fx?.size ?? 64) * k, look.font.weight), outline: { w: 9 * k, color: alpha(look.edge, 0.82) }, shadow: { blur: 18 * k, dy: 4 * k, color: alpha(look.edge, 0.85) } })
        setFace(g, p)
        const lines = more.length > 0 ? [first, ...more] : wrap(g, first, W * 0.7)
        const lh = p.px * 1.3
        const cy = top ? H * 0.2 : H * 0.8
        const span = lh * lines.length + 80 * k
        band(cx, g, look, cy - span, cy + span, W, 0.42)
        lines.forEach((l, i) => ink(cx, g, p, l, W / 2, cy + (i - (lines.length - 1) / 2) * lh))
    } else if (style === 'caption') {
        // the plate: its fill, its outline, its ink, an accent dot leading it
        const p = own({ ...base((d.fx?.size ?? 46) * k, 900), fill: look.plate.ink })
        setFace(g, p)
        const lines = captionLines(g, text, W)
        const lh = p.px * 1.28
        const dot = 14 * k
        const bw = Math.max(...lines.map((l) => g.measureText(l.replaceAll('*', '')).width)) + 96 * k + dot * 2
        const bh = lines.length * lh + 34 * k
        const cy = top ? H * 0.12 : H * 0.83
        decor(cx, g, () => {
            plate(g, W / 2 - bw / 2, cy - bh / 2, bw, bh, Math.min(bh / 2, 30 * k), k, look.plate.fill, look.plate.line, look.plate.shadow)
            g.fillStyle = look.accent
            g.beginPath()
            g.arc(W / 2 - bw / 2 + 34 * k, cy, dot / 2 + 2 * k, 0, Math.PI * 2)
            g.fill()
        })
        lines.forEach((l, i) => ink(cx, g, p, l, W / 2 + dot, cy + (i - (lines.length - 1) / 2) * lh + 2 * k))
    } else {
        // corner: a word chip, bottom left (top left when placed at the top)
        const p = own({ ...base((d.fx?.size ?? 54) * k, 900), fill: look.chip.ink })
        setFace(g, p)
        const t = [first, ...more].join(' ')
        const w = g.measureText(t.replaceAll('*', '')).width + 72 * k
        const h = p.px * 1.5
        const x = 72 * k
        const y = top ? 80 * k : H - 80 * k - h
        decor(cx, g, () => plate(g, x, y, w, h, h / 2, k, look.chip.fill, look.chip.line, look.plate.shadow))
        ink(cx, g, p, t, x + 36 * k, y + h / 2 + 2 * k, 'left')
    }
}

/** one title at rest over a transparent frame, as a PNG */
export function drawTitle(text: string, style: TitleStyle, size: readonly [number, number], place: TitlePlace, look: TrailerLook, logo: Image | null, step?: Title['step'], fx?: TitleFx, family: string | null = null): Buffer {
    const c = createCanvas(size[0], size[1])
    drawInto(c.getContext('2d'), { text, style, place, look, logo, family, ...(step ? { step } : {}), ...(fx ? { fx } : {}) }, size, restCtx())
    return Buffer.from(c.toBuffer('image/png'))
}

/** the card's ground: the look's ground, darker at the edges */
export function drawCard([W, H]: readonly [number, number], look: TrailerLook): Buffer {
    const c = createCanvas(W, H)
    const g = c.getContext('2d')
    const grad = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.6)
    grad.addColorStop(0, look.ground[0])
    grad.addColorStop(1, look.ground[1])
    g.fillStyle = grad
    g.fillRect(0, 0, W, H)
    return Buffer.from(c.toBuffer('image/png'))
}

const key = (parts: unknown): string => new Bun.CryptoHasher('sha1').update(JSON.stringify([DRAWING, parts])).digest('hex').slice(0, 16)

const fileState = (f: string | null, root: string): unknown => {
    if (!f) return null
    const abs = f.startsWith('/') ? f : join(root, f)
    return existsSync(abs) ? [f, statSync(abs).size, statSync(abs).mtimeMs] : [f, 'missing']
}

/** what the look reads from disk, as it stands: a new font or logo file draws every title again */
export const lookFiles = (look: TrailerLook, root: string): unknown[] => [look.font.file, look.logo, look.short.font.file].map((f) => fileState(f, root))

/** what one title draws: its words, style, frame, place, look, step, its own look words, its moves in frames, and the
 *  font file its `font` word names */
export interface TitleRequest {
    root: string
    text: string
    style: TitleStyle
    size: readonly [number, number]
    place: TitlePlace
    look: TrailerLook
    step?: Title['step']
    fx?: TitleFx
    motion?: TitleMotion
    /** the absolute file of its `font` word (a repo file or the cached Google face), null for the look's face */
    font?: string | null
}

const keyParts = (r: TitleRequest): unknown[] => [r.text, r.style, r.size, r.place, r.look, lookFiles(r.look, r.root), r.step ? [r.step.i, r.step.n] : null, r.fx ?? null, r.motion ?? null, fileState(r.font ?? null, r.root)]

/** a title's PNG file, named by what it draws */
export const titleFile = (dir: string, r: TitleRequest): string => join(dir, `title-${key(keyParts(r))}.png`)

/** the alpha box of a frame's pixels, null when it draws nothing */
function boxOf(data: Uint8ClampedArray, W: number, H: number): { x: number; y: number; w: number; h: number } | null {
    let [x0, y0, x1, y1] = [W, H, -1, -1]
    for (let y = 0; y < H; y++) {
        const row = y * W * 4
        for (let x = 0; x < W; x++)
            if (data[row + x * 4 + 3]! > 0) {
                if (x < x0) x0 = x
                if (x > x1) x1 = x
                if (y < y0) y0 = y
                y1 = y
            }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** the rows of `box` out of a frame W wide */
function crop(data: Uint8ClampedArray, W: number, box: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
    const out = new Uint8ClampedArray(box.w * box.h * 4)
    for (let y = 0; y < box.h; y++) out.set(data.subarray(((box.y + y) * W + box.x) * 4, ((box.y + y) * W + box.x + box.w) * 4), y * box.w * 4)
    return out
}

/** the drawn title moved as a whole: its alpha, offset, scale and turn about its box's middle, a blur, a wipe from the
 *  left with a soft edge */
function moved(g: SKRSContext2D, src: Canvas, w: Whole, mid: readonly [number, number], box: { x: number; w: number }, k: number): void {
    g.save()
    g.globalAlpha = w.a
    if (w.blur > 0.3) g.filter = `blur(${w.blur.toFixed(2)}px)`
    g.translate(mid[0] + w.dx, mid[1] + w.dy)
    g.rotate(w.rot)
    g.scale(w.s, w.s)
    g.translate(-mid[0], -mid[1])
    g.drawImage(src, 0, 0)
    g.restore()
    if (w.wipe < 1) {
        // the wipe's soft edge: what it shows stays, a feather of a tenth of the box fades, the rest goes
        const feather = Math.max(24 * k, box.w * 0.1)
        const edge = box.x + w.wipe * (box.w + feather)
        const m = g.createLinearGradient(edge - feather, 0, edge, 0)
        m.addColorStop(0, 'rgba(0,0,0,1)')
        m.addColorStop(1, 'rgba(0,0,0,0)')
        g.save()
        g.globalCompositeOperation = 'destination-in'
        g.fillStyle = m
        g.fillRect(0, 0, g.canvas.width, g.canvas.height)
        g.restore()
    }
}

/** the PNG of a title at rest and the frames of its entrance and exit, all cut to one box, drawn once per what they
 *  draw; the box and the frame counts in `<file>.json` beside it */
export async function titlePng(dir: string, r: TitleRequest): Promise<TitleImage> {
    const file = titleFile(dir, r)
    const where = `${file}.json`
    if (!existsSync(file) || !existsSync(where)) {
        mkdirSync(dir, { recursive: true })
        registerFace(r.look, r.root)
        const family = r.font ? registerFont(r.font) : null
        const logo = r.style === 'logo' && r.look.logo && existsSync(join(r.root, r.look.logo)) ? await loadImage(join(r.root, r.look.logo)) : null
        const [W, H] = r.size
        const k = Math.min(W, H) / 1080
        const d: TitleDraw = { text: r.text, style: r.style, place: r.place, look: r.look, logo, family, ...(r.step ? { step: r.step } : {}), ...(r.fx ? { fx: r.fx } : {}) }
        const still = createCanvas(W, H)
        const rest = restCtx()
        drawInto(still.getContext('2d'), d, r.size, rest)
        const n = rest.i
        const stillData = still.getContext('2d').getImageData(0, 0, W, H).data
        const at = boxOf(stillData, W, H) ?? { x: 0, y: 0, w: 1, h: 1 }
        const mid = [at.x + at.w / 2, at.y + at.h / 2] as const
        const px = (r.fx?.size ?? 80) * k
        const m = r.motion ?? { in: { kind: 'none', frames: 0 }, out: { kind: 'none', frames: 0 } }
        const frameOf = (f: TitleFrame): Uint8ClampedArray => {
            const c = createCanvas(W, H)
            const g = c.getContext('2d')
            let src: Canvas = still
            if (f.glyph) {
                src = createCanvas(W, H)
                drawInto(src.getContext('2d'), d, r.size, { glyph: f.glyph, n, i: 0, decor: f.decor })
            }
            if (f.whole === STILL) g.drawImage(src, 0, 0)
            else moved(g, src, f.whole, mid, at, k)
            return g.getImageData(0, 0, W, H).data
        }
        // each frame kept as its own box only: a logo's frames are each the whole frame
        const frames: { box: ReturnType<typeof boxOf>; data: Uint8ClampedArray; name: string }[] = []
        const keep = (data: Uint8ClampedArray, name: string): void => {
            const box = boxOf(data, W, H)
            frames.push({ box, data: box ? crop(data, W, box) : new Uint8ClampedArray(0), name })
        }
        const nth = (pattern: string, j: number): string => pattern.replace('%04d', String(j).padStart(4, '0'))
        keep(stillData, file)
        const inKind = m.in.kind
        for (let j = 0; j < m.in.frames; j++) keep(frameOf(inFrame(inKind, j, m.in.frames, r.size, px)), nth(inFrames(file), j))
        for (let j = 0; j < m.out.frames; j++) keep(frameOf(outFrame(m.out.kind, j, m.out.frames, r.size, px)), nth(outFrames(file), j))
        // one box for every frame, even sides for the encoder
        const boxes = frames.flatMap((f) => (f.box ? [f.box] : []))
        const x0 = Math.min(...boxes.map((b) => b.x))
        const y0 = Math.min(...boxes.map((b) => b.y))
        const x1 = Math.max(...boxes.map((b) => b.x + b.w))
        const y1 = Math.max(...boxes.map((b) => b.y + b.h))
        const u = boxes.length ? { x: x0, y: y0, w: Math.min(W - x0, x1 - x0 + ((x1 - x0) % 2)), h: Math.min(H - y0, y1 - y0 + ((y1 - y0) % 2)) } : { x: 0, y: 0, w: 2, h: 2 }
        await Promise.all(
            frames.map(async (f) => {
                const out = new Uint8ClampedArray(u.w * u.h * 4)
                if (f.box) for (let y = 0; y < f.box.h; y++) out.set(f.data.subarray(y * f.box.w * 4, (y + 1) * f.box.w * 4), ((f.box.y - u.y + y) * u.w + (f.box.x - u.x)) * 4)
                writeFileSync(f.name, await sharp(Buffer.from(out.buffer), { raw: { width: u.w, height: u.h, channels: 4 } }).png({ compressionLevel: 1, adaptiveFiltering: false }).toBuffer())
            }),
        )
        writeFileSync(where, JSON.stringify({ x: u.x, y: u.y, w: u.w, h: u.h, in: m.in.frames, out: m.out.frames }))
    }
    return { file, ...(JSON.parse(readFileSync(where, 'utf8')) as Omit<TitleImage, 'file'>) }
}

/** the band's height, a share of the frame's: thin, its words still read on a phone */
const BAND_SHARE = 0.044
export const bandHeight = (H: number): number => 2 * Math.round((H * BAND_SHARE) / 2)

/** the band across the top of the frame (`band "<text>"`): the look's edge, its words centred in the look's face and
 *  light, an accent hairline under it; opaque, in its own strip or `over` the picture alike, so a page filmed with a
 *  band of its own in that place reads as the same band */
export function drawBand(text: string, [W, H]: readonly [number, number], look: TrailerLook): Buffer {
    const B = bandHeight(H)
    const c = createCanvas(W, B)
    const g = c.getContext('2d')
    g.fillStyle = look.edge
    g.fillRect(0, 0, W, B)
    const line = Math.max(1, Math.round(H / 720))
    g.fillStyle = look.accent
    g.fillRect(0, B - line, W, line)
    face(g, look, B * 0.56)
    ;(g as unknown as { letterSpacing: string }).letterSpacing = `${Math.round(B * 0.06)}px`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = look.light
    g.fillText(text, W / 2, (B - line) / 2 + B * 0.03)
    return Buffer.from(c.toBuffer('image/png'))
}

/** the PNG of the band for a frame, a look and its words, drawn once */
export function bandPng(dir: string, text: string, size: readonly [number, number], look: TrailerLook, root: string): string {
    const file = join(dir, `band-${key(['band', text, size, look.edge, look.accent, look.light, look.font, lookFiles(look, root)])}.png`)
    if (!existsSync(file)) {
        registerFace(look, root)
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, drawBand(text, size, look))
    }
    return file
}

/** the watermark's height, a share of the frame's: small, still a mark on a phone */
const WATERMARK_SHARE = 0.09

/** the watermark of a landscape cut (`watermark …`): its image at that height, its words beside it in the look's face
 *  and light with a soft shade under them, the image on the side of its corner's edge; the PNG, its size and its gap to the frame's edges, or why there is none */
export async function watermarkPng(dir: string, badge: { image: string | null; text: string | null; corner?: string }, size: readonly [number, number], look: TrailerLook, root: string): Promise<{ file: string; w: number; h: number; pad: number } | string> {
    const H = size[1]
    const h = 2 * Math.round((H * WATERMARK_SHARE) / 2)
    const pad = Math.round(H * 0.022)
    const src = badge.image ?? look.logo
    const right = badge.corner?.endsWith('right') ?? false
    if (src === null && badge.text === null) return 'watermark: the brand has no logo, so name an image or write its words in quotes'
    if (src !== null && !existsSync(join(root, src))) return `watermark: no file ${src}`
    registerFace(look, root)
    const img = src === null ? null : await loadImage(join(root, src))
    const iw = img ? Math.round((img.width * h) / img.height) : 0
    const px = h * 0.5
    const probe = createCanvas(8, 8).getContext('2d')
    face(probe, look, px)
    const tw = badge.text === null ? 0 : Math.ceil(probe.measureText(badge.text).width)
    const gap = img && badge.text !== null ? Math.round(h * 0.22) : 0
    const shade = badge.text === null ? 0 : Math.round(h * 0.12)
    const w = 2 * Math.ceil((iw + gap + tw + shade) / 2)
    const file = join(dir, `watermark-${key(['watermark', badge.text, right, size, h, look.light, look.font, lookFiles(look, root), fileState(src, root)])}.png`)
    if (!existsSync(file)) {
        const c = createCanvas(w, h)
        const g = c.getContext('2d')
        if (img) g.drawImage(img, right ? w - iw : 0, 0, iw, h)
        if (badge.text !== null) {
            face(g, look, px)
            g.textAlign = right ? 'right' : 'left'
            g.textBaseline = 'middle'
            g.shadowColor = 'rgba(0,0,0,0.55)'
            g.shadowBlur = shade
            g.fillStyle = look.light
            g.fillText(badge.text, right ? w - iw - gap : iw + gap, h / 2 + px * 0.04)
        }
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, Buffer.from(c.toBuffer('image/png')))
    }
    return { file, w, h, pad }
}

/** the card's ground's PNG file for a frame and a look */
export const cardFile = (dir: string, size: readonly [number, number], look: TrailerLook): string => join(dir, `card-${key(['card', size, look.ground])}.png`)

/** the PNG of the card's ground for a frame and a look */
export function cardPng(dir: string, size: readonly [number, number], look: TrailerLook): string {
    const file = cardFile(dir, size, look)
    if (!existsSync(file)) {
        mkdirSync(dir, { recursive: true })
        writeFileSync(file, drawCard(size, look))
    }
    return file
}
