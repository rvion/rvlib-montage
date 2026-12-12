// a title's entrance and exit, frame by frame: what each move does to the whole title or to each of its letters at a
// point of its run. Pure: the grammar checks the words, titles.ts draws each state, graph.ts lays the frames. An exit
// is its move played backwards; the knock is the one exit of its own

export const MOVES = ['none', 'fade', 'rise', 'drop', 'slide', 'pop', 'shake', 'blur', 'wipe', 'typewriter', 'letters', 'wave'] as const
export type MoveKind = (typeof MOVES)[number]
/** the moves drawn letter by letter: the title is drawn again each frame, the rest move the drawn title */
export const LETTER_MOVES: ReadonlySet<MoveKind> = new Set(['typewriter', 'letters', 'wave'])

/** a move a title line names: `in pop 0.4s`; no seconds, its own default */
export interface Move {
    kind: MoveKind
    seconds?: number
}

/** the whole title at a frame: its alpha, its offset in frame pixels, its scale and turn (radians) about its box's
 *  middle, a blur in frame pixels, and the share of its width a wipe shows (1: all) */
export interface Whole {
    a: number
    dx: number
    dy: number
    s: number
    rot: number
    blur: number
    wipe: number
}

/** one letter at a frame, about its own middle: alpha, offset in frame pixels, scale */
export interface Glyph {
    a: number
    dx: number
    dy: number
    s: number
}

/** what a frame draws: the whole title's state; with a letter move, each letter's and the plates' and bands' alpha */
export interface TitleFrame {
    whole: Whole
    glyph?: (i: number, n: number) => Glyph
    decor: number
}

export const STILL: Whole = { a: 1, dx: 0, dy: 0, s: 1, rot: 0, blur: 0, wipe: 1 }
const AT_REST: TitleFrame = { whole: STILL, decor: 1 }

const clip01 = (x: number): number => Math.max(0, Math.min(1, x))
const BACK = 1.70158
/** an ease out that overshoots a little and settles */
export const backOut = (x: number): number => 1 + (BACK + 1) * (x - 1) ** 3 + BACK * (x - 1) ** 2
const inOut = (x: number): number => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
const smooth = (x: number): number => x * x * (3 - 2 * x)

/** a knocked title tips and flies out over this long */
export const KNOCK_S = 0.4
const KNOCK_TURN = 1.4

/** the frame of `kind` at `p`, 0 (before the entrance) to 1 (at rest), on a frame W by H whose letters are `px` tall */
export function moveFrame(kind: MoveKind, p: number, [W, H]: readonly [number, number], px: number): TitleFrame {
    void W
    p = clip01(p)
    const whole = (w: Partial<Whole>): TitleFrame => ({ whole: { ...STILL, ...w }, decor: 1 })
    switch (kind) {
        case 'none':
            return AT_REST
        case 'fade':
            return whole({ a: p })
        case 'rise':
            return whole({ a: p, dy: (H / 40) * (1 - p) ** 2 })
        case 'drop':
            return whole({ a: p, dy: -(H / 30) * (1 - p) ** 2 })
        case 'slide':
            return whole({ a: p, dx: -(H / 32) * (1 - p) ** 3 })
        case 'pop':
            return whole({ a: clip01(p * 3), s: 0.55 + 0.45 * backOut(p) })
        case 'shake': {
            const amp = (H / 26) * (1 - p) ** 2
            return whole({ a: clip01(p * 4), dx: (amp * (Math.sin(p * 53) + 0.5 * Math.sin(p * 31 + 1))) / 1.5, dy: (amp * (Math.cos(p * 47) + 0.5 * Math.sin(p * 23 + 2))) / 1.5, rot: (amp / H) * 0.6 * Math.sin(p * 41) })
        }
        case 'blur':
            return whole({ a: clip01(p * 1.6), blur: (H / 40) * (1 - p) ** 2, s: 1 + 0.04 * (1 - p) })
        case 'wipe':
            return whole({ wipe: inOut(p) })
        case 'typewriter':
            return { whole: STILL, decor: clip01(p * 4), glyph: (i, n) => ({ a: p * n >= i + 1 - 1e-9 ? 1 : 0, dx: 0, dy: 0, s: 1 }) }
        case 'letters':
            return {
                whole: STILL,
                decor: clip01(p * 3),
                glyph: (i, n) => {
                    const span = 0.45
                    const q = smooth(clip01((p - (n > 1 ? (i / (n - 1)) * (1 - span) : 0)) / span))
                    return { a: q, dx: 0, dy: px * 0.4 * (1 - q) ** 2, s: 1 }
                },
            }
        case 'wave':
            return {
                whole: STILL,
                decor: clip01(p * 3),
                glyph: (i, n) => {
                    const span = 0.5
                    const q = clip01((p - (n > 1 ? (i / (n - 1)) * (1 - span) : 0)) / span)
                    return { a: clip01(q * 2.5), dx: 0, dy: px * 0.7 * (1 - backOut(q)), s: 0.7 + 0.3 * backOut(q) }
                },
            }
    }
}

/** a knocked title at `q`, 0 (still in place) to 1 (gone): it tips and flies off left and up */
export function knockFrame(q: number, [W, H]: readonly [number, number]): TitleFrame {
    const k = clip01(q) ** 2
    return { whole: { ...STILL, rot: -KNOCK_TURN * k, dx: -W * 1.1 * k, dy: -H * 0.45 * k }, decor: 1 }
}

/** how many letters a title's text draws: every character but spaces, the `*` marks and the `\n` breaks */
export const letterCount = (text: string): number => [...text.replaceAll('\\n', '').replace(/[*\s]/g, '')].length

/** a move's length when its line names none; the default entrance and exit keep the style's own (`styleFade`) */
export function moveSeconds(kind: MoveKind, letters: number): number {
    switch (kind) {
        case 'none':
            return 0
        case 'typewriter':
            return 0.045 * letters
        case 'letters':
            return 0.3 + 0.03 * letters
        case 'wave':
            return 0.35 + 0.035 * letters
        case 'pop':
            return 0.35
        case 'shake':
        case 'blur':
        case 'wipe':
            return 0.5
        default:
            return 0.4
    }
}

/** the style's own fade: a tagline and the logo breathe in slowly, the plates pop, a short's words come quick */
export const styleFade = (style: string): number => (style === 'line' || style === 'logo' ? 0.7 : style === 'short' || style === 'progress' ? 0.15 : 0.25)

/** what a title's entrance and exit are, their frames counted */
export interface TitleMotion {
    in: { kind: MoveKind; frames: number }
    out: { kind: MoveKind | 'knock'; frames: number }
}

/** the title's span in seconds and frames, and what it shows: the words of its line, its style, its step */
export interface MotionInput {
    style: string
    text: string
    in?: Move
    out?: Move
    /** seconds from the title's start to its knock */
    knock?: number
    step?: { i: number; n: number }
    /** seconds it stands, a knock's flight included */
    seconds: number
    /** frames it stands */
    frames: number
    fps: number
    /** a short's caption on the cut's first frame: there whole, the cover the platforms take */
    cover: boolean
}

/** a title's entrance and exit in frames. With no `in`, a title rises in (a short slides, a progress fades) over its
 *  style's fade; with no `out`, it fades out over it; a default never takes more than a third of the title, a letter
 *  move more than half. A progress step swaps on its beat: only the first fades in, only the last fades out */
export function titleMotion(m: MotionInput): TitleMotion {
    const fade = Math.min(styleFade(m.style), m.seconds / 3)
    const letters = letterCount(m.text)
    const own = (mv: Move | undefined, fallback: MoveKind): [MoveKind, number] => {
        if (!mv) return [fallback, fallback === 'none' ? 0 : fade]
        if (mv.seconds !== undefined) return [mv.kind, mv.seconds]
        return [mv.kind, Math.min(moveSeconds(mv.kind, letters), m.seconds * (LETTER_MOVES.has(mv.kind) ? 0.5 : 1 / 3))]
    }
    const firstStep = m.step === undefined || m.step.i === 1
    const lastStep = m.step === undefined || m.step.i === m.step.n
    const defIn: MoveKind = m.style === 'short' ? 'slide' : m.style === 'progress' ? 'fade' : 'rise'
    let [inKind, inS] = m.cover || !firstStep ? ['none' as MoveKind, 0] : own(m.in, defIn)
    let [outKind, outS]: [MoveKind | 'knock', number] = m.knock !== undefined ? ['knock', KNOCK_S] : !lastStep ? ['none', 0] : own(m.out, 'fade')
    if (inKind === 'none') inS = 0
    if (outKind === 'none') outS = 0
    let a = Math.round(inS * m.fps)
    let b = Math.round(outS * m.fps)
    // a title shorter than its moves shares its frames between them
    if (a + b > m.frames) {
        const k = m.frames / (a + b)
        a = Math.floor(a * k)
        b = Math.floor(b * k)
    }
    if (a === 0) inKind = 'none'
    if (b === 0) outKind = 'none'
    return { in: { kind: inKind, frames: a }, out: { kind: outKind, frames: b } }
}

/** the frame `k` of an entrance of `n` frames: frame 0 is before it, the frame after the last at rest */
export const inFrame = (kind: MoveKind, k: number, n: number, size: readonly [number, number], px: number): TitleFrame => moveFrame(kind, k / n, size, px)

/** the frame `k` of an exit of `n` frames: its move played backwards, the last frame gone; a knock leaves from its
 *  first frame, still in place */
export const outFrame = (kind: MoveKind | 'knock', k: number, n: number, size: readonly [number, number], px: number): TitleFrame =>
    kind === 'knock' ? knockFrame(k / n, size) : moveFrame(kind, 1 - (k + 1) / n, size, px)

/** the files of an entrance's or an exit's frames beside a title's PNG, as ffmpeg reads a numbered run */
export const inFrames = (file: string): string => `${file}.in-%04d.png`
export const outFrames = (file: string): string => `${file}.out-%04d.png`
