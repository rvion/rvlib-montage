// the look every trailer wears, drawn from the repo's brand (`.shipkit/identity/brand.ts`): the card's ground, the
// title colours, the face and the logo. A repo changes its look in that data, never in code; a value it leaves out is
// derived from its palette, and a repo with no brand gets the house default. Pure
export interface TrailerLookInput {
    /** the card's ground, middle then edge (default: the palette's bg, then a darker bg) */
    ground?: [string, string]
    /** words over footage (default: the palette's ink when it is light, else white) */
    light?: string
    /** the dark edge under words over footage (default: the ground's edge) */
    edge?: string
    /** the soft band of shade behind a `line` title's words (default: the edge) */
    band?: string
    /** the key colour: the caption's dot, a `line` title's `*word*`, the corner chip (default: the palette's accent) */
    accent?: string
    /** the caption's plate (default: the palette's bg, an accent outline, the palette's ink) and the soft drop under it
     *  and under the chip (default: the edge) */
    plate?: { fill?: string; line?: string; ink?: string; shadow?: string }
    /** the corner chip (default: the accent, ink of the palette's bg, an outline a shade darker than its fill) */
    chip?: { fill?: string; ink?: string; line?: string }
    /** the face: a font file (repo relative, .ttf .otf .woff2) or a family the machine has, and its heavy weight */
    font?: { file?: string; family?: string; weight?: number }
    /** the logo the `logo` title draws over its words, repo relative (default: logo.png at the web root, when present);
     *  `false`: the word alone */
    logo?: string | false
    /** a `logo` title's subtitle: its colour (default: the light) and the colour of its soft glow (default: the edge) */
    subtitle?: { color?: string; glow?: string }
    /** the words of a short: the `short` and `progress` titles and the vertical's words, each value the look's when left
     *  out; `band` the shade behind them (default: their edge), `lit` the glow round a progress bar's newest notch
     *  (default: their accent) */
    short?: { font?: { file?: string; family?: string; weight?: number }; light?: string; edge?: string; accent?: string; band?: string; lit?: string }
    /** the vertical short's look (a `vertical` cut), each part `false` to leave it out (vertical.ts) */
    vertical?: VerticalLookInput
    /** text styles by name, each a title line's words (`style big font "Bebas Neue" in letters`): a title's `style`
     *  names one; one named like a built in style gives that style its defaults (grammar.ts resolveStyles) */
    styles?: Record<string, string>
}

/** what a vertical short wears, image paths repo relative; its colours and face are the look's */
export interface VerticalLookInput {
    /** over every frame of the short, under the platforms' top tabs: a wordmark image, else the logo and the name; a
     *  tag pill under it */
    lockup?: { image?: string; name?: string; tag?: string } | false
    /** a bottom corner of the short and its outro: an image (default: the logo) and a word beside it (default: the
     *  name, when there is no image) */
    watermark?: { image?: string; text?: string; corner?: 'left' | 'right' } | false
    /** the card the short ends on: an image that hops in (default: the logo), the name, lines with `*word*` in the
     *  accent (default: the tagline), its length in seconds */
    end?: { image?: string; name?: string; lines?: string[]; seconds?: number } | false
}

export interface TrailerLook {
    ground: [string, string]
    light: string
    edge: string
    band: string
    accent: string
    plate: { fill: string; line: string; ink: string; shadow: string }
    chip: { fill: string; ink: string; line: string }
    font: { file: string | null; family: string; weight: number }
    logo: string | null
    subtitle: { color: string; glow: string }
    /** the short's words: their face and colours */
    short: { font: { file: string | null; family: string; weight: number }; light: string; edge: string; accent: string; band: string; lit: string }
}

export interface BrandLike {
    name: string
    tagline?: string
    palette: { bg: string; accent: string; ink: string }
    trailer?: TrailerLookInput
}

/** named faces first: a generic sans-serif can resolve to one with no Latin-1 accents (the og card uses it too) */
export const HOUSE_FAMILIES = 'Helvetica, Arial, "DejaVu Sans", "Liberation Sans", "Noto Sans", sans-serif'

/** the palette a repo with no brand wears: a deep ink ground, warm accent, cream words */
export const HOUSE_PALETTE = { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' } as const

/** `#rgb` or `#rrggbb` as [r, g, b], 0 to 255; null for any other colour text */
export function rgbOf(c: string): [number, number, number] | null {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim())
    if (!m) return null
    const h = m[1]!.length === 3 ? [...m[1]!].map((x) => x + x).join('') : m[1]!
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

const hex = (rgb: readonly number[]): string => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`

/** the colour mixed toward black by `k`, 0 to 1; a colour that is not hex stays as it is */
export function darker(c: string, k: number): string {
    const rgb = rgbOf(c)
    return rgb ? hex(rgb.map((v) => v * (1 - k))) : c
}

/** the colour mixed toward `toward` by `t`, 0 to 1; a colour that is not hex stays as it is */
export function mixed(c: string, toward: string, t: number): string {
    const a = rgbOf(c)
    const b = rgbOf(toward)
    return a && b ? hex(a.map((v, i) => v + (b[i]! - v) * t)) : c
}

/** the colour with its own hue made lighter by `dl` (0 to 1 of lightness) and a little richer: a ground's lit middle
 *  keeps the ground's hue, where a mix toward the accent would tint it; a colour that is not hex stays as it is */
export function lifted(c: string, dl: number): string {
    const rgb = rgbOf(c)
    if (!rgb) return c
    const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const d = max - min
    const s0 = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
    const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    const L = Math.min(0.97, l + dl)
    const S = Math.min(1, s0 * 1.1)
    const C = (1 - Math.abs(2 * L - 1)) * S
    const X = C * (1 - Math.abs((h % 2) - 1))
    const [r1, g1, b1] = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X] : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X]
    const m = L - C / 2
    return hex([r1 + m, g1 + m, b1 + m].map((v) => v * 255))
}

/** relative luminance, 0 dark to 1 light; 0.5 for a colour that is not hex */
export function luminance(c: string): number {
    const rgb = rgbOf(c)
    if (!rgb) return 0.5
    const [r, g, b] = rgb.map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** the colour with an alpha, as canvas reads it; a colour that is not hex stays as it is */
export function alpha(c: string, a: number): string {
    const rgb = rgbOf(c)
    return rgb ? `rgba(${rgb.join(',')},${a})` : c
}

/** the look of a brand, every value its own or derived from its palette; `webLogo` the web root's logo.png when present */
export function lookOf(brand: BrandLike | null, webLogo: string | null = null): TrailerLook {
    const p = brand?.palette ?? HOUSE_PALETTE
    const i = brand?.trailer ?? {}
    const ground: [string, string] = i.ground ?? [p.bg, darker(p.bg, luminance(p.bg) > 0.5 ? 0.25 : 0.45)]
    const font = { file: i.font?.file ?? null, family: i.font?.family ?? (i.font?.file ? 'TrailerFace' : HOUSE_FAMILIES), weight: i.font?.weight ?? 800 }
    const light = i.light ?? (luminance(p.ink) > 0.45 ? p.ink : '#ffffff')
    const edge = i.edge ?? (luminance(ground[1]) < 0.2 ? ground[1] : darker(p.bg, 0.8))
    const accent = i.accent ?? p.accent
    const chipFill = i.chip?.fill ?? p.accent
    const sh = i.short ?? {}
    const shortEdge = sh.edge ?? edge
    const shortAccent = sh.accent ?? accent
    const shortFont = sh.font ? { file: sh.font.file ?? null, family: sh.font.family ?? (sh.font.file ? 'TrailerShortFace' : font.family), weight: sh.font.weight ?? font.weight } : font
    return {
        ground,
        light,
        edge,
        band: i.band ?? edge,
        accent,
        plate: { fill: i.plate?.fill ?? alpha(p.bg, 0.94), line: i.plate?.line ?? p.accent, ink: i.plate?.ink ?? p.ink, shadow: i.plate?.shadow ?? alpha(edge, 0.4) },
        chip: { fill: chipFill, ink: i.chip?.ink ?? (luminance(p.accent) > 0.4 ? darker(p.bg, luminance(p.bg) > 0.5 ? 0.85 : 0.2) : '#ffffff'), line: i.chip?.line ?? darker(chipFill, 0.15) },
        font: { file: i.font?.file ?? null, family: i.font?.family ?? (i.font?.file ? 'TrailerFace' : HOUSE_FAMILIES), weight: i.font?.weight ?? 800 },
        logo: i.logo === false ? null : (i.logo ?? webLogo),
        subtitle: { color: i.subtitle?.color ?? light, glow: i.subtitle?.glow ?? edge },
        short: { font: shortFont, light: sh.light ?? light, edge: shortEdge, accent: shortAccent, band: sh.band ?? shortEdge, lit: sh.lit ?? shortAccent },
    }
}

/** the look a short's words wear: the look with the short's face and colours in place */
export const shortLook = (look: TrailerLook): TrailerLook => ({ ...look, font: look.short.font, light: look.short.light, edge: look.short.edge, accent: look.short.accent, band: look.short.band })
