// a take that is no picture of what its line asked for, refused before it is kept: another shape than the frame it films
// for (a page closed under the shot browser films at its default size), or no part of any frame above black
import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg, imageSize, probeMedia } from './ffmpeg.ts'
import type { TakeFilm } from './plan.ts'

/** the take's height at the frame's width may miss the frame's height by this much: an encoder rounds each side even */
const SHAPE_PX = 2
/** the frames are read at this size, each pixel the mean of its block */
const READ_W = 64
const READ_H = 36
/** no block of any frame above this, of 255: nothing on screen. The darkest take in the house's caches reads 75 */
const BLACK = 24

/** the frame a take films for: a page's own viewport when its line gives one, else the cut's */
export const takeFrame = (f: TakeFilm, size: readonly [number, number]): readonly [number, number] => ((f.kind === 'url' || f.kind === 'page' || f.kind === 'cast') && f.viewport ? f.viewport : size)

/** why the take at `file` cannot enter the cut, or null */
export async function takeFault(file: string, f: TakeFilm, size: readonly [number, number], still: boolean): Promise<string | null> {
    const got = still ? imageSize(file) : probeMedia(file).video
    if (!got) return 'its take holds no picture'
    const [W, H] = takeFrame(f, size)
    if (Math.abs((got.height * W) / got.width - H) > SHAPE_PX) return `its take is ${got.width}x${got.height}, another shape than the ${W}x${H} it films for, so the cut would crop it: film it again (--refilm), or film at that size`
    if ((await brightest(file)) <= BLACK) return `every frame of its take is black (no part lifts above ${BLACK} of 255): the page or the row drew nothing; film it again (--refilm)`
    return null
}

/** the brightest block of any frame of the take, 0 to 255 */
async function brightest(file: string): Promise<number> {
    const raw = join(tmpdir(), `take-fault-${process.pid}-${Math.random().toString(36).slice(2)}.gray`)
    try {
        await ffmpeg(['-i', file, '-vf', `scale=${READ_W}:${READ_H},format=gray`, '-f', 'rawvideo', raw])
        let max = 0
        for (const v of readFileSync(raw)) if (v > max) max = v
        return max
    } finally {
        rmSync(raw, { force: true })
    }
}
