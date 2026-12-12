// writes the README's language and embedding parts from src/language.ts; `--strips` also draws docs/words/*.png, the
// frames of every cut, title style and move, from one neutral cut built by the engine itself (a minute or so)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { COVER_FRAMES, type CutKind, parseTrailer, starts } from '../src/grammar.ts'
import { CUT_DOCS, cutExample, MOVE_DOCS, moveExample, readmeWith, STYLE_DOCS } from '../src/language.ts'
import type { MoveKind } from '../src/motion.ts'

const ROOT = join(import.meta.dir, '..')
const readme = join(ROOT, 'README.md')
const before = readFileSync(readme, 'utf8')
const after = readmeWith(before)
if (after !== before) writeFileSync(readme, after)
console.log(after === before ? 'README.md: up to date' : 'README.md: written')
if (!process.argv.includes('--strips')) process.exit(0)

const W = 480
const H = 270
const FPS = 25
/** frames a strip shows, each this wide */
const N = 5
const TW = 128
const dir = join(ROOT, '.montage', 'language')
const outDir = join(ROOT, 'docs', 'words')
mkdirSync(dir, { recursive: true })
mkdirSync(outDir, { recursive: true })

/** a plain panel and its letter: two shots a cut is easy to read between */
function panel(file: string, bg: string, ink: string, letter: string, shape: 'circle' | 'square'): void {
    const c = createCanvas(W, H)
    const g = c.getContext('2d')
    g.fillStyle = bg
    g.fillRect(0, 0, W, H)
    g.fillStyle = ink
    if (shape === 'circle') {
        g.beginPath()
        g.arc(W * 0.27, H / 2, H * 0.26, 0, Math.PI * 2)
        g.fill()
    } else g.fillRect(W * 0.6, H * 0.24, H * 0.52, H * 0.52)
    g.font = `900 ${H * 0.5}px Helvetica, Arial, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(letter, shape === 'circle' ? W * 0.68 : W * 0.32, H / 2)
    writeFileSync(join(dir, file), c.toBuffer('image/png'))
}
panel('a.png', '#2b3a67', '#fbf5ea', 'A', 'circle')
panel('b.png', '#ffb547', '#1d1b2e', 'B', 'square')

// one cut: a shot a cut, A and B in turn, then a shot a style and a shot a move over the card
const cuts = Object.keys(CUT_DOCS) as CutKind[]
const styles = Object.entries(STYLE_DOCS).map(([k, d]) => [k, d.example!] as const)
const moves = Object.keys(MOVE_DOCS) as MoveKind[]
const MOVE_S = 0.8
const lines = ['trailer words', `size ${W}x${H}`, `fps ${FPS}`, 'thumbnail a.png', 'endcard none', '']
// each cut from A to B, a hard cut back to the next A
cuts.forEach((k, i) => lines.push(`shot c${i} 1.2s`, '  film image a.png', `  ${cutExample(k)}`, `shot d${i} 1.2s`, '  film image b.png'))
styles.forEach(([, ex], i) => lines.push(`shot s${i} 1s`, '  film card', `  ${ex}`))
moves.forEach((m, i) => lines.push(`shot m${i} 1.6s`, '  film card', `  ${moveExample(m).replace(`in ${m}`, `in ${m}${m === 'none' ? '' : ` ${MOVE_S}s`}`)} style big size 300 place middle`))
const text = `${lines.join('\n')}\n`
const file = join(dir, 'words.trailer')
writeFileSync(file, text)

const p = parseTrailer(text)
if (p.errors.length) throw new Error(p.errors.map((e) => `${e.line}: ${e.message}`).join('\n'))
const st = starts(p.trailer)
const at = (name: string): number => st[p.trailer.shots.findIndex((s) => s.name === name)]!

const run = (cmd: string[], cwd = ROOT): void => {
    const r = Bun.spawnSync(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' })
    if (r.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed`)
}
console.log('building the neutral cut…')
run(['bun', join(ROOT, 'src/cli.ts'), file], dir)
const video = join(dir, 'out', 'words.mp4')

/** N frames from `t0` over `span` seconds, side by side, as one png */
function strip(stem: string, t0: number, span: number, n = N): void {
    const times = Array.from({ length: n }, (_, k) => t0 + (n === 1 ? 0 : (span * k) / (n - 1)))
    // the video opens on its start image for COVER_FRAMES frames before the cut's own first one
    const frames = times.map((t) => COVER_FRAMES + Math.min(Math.round(t * FPS), Math.round(t0 * FPS + span * FPS)))
    const pick = frames.map((f) => `eq(n\\,${f})`).join('+')
    run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-vf', `select='${pick}',scale=${n === 1 ? TW * 2 : TW}:-2,tile=${n}x1:padding=2:color=white`, '-frames:v', '1', join(outDir, `${stem}.png`)])
}
cuts.forEach((k, i) => {
    const s = p.trailer.shots[2 * i]!.cut.seconds
    // the cut runs from the next shot's start for its length; a hard cut shows the frame before and after
    const t = at(`d${i}`)
    if (s === 0) strip(`cut-${k}`, t - 1 / FPS, 1 / FPS, 2)
    else strip(`cut-${k}`, t, s)
})
styles.forEach(([k], i) => strip(`style-${k}`, at(`s${i}`) + 0.8, 0, 1))
moves.forEach((m, i) => strip(`move-${m}`, at(`m${i}`), MOVE_S + 0.1))
console.log(`drew ${cuts.length + styles.length + moves.length} strips in docs/words/`)
