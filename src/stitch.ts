// the stitch: the cut rendered piece by piece (a piece = a section), each cached on its ffmpeg arguments and the size
// and time of every file it reads, so an edit renders only the pieces it touches. The pieces join with no second
// encode, the sound is mixed once (cached the same way) and muxed beside them, and the strip lays out each piece's row
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { ffmpeg, loudnessKept } from './ffmpeg.ts'
import { bestMixPass, coverArgs, coverLead, coverTail, type Encoder, GRID_RADIUS, gridLayout, type MixLevel, type MixPass, mixArgs, nextMixLevel, pieceArgs, type SplitMasks, splitPane, type StitchInput, THUMB_W } from './graph.ts'
import type { TrailerLook } from './look.ts'
import { type Piece, pieces, twinStem } from './plan.ts'
import { timed } from './profile.ts'

/** bump when the stitch changes what the same arguments make */
const STITCH_VERSION = 1

/** the files an ffmpeg command reads */
const inputsOf = (args: string[]): string[] => args.flatMap((x, i) => (args[i - 1] === '-i' && existsSync(x) ? [x] : []))

/** a render's key: its arguments (the outputs named alike) and every file it reads as it stands: a refilm rewrites a
 *  take in place, so its size and time count */
function keyOf(args: string[]): string {
    const reads = inputsOf(args).map((f) => {
        const s = statSync(f)
        return [f, s.size, s.mtimeMs]
    })
    return new Bun.CryptoHasher('sha1').update(JSON.stringify([STITCH_VERSION, args, reads])).digest('hex').slice(0, 16)
}

/** a render as the cache answers it: its files, its key, made by this run, or cloned from the stem that held its key */
export interface Render {
    files: string[]
    key: string
    made: boolean
    twin?: string
}

/** a render kept under its key, one file per extension (the first always made, the others when the render has them):
 *  made only when missing, written aside then moved in place, the first last */
async function cached(dir: string, stem: string, exts: string[], make: (outs: string[]) => string[]): Promise<Render> {
    return cachedAs(dir, stem, keyOf(make(exts.map((e) => `out.${e}`))), exts, make)
}

/** a twin's files cloned under `stem`: each aside then moved in place, its first extension last, so a file there means
 *  the whole render is; false when a prune took the twin meanwhile (a sidecar cloned before it is the same key's) */
function cloneTwin(dir: string, names: readonly string[], twin: string, stem: string, key: string, first: string, now: Date): boolean {
    const head = `${twin}-${key}.${first}`
    const own = names.filter((n) => n.startsWith(`${twin}-${key}.`) && !/\.part(\.|$)/.test(n) && n !== head)
    for (const n of [...own, head]) {
        const to = join(dir, `${stem}${n.slice(twin.length)}`)
        const part = `${to}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.part`
        try {
            copyFileSync(join(dir, n), part, constants.COPYFILE_FICLONE)
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
            throw e
        }
        utimesSync(part, now, now)
        renameSync(part, to)
    }
    return true
}

/** a render kept under a key its caller computed: for one whose inputs are rewritten by every build */
export async function cachedAs(dir: string, stem: string, key: string, exts: string[], make: (outs: string[]) => string[]): Promise<Render> {
    const files = exts.map((e) => join(dir, `${stem}-${key}.${e}`))
    const now = new Date()
    if (existsSync(files[0]!)) {
        for (const f of files) if (existsSync(f)) utimesSync(f, now, now)
        return { files, key, made: false }
    }
    mkdirSync(dir, { recursive: true })
    const names = readdirSync(dir)
    const twin = twinStem(names, stem, key, exts[0]!)
    if (twin !== null && cloneTwin(dir, names, twin, stem, key, exts[0]!, now)) return { files, key, made: false, twin }
    const parts = exts.map((e) => join(dir, `${stem}-${key}.part.${e}`))
    try {
        await ffmpeg(make(parts), { nice: 10 })
        for (let i = parts.length - 1; i >= 0; i--) if (existsSync(parts[i]!)) renameSync(parts[i]!, files[i]!)
    } finally {
        for (const f of parts) rmSync(f, { force: true })
    }
    return { files, key, made: true }
}

const n3 = (x: number): string => (+x.toFixed(4)).toString()

/** a drawing's own temporary file beside `file`: two builds drawing one piece at once each rename their own */
const partOf = (file: string): string => `${file}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.part.png`

async function drawSvg(file: string, svg: string): Promise<void> {
    mkdirSync(dirname(file), { recursive: true })
    const part = partOf(file)
    await sharp(Buffer.from(svg)).png().toFile(part)
    renameSync(part, file)
}

const colourKey = (look: Pick<TrailerLook, 'ground' | 'light' | 'edge'>): string => new Bun.CryptoHasher('sha1').update(JSON.stringify([look.ground, look.light, look.edge])).digest('hex').slice(0, 8)

/** a grid's frame for `n` cells: the look's ground with a hole per cell, its corners rounded and rimmed in its light;
 *  laid over the cells. Drawn once per layout and look and kept, so its file never changes a piece's key */
export async function gridMask(dir: string, n: number, size: readonly [number, number], look: Pick<TrailerLook, 'ground' | 'light' | 'edge'>): Promise<string> {
    const [W, H] = size
    const file = join(dir, 'grid', `mask-${STITCH_VERSION}-${n}-${W}x${H}-${colourKey(look)}.png`)
    if (existsSync(file)) return file
    const r = H * GRID_RADIUS
    const rim = Math.max(1.5, H * 0.0028)
    const cells = gridLayout(n, W, H)
    const holes = cells.map((c) => `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${n3(r)}" fill="black"/>`).join('')
    const rims = cells.map((c) => `<rect x="${c.x + rim / 2}" y="${c.y + rim / 2}" width="${c.w - rim}" height="${c.h - rim}" rx="${n3(r - rim / 2)}" fill="none" stroke="${look.light}" stroke-opacity="0.85" stroke-width="${n3(rim)}"/>`).join('')
    await drawSvg(
        file,
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><radialGradient id="g" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="${look.ground[0]}"/><stop offset="1" stop-color="${look.ground[1]}"/></radialGradient>
<mask id="m"><rect width="${W}" height="${H}" fill="white"/>${holes}</mask></defs>
<rect width="${W}" height="${H}" fill="url(#g)" mask="url(#m)"/>${rims}</svg>`,
    )
    return file
}

/** a split's panes and seams for `n` panes at `angle`: each pane's shape, and the seams, a line of the look's light over
 *  a soft shadow of its edge, its width a 150th of the frame's height. Drawn once and kept like the grid's frame */
export async function splitMasks(dir: string, n: number, angle: number, size: readonly [number, number], look: Pick<TrailerLook, 'ground' | 'light' | 'edge'>): Promise<SplitMasks> {
    const [W, H] = size
    const stem = join(dir, 'split', `${STITCH_VERSION}-${n}-${n3(angle)}-${W}x${H}`)
    const panes = Array.from({ length: n }, (_, j) => `${stem}-pane${j}.png`)
    const seams = `${stem}-seams-${colourKey(look)}.png`
    if ([...panes, seams].every((f) => existsSync(f))) return { panes, seams }
    const poly = (pts: [number, number][]): string => pts.map(([x, y]) => `${n3(x)},${n3(y)}`).join(' ')
    for (let j = 0; j < n; j++)
        if (!existsSync(panes[j]!))
            await drawSvg(panes[j]!, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="black"/><polygon points="${poly(splitPane(n, j, angle, W, H).points)}" fill="white"/></svg>`)
    const t = Math.tan((angle * Math.PI) / 180)
    // each seam drawn from well above the frame to well below it, so it crosses it whole
    const lines = Array.from({ length: n - 1 }, (_, i) => (W * (i + 1)) / n)
    const wLine = Math.max(2, H / 150)
    const seg = (stroke: string, width: number): string =>
        lines.map((x) => `<line x1="${n3(x + 1.5 * H * t)}" y1="${-H}" x2="${n3(x - 1.5 * H * t)}" y2="${2 * H}" stroke="${stroke}" stroke-width="${n3(width)}"/>`).join('')
    await drawSvg(
        seams,
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n3(H / 90)}"/></filter></defs>` +
            `<g filter="url(#s)" opacity="0.55">${seg(look.edge, wLine * 4)}</g>${seg(look.light, wLine)}</svg>`,
    )
    return { panes, seams }
}

/** runs the jobs, at most `n` at once */
export async function pool<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
    const out: T[] = []
    let next = 0
    const lane = async (): Promise<void> => {
        while (next < jobs.length) {
            const i = next++
            out[i] = await jobs[i]!()
        }
    }
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, lane))
    return out
}

/** how many pieces render at once: a graph runs mostly on one core */
const LANES = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))

export interface Stitched {
    /** the pieces, each with whether this run rendered it, the render it was cloned from, its key, its video and its row of
     *  the contact strip */
    pieces: (Piece & Pick<Render, 'made' | 'twin' | 'key'> & { file: string; thumbs: string })[]
    /** the sound was mixed again */
    mixed: boolean
    /** the mix file and its key, null for a silent stitch */
    mix: string | null
    mixKey: string | null
    /** the cut the mix was cloned from */
    mixFrom?: string
    /** the start image's frames at the head of the cut, for a cut with one */
    cover?: Pick<Render, 'made' | 'key'> & { file: string }
    /** the end image's frames at its tail, for a cut with one */
    end?: Pick<Render, 'made' | 'key'> & { file: string }
}

const mixOf = (m: Awaited<ReturnType<typeof renderMix>> | null): Omit<Stitched, 'pieces'> => ({ mixed: m?.made ?? false, mix: m?.file ?? null, mixKey: m?.key ?? null, ...(m?.twin !== undefined ? { mixFrom: m.twin } : {}) })

export interface StitchRun extends StitchInput {
    out: string
    /** where the rendered pieces and the mix are kept */
    cache: string
    encoder?: Encoder
    /** no sound at all: a shot's preview */
    silent?: boolean
    /** the mix its caller started (renderMix of the same sounds), awaited in place of mixing again */
    mixing?: ReturnType<typeof renderMix>
    /** each piece draws its row of the strip (default); false: none, `thumbs` empty */
    thumbs?: boolean
    /** the images the cut opens and ends on (its `thumbnail` and `endcard` files), held as its first and last frames */
    covers?: { start: string | null; end: string | null }
}

async function renderPieces(a: StitchRun, ps: Piece[]): Promise<Stitched['pieces']> {
    const exts = a.thumbs === false ? ['mp4'] : ['mp4', 'png']
    return pool(
        ps.map((p) => async () => {
            const { files, made, twin, key } = await timed(`section ${p.name}`, () => cached(a.cache, `${a.t.name}-${p.name}`, exts, ([video, row]) => pieceArgs(a, p, video!, a.encoder, row)))
            return { ...p, made, key, ...(twin !== undefined ? { twin } : {}), file: files[0]!, thumbs: files[1] ?? '' }
        }),
        LANES,
    )
}

/** the mix, its true peak held under MIX_TRUE_PEAK after the aac encode (the encoder's band limit rings over a limited
 *  harsh sound: a square wave measured +2.1 dB), and with a `master` its integrated loudness on it: each pass measured
 *  as ebur128 hears it, then made again at the level nextMixLevel says, every pass kept in the cache; a mix that never
 *  holds keeps its best pass (bestMixPass) */
export async function renderMix(a: Pick<StitchRun, 't' | 'music' | 'sfx' | 'voices' | 'cache'>): Promise<{ file: string; key: string; made: boolean; twin?: string }> {
    const cap = a.t.master === null ? 3 : 6
    const passes: (MixPass & { r: Render })[] = []
    let level: MixLevel = { gain: 0, trim: 0 }
    let made = false
    for (let pass = 1; ; pass++) {
        const r = await timed(`mix pass ${pass}`, () => cached(join(a.cache, 'mix'), `mix-${a.t.name}`, ['m4a'], ([out]) => mixArgs(a, out!, level)))
        made ||= r.made
        passes.push({ level, m: await timed(`mix pass ${pass} measured`, () => loudnessKept(r.files[0]!)), r })
        const next = nextMixLevel(a.t.master, passes)
        if (next === null || pass === cap) {
            const kept = next === null ? r : bestMixPass(a.t.master, passes).r
            return { file: kept.files[0]!, key: kept.key, made, ...(kept.twin !== undefined && !made ? { twin: kept.twin } : {}) }
        }
        level = next
    }
}

/** the pieces joined as they are, no encode, with the sound beside them: the whole mix copied, or a window of it (a
 *  section alone) cut on its samples, so encoded again */
async function joinPieces(files: string[], sound: { file: string; start?: number; seconds?: number } | null, out: string): Promise<void> {
    mkdirSync(dirname(out), { recursive: true })
    const list = `${out}.list.txt`
    writeFileSync(list, files.map((f) => `file '${f.replaceAll("'", "'\\''")}'`).join('\n'))
    const part = out.replace(/(\.\w+)$/, '.part$1')
    const audio = sound ? [...(sound.start !== undefined ? ['-ss', n3(sound.start), '-t', n3(sound.seconds ?? 0)] : []), '-i', sound.file] : []
    const acodec = sound?.start !== undefined ? ['-c:a', 'aac', '-b:a', '192k'] : ['-c:a', 'copy']
    try {
        await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, ...audio, '-map', '0:v', ...(sound ? ['-map', '1:a', ...acodec] : []), '-c:v', 'copy', '-movflags', '+faststart', part], { nice: 10 })
        renameSync(part, out)
    } finally {
        rmSync(list, { force: true })
        rmSync(part, { force: true })
    }
}

/** the whole cut: every piece (rendered where the cache misses it), joined, with its sound */
export async function stitch(a: StitchRun): Promise<Stitched> {
    // the mix is laid for the images' frames: a cut that counts them and is given no image would play its sound off
    if (!a.silent && coverLead(a.t) > 0 && !a.covers?.start) throw new Error(`${a.t.name}: its sound waits for the start image's frames, and the stitch was given no image`)
    if (!a.silent && coverTail(a.t) > 0 && !a.covers?.end) throw new Error(`${a.t.name}: its sound runs on under the end image's frames, and the stitch was given no image`)
    const [ps, mix, cover, end] = await Promise.all([
        renderPieces(a, pieces(a.t)),
        a.silent ? null : (a.mixing ?? renderMix(a)),
        a.covers?.start ? coverPiece(a, a.covers.start, 'cover') : undefined,
        a.covers?.end ? coverPiece(a, a.covers.end, 'end') : undefined,
    ])
    await timed('join', () => joinPieces([...(cover ? [cover.file] : []), ...ps.map((p) => p.file), ...(end ? [end.file] : [])], mix ? { file: mix.file } : null, a.out))
    return { pieces: ps, ...mixOf(mix), ...(cover ? { cover } : {}), ...(end ? { end } : {}) }
}

/** an image held as the cut's first or last frames, a piece of its own cached like the others (its key reads the
 *  image's size and time, so a file the project redraws in place is held again) */
async function coverPiece(a: StitchRun, picture: string, which: 'cover' | 'end'): Promise<NonNullable<Stitched['cover']>> {
    const { files, made, key } = await timed(which, () => cached(a.cache, `${a.t.name}-${which}`, ['mp4'], ([o]) => coverArgs(picture, a.t, o!, a.encoder)))
    return { file: files[0]!, made, key }
}

/** one piece alone (a section, `start` the shots before the first), with its window of the sound */
export async function stitchPiece(a: StitchRun, name: string): Promise<Stitched> {
    const p = pieces(a.t).find((x) => x.name === name)
    if (!p) throw new Error(`no section ${name}: ${pieces(a.t).map((x) => x.name).join(', ')}`)
    const [ps, mix] = await Promise.all([renderPieces(a, [p]), a.silent ? null : renderMix(a)])
    await joinPieces(ps.map((x) => x.file), mix && { file: mix.file, start: p.from / a.t.fps + coverLead(a.t), seconds: (p.to - p.from) / a.t.fps }, a.out)
    return { pieces: ps, ...mixOf(mix) }
}

/** one frame from the middle of each shot, side by side, rows of six: the cut at a glance. Each piece drew its own
 *  row as it rendered, so the strip only lays the rows out */
export async function strip(ps: Pick<Stitched['pieces'][number], 'thumbs'>[], out: string): Promise<void> {
    const rows = await Promise.all(ps.filter((p) => existsSync(p.thumbs)).map((p) => sharp(p.thumbs).removeAlpha().raw().toBuffer({ resolveWithObject: true })))
    const h = rows[0]?.info.height ?? 0
    const cells = rows.flatMap(({ data, info }) => Array.from({ length: Math.round(info.width / THUMB_W) }, (_, k) => ({ data, left: k * THUMB_W, width: info.width })))
    if (cells.length === 0) return
    const PAD = 6
    const cols = Math.min(6, cells.length)
    const W = cols * THUMB_W + (cols - 1) * PAD
    const H = Math.ceil(cells.length / cols) * (h + PAD) - PAD
    const grid = Buffer.alloc(W * H * 3)
    cells.forEach((c, i) => {
        const [x, y] = [(i % cols) * (THUMB_W + PAD), Math.floor(i / cols) * (h + PAD)]
        for (let r = 0; r < h; r++) c.data.copy(grid, ((y + r) * W + x) * 3, (r * c.width + c.left) * 3, (r * c.width + c.left + THUMB_W) * 3)
    })
    await sharp(grid, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 3 }).toFile(out)
}

/** which pieces a stitch rendered, in one phrase; the others came from the cache */
export function rendered(d: Stitched): string {
    const made = d.pieces.filter((p) => p.made).map((p) => p.name)
    const all = d.pieces.length
    const sound = d.mixed ? ', the sound mixed' : d.mixFrom !== undefined ? `, the sound cloned from ${d.mixFrom}` : ''
    const shared = d.pieces.filter((p) => p.twin !== undefined).length
    const cloned = shared > 0 ? ` (${shared} cloned from another cut or section)` : ''
    return made.length === 0 ? `every section cached${cloned}${sound}` : made.length === all ? `${all} section(s) rendered${sound}` : `rendered ${made.join(', ')}, ${all - made.length} of ${all} sections cached${cloned}${sound}`
}
