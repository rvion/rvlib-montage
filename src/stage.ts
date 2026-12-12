// a `film stage` shot drawn by the engine: its ground, then its `layer` things in order, `rate` drawings a second,
// piped to ffmpeg as one video kept by a key of everything it reads (its lines, the code block, each file's bytes).
// The things are drawn once each (paper.ts) and placed on every drawing; the expressions run from one module per
// shot, compiled as the score's is. The one constraint a reader breaks first: a value that changes the picture must
// reach the key, or an edit plays the old video
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Shot, StageGround, Trailer } from './grammar.ts'
import { type Layer, layerExprs, layerFiles } from './layer.ts'
import { confetti, cutoutPng, framed, paperGround, paperThing, rays, withShadow } from './paper.ts'
import { back, clamp, ease, easeIn, rnd } from './stage-kit.ts'
import { canvasLib, loadImage } from './util/canvas-lib.ts'
import type { Image } from '@napi-rs/canvas'

/** bump when the stage draws differently from the same lines: every stage draws again */
export const STAGE_VERSION = 1
/** drawings a second when the film line names no rate: the cut's own */

type Sprite = { src: Image | import('@napi-rs/canvas').Canvas; w: number; h: number }
type Fn = (t: number, d: number, i: number, W: number, H: number) => unknown

export interface StageInput {
    /** the repo root, for the module cache */
    root: string
    /** the folder the stage video and its module go to */
    cache: string
    t: Pick<Trailer, 'size' | 'fps' | 'code'>
    shot: Shot
    /** a path as the cut wrote it, made a file; null when it is not there */
    fileOf: (p: string) => string | null
    /** the card's colour, for `film stage card` */
    card: string
    say?: (line: string) => void
}

const here = import.meta.dir
const PRELUDE = [
    `import { abs, back, boil, clamp, cos, ease, easeIn, easeIo, floor, hop, lerp, max, min, PI, pick, pop, rnd, round, sin, slam, sqrt, uniform } from ${JSON.stringify(join(here, 'stage-kit.ts'))}`,
    `import { arp, bass, chords, mel, rep, seq, transpose, voice } from ${JSON.stringify(join(here, 'score', 'compose.ts'))}`,
    'export const __f: ((t: number, d: number, i: number, W: number, H: number) => unknown)[] = []',
]

/** the shot's module: the prelude, the code block at its own lines, each expression a function; its index by layer */
export function stageModule(code: Trailer['code'], layers: readonly Layer[]): { text: string; lineOf: number[]; index: Map<Layer, Record<string, number>> } {
    const out: string[] = []
    const lineOf: number[] = []
    const push = (text: string, line: number): void => {
        out.push(text)
        lineOf.push(line)
    }
    for (const l of PRELUDE) push(l, 0)
    for (const [i, l] of (code?.text.split('\n') ?? []).entries()) if (i >= (code?.line ?? 0)) push(l, i + 1)
    const index = new Map<Layer, Record<string, number>>()
    let k = 0
    for (const l of layers) {
        const own: Record<string, number> = {}
        for (const e of layerExprs(l)) {
            own[e.key] = k++
            push(`__f.push((t: number, d: number, i: number, W: number, H: number) => (${e.expr}))`, e.line)
        }
        index.set(l, own)
    }
    return { text: `${out.join('\n')}\n`, lineOf, index }
}

const sha = (x: string | Buffer): string => createHash('sha1').update(x).digest('hex').slice(0, 12)

/** a layer's static parts as its key reads them: its line number left out, so moving a line draws nothing again */
const layerKey = (l: Layer): unknown => ({ ...l, line: undefined, thing: l.thing, at: keyVal(l.at), until: keyVal(l.until) })
const keyVal = (v: unknown): unknown => (typeof v === 'object' && v !== null && 'expr' in v ? (v as { expr: string }).expr : v)
const stripLines = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === 'line' ? undefined : x)))

/** the files a stage reads: its ground's, each layer's written path, and each path an expression gives at the start */
function filesRead(s: Shot, fns: Fn[] | null, index: Map<Layer, Record<string, number>> | null, size: readonly [number, number], fileOf: (p: string) => string | null): string[] {
    const f = s.film as Extract<Shot['film'], { kind: 'stage' }>
    const out = new Set<string>()
    if ('image' in f.ground) out.add(f.ground.image)
    for (const l of s.layers ?? []) {
        for (const p of layerFiles(l)) out.add(p)
        const k = index?.get(l)?.path
        if (k !== undefined && fns) for (let i = 0; i < l.each; i++) out.add(String(fns[k]!(0, s.length, i, size[0], size[1])))
    }
    return [...out].map((p) => fileOf(p) ?? p)
}

/** the shot's expressions, compiled once a process per module text */
const modules = new Map<string, Fn[]>()
function compile(cache: string, code: Trailer['code'], s: Shot): { fns: Fn[]; index: Map<Layer, Record<string, number>> } {
    const { text, lineOf, index } = stageModule(code, s.layers ?? [])
    const got = modules.get(text)
    if (got) return { fns: got, index }
    mkdirSync(cache, { recursive: true })
    const file = join(cache, `stage-${Bun.hash(text).toString(36)}.ts`)
    if (!existsSync(file)) writeFileSync(file, text)
    try {
        const mod = require(file) as { __f: Fn[] }
        modules.set(text, mod.__f)
        return { fns: mod.__f, index }
    } catch (e) {
        const errs = (e as { errors?: { position?: { line?: number } }[] }).errors
        const at = errs?.[0]?.position?.line ?? (e as { position?: { line?: number } }).position?.line
        const line = at !== undefined ? (lineOf[at - 1] ?? s.line) : s.line
        throw new Error(`line ${line}: shot ${s.name}'s stage TypeScript fails: ${String(errs?.[0] ?? e).split('\n')[0]}`)
    }
}

/** the file a shot's stage video is kept in, by the key of everything it reads; what drawing it needs */
export function stageFile(a: Omit<StageInput, 'say'>): { file: string; rate: number; fns: Fn[]; index: Map<Layer, Record<string, number>>; files: string[] } {
    const s = a.shot
    const f = s.film as Extract<Shot['film'], { kind: 'stage' }>
    const rate = f.rate ?? a.t.fps
    const { fns, index } = compile(a.cache, a.t.code, s)
    const files = filesRead(s, fns, index, a.t.size, a.fileOf)
    const bytes = files.map((p) => (existsSync(p) ? sha(readFileSync(p)) : `missing:${p}`))
    const key = sha(JSON.stringify([STAGE_VERSION, a.t.size, a.t.fps, rate, s.length, stripLines(f.ground), (s.layers ?? []).map((l) => stripLines(layerKey(l))), a.t.code?.text.trim() ?? '', bytes, a.card]))
    return { file: join(a.cache, `stage-${s.name}-${key}.mp4`), rate, fns, index, files }
}

/** the stage video of a shot: made when its key is new, else the one kept; `made` says which */
export async function stageVideo(a: StageInput): Promise<{ file: string; made: boolean }> {
    const s = a.shot
    const { file, rate, fns, index, files } = stageFile(a)
    if (existsSync(file)) return { file, made: false }
    const missing = files.filter((p) => !existsSync(p))
    if (missing.length) throw new Error(`shot ${s.name}: its stage reads ${missing.join(', ')}, not there`)
    const t0 = performance.now()
    await render(a, rate, fns, index, file)
    a.say?.(`  drew stage ${s.name}: ${s.length.toFixed(2)} s at ${rate} a second in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
    return { file, made: true }
}

/** the state of one copy of a layer at `t`, or null when it does not show */
interface Placed {
    x: number
    y: number
    sx: number
    sy: number
    rot: number
    alpha: number
    reveal: number
}

async function render(a: StageInput, rate: number, fns: Fn[], index: Map<Layer, Record<string, number>>, out: string): Promise<void> {
    const s = a.shot
    const [W, H] = a.t.size
    const d = s.length
    const layers = s.layers ?? []
    const m = canvasLib()
    const canvas = m.createCanvas(W, H)
    const g = canvas.getContext('2d')
    const ground = await groundOf((s.film as Extract<Shot['film'], { kind: 'stage' }>).ground, [W, H], a)
    const byName = new Map(layers.filter((l) => l.name).map((l) => [l.name!, l]))
    const sprites = new Map<string, Sprite>()
    const evalAt = (l: Layer, key: string, t: number, i: number, dflt: unknown): unknown => {
        const k = index.get(l)?.[key]
        if (k === undefined) return dflt
        try {
            return fns[k]!(t, d, i, W, H)
        } catch (e) {
            throw new Error(`line ${l.line}: shot ${s.name}: ${key} {…} fails at ${t.toFixed(2)} s${l.each > 1 ? `, copy ${i}` : ''}: ${(e as Error).message}`)
        }
    }
    const num = (l: Layer, key: string, v: unknown, t: number, i: number): number => {
        const x = typeof v === 'number' ? v : Number(evalAt(l, key, t, i, 0))
        if (!Number.isFinite(x)) throw new Error(`line ${l.line}: shot ${s.name}: ${key} is ${x} at ${t.toFixed(2)} s${l.each > 1 ? `, copy ${i}` : ''}`)
        return x
    }
    const spriteOf = async (l: Layer, t: number, i: number): Promise<Sprite | null> => {
        const th = l.thing
        if (th.kind === 'rays' || th.kind === 'confetti' || th.kind === 'fill') return null
        const word = 'path' in th ? (typeof th.path === 'string' ? th.path : String(evalAt(l, 'path', t, i, ''))) : typeof th.text === 'string' ? th.text : String(evalAt(l, 'text', t, i, ''))
        // a cut out's crop may differ by copy: its nudge and head read at the start, for copy i
        const crop = th.kind === 'cutout' ? { nudge: [num(l, 'nudgeX', th.nudge[0], 0, i), num(l, 'nudgeY', th.nudge[1], 0, i)] as [number, number], head: num(l, 'head', th.head, 0, i) } : null
        const k = JSON.stringify([l.thing, word, l.shadow, crop])
        const got = sprites.get(k)
        if (got) return got
        let sp: Sprite
        if (th.kind === 'image' || th.kind === 'cutout') {
            const file = a.fileOf(word)
            if (!file || !existsSync(file)) throw new Error(`line ${l.line}: shot ${s.name}: layer ${th.kind} ${word}: no such file`)
            const img = th.kind === 'image' ? await loadImage(file) : await loadImage(await cutoutPng(file, { ...th, ...crop! }, join(a.cache, 'cutouts')))
            sp = th.kind === 'image' ? (framed(img, th, [W, H]) as Sprite) : { src: img, w: img.width, h: img.height }
            const sh = l.shadow ?? (th.kind === 'cutout' ? ([9, 11, 7, 0.38] as const) : null)
            if (sh) sp = withShadow(sp, sh)
        } else sp = paperThing(th, word, l.shadow, l.seed)
        sprites.set(k, sp)
        return sp
    }
    // a copy's place, from its own words: null when it does not show at t
    const place = (l: Layer, t: number, i: number): Placed | null => {
        const at = num(l, 'at', l.at, t, i)
        const until = l.until === null ? null : num(l, 'until', l.until, t, i)
        if (t < at || (until !== null && t >= until)) return null
        let x = l.pos ? num(l, 'x', l.pos[0], t, i) : l.on ? 0 : W / 2
        let y = l.pos ? num(l, 'y', l.pos[1], t, i) : l.on ? 0 : H / 2
        let sx = num(l, 'sx', l.scale[0], t, i)
        let sy = num(l, 'sy', l.scale[1], t, i)
        let rot = num(l, 'rot', l.rot, t, i)
        let alpha = num(l, 'alpha', l.alpha, t, i)
        if (l.in) {
            const k = (t - at) / l.in.seconds
            const kind = l.in.kind
            if (kind === 'pop' || kind === 'grow') {
                const z = kind === 'pop' ? back(k) : ease(k)
                sx *= z
                sy *= z
            } else if (kind === 'rise') y += (1 - Math.min(1, back(k))) * H * 0.46
            else if (kind === 'drop') y -= (1 - ease(k)) * (y + H * 0.3)
            else if (kind === 'fade') alpha *= ease(k)
            else if (kind === 'slam') {
                const z = 1 + 1.4 * (1 - ease(k))
                sx *= z
                sy *= z
            }
        }
        if (l.out && until !== null) {
            const k = clamp((until - t) / l.out.seconds)
            const kind = l.out.kind
            if (kind === 'fade') alpha *= k
            else if (kind === 'shrink') {
                sx *= ease(k)
                sy *= ease(k)
            } else if (kind === 'sink') y += easeIn(1 - k) * (H + 200 - y)
            else if (kind === 'fly') {
                const f = easeIn(1 - k)
                x += f * 300 * (rnd(l.seed, i) < 0.5 ? -1 : 1)
                y -= f * 900
                rot += f * 90
            }
        }
        const boil = num(l, 'boil', l.boil, t, i)
        if (boil) rot += (rnd('boil', l.seed, i, Math.floor(t * 12)) * 2 - 1) * boil
        if (l.hop) {
            const p = num(l, 'hopP', l.hop[0], t, i)
            const amp = num(l, 'hopA', l.hop[1], t, i)
            if (p > 0 && amp) y += -Math.abs(Math.sin((t / p) * Math.PI)) * amp
        }
        if (alpha <= 0.004 || sx === 0 || sy === 0) return null
        return { x, y, sx, sy, rot, alpha: Math.min(1, alpha), reveal: clamp(num(l, 'reveal', l.reveal, t, i)) }
    }
    const n = Math.max(1, Math.round(d * rate))
    const enc = encoder(out, [W, H], rate, a.t.fps)
    try {
        for (let k = 0; k < n; k++) {
            const t = k / rate
            g.setTransform(1, 0, 0, 1, 0, 0)
            g.globalAlpha = 1
            g.drawImage(ground, 0, 0)
            const placed = new Map<Layer, (Placed | null)[]>()
            for (const l of layers) placed.set(l, Array.from({ length: l.each }, (_, i) => place(l, t, i)))
            for (const l of layers) {
                const parent = l.on ? byName.get(l.on)! : null
                for (let i = 0; i < l.each; i++) {
                    const p = placed.get(l)![i]
                    if (!p) continue
                    const pp = parent ? (placed.get(parent)![parent.each > 1 ? Math.min(i, parent.each - 1) : 0] ?? null) : null
                    if (parent && !pp) continue
                    const th = l.thing
                    const sp = th.kind === 'fill' || th.kind === 'rays' || th.kind === 'confetti' ? null : await spriteOf(l, t, i)
                    g.save()
                    g.setTransform(1, 0, 0, 1, 0, 0)
                    if (l.clip) {
                        g.beginPath()
                        g.rect(...l.clip)
                        g.clip()
                    }
                    g.globalAlpha = p.alpha * (pp?.alpha ?? 1)
                    // a child rides its parent's place, turn and scale, never its mirror: its words read the right way
                    if (pp) {
                        g.translate(pp.x, pp.y)
                        g.rotate((pp.rot * Math.PI) / 180)
                        g.scale(pp.sx, pp.sy)
                    }
                    if (th.kind === 'fill') {
                        g.setTransform(1, 0, 0, 1, 0, 0)
                        g.fillStyle = th.color
                        g.fillRect(0, 0, W, H)
                    } else if (th.kind === 'rays') rays(g, p.x, p.y, t, th, Math.max(W, H) * 1.4)
                    else if (th.kind === 'confetti') confetti(g, t - num(l, 'at', l.at, t, i), th, [W, H], `${l.seed}:${i}`)
                    else if (sp && sp.w * p.reveal >= 0.5) {
                        g.translate(p.x, p.y)
                        g.rotate((p.rot * Math.PI) / 180)
                        g.scale(p.sx * (l.flip ? -1 : 1), p.sy)
                        const w = sp.w * p.reveal
                        g.drawImage(sp.src as Image, 0, 0, w, sp.h, -l.anchor[0] * sp.w, -l.anchor[1] * sp.h, w, sp.h)
                    }
                    g.restore()
                }
            }
            await enc.write(canvas.data())
        }
        await enc.done()
    } catch (e) {
        enc.kill()
        throw e
    }
}

/** the ground, drawn once: a picture cropped to fill the frame, a paper with its grain, or the card's colour */
async function groundOf(gr: StageGround, [W, H]: readonly [number, number], a: StageInput): Promise<import('@napi-rs/canvas').Canvas> {
    const m = canvasLib()
    if ('paper' in gr) return paperGround(gr.paper, [W, H])
    const c = m.createCanvas(W, H)
    const g = c.getContext('2d')
    if ('card' in gr) {
        g.fillStyle = a.card
        g.fillRect(0, 0, W, H)
        return c
    }
    const file = a.fileOf(gr.image)
    if (!file) throw new Error(`shot ${a.shot.name}: film stage ${gr.image}: no such file`)
    const img = await loadImage(file)
    const k = Math.max(W / img.width, H / img.height)
    const w = Math.round(img.width * k)
    const h = Math.round(img.height * k)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h)
    return c
}

/** ffmpeg fed raw drawings at `rate` a second, writing the cut's rate; a part file renamed when it is whole */
function encoder(out: string, [W, H]: readonly [number, number], rate: number, fps: number): { write(b: Uint8Array): Promise<void>; done(): Promise<void>; kill(): void } {
    const part = `${out}.${process.pid}.part.mp4`
    const args = ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(rate), '-i', '-', '-vf', `fps=${fps}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', part]
    const p = Bun.spawn(['nice', '-n', '10', 'ffmpeg', ...args], { stdin: 'pipe', stdout: 'ignore', stderr: 'pipe' })
    return {
        async write(b) {
            p.stdin.write(b)
            await p.stdin.flush()
        },
        async done() {
            await p.stdin.end()
            const [code, err] = await Promise.all([p.exited, new Response(p.stderr).text()])
            if (code !== 0 || !existsSync(part)) {
                rmSync(part, { force: true })
                throw new Error(`ffmpeg → ${out}: ${err.trim().split('\n').slice(-4).join('\n') || `exit ${code}`}`)
            }
            renameSync(part, out)
        },
        kill() {
            p.kill()
            rmSync(part, { force: true })
        },
    }
}
