// the vertical short: the stitched cut finished with what the brand's `trailer.vertical` data draws (a lockup popping
// in over every frame, a watermark in a bottom corner), then an outro clip and the end card its image hops onto. The
// look resolved from that data and the ffmpeg arguments of the finish, as data. Pure: vertical-draw.ts draws the
// frames, build.ts runs the arguments
import type { Vertical } from './grammar.ts'
import { ENCODERS, type Encoder } from './graph.ts'
import type { BrandLike, TrailerLook } from './look.ts'

/** the platforms' own overlays: their tabs over the top tenth, the caption and the buttons over the bottom quarter */
export const SAFE_TOP = 0.1
export const SAFE_BOTTOM = 0.25

/** the lockup's elastic pop as the short opens: from 0.8 through about 1.06 at 0.12 s, settled to 1 by POP_S */
export const POP_S = 0.42
export const popScale = (t: number): number => (t >= POP_S ? 1 : 1 - 0.2 * Math.exp(-t / 0.1) * Math.cos((2 * Math.PI * t) / 0.24))

/** the cross fade into the end card, and the card's length with it: a 1.2 s hold */
export const END_FADE = 0.5
export const END_S = END_FADE + 1.2

export interface VerticalLook {
    lockup: { image: string | null; logo: string | null; name: string; tag: string | null } | null
    watermark: { image: string | null; text: string | null; corner: 'left' | 'right' } | null
    end: { image: string | null; name: string; lines: string[]; seconds: number } | null
}

/** the brand's vertical data with every value it leaves out filled: the logo, the brand's name (`name` for a repo
 *  with no brand), its tagline; `mark` the cut's own corner for the watermark */
export function verticalOf(brand: BrandLike | null, look: TrailerLook, name: string, mark?: Vertical['mark']): VerticalLook {
    const v = brand?.trailer?.vertical ?? {}
    const named = brand?.name ?? name
    const lk = v.lockup === false ? null : (v.lockup ?? {})
    const badge = v.watermark === false ? null : (v.watermark ?? {})
    const end = v.end === false ? null : (v.end ?? {})
    const markImage = badge && ('image' in badge ? (badge.image ?? null) : look.logo)
    return {
        lockup: lk && { image: lk.image ?? null, logo: look.logo, name: lk.name ?? named, tag: lk.tag ?? null },
        watermark: badge && { image: markImage, text: 'text' in badge ? (badge.text ?? null) : markImage ? null : named, corner: mark ?? badge.corner ?? 'left' },
        end: end && { image: end.image ?? look.logo, name: end.name ?? named, lines: end.lines ?? (brand?.tagline ? [brand.tagline] : []), seconds: end.seconds ?? END_S },
    }
}

/** what the finish reads: the cut, the frames drawn over it, the outro clip, the end card */
export interface FinishInput {
    cut: string
    /** the cut's length, seconds */
    seconds: number
    size: readonly [number, number]
    fps: number
    /** the lockup's pop, frame by frame, the watermark drawn in (`%02d`), its last frame held; null: nothing over the cut */
    wear: { pattern: string; frames: number } | null
    /** the watermark alone, a full frame png laid over the outro */
    mark: string | null
    outro: { clip: string; seconds: number; audio: boolean } | null
    end: { card: string; seconds: number; hero: { file: string; x: number; y: number } | null } | null
    encoder: Encoder
    /** the thumbnail's frames at the head of the cut, seconds: what it wears pops in after them */
    lead?: number
}

const n3 = (x: number): string => (+x.toFixed(4)).toString()

/** the image of the end card hops in once its fade is under way: up from below, eased, then two small bounces settling */
export function hopY(y: number, k: number): string {
    const p0 = END_FADE * 0.6
    const land = p0 + 0.45
    return `${y}+${n3(90 * k)}*pow(1-min(max(t-${n3(p0)},0)/0.45,1),3)-${n3(26 * k)}*abs(sin(PI*max(t-${n3(land)},0)/0.42))*exp(-2.2*max(t-${n3(land)},0))*gte(t,${n3(land)})`
}

/** the ffmpeg arguments of the finish: the cut under what it wears, a hard cut into the outro, a cross fade into the
 *  end card, the sound carried under each and faded out with the card */
export function finishArgs(a: FinishInput, out: string): string[] {
    const [W, H] = a.size
    const fps = a.fps
    const inputs: string[] = []
    const graph: string[] = []
    let n = 0
    const input = (...args: string[]): number => {
        inputs.push(...args)
        return n++
    }
    const held = (seconds: number, file: string): number => input('-loop', '1', '-framerate', String(fps), '-t', n3(seconds), '-i', file)
    const even = `setsar=1,format=yuv420p,settb=AVTB,fps=${fps}`

    const c = input('-i', a.cut)
    if (a.wear) {
        // a still overlay is one frame held (eof_action repeat), never a looped stream: no frames queue in the graph
        const w = input(...(a.lead ? ['-itsoffset', n3(a.lead)] : []), '-framerate', String(fps), '-i', a.wear.pattern)
        graph.push(`[${c}:v][${w}:v]overlay=0:0:eof_action=repeat,${even}[v0]`)
    } else graph.push(`[${c}:v]${even}[v0]`)
    graph.push(`[${c}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${n3(a.seconds)}[a0]`)
    const lengths = [a.seconds]
    const fades = [0]

    if (a.outro) {
        const i = lengths.length
        const o = input('-i', a.outro.clip)
        const fit = `[${o}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${fps},trim=duration=${n3(a.outro.seconds)},setpts=PTS-STARTPTS`
        if (a.mark) {
            const m = input('-i', a.mark)
            graph.push(`${fit}[ov${i}]`, `[ov${i}][${m}:v]overlay=0:0:eof_action=repeat,${even}[v${i}]`)
        } else graph.push(`${fit},${even}[v${i}]`)
        graph.push(
            a.outro.audio
                ? `[${o}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${n3(a.outro.seconds)}[a${i}]`
                : `anullsrc=r=48000:cl=stereo,atrim=duration=${n3(a.outro.seconds)}[a${i}]`,
        )
        lengths.push(a.outro.seconds)
        fades.push(0)
    }

    if (a.end) {
        const i = lengths.length
        const s = a.end.seconds
        const card = held(s, a.end.card)
        if (a.end.hero) {
            const h = held(s, a.end.hero.file)
            graph.push(`[${h}:v]format=rgba,fade=in:st=${n3(END_FADE * 0.6)}:d=0.3:alpha=1[hero]`)
            graph.push(`[${card}:v][hero]overlay=x=${a.end.hero.x}:y='${hopY(a.end.hero.y, W / 1080)}':eval=frame:shortest=1,${even}[v${i}]`)
        } else graph.push(`[${card}:v]${even}[v${i}]`)
        graph.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${n3(s)}[a${i}]`)
        lengths.push(s)
        fades.push(Math.min(END_FADE, s / 2))
    }

    let v = 'v0'
    let au = 'a0'
    let offset = 0
    for (let i = 1; i < lengths.length; i++) {
        const fade = fades[i]!
        offset += lengths[i - 1]! - fade
        if (fade === 0) graph.push(`[${v}][v${i}]concat=n=2:v=1:a=0,settb=AVTB,fps=${fps}[xv${i}]`, `[${au}][a${i}]concat=n=2:v=0:a=1[xa${i}]`)
        else graph.push(`[${v}][v${i}]xfade=transition=fade:duration=${n3(fade)}:offset=${n3(offset)}[xv${i}]`, `[${au}][a${i}]acrossfade=d=${n3(fade)}[xa${i}]`)
        v = `xv${i}`
        au = `xa${i}`
    }
    return [
        '-hide_banner', '-loglevel', 'error', '-y',
        ...inputs,
        '-filter_complex', graph.join(';\n'),
        '-map', `[${v}]`, '-map', `[${au}]`,
        ...ENCODERS[a.encoder], '-r', String(fps),
        '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
        out,
    ]
}

/** the finished short's length */
export const finishSeconds = (a: Pick<FinishInput, 'seconds' | 'outro' | 'end'>): number =>
    a.seconds + (a.outro?.seconds ?? 0) + (a.end ? a.end.seconds - Math.min(END_FADE, a.end.seconds / 2) : 0)
