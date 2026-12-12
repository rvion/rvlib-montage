// a thumbnail made from what it asks: a frame of a video (at a time, or its first lit frame past 1 s) or a still,
// cropped to the product's interesting part, then drawn in the brand's look as a card or a poster, or written as it is
// (`plain`: an upright cut's start image, any cut's end image). What a host adds (its guard over the words and the
// picture, its scratch folder, its brand's mark) arrives as options
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { sharp } from '../util/sharp.ts'
import { ffmpeg, probeMedia } from '../ffmpeg.ts'
import { renderCard, THUMB_MAX_BYTES, TooLong, type ThumbBrand } from './card.ts'
import type { Place } from './poster.ts'


export type Layout = 'card' | 'poster'
export const LAYOUTS: readonly Layout[] = ['card', 'poster']
export const PLACES: readonly Place[] = ['left', 'right', 'center']

/** what makes a thumbnail: a video and a time in it, or a still; the words; the crop of the frame */
export type ThumbAsk = {
    video?: string
    /** seconds into the video; unset, its first lit frame past 1 s */
    at?: number
    /** a still instead of a video's frame */
    frame?: string
    title?: string
    line?: string
    chip?: string
    badge?: string
    /** `x,y,w,h` of the frame: pixels, or shares of it when every value is 1 or less */
    crop?: string
    out?: string
    /** the frame as it is, no card drawn: a cut's upright start image or its end image, a jpg or a png by `out` */
    plain?: boolean
    /** `card` (the default): the frame as a tilted card beside the words; `poster`: the frame fills the picture */
    layout?: Layout
    /** a poster: the side the words take, the figures standing on the other */
    place?: Place
    /** a poster: the name as a picture, the game's own lettering */
    wordmark?: string
    /** a poster: the studio's mark in a free bottom corner */
    studio?: string
    /** a poster: the labels under the line, a row of pills */
    tag?: string[]
    /** a poster: cut outs on the free side, `<png>:flip` mirrored */
    figure?: string[]
}

/** what a brand keeps as the start of every thumbnail of the project, a field of the ask winning; paths from the root */
export type KeptThumbnail = {
    layout?: Layout
    place?: Place
    wordmark?: string
    figures?: readonly string[]
    studio?: string
    tags?: readonly string[]
    line?: string
    badge?: string
}

/** what a poster adds, refused with plain as every word is */
export const DRAWN = ['title', 'line', 'chip', 'badge', 'layout', 'place', 'wordmark', 'studio', 'tag', 'figure'] as const

/** where a video's thumbnail goes by default: beside it, its name and `-thumbnail.jpg` */
export const thumbnailOfVideo = (video: string): string => join(dirname(video), `${basename(video).replace(/\.[^.]+$/, '')}-thumbnail.jpg`)

/** `x,y,w,h` over a frame of that size, in pixels; shares when every value is 1 or less */
export function cropBox(crop: string, size: { w: number; h: number }): { left: number; top: number; width: number; height: number } {
    const v = crop.split(',').map((x) => Number(x.trim()))
    if (v.length !== 4 || v.some((x) => !Number.isFinite(x) || x < 0)) throw new Error(`--crop ${crop}: x,y,w,h, in pixels or as shares of the frame`)
    const share = v.every((x) => x <= 1)
    const [x, y, w, h] = share ? [v[0]! * size.w, v[1]! * size.h, v[2]! * size.w, v[3]! * size.h] : v
    const box = { left: Math.round(x!), top: Math.round(y!), width: Math.round(w!), height: Math.round(h!) }
    if (box.width < 32 || box.height < 32 || box.left + box.width > size.w || box.top + box.height > size.h)
        throw new Error(`--crop ${crop}: ${box.width}x${box.height} at ${box.left},${box.top} is not inside the ${size.w}x${size.h} frame`)
    return box
}

const isVideo = (f: string): boolean => /\.(mp4|m4v|webm|mov|mkv)$/i.test(f)

/** the first frame at or after `seconds` of a clip, as a png */
export async function stillAt(video: string, seconds: number, png: string): Promise<void> {
    await ffmpeg(['-y', '-ss', Math.max(0, seconds).toFixed(5), '-i', video, '-frames:v', '1', '-update', '1', '-f', 'image2', '-c:v', 'png', png])
}

/** a picture whose brightest channel averages under this is black: a cut's first frame fades in from black */
const BLACK = 12

const isBlack = async (png: string): Promise<boolean> => {
    // read as bytes: libvips caches by file name, and the still is written again at the same path
    const st = await sharp(readFileSync(png)).stats()
    return Math.max(...st.channels.slice(0, 3).map((c) => c.mean)) < BLACK
}

/** the first lit frame of a clip at or past `from`, a half second a step, as a png; its time, or null when every
 *  frame tried (ten seconds of them) is black */
export async function litStillAt(video: string, from: number, png: string): Promise<number | null> {
    const { duration } = probeMedia(video)
    for (let i = 0, at = Math.min(from, duration / 2); i < 20 && at < duration; i++, at += 0.5) {
        await stillAt(video, at, png)
        if (!(await isBlack(png))) return Math.round(at * 10) / 10
    }
    return null
}

/** `notes`: what it left out, a brand's tagline too long for the line */
export type Thumb = { file: string; bytes: number; at: number | null; recipe: ThumbAsk; alt: string; notes: string[] }

export interface MakeOptions {
    /** resolves the ask's paths; default the root */
    cwd?: string
    /** the brand a drawn thumbnail wears; null: only `plain` is made */
    brand: ThumbBrand | null
    /** the brand's mark as image bytes, a card's top left; none to draw the words alone */
    mark?: Buffer | null
    /** the brand's kept recipe, under the ask */
    kept?: KeptThumbnail
    /** what to say when there is no brand to draw with */
    noBrand?: string
    /** the host's guard over the words and the picture before a file is written: each refusal */
    check?: (o: { alt: string; texts: string[]; files: string[] }) => string[]
    /** where the frames are made; default the machine's temp folder */
    scratch?: string
}

export const NO_BRAND = 'no brand to draw a thumbnail with: name one in montage.config.ts (brand: { name, palette }), or --plain writes the frame as it is'

/** a thumbnail made from its ask; `out` defaults beside the video */
export async function makeThumbnail(root: string, ask: ThumbAsk, o: MakeOptions): Promise<Thumb> {
    const cwd = o.cwd ?? root
    if (ask.plain) {
        const drawn = DRAWN.filter((k) => ask[k] !== undefined)
        if (drawn.length > 0) throw new Error(`--plain is the frame as it is, nothing drawn on it: no --${drawn.join(', --')}`)
    }
    const brand = ask.plain ? null : o.brand
    if (!ask.plain && brand == null) throw new Error(o.noBrand ?? NO_BRAND)
    if (ask.video && ask.frame) throw new Error('a video or --frame, not both')
    if (!ask.video && !ask.frame) throw new Error('a video (and --at), or --frame <still>')
    const abs = (p: string): string => (isAbsolute(p) ? p : resolve(cwd, p))
    const source = abs((ask.video ?? ask.frame)!)
    if (!existsSync(source)) throw new Error(`no file ${source}`)
    const check = o.check ?? (() => [])
    const scratch = o.scratch ?? tmpdir()
    mkdirSync(scratch, { recursive: true })
    const dir = mkdtempSync(join(scratch, 'thumb-'))
    try {
        let at: number | null = null
        let still = source
        if (ask.video) {
            if (!isVideo(source)) throw new Error(`${ask.video} is no video (mp4, webm, mov); a still goes with --frame`)
            still = join(dir, 'frame.png')
            if (ask.at !== undefined) {
                const { duration } = probeMedia(source)
                if (ask.at >= duration) throw new Error(`--at ${ask.at}: the video lasts ${duration.toFixed(1)} s`)
                await stillAt(source, ask.at, still)
                at = ask.at
            } else {
                at = await litStillAt(source, 1, still)
                if (at == null) throw new Error(`${ask.video}: every frame tried past 1 s is black; give --at`)
            }
        }
        const meta = await sharp(still).metadata()
        if (!meta.width || !meta.height) throw new Error(`${still}: no picture size`)
        const frame = ask.crop ? await sharp(still).extract(cropBox(ask.crop, { w: meta.width, h: meta.height })).png().toBuffer() : readFileSync(still)
        if (ask.plain || !brand) {
            const file = abs(ask.out ?? thumbnailOfVideo(source))
            const png = /\.png$/i.test(file)
            const out = png ? await sharp(frame).png().toBuffer() : await sharp(frame).flatten({ background: '#000' }).jpeg({ quality: 92 }).toBuffer()
            const probeFile = join(dir, png ? 'frame.png' : 'frame.jpg')
            writeFileSync(probeFile, out)
            const alt = 'a frame of the video'
            const problems = check({ alt, texts: [], files: [probeFile] })
            if (problems.length > 0) throw new Error(`the repo's guard refuses it: ${problems.join('; ')}`)
            mkdirSync(dirname(file), { recursive: true })
            writeFileSync(file, out)
            const recipe: ThumbAsk = { ...(ask.video ? { video: ask.video, ...(at != null ? { at } : {}) } : { frame: ask.frame! }), ...(ask.crop ? { crop: ask.crop } : {}), plain: true }
            return { file, bytes: out.length, at, recipe, alt, notes: [] }
        }
        // the brand's kept recipe under the ask: a game's poster, its lettering, figures and studio, in every video
        const kept = o.kept ?? {}
        const layout = ask.layout ?? kept.layout ?? 'card'
        const title = ask.title ?? brand.name
        const typedLine = ask.line ?? kept.line
        let line = typedLine ?? brand.tagline
        const badge = ask.badge ?? kept.badge
        const notes: string[] = []
        const existing = (p: string, from: string): string => {
            const f = isAbsolute(p) ? p : resolve(from, p)
            if (!existsSync(f)) throw new Error(`no file ${f}`)
            return f
        }
        const picture = (typed: string | undefined, brandOwn: string | undefined): Buffer | undefined =>
            typed ? readFileSync(existing(typed, cwd)) : brandOwn ? readFileSync(existing(brandOwn, root)) : undefined
        const figureOf = (spec: string, from: string): { image: Buffer; flip: boolean } => {
            const flip = spec.endsWith(':flip')
            return { image: readFileSync(existing(flip ? spec.slice(0, -5) : spec, from)), flip }
        }
        const tags = ask.tag ?? kept.tags ?? []
        const poster =
            layout === 'poster'
                ? {
                      place: ask.place ?? kept.place ?? 'left',
                      wordmark: picture(ask.wordmark, kept.wordmark),
                      studio: picture(ask.studio, kept.studio),
                      figures: ask.figure ? ask.figure.map((f) => figureOf(f, cwd)) : (kept.figures ?? []).map((f) => figureOf(f, root)),
                  }
                : null
        if (!poster && (ask.place || ask.wordmark || ask.studio || ask.tag || ask.figure)) throw new Error('--place, --wordmark, --studio, --tag and --figure draw a poster: add --layout poster')
        const draw = async (l: string | undefined): Promise<Buffer> => {
            if (!poster) return renderCard(brand, root, { title, ...(l ? { line: l } : {}), ...(ask.chip ? { chip: ask.chip } : {}), ...(badge ? { badge } : {}), frame }, { mark: o.mark ?? null })
            const { renderPoster } = await import('./poster.ts')
            return renderPoster(brand, root, { title, ...(l ? { line: l } : {}), tags, ...(badge ? { badge } : {}), frame, ...poster })
        }
        // a default nobody typed is never refused under a flag: a tagline too long is left out, a name too long says whose it is
        const jpg = await draw(line).catch(async (e: unknown) => {
            const flag = e instanceof TooLong ? e.flag : null
            if (flag === 'line' && typedLine === undefined) {
                notes.push(`the brand's tagline is too long for the line, left out: --line "<a few words>" gives one`)
                line = undefined
                return draw(undefined)
            }
            if (flag === 'title' && ask.title === undefined) throw new Error(`the brand's name "${title}" (--title's default) is too long for a thumbnail: --title "<a shorter name>"`)
            throw e
        })
        if (jpg.length > THUMB_MAX_BYTES) throw new Error(`the thumbnail weighs ${(jpg.length / 1e6).toFixed(1)} MB, over the 2 MB YouTube takes: crop a calmer part of the frame`)
        const words = [title, line, ask.chip, badge, ...tags].filter((x): x is string => !!x)
        const alt = `${title}${line ? `: ${line}` : ''}, ${poster ? 'over' : 'beside'} a frame of the video`
        const probeFile = join(dir, 'thumbnail.jpg')
        writeFileSync(probeFile, jpg)
        const problems = check({ alt, texts: words, files: [probeFile] })
        if (problems.length > 0) throw new Error(`the repo's guard refuses it: ${problems.join('; ')}`)
        const file = abs(ask.out ?? thumbnailOfVideo(source))
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, jpg)
        const { layout: l0, place, wordmark, studio, tag, figure } = ask
        const own: ThumbAsk = { ...(l0 ? { layout: l0 } : {}), ...(place ? { place } : {}), ...(wordmark ? { wordmark } : {}), ...(studio ? { studio } : {}), ...(tag ? { tag } : {}), ...(figure ? { figure } : {}) }
        const recipe: ThumbAsk = {
            ...(ask.video ? { video: ask.video, ...(at != null ? { at } : {}) } : { frame: ask.frame! }),
            ...(ask.crop ? { crop: ask.crop } : {}),
            title,
            ...(ask.line ? { line: ask.line } : line && line !== kept.line ? { line } : {}),
            ...(ask.chip ? { chip: ask.chip } : {}),
            ...(ask.badge ? { badge: ask.badge } : {}),
            ...own,
        }
        return { file, bytes: jpg.length, at, recipe, alt, notes }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}
