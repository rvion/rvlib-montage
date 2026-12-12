# rvlib-montage

**A video from a text file.** Write the shots, titles, cuts and music of a video in a `.trailer` file; `rvlib-montage` films each shot once, draws the titles, composes the score, mixes and stitches an mp4. Edit one line and only what that line touches is made again.

![the example below, rendered](docs/hello.gif)

```
trailer hello
size 1280x720
fps 30
thumbnail hello-thumbnail.png
endcard hello-endcard.png

score tempo 110 reverb 2 0.25
track sub sub volume 0.8
track pad pad volume 0.7
track lead pluck volume 0.6
track kick kick
drums k=kick h=hat
code
  const CH = 'Am7 | Fmaj7 | C | G'
  const CH2 = `${CH} | ${CH}`
  const LEAD = 'A4/2 C5/2 E5/2 G5/2 E5/2 C5/2 A4/4 | F4/2 A4/2 C5/2 E5/2 C5/4 A4/4 | E4/2 G4/2 C5/2 E5/2 G5/4 E5/4 | D5/2 B4/2 G4/2 B4/2 D5/8'

section open 4bars
  play pad voice(CH, 1, 64)
  play kick rep('h - h - h - h - ', 8)
  play lead mel(LEAD)
shot hello 4bars
  film card
  title "rvlib-montage\na video from a text file" style logo
  cut dip-black 0.4s

section drop 8bars
  play * ({ sub: bass(CH2, 'octave', 2), kick: rep('k - h - k - h - ', 16) })
  play pad voice(CH2, 1, 64)
  play lead mel(`${LEAD} | ${LEAD}`)
shot bars 4bars
  film run "ffmpeg -loglevel error -f lavfi -i testsrc2=s={w}x{h}:r={fps}:d={seconds} -pix_fmt yuv420p {out}"
  title "Shots, *titles*, cuts" style line
  cut fade 0.4s
shot split 4bars
  film split bars,rings
  title "and music written beside them" style caption

footage rings 4bars
  film run "ffmpeg -loglevel error -f lavfi -i mandelbrot=s={w}x{h}:r={fps} -t {seconds} -pix_fmt yuv420p {out}"
```

```sh
rvlib-montage examples/hello        # → examples/hello/out/hello.mp4, hello.strip.png, hello.montage.md
```

Every build also writes a strip, the middle frame of every shot on one picture, to read a cut at a glance:

![the strip of the example](docs/hello-strip.png)

## Install

You need [Bun](https://bun.sh) 1.3 or later and `ffmpeg` on the PATH.

```sh
bun add -g rvlib-montage            # the command, anywhere
bun add rvlib-montage               # the engine, in a program
```

## The commands

| command | what it does |
|---|---|
| `rvlib-montage [file\|folder]` | build: film what is missing, stitch, write the mp4, the strip and the montage page. `--refilm [a,b]`, `--final` (x264), `--variant <v>`, `--draft` (half size), `--mock` (placeholders for shots not filmed yet), `--profile` |
| `rvlib-montage check [file]` | parse and check: every error at its line, the timeline, each take's state, in about 0.1 s |
| `rvlib-montage shot <name> [file]` | one shot alone with its titles, and its nine frames on one png |
| `rvlib-montage section <name> [file]` | one section with its window of the sound |
| `rvlib-montage score [file]` | the score alone: a wav, its waveform over its spectrum, the score as General MIDI |
| `rvlib-montage levels [file]` | each section's mean and peak in the built video |
| `rvlib-montage clip <from> [<to>] [file]` | a passage with its sound; `--version v3` cuts the same passage of a kept version |
| `rvlib-montage keep v<n> [file]` | keep the built cut as a version: its text, video, strip and every take |
| `rvlib-montage footage <a,b> [file]` | the take file of each shot |
| `rvlib-montage watch [file]` | build again after each save |
| `rvlib-montage prune [--dry]` | trim the cache to what the cuts use |
| `rvlib-montage sound voice\|sfx\|music\|midi\|measure\|gm\|credits` | the sound makers a cut's sound words run |

No file: the one `.trailer` under `trailer/<name>/`. A folder: its `main.trailer`. Outputs land in `out/` beside the file, with a `.gitignore` of their own. The cache lives in `.montage/cache/` of the repo.

## Project config

One file at the repo root, `montage.config.ts`, holds what a project adds: its brand, title styles, voices, its own shot kinds and its own commands. Every cut of the repo reads it; `rvlib-montage --help` lists what it adds.

```ts
import { defineMontage } from 'rvlib-montage'

export default defineMontage({
    brand: { name: 'Pong', palette: { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' }, look: { font: { family: 'Fredoka', weight: 700 } } },
    styles: { hero: 'size 96 color #fff in rise out fade' },
    voice: 'narrator',
    voices: {
        narrator: { eleven: 'TX3LPaxmHKxFdv7VOQHJ', stability: 0.5 },
        guide: { design: 'a warm, clear narrator, close to the microphone', line: 'Every story starts somewhere.', seed: 7, comfy: 'my-modules' },
    },
    elevenKey: ['op', 'read', 'op://dev/elevenlabs/key'],
    films: {
        'app tour': { film: 'clip', run: 'bun scripts/tour.ts --out {out} --seconds {seconds} {args}' },
        'flat color': { film: 'still', words: { color: { type: 'word', arg: 1 } }, run: async (t) => { /* write t.out at t.size */ } },
    },
    commands: { publish: { description: 'upload the last build', run: 'bun scripts/publish.ts' } },
})
```

| key | what it gives |
|---|---|
| `brand` | the name, palette and `look` every cut wears: the card's ground, title colours, face, logo, a short's lockup |
| `styles` | title styles by name: `title "…" style hero` |
| `voice`, `voices` | the voice every `voice "<line>"` reads, and the others for `voice "<line>" by <name>`: an ElevenLabs id (`eleven`, with `stability`, `similarity`, `speed`, `model`), a clip comfy-ts clones (`clone`), a voice comfy-ts designs (`design`, `line`, `seed`, `comfy`), or your own takes (`record`). A line is made once and kept by its words and its voice |
| `comfy`, `elevenKey` | the comfy-ts module folder the free generators run; the argv that prints the ElevenLabs key (`ELEVENLABS_API_KEY` wins) |
| `films` | shot kinds of the project: `film app tour <words>` runs the command (marks `{out}` `{seconds}` `{w}` `{h}` `{fps}` `{args}`) or the function, which writes `out`. `words` types each word at its line; `version` films every take of the kind again |
| `commands` | `rvlib-montage <name> [args]`: a command or a function |
| `trailer` | the unit's hooks: sounds by id, the paths a take's world is, content checks, a line's own take (see Embedding it) |
| `guard` | a function over the cut's public words, each refusal a line |

A project CLI still works: the `cli` script of `package.json` answers `<cli> commands --json` with its film rows, and a kind of the config wins on the same name.

## The language

```
# a comment, on its own line or after the words
trailer launch
size 1280x720
fps 30
music assets/theme.mp3 from 2s fade-out 1s

shot open 2.5s
  film card
  title "Pong\nfree in your browser" style logo
  cut dip-black 0.5s

shot rally 3s
  film clip assets/rally.mp4
  title "Two paddles, one *ball*" style line
  sfx assets/hit.wav at 1.2s
  cut fade 0.4s
```

**The header.** `trailer <name>`, `size WxH`, `fps`, `thumbnail <image>` (the image the video opens on, required for a build that ships), `endcard <image>` or `endcard none` (the image a landscape video ends on), `music <file> [from] [fade-in] [fade-out] [volume] [variant <name>]`, `duck <dB>`, `master <n> LUFS` (the mix's loudness), `fade-in`, `cuts keep time`, `vertical` (a short at 1080x1920), `band "<text>" [over]`, `watermark [<image>] ["<words>"] [corner] [from <shot>] [to <shot>]`, and the score's `score`, `track`, `drums`, `code`.

**A shot.** `shot <name> <length>`, then one `film` line and any of:

- `title "<text>" [at] [for] [style] [place top|middle|bottom] [in] [out]`; `*word*` is drawn in the accent, `\n` breaks a line. Styles: `logo`, `big`, `caption` (the default), `corner`, `line`, `short`, and any style your brand names.
- `sfx <file|"prompt"> [at] [volume]`, `voice file <path>` or `voice "<line>"`, `music <file|none> [from] [fade-in] [fade-out] [volume]`
- `cut <kind> [<time>]`: `hard`, `fade`, `dip-black`, `dip-white`, and more
- `starts on <section|mark> [+|-<time>]`, `from <time>`, `push <zoom>`, `frame <factor> [at x,y]`, `lift <gamma>`, `shake`, `flash`, `progress "<a>|<b>" every <time>`

**Film lines.**

| line | what films |
|---|---|
| `clip <video>` | the file itself |
| `image <picture>` | the picture, held for the shot |
| `card` | the brand's ground, for a title or an end card |
| `run "<command>" [still] [reads <file>,…]` | any command that writes `{out}`; marks `{seconds}`, `{w}`, `{h}`, `{fps}`; a take, filmed once |
| `grid <a>,<b>,… [pop <time>]` | up to nine takes in one frame |
| `split <a>,<b>[,<c>] [angle <deg>] [slide <time>]` | two or three takes cut by slanted seams |
| `url <route>`, `page <route>` | a page of an app, when the host films pages |
| `<words>` | a film row of the project's own CLI: `<cli> <words> --out <file> --seconds <n>` |

A `footage <name> <length>` block is filmed like a shot and never cut in: a grid or a split reads it.

**Times.** `1.5s`, `400ms`, `0:04`, and under a tempo `2bars`, `1beat`, `1bar+2beats`.

**The score.** Music composed in the file, beside the shots it scores. `section <name> <length> [tempo]` holds `play <track> <expression>` lines, TypeScript over the `code` block's helpers (`bass`, `voice`, `mel`, `rep`, `chords`, `gm`); a shot that starts a section lands on it, and `mark <name> at <time>` names a moment a title, an sfx or a cut lands on. The synth renders it offline, and `rvlib-montage score` lets you hear and see it alone.

**A take films once.** A take is keyed on its film line, its recipe files and the git tree it shows. It films again on `--refilm`, never in silence; a take of an older tree stays, and the timeline says what moved.

## Embedding it

A program sets a host once, before it builds: where the engine caches, the brand, the guard over a cut's public words, a recorder, a browser that films pages, a plan of who films what. Each hook has a default, so the engine runs alone.

```ts
import { setHost, load, build, trailerFile } from 'rvlib-montage'

setHost({ cacheDir: (root) => `${root}/.cache/video`, loadBrand: async () => ({ name: 'Pong', palette: { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' } }) })
const l = await load(trailerFile(undefined, root, root), root)
await build(l, { refilm: null, final: false, say: console.log, cwd: root })
```

A repo plugs its own words in with one unit, `trailer({ sound, stamp, check, take, states, page })`, returned by the host's `loadUnit`: sounds resolved by id, the paths a take's world is, content checks, a film line's own take.

## License

MIT
