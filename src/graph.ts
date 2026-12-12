// the stitch's ffmpeg arguments, as data: a piece of the cut (its shots cut to their frames, joined by their cuts, the
// titles laid over) and the mix of the sound. Pure: stitch.ts runs them, keyed on these very arguments
import type { CutKind, Shot, Trailer, Watermark } from './grammar.ts'
import { COVER_FRAMES, CUTS, GROW_S, musicCues, starts, total } from './grammar.ts'
import type { TrailerLook } from './look.ts'
import { frameAt, frameSpans, type Piece } from './plan.ts'
import { inFrames, KNOCK_S, outFrames, type TitleMotion, titleMotion } from './motion.ts'
import type { TitleImage } from './titles.ts'

/** a wipe's edge, as xfade draws it: along x or y, starting from the far side (`from`) or the near one */
const SEAM_EDGE: Partial<Record<CutKind, { axis: 'x' | 'y'; from: boolean }>> = {
    'wipe-left': { axis: 'x', from: true },
    'wipe-right': { axis: 'x', from: false },
    'wipe-up': { axis: 'y', from: true },
    'wipe-down': { axis: 'y', from: false },
}

/** a grid's or a split's cell: a shot's or a footage block's take, from its `from`, cropped by its `frame` */
export interface GridCell {
    footage: string
    seconds: number
    /** a still image (`film image`), held for as long as its cell shows */
    still?: true
    from: number
    frame: number | null
    /** where a grid's cell crops, each 0 to 1 across and down its take; absent, its middle */
    at?: readonly [number, number]
}

/** a split's drawn pieces: each pane's shape (white on black) and the seams laid over them (stitch.ts splitMasks) */
export interface SplitMasks {
    panes: string[]
    seams: string
}

/** an envelope round a shot (wrap.ts drawWrap): its picture, laid over the frame, and the box its take fills */
export interface Wrapped {
    file: string
    box: { x: number; y: number; w: number; h: number }
}

/** what each shot is drawn from: a video and its length, a still image held for the shot, or a grid or a split of
 *  other takes laid under its frame (stitch.ts gridMask, splitMasks) */
export type Source =
    | { footage: string; seconds: number; wrap?: Wrapped }
    | { image: string; wrap?: Wrapped }
    | { grid: GridCell[]; pop: number; grow?: [number, number]; mask: string }
    | { split: GridCell[]; angle: number; slide: number; masks: SplitMasks }

export interface StitchInput {
    t: Trailer
    /** shot by shot; null for a shot this stitch never draws (a section preview reads its own shots only) */
    sources: (Source | null)[]
    /** each title's PNG, shot by shot, in the order of its titles */
    titles: TitleImage[][]
    /** each music cue's file, in the order of musicCues */
    music: string[]
    /** each sfx's file and length, shot by shot */
    sfx: { file: string; seconds: number }[][]
    /** each voice line's file and its length, shot by shot */
    voices: { file: string; seconds: number }[][]
    look: TrailerLook
    /** the band across the top of every frame: its PNG (the frame's width, `h` tall); `over` the picture, else in a
     *  strip of its own with the picture scaled under it */
    band?: { file: string; h: number; over: boolean }
    /** the mark in a corner over the frames [a, b) of the cut: its PNG, its size, its gap to the edges */
    watermark?: { file: string; w: number; h: number; pad: number; corner: Watermark['corner']; a: number; b: number }
}

const n3 = (x: number): string => (+x.toFixed(4)).toString()

/** a shot's slow push in, from whole to `push` over its `frames`, centred: sampled at sub pixel positions (perspective,
 *  cubic), where zoompan's crop steps by whole pixels, so a slow push held still for frames, then jumped */
export function pushFilter(push: number, frames: number, skip: number, [W, H]: readonly [number, number]): string {
    const z = `(1+${n3(push - 1)}*(in+${skip})/${frames})`
    const [x0, x1, y0, y1] = [`W/2*(1-1/${z})`, `W/2*(1+1/${z})`, `H/2*(1-1/${z})`, `H/2*(1+1/${z})`]
    return `,scale=${W}:${H},perspective=x0='${x0}':y0='${y0}':x1='${x1}':y1='${y0}':x2='${x0}':y2='${y1}':x3='${x1}':y3='${y1}':interpolation=cubic:eval=frame`
}
const even = (x: number): number => 2 * Math.round(x / 2)

/** the grid's margin round the cells and the gap between them, and the corners' radius, in frame heights */
export const GRID_MARGIN = 0.03
export const GRID_GAP = 0.014
export const GRID_RADIUS = 0.022
/** a cell's pop: its length, seconds, and the overshoot of its ease */
const POP_S = 0.22
const POP_BACK = 1.70158
/** a split's pane j slides in this long after pane j - 1 */
const SPLIT_STAGGER = 0.08
/** how much bigger a pane's take is drawn than the frame, so its middle can move to the pane's middle */
export const SPLIT_ZOOM = 1.3
/** a growing grid is laid this many times the frame's size, so the one cell it opens on fills the frame sharp */
export const GROW_RES = 3

/** where each of `n` cells lies on the frame: 2 by 2 up to four, else 3 by 3, row by row; even pixels for the encoder */
export function gridLayout(n: number, W: number, H: number): { x: number; y: number; w: number; h: number }[] {
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3
    const rows = Math.max(1, Math.ceil(n / cols))
    const m = H * GRID_MARGIN
    const g = H * GRID_GAP
    const cw = (W - 2 * m - (cols - 1) * g) / cols
    const ch = (H - 2 * m - (rows - 1) * g) / rows
    return Array.from({ length: n }, (_, i) => {
        const [c, r] = [i % cols, Math.floor(i / cols)]
        const x = even(m + c * (cw + g))
        const y = even(m + r * (ch + g))
        return { x, y, w: even(m + c * (cw + g) + cw) - x, h: even(m + r * (ch + g) + ch) - y }
    })
}

/** a split's pane j of `n`: the frame cut by seams through (W i / n, H / 2), each leaning `angle` degrees from
 *  upright, its top toward the right (two panes at 56: top left and bottom right). Its outline (it may run past the
 *  frame, which clips it), and its middle, where its take centres */
export function splitPane(n: number, j: number, angle: number, W: number, H: number): { points: [number, number][]; cx: number; cy: number } {
    const t = Math.tan((angle * Math.PI) / 180)
    const far = W + H * (1 + t)
    const seam = (i: number, y: number): number => (i <= 0 ? -far : i >= n ? W + far : (W * i) / n + (H / 2 - y) * t)
    const points: [number, number][] = [
        [seam(j, 0), 0],
        [seam(j + 1, 0), 0],
        [seam(j + 1, H), H],
        [seam(j, H), H],
    ]
    // its middle: the mean of a fine grid's points inside it
    let [sx, sy, k] = [0, 0, 0]
    for (let gy = 0.5; gy < 36; gy++)
        for (let gx = 0.5; gx < 64; gx++) {
            const [x, y] = [(gx * W) / 64, (gy * H) / 36]
            if (x >= seam(j, y) && x < seam(j + 1, y)) [sx, sy, k] = [sx + x, sy + y, k + 1]
        }
    return { points, cx: k ? sx / k : W / 2, cy: k ? sy / k : H / 2 }
}

/** the grow's look rectangle at time t, in the big grid's pixels: cell 0, then the 2 by 2 block, then the whole */
function growZoom(cells: { x: number; y: number; w: number; h: number }[], grow: [number, number], W: number, H: number): { z: string; x: string; y: string } {
    const c0 = cells[0]!
    const c4 = cells[4]!
    const pad = cells[1]!.x - (c0.x + c0.w)
    const fit = (x0: number, y0: number, x1: number, y1: number): [number, number, number] => {
        // the frame's aspect round the rectangle, a little margin, centred on it
        const w = Math.max(x1 - x0 + pad, ((y1 - y0 + pad) * W) / H)
        return [(x0 + x1) / 2, (y0 + y1) / 2, w]
    }
    const one = fit(c0.x, c0.y, c0.x + c0.w, c0.y + c0.h)
    const four = fit(c0.x, c0.y, c4.x + c4.w, c4.y + c4.h)
    const all: [number, number, number] = [W / 2, H / 2, W]
    // each move eases in and out over GROW_S, ending on its settle
    const ease = (end: number): string => `(1-cos(PI*clip((it-${n3(end - GROW_S)})/${GROW_S},0,1)))/2`
    const [a, b] = [ease(grow[0]), ease(grow[1])]
    const lerp = (k: 0 | 1 | 2): string => `(${n3(one[k])}+(${n3(four[k] - one[k])})*${a}+(${n3(all[k] - four[k])})*${b})`
    const w = lerp(2)
    return { z: `${W}/${w}`, x: `${lerp(0)}-${w}/2`, y: `${lerp(1)}-${w}*${n3(H / W)}/2` }
}
/** ffmpeg's colour syntax for a hex colour */
const ff = (c: string): string => (c.startsWith('#') ? `0x${c.slice(1)}` : c)

const MAC = process.platform === 'darwin'
const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p']
/** how a piece is encoded: `draft` the Mac's media engine, `final` x264 for a release, `lossless` for parity tests */
export const ENCODERS = {
    draft: MAC ? ['-c:v', 'h264_videotoolbox', '-q:v', '70', '-pix_fmt', 'yuv420p'] : X264,
    final: X264,
    lossless: ['-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv420p'],
} as const
export type Encoder = keyof typeof ENCODERS
/** the footage decoded by the media engine: the same frames, at a third of the CPU */
const DECODE = MAC ? ['-hwaccel', 'videotoolbox'] : []
/** every shot's frames tagged alike: no join converts one shot to match another, and the joined pieces share one header */
const TAGS = 'setparams=range=pc:color_primaries=unknown:color_trc=unknown:colorspace=unknown'
/** a footage's frames made full range BT.601, the matrix of the cards and stills */
const FULL_601 = 'out_range=pc:out_color_matrix=bt601:flags=bicubic+accurate_rnd+full_chroma_int'
/** the width of a shot's frame on the contact strip */
export const THUMB_W = 480

/** how long a cut's start image holds before its first frame: the built mp4 is the cut that much later, its sound too */
export const coverLead = (t: Pick<Trailer, 'thumbnail' | 'fps'>): number => (t.thumbnail ? COVER_FRAMES / t.fps : 0)

/** how long a cut's end image holds after its last frame, silent */
export const coverTail = (t: Pick<Trailer, 'endcard' | 'fps'>): number => (t.endcard?.file ? COVER_FRAMES / t.fps : 0)

/** a cover piece: an image (the start or the end image) fitted into the frame on black, held COVER_FRAMES frames,
 *  encoded and tagged as every piece is, so it joins at the head or the tail of the cut with no encode */
export function coverArgs(picture: string, t: Pick<Trailer, 'size' | 'fps'>, out: string, encoder: Encoder = 'draft'): string[] {
    const [W, H] = t.size
    const fps = t.fps
    return [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-framerate', String(fps), '-i', picture,
        '-filter_complex', `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:${FULL_601},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,loop=loop=${COVER_FRAMES - 1}:size=1:start=0,setpts=N/${fps}/TB,trim=end_frame=${COVER_FRAMES},format=yuv420p,${TAGS}[vout]`,
        '-map', '[vout]', '-r', String(fps),
        ...ENCODERS[encoder],
        out,
    ]
}

/** the frame of each shot the contact strip shows: its middle */
const middles = (t: Pick<Trailer, 'shots' | 'fps'>): number[] => {
    const st = starts(t)
    return t.shots.map((s, i) => frameAt(st[i]! + s.length / 2, t.fps))
}

/** each shake's swing at shot time t: its strength, easing out over its span */
const swing = (s: Shot, H: number): string =>
    s.shakes.map((x) => `${n3((H / 60) * x.strength)}*if(between(t,${n3(x.at)},${n3(x.at + x.for)}),pow(1-(t-${n3(x.at)})/${n3(x.for)},2),0)`).join('+')

/** the shakes: the frame moved by a jitter of two sines a side, the edge it uncovers mirrored from the film's own */
function shakeF(s: Shot, W: number, H: number): string {
    if (s.shakes.length === 0) return ''
    const m = 2 * Math.ceil((Math.max(...s.shakes.map((x) => (H / 60) * x.strength)) + 1) / 2)
    const A = `(${swing(s, H)})`
    const jx = `(sin(t*113)+0.5*sin(t*71+1))/1.5`
    const jy = `(cos(t*97)+0.5*sin(t*53+2))/1.5`
    return `,pad=${W + 2 * m}:${H + 2 * m}:${m}:${m},fillborders=left=${m}:right=${m}:top=${m}:bottom=${m}:mode=mirror,crop=${W}:${H}:x='${m}+${A}*${jx}':y='${m}+${A}*${jy}'`
}

/** the flashes: every pixel eased toward white, full at the flash, gone at its end */
function flashF(s: Shot): string {
    return s.flashes
        .map((x) => {
            const k = `pow(1-(T-${n3(x.at)})/${n3(x.for)},2)`
            const en = `between(t,${n3(x.at)},${n3(x.at + x.for)})`
            return `,geq=lum='lum(X,Y)+(255-lum(X,Y))*${k}':cb='cb(X,Y)+(128-cb(X,Y))*${k}':cr='cr(X,Y)+(128-cr(X,Y))*${k}':enable='${en}'`
        })
        .join('')
}

/** a frame's own pseudo random number, 0 to 1: the same cut draws the same frames */
const rnd = (...xs: number[]): number => {
    const v = Math.sin(xs.reduce((n, x, j) => n + x * [12.9898, 78.233, 37.719, 4.581][j % 4]!, 0)) * 43758.5453
    return v - Math.floor(v)
}

/** the cuts the core draws, frame by frame over the frames both shots hold: `a` the shot leaving, `b` the one coming,
 *  `n` frames, the result labelled `out`. A whip pans both shots past at speed, blurred along the way they fly; a
 *  glitch tears the picture (colours split, bands torn sideways, grain) round a flicker from one shot to the next; a
 *  leak burns two soft lights of the look across a dissolve */
export function drawnCut(kind: CutKind, a: string, b: string, out: string, n: number, i: number, [W, H]: readonly [number, number], fps: number, look: Pick<TrailerLook, 'accent' | 'light'>): string[] {
    const d = n / fps
    if (kind === 'leak') {
        const big = `s=${2 * W}x${H}:r=${fps}:d=${n3(d + 0.2)}:type=radial:speed=0`
        const [y1, y2, r1, r2] = [Math.round(H * 0.4), Math.round(H * 0.85), Math.round(W * 0.45), Math.round(W * 0.3)]
        return [
            `[${a}][${b}]xfade=transition=fade:duration=${n3(d)}:offset=0,format=gbrp[lx${i}]`,
            `gradients=${big}:n=3:c0=0xffdcaa:c1=${ff(look.accent)}:c2=0x000000:x0=${W}:y0=${y1}:x1=${W + r1}:y1=${y1},format=gbrp,crop=w=${W}:h=${H}:x='${W}*(1.1-t/${n3(d)})':y=0[la${i}]`,
            `gradients=${big}:n=2:c0=0xff5a46:c1=0x000000:x0=${W}:y0=${y2}:x1=${W + r2}:y1=${y2},format=gbrp,crop=w=${W}:h=${H}:x='${W}*(0.25+0.6*t/${n3(d)})':y=0[lb${i}]`,
            `[la${i}][lb${i}]blend=all_mode=screen,colorchannelmixer=rr=0.8:gg=0.8:bb=0.8,fade=t=in:st=0:d=${n3(d / 2)},fade=t=out:st=${n3(d / 2)}:d=${n3(d / 2)}[ll${i}]`,
            `[lx${i}][ll${i}]blend=all_mode=screen:shortest=1,format=yuv420p[${out}]`,
        ]
    }
    const ks = Array.from({ length: n }, (_, k) => k)
    const g = [
        `[${a}]split=${n}${ks.map((k) => `[ca${i}_${k}x]`).join('')}`,
        `[${b}]split=${n}${ks.map((k) => `[cb${i}_${k}x]`).join('')}`,
        ...ks.flatMap((k) => [`[ca${i}_${k}x]trim=start_frame=${k}:end_frame=${k + 1},setpts=PTS-STARTPTS[ca${i}_${k}]`, `[cb${i}_${k}x]trim=start_frame=${k}:end_frame=${k + 1},setpts=PTS-STARTPTS[cb${i}_${k}]`]),
    ]
    for (const k of ks) {
        const [fa, fb, fo] = [`ca${i}_${k}`, `cb${i}_${k}`, `co${i}_${k}`]
        const p = (k + 0.5) / n
        if (kind.startsWith('whip-')) {
            // eased in and out: the speed peaks mid way, and the blur with it (a box as wide as a frame's travel)
            const u = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2
            const across = kind === 'whip-left' || kind === 'whip-right'
            const span = across ? W : H
            const sigma = Math.min(600, (12 * Math.min(p, 1 - p) ** 2 * span * 0.35) / n)
            const forward = kind === 'whip-left' || kind === 'whip-up'
            const off = Math.round((forward ? u : 1 - u) * span)
            const pair = forward ? `[${fa}][${fb}]` : `[${fb}][${fa}]`
            g.push(`${pair}${across ? 'hstack' : 'vstack'}=inputs=2,crop=${W}:${H}:${across ? off : 0}:${across ? 0 : off},gblur=sigma=${n3(across ? sigma : 0)}:sigmaV=${n3(across ? 0 : sigma)}[${fo}]`)
            continue
        }
        // glitch: the picture flickers from one shot to the other round the middle, torn hardest there
        const env = Math.sin(Math.PI * p) ** 0.7
        const flick = p > 0.3 && p < 0.7 && rnd(i, k, 9) < 0.45
        const src = (p < 0.5) !== flick ? fa : fb
        g.push(`[${src === fa ? fb : fa}]nullsink`)
        const dx = Math.round(W * 0.016 * env * (0.4 + rnd(i, k, 1)))
        const bands = 1 + Math.floor(rnd(i, k, 2) * 3)
        let cur = `[${src}]format=gbrp,rgbashift=rh=${dx}:bh=${-dx}:gv=${Math.round(dx / 3)}:edge=smear`
        const parts: string[] = []
        for (let j = 0; j < bands; j++) {
            const bh = 2 * Math.round((H * (0.03 + 0.1 * rnd(i, k, j, 3))) / 2)
            const by = Math.round((H - bh) * rnd(i, k, j, 4))
            const shift = Math.round((rnd(i, k, j, 5) - 0.5) * W * 0.16 * env)
            parts.push(`${cur},split[gb${i}_${k}_${j}][gs${i}_${k}_${j}]`, `[gs${i}_${k}_${j}]crop=${W}:${bh}:0:${by}[gt${i}_${k}_${j}]`)
            cur = `[gb${i}_${k}_${j}][gt${i}_${k}_${j}]overlay=x=${shift}:y=${by}`
        }
        g.push(...parts, `${cur},noise=alls=${Math.round(28 * env)}:allf=t+u:all_seed=${i * 977 + k},format=yuv420p[${fo}]`)
    }
    g.push(`${ks.map((k) => `[co${i}_${k}]`).join('')}concat=n=${n}:v=1:a=0,settb=1/${fps},setpts=N,format=yuv420p[${out}]`)
    return g
}

/** each title's span on the cut, shot by shot: its first and last frame (inclusive) and its seconds, a knock's flight
 *  in them. A progress step ends the frame before the next one starts: two steps never stand on one frame */
export function titleSpans(t: Pick<Trailer, 'shots' | 'fps'> & Parameters<typeof starts>[0]): { ta: number; te: number; seconds: number }[][] {
    const st = starts(t)
    return t.shots.map((s, i) =>
        s.titles.map((ti) => {
            const at = st[i]! + ti.at
            const seconds = Math.min(ti.for ?? s.length - ti.at, ti.knock === undefined ? Infinity : ti.knock - ti.at + KNOCK_S)
            const handOff = ti.style === 'progress' && ti.step !== undefined && ti.step.i < ti.step.n ? 1 : 0
            return { ta: frameAt(at, t.fps), te: Math.floor((at + seconds) * t.fps + 1e-6) - handOff, seconds }
        }),
    )
}

/** each title's entrance and exit in frames (motion.ts), shot by shot: what the build draws and the stitch lays */
export function titleMotions(t: Pick<Trailer, 'shots' | 'fps'> & Parameters<typeof starts>[0]): TitleMotion[][] {
    const spans = titleSpans(t)
    return t.shots.map((s, i) =>
        s.titles.map((ti, j) => {
            const sp = spans[i]![j]!
            return titleMotion({
                style: ti.style,
                text: ti.text,
                ...(ti.in ? { in: ti.in } : {}),
                ...(ti.out ? { out: ti.out } : {}),
                ...(ti.knock !== undefined ? { knock: ti.knock - ti.at } : {}),
                ...(ti.step ? { step: ti.step } : {}),
                seconds: sp.seconds,
                frames: Math.max(0, sp.te - sp.ta + 1),
                fps: t.fps,
                cover: ti.style === 'short' && sp.ta === 0,
            })
        }),
    )
}

/** the ffmpeg arguments that render a piece's frames, no sound, and the row of its shots' middle frames for the
 *  contact strip (`thumbs`, when a middle falls in it) */
export function pieceArgs(a: Pick<StitchInput, 't' | 'sources' | 'titles' | 'look' | 'band' | 'watermark'>, p: Piece, out: string, encoder: Encoder = 'draft', thumbs?: string): string[] {
    const { t } = a
    const [W, H] = t.size
    const fps = t.fps
    const T = total(t)
    const spans = frameSpans(t)
    // the graph starts at the piece's first frame: the shot before a section draws only what its cut overlaps
    const base = p.from
    const inputs: string[] = []
    const graph: string[] = []
    let n = 0
    const input = (...args: string[]): number => {
        inputs.push(...args)
        return n++
    }
    // a grid's or a split's cell, `seconds` of it: its take from its own `from`, or its still image looped
    const cellInput = (c: GridCell, seconds: number): number =>
        c.still ? input('-loop', '1', '-framerate', String(fps), '-t', n3(seconds + 0.1), '-i', c.footage) : input(...DECODE, '-ss', n3(c.from), '-t', n3(seconds + 0.1), '-i', c.footage)

    // the shots, each exactly its frames in the piece, on a time base of one frame. A shot's own clock (its push, its
    // shakes, its flashes) runs from its own first frame, whatever the piece leaves out of it
    const count: number[] = []
    for (let i = p.chain; i < p.end; i++) {
        const s = t.shots[i]!
        const src = a.sources[i]
        if (!src) throw new Error(`shot ${s.name}: the piece ${p.name} draws it, and its stitch read no source for it`)
        const len = s.length
        const skip = Math.max(0, base - spans[i]!.a)
        const frames = Math.min(spans[i]!.b, p.to) - spans[i]!.a - skip
        count[i] = frames
        const push = s.push && s.push > 1 ? s.push : null
        const pushF = push ? pushFilter(push, Math.round(len * fps), skip, [W, H]) : ''
        const [ax, ay] = s.frameAt ?? [0.5, 0.5]
        const cropF = s.frame && s.frame > 1 ? `crop=w='2*trunc(iw/${n3(s.frame)}/2)':h='2*trunc(ih/${n3(s.frame)}/2)':x='min(max(iw*${n3(ax)}-ow/2,0),iw-ow)':y='min(max(ih*${n3(ay)}-oh/2,0),ih-oh)'` : null
        const frameF = cropF ? `,${cropF},scale=${W}:${H}` : ''
        const tail = `,trim=end_frame=${frames},settb=1/${fps},setpts=N+${skip}${shakeF(s, W, H)},setsar=1,format=yuv420p${s.lift ? `,eq=gamma=${n3(s.lift)}` : ''}${flashF(s)},${TAGS},setpts=N[s${i}]`
        if ('grid' in src) {
            // the cells, each its take from its own `from`, cropped to fill its place and held on its last frame, laid on
            // the slots' ground under the grid's frame; cell j pops in at j times `pop`, its take starting then. Then the
            // shot's own frame, push and shakes as any footage
            const G = src.grow ? GROW_RES : 1
            const cells = gridLayout(src.grid.length, W * G, H * G)
            const ground = input('-f', 'lavfi', '-i', `color=c=${ff(a.look.edge)}:s=${W * G}x${H * G}:r=${fps}:d=${n3(len + 0.1)}`)
            graph.push(`[${ground}:v]format=yuv420p[g${i}_0]`)
            src.grid.forEach((c, j) => {
                const at = cells[j]!
                const T0 = Math.min(len, j * src.pop)
                const run = len - T0
                const avail = c.still ? run : Math.max(0, c.seconds - c.from)
                const k = cellInput(c, Math.min(avail, run))
                const crop = !c.frame || c.frame <= 1 ? '' : c.at
                    ? `crop=w='2*trunc(iw/${n3(c.frame)}/2)':h='2*trunc(ih/${n3(c.frame)}/2)':x='min(max(iw*${n3(c.at[0])}-ow/2,0),iw-ow)':y='min(max(ih*${n3(c.at[1])}-oh/2,0),ih-oh)',`
                    : `crop=iw/${n3(c.frame)}:ih/${n3(c.frame)},`
                const fit = `${crop}scale=${at.w}:${at.h}:force_original_aspect_ratio=increase:${FULL_601},crop=${at.w}:${at.h},setsar=1`
                if (src.pop <= 0) {
                    graph.push(`[${k}:v]trim=duration=${n3(Math.min(avail, run))},setpts=PTS-STARTPTS,fps=${fps},${fit},format=yuv420p,tpad=stop_mode=clone:stop_duration=${n3(len)}[c${i}_${j}]`)
                    graph.push(`[g${i}_${j}][c${i}_${j}]overlay=x=${at.x}:y=${at.y}:eof_action=repeat[g${i}_${j + 1}]`)
                    return
                }
                // the pop: grown from 55 % to a hair past whole and back (an ease out with overshoot), faded in
                const x = `clip((t-${n3(T0)})/${POP_S},0,1)`
                const K = `(0.55+0.45*(1+${n3(POP_BACK + 1)}*pow(${x}-1,3)+${POP_BACK}*pow(${x}-1,2)))`
                graph.push(
                    `[${k}:v]trim=duration=${n3(Math.min(avail, run))},setpts=PTS-STARTPTS,fps=${fps},${fit},format=yuva420p,tpad=stop_mode=clone:stop_duration=${n3(run)},setpts=PTS+${n3(T0)}/TB,` +
                        `fade=t=in:st=${n3(T0)}:d=0.08:alpha=1,scale=w='trunc(${at.w}*${K}/2)*2':h='trunc(${at.h}*${K}/2)*2':eval=frame[c${i}_${j}]`,
                )
                graph.push(`[g${i}_${j}][c${i}_${j}]overlay=x='${at.x}+(${at.w}-w)/2':y='${at.y}+(${at.h}-h)/2':eval=frame:format=auto:eof_action=repeat[g${i}_${j + 1}]`)
            })
            const m = input('-loop', '1', '-framerate', String(fps), '-t', n3(len + 0.1), '-i', src.mask)
            // a growing grid: the frame looks at cell 0, eases out to the 2 by 2 block, then to the whole, scaled to the frame
            const zoom = src.grow ? growZoom(cells, src.grow, W * G, H * G) : null
            const grow = zoom ? `,zoompan=z='${zoom.z}':x='${zoom.x}':y='${zoom.y}':d=1:s=${W}x${H}:fps=${fps}` : ''
            graph.push(`[g${i}_${src.grid.length}][${m}:v]overlay=x=0:y=0:format=auto,trim=duration=${n3(len)},setpts=PTS-STARTPTS,fps=${fps}${grow}${skip > 0 ? `,trim=start_frame=${skip}` : ''},setsar=1,format=yuv420p${frameF}${pushF}${tail}`)
        } else if ('split' in src) {
            // each pane its take drawn a little bigger and centred on the pane's middle, cut to its shape, sliding in from
            // its side with pane j a beat after pane j - 1; the seams laid over all; the ground where no pane shows yet
            const ground = input('-f', 'lavfi', '-i', `color=c=${ff(a.look.edge)}:s=${W}x${H}:r=${fps}:d=${n3(len + 0.1)}`)
            graph.push(`[${ground}:v]format=yuv420p[p${i}_0]`)
            const [BW, BH] = [even(W * SPLIT_ZOOM), even(H * SPLIT_ZOOM)]
            src.split.forEach((c, j) => {
                const pane = splitPane(src.split.length, j, src.angle, W, H)
                const ox = Math.round(Math.min(BW - W, Math.max(0, BW / 2 - pane.cx)))
                const oy = Math.round(Math.min(BH - H, Math.max(0, BH / 2 - pane.cy)))
                const avail = c.still ? len : Math.max(0, c.seconds - c.from)
                const k = cellInput(c, Math.min(avail, len))
                const m = input('-loop', '1', '-framerate', String(fps), '-t', n3(len + 0.1), '-i', src.masks.panes[j]!)
                const crop = c.frame && c.frame > 1 ? `crop=iw/${n3(c.frame)}:ih/${n3(c.frame)},` : ''
                graph.push(
                    `[${k}:v]trim=duration=${n3(Math.min(avail, len))},setpts=PTS-STARTPTS,fps=${fps},${crop}scale=${BW}:${BH}:force_original_aspect_ratio=increase:${FULL_601},crop=${BW}:${BH},crop=${W}:${H}:${ox}:${oy},setsar=1,format=yuva420p,tpad=stop_mode=clone:stop_duration=${n3(len)}[pf${i}_${j}]`,
                    `[${m}:v]format=gray,scale=${W}:${H}[pm${i}_${j}]`,
                    `[pf${i}_${j}][pm${i}_${j}]alphamerge[pa${i}_${j}]`,
                )
                // it slides in from the side its middle is on, eased out, from a pane's width away
                const T0 = j * SPLIT_STAGGER
                const side = pane.cx < W / 2 - 1 ? -1 : pane.cx > W / 2 + 1 ? 1 : 0
                const x = src.slide > 0 ? `clip((t-${n3(T0)})/${n3(src.slide)},0,1)` : '1'
                const ease = `(1-pow(1-${x},3))`
                const dx = side !== 0 ? `${n3(side * W * 0.7)}*(1-${ease})` : '0'
                const dy = side === 0 ? `${n3(H * 0.8)}*(1-${ease})` : '0'
                graph.push(`[p${i}_${j}][pa${i}_${j}]overlay=x='${dx}':y='${dy}':eval=frame:format=auto:eof_action=repeat[p${i}_${j + 1}]`)
            })
            const sm = input('-loop', '1', '-framerate', String(fps), '-t', n3(len + 0.1), '-i', src.masks.seams)
            graph.push(`[p${i}_${src.split.length}][${sm}:v]overlay=x=0:y=0:format=auto,trim=duration=${n3(len)},setpts=PTS-STARTPTS,fps=${fps}${skip > 0 ? `,trim=start_frame=${skip}` : ''},setsar=1,format=yuv420p${frameF}${pushF}${tail}`)
        } else {
            // a wrapped take fills its envelope's box, padded to the frame, the envelope laid over it; its push and
            // shakes move the whole picture
            const [bw, bh] = src.wrap ? [src.wrap.box.w, src.wrap.box.h] : [W, H]
            const pad = src.wrap ? `,pad=${W}:${H}:${src.wrap.box.x}:${src.wrap.box.y}:black` : ''
            const over = src.wrap ? `[w${i}];[w${i}][${input('-loop', '1', '-framerate', String(fps), '-t', n3(len + 0.1), '-i', src.wrap.file)}:v]overlay=x=0:y=0:format=auto` : ''
            if ('image' in src) {
                // read at the cut's rate: a still read at the demuxer's 25 fps breaks the xfade of a cut into it
                const k = input('-framerate', String(fps), '-i', src.image)
                const frameB = cropF ? `,${cropF},scale=${bw}:${bh}` : ''
                graph.push(`[${k}:v]scale=${bw}:${bh}:force_original_aspect_ratio=increase:out_range=pc,crop=${bw}:${bh},setsar=1${frameB}${pad},loop=loop=${frames - 1}:size=1:start=0,setpts=N/${fps}/TB${over}${pushF}${tail}`)
            } else {
                const avail = Math.max(0, src.seconds - s.from)
                // seeking at the input decodes only what the shot shows of a long footage
                const k = input(...DECODE, '-ss', n3(s.from), '-t', n3(Math.min(avail, len) + 0.1), '-i', src.footage)
                graph.push(
                    `[${k}:v]trim=duration=${n3(Math.min(avail, len))},setpts=PTS-STARTPTS,fps=${fps}${skip > 0 ? `,trim=start_frame=${skip}` : ''},` +
                        `${cropF ? `${cropF},` : ''}scale=${bw}:${bh}:force_original_aspect_ratio=increase:${FULL_601},crop=${bw}:${bh},setsar=1${pad},` +
                        `tpad=stop_mode=clone:stop_duration=${n3(len)}${over}${pushF}${tail}`,
                )
            }
        }
    }

    // the cuts: only the frames both shots hold go through xfade, then every part joins in one concat, so a piece draws
    // its frames as the whole cut would
    const both = (i: number): number => (i > p.chain && t.shots[i - 1]!.cut.kind !== 'hard' ? Math.max(0, spans[i - 1]!.b - spans[i]!.a) : 0)
    const parts: string[] = []
    for (let i = p.chain; i < p.end; i++) {
        const [head, tail] = [both(i), i + 1 < p.end ? both(i + 1) : 0]
        const cuts = (
            [
                ['h', 0, head],
                ['b', head, count[i]! - tail],
                ['e', count[i]! - tail, count[i]!],
            ] as const
        ).filter(([, from, to]) => to > from)
        graph.push(`[s${i}]split=${cuts.length}${cuts.map(([k]) => `[${k}${i}x]`).join('')};${cuts.map(([k, from, to]) => `[${k}${i}x]trim=start_frame=${from}:end_frame=${to},setpts=N[${k}${i}]`).join(';')}`)
        if (head > 0) {
            const kind = t.shots[i - 1]!.cut.kind as Exclude<CutKind, 'hard'>
            const d = head / fps
            const edge = SEAM_EDGE[kind]
            const how = CUTS[kind] as string
            if (how === 'drawn') graph.push(...drawnCut(kind, `e${i - 1}`, `h${i}`, `j${i}`, head, i, [W, H], fps, a.look))
            else if (edge === undefined) graph.push(`[e${i - 1}][h${i}]xfade=transition=${how}:duration=${n3(d)}:offset=0,format=yuv420p[j${i}]`)
            else {
                // a wipe's seam rides its edge: a soft shadow of the look's edge, then a line of its light
                const across = edge.axis === 'x'
                const pos = `${across ? W : H}*${edge.from ? `(1-t/${n3(d)})` : `t/${n3(d)}`}`
                const bar = (c: string, w: number, k: string): string => `color=c=${c}:s=${across ? `${w}x${H}` : `${W}x${w}`}:r=${fps}:d=${n3(d + 1 / fps)},format=rgba[${k}${i}]`
                const at = (w: number): string => (across ? `x='${pos}-${w / 2}':y=0` : `x=0:y='${pos}-${w / 2}'`)
                const [sw, lw] = [Math.round(H / 64), Math.max(4, Math.round(H / 300))]
                graph.push(
                    `[e${i - 1}][h${i}]xfade=transition=${how}:duration=${n3(d)}:offset=0[jw${i}]`,
                    bar(`${ff(a.look.edge)}@0.35`, sw, 'ws'),
                    bar(ff(a.look.light), lw, 'wl'),
                    `[jw${i}][ws${i}]overlay=${at(sw)}:eval=frame:shortest=1[jv${i}]`,
                    `[jv${i}][wl${i}]overlay=${at(lw)}:eval=frame:shortest=1,format=yuv420p[j${i}]`,
                )
            }
            parts.push(`[j${i}]`)
        }
        if (cuts.some(([k]) => k === 'b')) parts.push(`[b${i}]`)
    }
    let cur = 'chain'
    graph.push(`${parts.join('')}concat=n=${parts.length}:v=1:a=0,settb=1/${fps},setpts=N[chain]`)

    // the opening and the ending
    const last = t.shots.at(-1)!.cut
    const ends: string[] = []
    if (p.chain === 0 && t.fadeIn > 0) ends.push(`fade=t=in:st=0:d=${n3(t.fadeIn)}`)
    if (p.end === t.shots.length && last.seconds > 0) ends.push(`fade=t=out:st=${n3(T - last.seconds - base / fps)}:d=${n3(last.seconds)}${last.kind === 'dip-white' ? ':color=white' : ''}`)
    if (ends.length > 0) {
        graph.push(`[${cur}]${ends.join(',')}[ends]`)
        cur = 'ends'
    }

    // the titles that show in the piece, wherever their shot is: each its entrance's frames, its still held, its exit's
    // frames (titles.ts drew them all in one box), laid at that box
    const tspans = titleSpans(t)
    t.shots.forEach((s, i) => {
        s.titles.forEach((_, j) => {
            const { ta, te } = tspans[i]![j]!
            if (te < p.from || ta >= p.to || te < ta) return
            const img = a.titles[i]![j]!
            const [nIn, nOut] = [img.in ?? 0, img.out ?? 0]
            const hold = te - ta + 1 - nIn - nOut
            const [from, to] = [Math.max(ta, base), Math.min(te, p.to - 1)]
            const segs: string[] = []
            const seq = (pattern: string, n: number, tag: string): void => {
                const k = input('-framerate', String(fps), '-start_number', '0', '-i', pattern)
                graph.push(`[${k}:v]format=rgba,trim=end_frame=${n},settb=1/${fps},setpts=N[t${i}_${j}${tag}]`)
                segs.push(`[t${i}_${j}${tag}]`)
            }
            if (nIn > 0) seq(inFrames(img.file), nIn, 'i')
            if (hold > 0) {
                const k = input('-i', img.file)
                graph.push(`[${k}:v]format=rgba,loop=loop=${hold - 1}:size=1:start=0,settb=1/${fps},setpts=N[t${i}_${j}h]`)
                segs.push(`[t${i}_${j}h]`)
            }
            if (nOut > 0) seq(outFrames(img.file), nOut, 'o')
            const join = segs.length > 1 ? `${segs.join('')}concat=n=${segs.length}:v=1:a=0,` : `${segs[0]}`
            graph.push(`${join}${segs.length > 1 ? '' : 'null,'}trim=start_frame=${from - ta}:end_frame=${to - ta + 1},settb=1/${fps},setpts=N+${from - base}[t${i}_${j}]`)
            const on = `between(t,${n3((ta - base - 0.5) / fps)},${n3((te - base + 0.5) / fps)})`
            graph.push(`[${cur}][t${i}_${j}]overlay=x=${img.x}:y=${img.y}:eof_action=pass:enable='${on}'[v${i}_${j}]`)
            cur = `v${i}_${j}`
        })
    })
    // the band over every frame, titles and the ending included; in its own strip the picture is scaled under it,
    // centred, so the band covers no face and no row of a page
    if (a.band) {
        const k = input('-i', a.band.file)
        const under = a.band.over ? '' : `scale=${even((W * (H - a.band.h)) / H)}:${H - a.band.h},pad=${W}:${H}:(ow-iw)/2:${a.band.h}:color=${ff(a.look.edge)},setsar=1,`
        graph.push(`[${cur}]${under}format=yuv420p[under]`, `[under][${k}:v]overlay=x=0:y=0:eof_action=repeat[band]`)
        cur = 'band'
    }
    // the watermark over its shots' frames, on top of everything; under a band of its own strip it sits below it
    const badge = a.watermark
    if (badge && badge.a < p.to && badge.b > p.from) {
        const k = input('-i', badge.file)
        const top = badge.pad + (a.band && !a.band.over ? a.band.h : 0)
        const x = badge.corner.endsWith('left') ? badge.pad : W - badge.w - badge.pad
        const y = badge.corner.startsWith('top') ? top : H - badge.h - badge.pad
        graph.push(`[${cur}][${k}:v]overlay=x=${x}:y=${y}:eof_action=repeat:enable='between(n,${Math.max(0, badge.a - base)},${badge.b - base - 1})'[badge]`)
        cur = 'badge'
    }
    graph.push(`[${cur}]trim=end_frame=${p.to - base},format=yuv420p,${TAGS}[vout]`)

    // the contact strip's row: the middle frame of each shot whose middle is in the piece, side by side
    const mids = middles(t).filter((m) => m >= p.from && m < p.to)
    const row = thumbs !== undefined && mids.length > 0
    if (row) {
        graph[graph.length - 1] = graph.at(-1)!.replace('[vout]', ',split[vout][all]')
        graph.push(`[all]select='${mids.map((m) => `eq(n,${m - base})`).join('+')}',scale=${THUMB_W}:-2,tile=${mids.length}x1[row]`)
    }
    return [
        '-hide_banner', '-loglevel', 'error', '-y',
        ...inputs,
        '-filter_complex', graph.join(';\n'),
        '-map', '[vout]', '-r', String(fps),
        ...ENCODERS[encoder],
        out,
        ...(row ? ['-map', '[row]', '-frames:v', '1', '-update', '1', thumbs] : []),
    ]
}

/** the true peak the mix is held under, dBTP */
export const MIX_TRUE_PEAK = -1
/** what the limiter aims at below MIX_TRUE_PEAK: the aac encode after it overshoots by a few tenths */
const LIMIT_MARGIN_DB = 0.5
/** the limiter runs 4 times oversampled, so it sees the peaks between samples a player's converter makes */
const OVERSAMPLE = 4

/** a mix's two gains, dB: `gain` on the sum before the limiter (toward the cut's `master`), `trim` after it, never
 *  above 0 (for an aac encode that still overshoots) */
export interface MixLevel {
    gain: number
    trim: number
}

/** how close a mix lands to its `master`, LU */
export const MASTER_TOLERANCE = 0.3

/** one pass of the mix: its level and what ebur128 measured of it */
export interface MixPass {
    level: MixLevel
    m: { lufs: number; truePeak: number }
}

/** a dB of gain moves the loudness by less once the limiter takes the peaks it raises: this much at least */
const MIN_SLOPE = 0.25

/** the level of the mix's next pass, from the passes so far (the last one last); null: it holds. Over the ceiling, the
 *  trim drops by the overshoot. Off its master, the gain moves by the gap that trim leaves (it lowers the loudness dB
 *  for dB), over how much a dB of gain moved the loudness between the last two gains (1 before a second gain). The
 *  gaps are rounded to ebur128's tenth, so a mix measured on the tolerance holds */
export function nextMixLevel(master: number | null, passes: readonly MixPass[]): MixLevel | null {
    const { level, m } = passes.at(-1)!
    const over = +(m.truePeak - MIX_TRUE_PEAK).toFixed(2)
    const gap = master === null ? 0 : +(master - m.lufs).toFixed(2)
    if (over <= 0 && Math.abs(gap) <= MASTER_TOLERANCE) return null
    const trim = over > 0 ? +(level.trim - over - 0.1).toFixed(2) : level.trim
    const left = +(gap - (trim - level.trim)).toFixed(2)
    if (master === null || Math.abs(left) <= MASTER_TOLERANCE) return { gain: level.gain, trim }
    // no findLast: a consumer's own typecheck reads this source, under whatever lib its tsconfig names
    const before = [...passes].reverse().find((p) => p.level.gain !== level.gain)
    const moved = before ? (m.lufs - level.trim - (before.m.lufs - before.level.trim)) / (level.gain - before.level.gain) : 1
    const slope = Math.min(1, Math.max(MIN_SLOPE, moved))
    return { gain: +(level.gain + left / slope).toFixed(2), trim }
}

/** the pass a mix that never held keeps: under the ceiling and nearest its master, else the lowest peak */
export function bestMixPass<P extends MixPass>(master: number | null, passes: readonly P[]): P {
    const under = passes.filter((p) => +(p.m.truePeak - MIX_TRUE_PEAK).toFixed(2) <= 0)
    const off = (p: MixPass): number => (master === null ? 0 : Math.abs(master - p.m.lufs))
    if (under.length > 0) return under.reduce((a, b) => (off(b) < off(a) ? b : a))
    return passes.reduce((a, b) => (b.m.truePeak < a.m.truePeak ? b : a))
}

/** the ffmpeg arguments that mix the cut's sound: the music trimmed, faded and ducked under each voice line, the sfx
 *  and the voices on their times, the sum raised or lowered by `level.gain`, then through a true peak limiter held
 *  under MIX_TRUE_PEAK, then lowered by `level.trim` before the encode (stitch.ts renderMix finds both) */
export function mixArgs(a: Pick<StitchInput, 't' | 'music' | 'sfx' | 'voices'>, out: string, level: MixLevel = { gain: 0, trim: 0 }): string[] {
    const { t } = a
    const T = total(t)
    const st = starts(t)
    const inputs: string[] = []
    const graph: string[] = []
    let n = 0
    const input = (...args: string[]): number => {
        inputs.push(...args)
        return n++
    }
    const mix: string[] = []
    const windows: [number, number][] = []
    const hits: [number, number][] = []
    const voiceLabels: string[] = []
    t.shots.forEach((s, i) => {
        s.sfx.forEach((x, j) => {
            const src = a.sfx[i]![j]!
            const k = input('-i', src.file)
            const ms = Math.round((st[i]! + x.at) * 1000)
            if (t.duckSfx !== null) hits.push([st[i]! + x.at, st[i]! + x.at + src.seconds])
            graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}:all=1,volume=${n3(x.volume)}[x${i}_${j}]`)
            mix.push(`[x${i}_${j}]`)
        })
        s.voices.forEach((v, j) => {
            const src = a.voices[i]![j]!
            const k = input('-i', src.file)
            const at = st[i]! + v.at
            windows.push([at, at + src.seconds])
            graph.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}:all=1,volume=${n3(v.volume)}[o${i}_${j}]`)
            voiceLabels.push(`[o${i}_${j}]`)
        })
    })
    mix.push(...voiceLabels)
    // the duck: the gain eases to `duck` dB 0.15 s before each voice line and back 0.15 s after it
    const r = 0.15
    const g = 10 ** (t.duck / 20)
    const env = windows.map(([s, e]) => `clip((t-${n3(s - r)})/${r},0,1)*clip((${n3(e + r)}-t)/${r},0,1)`)
    // and, with `duck … sfx`, to that drop under each sfx, eased in and out over 0.06 s
    const rs = 0.06
    const envS = hits.map(([s, e]) => `clip((t-${n3(s - rs)})/${rs},0,1)*clip((${n3(e + rs)}-t)/${rs},0,1)`)
    const gains = [
        ...(env.length > 0 ? [`(1-${n3(1 - g)}*min(1,${env.join('+')}))`] : []),
        ...(envS.length > 0 ? [`(1-${n3(1 - 10 ** ((t.duckSfx ?? 0) / 20))}*min(1,${envS.join('+')}))`] : []),
    ]
    const duck = gains.length > 0 ? `,volume='${gains.join('*')}':eval=frame` : ''
    musicCues(t).forEach(({ cue: m, at, end }, i, cues) => {
        const dur = end - at
        const k = input('-ss', n3(m.from), '-t', n3(dur), '-i', a.music[i]!)
        const last = i === cues.length - 1
        const fadeOut = last ? m.fadeOut : (cues[i + 1]?.cue.fadeIn ?? 0) || 0.05
        const fades = [m.fadeIn > 0 ? `afade=t=in:st=0:d=${n3(m.fadeIn)}` : '', fadeOut > 0 ? `afade=t=out:st=${n3(Math.max(0, dur - fadeOut))}:d=${n3(Math.min(fadeOut, dur))}` : ''].filter(Boolean)
        graph.push(`[${k}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo${fades.length ? `,${fades.join(',')}` : ''},volume=${n3(m.volume)},adelay=${Math.round(at * 1000)}:all=1${duck}[mus${i}]`)
        mix.unshift(`[mus${i}]`)
    })
    const silence = input('-f', 'lavfi', '-t', n3(T), '-i', 'anullsrc=r=48000:cl=stereo')
    mix.push(`[${silence}:a]`)
    // level=disabled: alimiter's default auto level lifts the output back to 0 dBFS, past the limit
    const limit = n3(10 ** ((MIX_TRUE_PEAK - LIMIT_MARGIN_DB) / 20))
    const gain = level.gain !== 0 ? `volume=${n3(level.gain)}dB,` : ''
    const limiter = `aresample=${48000 * OVERSAMPLE},alimiter=limit=${limit}:attack=1:release=60:level=disabled,aresample=48000${level.trim < 0 ? `,volume=${n3(level.trim)}dB` : ''}`
    // the start image's frames open the video: the whole sound starts as much later; the end image's close it silent
    const [lead, tail] = [coverLead(t), coverTail(t)]
    const delay = lead > 0 ? `,adelay=${Math.round(lead * 48000)}S:all=1` : ''
    const pad = tail > 0 ? `,apad=pad_len=${Math.round(tail * 48000)}` : ''
    graph.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=longest,atrim=duration=${n3(T)},${gain}${limiter}${delay}${pad}[aout]`)
    return ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph.join(';\n'), '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-t', n3(T + lead + tail), out]
}
