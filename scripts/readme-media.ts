// the README's pictures, from examples/tour: `bun scripts/readme-media.ts` builds the cut, then writes docs/readme/
// the gif, one frame per feature, and a card start image drawn with a brand made for the README alone;
// `--chimeron <mp4>` writes the « Made with montage » pictures instead (below)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const out = join(root, 'docs/readme')
const mp4 = join(root, 'examples/tour/out/tour.mp4')
mkdirSync(out, { recursive: true })

const run = (cmd: string[]): void => {
    const p = Bun.spawnSync(cmd, { cwd: root, stdout: 'inherit', stderr: 'inherit' })
    if (p.exitCode !== 0) throw new Error(`failed: ${cmd.join(' ')}`)
}
const cli = join(root, 'src/cli.ts')
const webp = (src: string, at: number, width: number, name: string): void =>
    run(['ffmpeg', '-v', 'error', '-y', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', `scale=${width}:-1:flags=lanczos`, '-c:v', 'libwebp', '-quality', '86', join(out, name)])

// `--chimeron <mp4>`: the « Made with montage » pictures alone, from the video of Chimeron's trailer (ormeval-1 v35),
// at its shots' times: the gif is the combo then the logo, the two shots the README's excerpt writes
const chimeronAt = process.argv.indexOf('--chimeron')
if (chimeronAt >= 0) {
    const src = process.argv[chimeronAt + 1]
    if (!src) throw new Error('usage: bun scripts/readme-media.ts --chimeron <the cut mp4>')
    const segments = [[102.7, 3.2], [160.3, 4.2]]
    const trims = segments.map(([at, len], i) => `[0:v]trim=start=${at}:duration=${len},setpts=PTS-STARTPTS[s${i}]`).join(';')
    const joined = `${segments.map((_, i) => `[s${i}]`).join('')}concat=n=${segments.length}:v=1:a=0`
    run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-filter_complex', `${trims};${joined},fps=10,scale=520:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, join(out, 'chimeron.gif')])
    const frames: Record<string, number> = { region: 52.5, looks: 78, games: 132, logo: 162 }
    for (const [name, at] of Object.entries(frames)) webp(src, at, 640, `chimeron-${name}.webp`)
    process.exit(0)
}

run(['bun', cli, 'examples/tour'])

// 560 wide at 12 a second (the stage draws 12), one palette for the whole cut: under 4 MB
run(['ffmpeg', '-v', 'error', '-y', '-i', mp4, '-vf', 'fps=12,scale=560:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', join(out, 'tour.gif')])
run(['ffmpeg', '-v', 'error', '-y', '-i', join(root, 'examples/tour/out/tour.strip.png'), '-vf', 'scale=1600:-1:flags=lanczos', '-c:v', 'libwebp', '-quality', '86', join(out, 'strip.webp')])

// a frame of the cut for each thing it can do, at the cut's time
const frames: Record<string, number> = { terminal: 7.0, stage: 11.05, browser: 13.55, phone: 15.85 }
for (const [name, at] of Object.entries(frames)) webp(mp4, at, 800, `${name}.webp`)

// the card recipe needs a brand: one in a folder of its own, passed as the root
const brandRoot = mkdtempSync(join(tmpdir(), 'montage-readme-'))
try {
    writeFileSync(join(brandRoot, 'montage.config.ts'), `export default { brand: { name: 'rvlib-montage', palette: { bg: '#0b2423', accent: '#2ec4bf', ink: '#f2fbfa' } } }\n`)
    const card = join(brandRoot, 'card.jpg')
    run(['bun', cli, 'thumbnail', 'card', 'examples/tour/main.trailer', '--root', brandRoot, '--shot', 'stage', '--at', '3', '--title', 'Ada says hello', '--line', 'a shot the engine draws', '--chip', 'bun add -g rvlib-montage', '--out', card])
    run(['ffmpeg', '-v', 'error', '-y', '-i', card, '-vf', 'scale=800:-1:flags=lanczos', '-c:v', 'libwebp', '-quality', '86', join(out, 'thumbnail.webp')])
} finally {
    rmSync(brandRoot, { recursive: true, force: true })
}
