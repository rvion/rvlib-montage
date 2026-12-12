// a cut's mock (`sk trailer --mock`): the whole cut playable before its shots exist, to judge the story, the words and
// how the beats chain. A take the cut has is read as it is; a missing one is never filmed: a drawn placeholder stands
// in for it (the shot's name, what its film row will film, its voice lines, its length, a bar that fills as it plays).
// A sound that would have to be made (a voice line, a prompted or run sfx) is left out and said, so a mock runs no
// browser, calls no service and waits on nothing. The placeholder is written beside the take's own file under a name
// of its own and carries no stamp on disk: it never stands in for the take in a build, a draft or a kept version
import { createCanvas } from './util/canvas-lib.ts'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { ffmpeg } from './ffmpeg.ts'
import type { Shot, Trailer } from './grammar.ts'
import { type Take, takeIsStill, takeSeconds } from './plan.ts'

/** the words a voice line says, as far as the file tells: its text, else the first quoted words of its run */
export const voiceWords = (v: Shot['voices'][number]): string => v.text ?? /'([^']+)'|"([^"]+)"/.exec(v.run?.cmd ?? '')?.slice(1).find((x) => x) ?? 'a voice line'

/** the sounds a mock leaves out: the voice lines and sound effects that are no file on disk (`isFile`: the word
 *  names a file, build.ts isFileWord) */
export function mockSounds<T extends Pick<Trailer, 'shots'>>(t: T, isFile: (w: string) => boolean): { t: T; voices: number; sfx: number; says: MockSays } {
    let voices = 0
    let sfx = 0
    // every voice line of the cut as written, made or not: a placeholder prints its shot's
    const says: MockSays = Object.fromEntries(t.shots.map((s) => [s.name, s.voices.map(voiceWords)]))
    const shots = t.shots.map((s) => {
        const v = s.voices.filter((x) => x.file !== undefined)
        const f = s.sfx.filter((x) => !x.prompt && !x.run && isFile(x.id))
        voices += s.voices.length - v.length
        sfx += s.sfx.length - f.length
        return { ...s, voices: v, sfx: f }
    })
    return { t: { ...t, shots }, voices, sfx, says }
}

/** each shot's voice lines as the file writes them, by the shot's name */
export type MockSays = Record<string, string[]>

/** what a placeholder says, top to bottom */
export interface MockCard {
    name: string
    /** `shot 4 of 12 · 9.9 s`, and its section when it opens or sits in one */
    where: string
    /** the film row as the file writes it: what the shot will film */
    film: string
    /** its voice lines, in order */
    says: string[]
}

export function mockCard(t: Pick<Trailer, 'shots'>, s: Shot, row: string, says: MockSays = {}): MockCard {
    const i = t.shots.findIndex((x) => x.name === s.name)
    const section = t.shots.slice(0, i + 1).reduce<string | null>((a, x) => x.section?.name ?? a, null)
    return {
        name: s.name,
        where: `shot ${i + 1} of ${t.shots.length} · ${s.length.toFixed(1)} s${section ? ` · ${section}` : ''}`,
        film: row.trim(),
        says: says[s.name] ?? s.voices.map(voiceWords),
    }
}

/** the file a placeholder is written at: beside the take's own, under a name no build reads as a take */
export const mockFile = (take: string): string => take.replace(/(\.\w+)$/, '.mock$1')

const BG = '#0b1020'
const INK = '#e8ecf5'
const DIM = '#8a93a8'
const MARK = '#e0a030'

/** words broken into lines no wider than `max`, at most `rows` of them, the last one ended with an ellipsis */
function wrap(ctx: { measureText(s: string): { width: number } }, text: string, max: number, rows: number): string[] {
    const out: string[] = []
    let line = ''
    for (const w of text.split(/\s+/)) {
        const next = line === '' ? w : `${line} ${w}`
        if (ctx.measureText(next).width <= max || line === '') line = next
        else {
            out.push(line)
            line = w
        }
    }
    if (line !== '') out.push(line)
    return out.length <= rows ? out : [...out.slice(0, rows - 1), `${out[rows - 1]!.replace(/.{0,3}$/, '')}…`]
}

/** the placeholder's picture, a png: a dashed frame, PLACEHOLDER, the shot's name, what it will film, what it says */
export function mockPng(c: MockCard, size: readonly [number, number]): Buffer {
    const [W, H] = size
    const u = H / 720
    const canvas = createCanvas(W, H)
    const g = canvas.getContext('2d')
    g.fillStyle = BG
    g.fillRect(0, 0, W, H)
    g.strokeStyle = MARK
    g.lineWidth = 2 * u
    g.setLineDash([14 * u, 10 * u])
    g.strokeRect(28 * u, 28 * u, W - 56 * u, H - 56 * u)
    g.setLineDash([])
    const x = 72 * u
    g.textBaseline = 'top'
    g.fillStyle = MARK
    g.font = `700 ${22 * u}px Menlo, monospace`
    g.fillText('PLACEHOLDER · not filmed yet', x, 64 * u)
    g.fillStyle = DIM
    g.font = `${22 * u}px Menlo, monospace`
    g.textAlign = 'right'
    g.fillText(c.where, W - x, 64 * u)
    g.textAlign = 'left'
    g.fillStyle = INK
    // the cut's titles draw over the upper third: the placeholder's own words start under it
    g.font = `800 ${64 * u}px "Helvetica Neue", Arial, sans-serif`
    g.fillText(wrap(g, c.name, W - 2 * x, 1)[0] ?? '', x, 250 * u)
    let y = 344 * u
    g.fillStyle = DIM
    g.font = `${24 * u}px Menlo, monospace`
    for (const line of wrap(g, c.film === '' ? 'no film row yet' : c.film, W - 2 * x, 3)) {
        g.fillText(line, x, y)
        y += 34 * u
    }
    y += 18 * u
    g.fillStyle = INK
    g.font = `italic ${32 * u}px Georgia, serif`
    for (const say of c.says.slice(0, 3))
        for (const line of wrap(g, `« ${say} »`, W - 2 * x, 2)) {
            g.fillText(line, x, y)
            y += 44 * u
        }
    return canvas.toBuffer('image/png')
}

/** the placeholder of one missing take, written at `mockFile`: a still for a still take, else a clip of the take's
 *  length with a bar that fills along its lower edge. The take it returns reads that file and a stamp held in memory */
export async function mockTake(tk: Take, c: { t: Pick<Trailer, 'shots' | 'size' | 'fps'>; file: string; world: string; says?: MockSays }): Promise<Take> {
    const row = readFileSync(c.file, 'utf8').split('\n')[tk.film.line - 1] ?? ''
    const png = mockPng(mockCard(c.t, tk.shot, row, c.says), c.t.size)
    const out = mockFile(tk.file)
    const still = takeIsStill(tk.film)
    const seconds = still ? 0 : (takeSeconds(tk.shot, tk.film, tk.spec.length) ?? +(tk.shot.from + tk.shot.length).toFixed(3))
    if (still) writeFileSync(out, png)
    else {
        const card = `${out}.png`
        const part = out.replace(/(\.\w+)$/, '.part$1')
        writeFileSync(card, png)
        const [W, H] = c.t.size
        const bar = Math.max(4, 2 * Math.round(H / 240))
        try {
            await ffmpeg(['-loop', '1', '-framerate', String(c.t.fps), '-t', String(seconds), '-i', card,
                '-f', 'lavfi', '-t', String(seconds), '-i', `color=c=0xe0a030:s=${W}x${bar}:r=${c.t.fps}`,
                '-filter_complex', `[0:v][1:v]overlay=x='-W+W*t/${seconds}':y=H-${bar}:shortest=1,format=yuv420p`,
                '-r', String(c.t.fps), '-c:v', 'libx264', '-preset', 'ultrafast', '-an', part])
            renameSync(part, out)
        } finally {
            rmSync(card, { force: true })
            rmSync(part, { force: true })
        }
    }
    return { ...tk, file: out, stamp: { world: c.world, filmedAt: new Date().toISOString(), seconds, note: 'a placeholder (sk trailer --mock)' } }
}
