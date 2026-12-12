// draws docs/words/wrap-<kind>.png and docs/words/film-cast.png: each envelope over a plain panel, and a terminal
// typing, from one neutral cut built by the engine itself (examples/envelopes/demo.cast, half a minute or so)
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { COVER_FRAMES, parseTrailer, starts } from '../src/grammar.ts'
import { WRAP_DOCS } from '../src/language.ts'

const ROOT = join(import.meta.dir, '..')
const W = 480
const H = 270
const FPS = 25
const TW = 128
const dir = join(ROOT, '.montage', 'envelopes')
const outDir = join(ROOT, 'docs', 'words')
mkdirSync(dir, { recursive: true })
mkdirSync(outDir, { recursive: true })

const kinds = Object.keys(WRAP_DOCS)
const lines = ['trailer envelopes', `size ${W}x${H}`, `fps ${FPS}`, 'thumbnail panel.png', 'endcard none', '']
kinds.forEach((k) => lines.push(`shot ${k} 1s`, '  film stage paper #fad28c', '  layer label "Hello" size 40', `  wrap ${k}`))
lines.push('shot cast 3s', `  film cast ${join(ROOT, 'examples/envelopes/demo.cast')} speed 1.6 idle 0.4s`)
const text = `${lines.join('\n')}\n`
const file = join(dir, 'envelopes.trailer')
writeFileSync(file, text)
// the start image: any picture of the frame's size
Bun.spawnSync(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x2b3a67:s=${W}x${H}`, '-frames:v', '1', join(dir, 'panel.png')])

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
const video = join(dir, 'out', 'envelopes.mp4')

/** n frames from `t0` over `span` seconds, side by side, as one png */
function strip(stem: string, t0: number, span: number, n: number): void {
    const frames = Array.from({ length: n }, (_, k) => COVER_FRAMES + Math.round((t0 + (n === 1 ? 0 : (span * k) / (n - 1))) * FPS))
    const pick = frames.map((f) => `eq(n\\,${f})`).join('+')
    run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-vf', `select='${pick}',scale=${n === 1 ? TW * 2 : TW}:-2,tile=${n}x1:padding=2:color=white`, '-frames:v', '1', join(outDir, `${stem}.png`)])
}
kinds.forEach((k) => strip(`wrap-${k}`, at(k) + 0.5, 0, 1))
strip('film-cast', at('cast') + 0.3, 2.4, 5)
console.log(`drew ${kinds.length + 1} strips in docs/words/`)
