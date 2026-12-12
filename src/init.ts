// `rvlib-montage init [name]`: a first film that renders at once, offline, in seconds. It writes
// `trailer/<name>/main.trailer` (a card, a take a command films, a split, a score), a `montage.config.ts` when the repo
// has none, then makes the cut's start and end images with the thumbnail recipes, so the next command builds it
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

type Say = (line: string) => void

const NAME = /^[a-z][a-z0-9-]*$/

/** the first cut: every part of it made on this machine with ffmpeg and the score synth */
export const firstCut = (name: string, title: string): string => `# ${title}: a first film. Edit a line, run rvlib-montage again: only what the line touches is made again
trailer ${name}
size 1280x720
fps 30
# the image the video opens on and the one it ends on: rvlib-montage thumbnail makes them (README, Thumbnails)
thumbnail main-thumbnail.jpg
endcard main-endcard.png

score tempo 110 reverb 2 0.25
track sub sub volume 0.8
track pad pad volume 0.7
track lead pluck volume 0.6
track kick kick
drums k=kick h=hat
code
  const CH = 'Am7 | Fmaj7 | C | G'
  const CH2 = \`\${CH} | \${CH}\`
  const LEAD = 'A4/2 C5/2 E5/2 G5/2 E5/2 C5/2 A4/4 | F4/2 A4/2 C5/2 E5/2 C5/4 A4/4 | E4/2 G4/2 C5/2 E5/2 G5/4 E5/4 | D5/2 B4/2 G4/2 B4/2 D5/8'

section open 4bars
  play pad voice(CH, 1, 64)
  play kick rep('h - h - h - h - ', 8)
  play lead mel(LEAD)
shot hello 4bars
  film card
  title "${title}\\na video from a text file" style logo
  cut dip-black 0.4s

section drop 8bars
  play * ({ sub: bass(CH2, 'octave', 2), kick: rep('k - h - k - h - ', 16) })
  play pad voice(CH2, 1, 64)
  play lead mel(\`\${LEAD} | \${LEAD}\`)
shot bars 4bars
  film run "ffmpeg -loglevel error -f lavfi -i testsrc2=s={w}x{h}:r={fps}:d={seconds} -pix_fmt yuv420p {out}"
  title "Shots, *titles*, cuts" style line
  cut fade 0.4s
shot split 4bars
  film split bars,rings
  title "and music written beside them" style caption

footage rings 4bars
  film run "ffmpeg -loglevel error -f lavfi -i mandelbrot=s={w}x{h}:r={fps} -t {seconds} -pix_fmt yuv420p {out}"
`

/** the project's config: typed when rvlib-montage is installed in the repo, read as it is when it is not */
export const firstConfig = (title: string): string => `// what this project adds to every cut: README, Project config. Typed once rvlib-montage is in the repo (bun add -d rvlib-montage)
import type { MontageConfig } from 'rvlib-montage'

export default {
    brand: { name: ${JSON.stringify(title)}, tagline: 'a video from a text file', palette: { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' } },
    styles: { hero: 'size 96 in rise out fade' },
    thumbnails: {
        // the start image: the bars shot as a card beside the name
        default: { from: 'card', shot: 'bars' },
    },
} satisfies MontageConfig
`

export async function initVerb(w: { root: string; cwd: string; say: Say }, o: { name?: string }): Promise<number> {
    const name = o.name ?? 'hello'
    if (!NAME.test(name)) throw new Error(`init ${name}: a film's name is lowercase letters, digits and -`)
    const dir = join(w.root, 'trailer', name)
    const cut = join(dir, 'main.trailer')
    if (existsSync(cut)) throw new Error(`${relative(w.cwd, cut)} is there already: init writes a first film, never over one`)
    const title = name.replace(/(^|-)([a-z])/g, (_, s: string, c: string) => `${s ? ' ' : ''}${c.toUpperCase()}`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(cut, firstCut(name, title))
    w.say(`wrote ${relative(w.cwd, cut)}`)
    const { configFile, forgetConfig } = await import('./config.ts')
    if (!configFile(w.root)) {
        writeFileSync(join(w.root, 'montage.config.ts'), firstConfig(title))
        forgetConfig(w.root)
        w.say(`wrote ${relative(w.cwd, join(w.root, 'montage.config.ts'))}`)
    } else w.say(`kept ${relative(w.cwd, configFile(w.root)!)}: the film wears its brand`)
    const { thumbnailVerb } = await import('./thumbnail/verb.ts')
    const file = relative(w.cwd, cut)
    if ((await thumbnailVerb(w, { file })) !== 0) return 1
    if ((await thumbnailVerb(w, { recipe: 'endcard', file })) !== 0) return 1
    w.say(`next: rvlib-montage ${relative(w.cwd, dir) || '.'}   (builds out/${name}.mp4 in a few seconds)`)
    return 0
}
