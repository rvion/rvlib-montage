// the frames of a take where the picture dropped out (wiki tools/trailer/index.md, A take and its world): most of the frame
// one flat colour while the take's other frames are not. A take that shows it is filmed again once, then refused.
// Turned on by the trailer unit's `holes`
import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ffmpeg } from './ffmpeg.ts'

/** the size the frames are read at: a flat sky is flat at any size */
export const HOLE_W = 64
export const HOLE_H = 36
/** a frame with a hole is mostly one colour bucket... */
const FLAT = 0.4
/** ...well past what the take's own frames hold (snow, a dark room, open water are flat in every frame) */
const OVER_MEDIAN = 0.25
/** ...and well past the frames either side of its run: the picture drops out and comes back, a flat ground stays */
const SIDE_DROP = 0.2

/** a pixel no channel lifts over this is dark, one no channel drops under that is bright: neither is a hole */
const DARK = 60
const BRIGHT = 225

/** the share of a frame's pixels in its most common colour bucket (5 bits a channel); dark and bright count in no
 *  bucket: a dark room, a fade or a flash is the film's or the cut's own */
export function flatShare(rgb: Uint8Array, frame: number): number {
    const n = HOLE_W * HOLE_H
    const counts = new Map<number, number>()
    let best = 0
    for (let i = 0; i < n; i++) {
        const o = (frame * n + i) * 3
        const r = rgb[o]!
        const g = rgb[o + 1]!
        const b = rgb[o + 2]!
        if (Math.max(r, g, b) < DARK || Math.min(r, g, b) > BRIGHT) continue
        const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
        const c = (counts.get(k) ?? 0) + 1
        counts.set(k, c)
        if (c > best) best = c
    }
    return best / n
}

/** the frames flat far past the take's median, in runs the frames on either side of stand well under: the holes */
export function holeFrames(shares: readonly number[]): number[] {
    const sorted = [...shares].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0
    const flat = (i: number): boolean => shares[i]! > FLAT && shares[i]! > median + OVER_MEDIAN
    const out: number[] = []
    for (let a = 0; a < shares.length; a++) {
        if (!flat(a)) continue
        let b = a
        while (b + 1 < shares.length && flat(b + 1)) b++
        const top = Math.max(...shares.slice(a, b + 1))
        const sides = [shares[a - 1], shares[b + 1]].filter((s) => s !== undefined)
        if (sides.every((s) => s < top - SIDE_DROP)) for (let i = a; i <= b; i++) out.push(i)
        a = b
    }
    return out
}

/** the hole frames of a take file */
export async function takeHoles(file: string): Promise<number[]> {
    const raw = join(tmpdir(), `holes-${process.pid}-${Math.random().toString(36).slice(2)}.rgb`)
    try {
        await ffmpeg(['-i', file, '-vf', `scale=${HOLE_W}:${HOLE_H}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', raw])
        const rgb = new Uint8Array(readFileSync(raw))
        const frames = Math.floor(rgb.length / (HOLE_W * HOLE_H * 3))
        return holeFrames(Array.from({ length: frames }, (_, f) => flatShare(rgb, f)))
    } finally {
        rmSync(raw, { force: true })
    }
}
