<p align="center">
  <img src="docs/readme/banner.svg" alt="rvlib-montage: a video from a text file" width="100%" />
</p>

<p align="center">
  Write a video as text: its shots, titles, cuts and music in one <code>.trailer</code> file.<br/>
  One command films each shot, draws the titles, mixes the sound and writes the mp4.
</p>

<p align="center">
  <img src="docs/readme/tour.gif" alt="the tour example: a title card, a terminal typing a .trailer, a drawn paper shot, a page in a browser, a phone" width="560" />
</p>

<p align="center">
  <a href="#start">Start</a> · <a href="#what-it-can-do">What it can do</a> · <a href="#made-with-montage">Made with montage</a> · <a href="#the-commands">Commands</a> · <a href="#project-config">Config</a> · <a href="#the-language">The language</a> · <a href="#embedding-it">Embedding it</a>
</p>

Every frame of this GIF comes from one text file, [`examples/tour/main.trailer`](examples/tour/main.trailer), and one command, `rvlib-montage examples/tour`. There is no editor and no timeline to drag. You change a line and build again, and only what that line touches is made again: the rest comes from the cache.

## The smallest film

[`examples/tour/terminal/hi.trailer`](examples/tour/terminal/hi.trailer), the file the terminal of the GIF types:

```
trailer hi
thumbnail hi-thumbnail.jpg
endcard none

shot hello 3s
  film stage paper #fad28c
  title "Hello, *world*"

shot bye 2s
  film card
  title "made from *text*" style logo
```

```sh
rvlib-montage check hi.trailer      # every error at its line, and the timeline, in about 0.01 s
rvlib-montage hi.trailer            # → out/hi.mp4, out/hi.strip.png, out/hi.montage.md
```

Each build also writes a strip, the middle frame of each shot on one picture, so you can read a cut at a glance:

![the strip of the tour example](docs/readme/strip.webp)

## What it can do

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/readme/stage.webp" alt="a paper cut out of a person with a name badge, a speech bubble, a DONE stamp and confetti, on rays" /><br/>
<b>Draw a shot.</b> <code>film stage</code> puts paper cut outs, labels, stamps, bubbles, badges, notes, rays and confetti on a ground, each with its place and its motion. <code>layer cutout photo.jpg lift</code> lifts the subject out of any photo first. A value can be a <code>{TypeScript}</code> expression over the time. <a href="#the-stage">The stage</a>
</td>
<td width="50%" valign="top">
<img src="docs/readme/terminal.webp" alt="a terminal window: cat of a .trailer, then rvlib-montage check prints the timeline" /><br/>
<b>Film a terminal.</b> <code>film cast</code> replays an asciicast, or records a script for real in a pty each time the take films, typed with a human rhythm. <code>rvlib-montage cast</code> keeps a recording as a file. <a href="#envelopes-and-terminals">Terminals</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/readme/browser.webp" alt="a paper page about pricing, in a browser window with its address bar" /><br/>
<b>Wrap a shot.</b> <code>wrap browser</code>, <code>wrap window</code> and <code>wrap phone</code> show any shot in a Chrome like window, a desktop window or a phone. <code>film url</code> films a web page with the machine's Chrome. <a href="#envelopes-and-terminals">Envelopes</a>
</td>
<td width="50%" valign="top">
<img src="docs/readme/phone.webp" alt="the same paper look in a phone, a name badge and a speech bubble" /><br/>
<b>Titles and cuts.</b> Six title styles, twelve moves, 64 cuts from a plain fade to a whip pan, a glitch or a light leak, each shown frame by frame in <a href="#cuts">Cuts</a> and <a href="#titles">Titles</a>. <code>*word*</code> takes the accent colour.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/readme/thumbnail.webp" alt="a start image: the words Ada says hello beside a tilted frame of the paper shot" /><br/>
<b>The start image.</b> A feed shows a video's first frame, so each build opens on its thumbnail. <code>rvlib-montage thumbnail card</code> draws one from a frame of a shot; a project keeps its own recipes, so its videos look like one family. <a href="#thumbnails-the-first-frame-and-the-last">Thumbnails</a>
</td>
<td width="50%" valign="top">

```
defaults voice by narrator at 0.35s
voice "Every story starts with a coin."
title "the *coin*" at "a coin"+0.2s
sfx kaching at "a coin"
sfx pop at 0.25s every 0.12s times 9
music assets/theme.mp3 fade-in 0.5s

score tempo 110 reverb 2 0.25
track lead pluck volume 0.6
section open 4bars
  play lead mel('A4/2 C5/2 E5/2 G5/2')
```

<b>Voices and music.</b> A line read by an ElevenLabs voice or one that <a href="https://www.npmjs.com/package/comfy-ts">comfy-ts</a> designs, a recorded take made clean, music from a file or a prompt, or a score written in TypeScript beside the shots. A title, a sound or a layer lands on the words a voice says, so a new take moves every beat with it. Twelve sounds the engine draws itself (<code>pop</code>, <code>kaching</code>, <code>whoosh</code>…), a run of them in one line, and <code>defaults</code> that write a word once for every shot. The mix ducks the music under each voice. <a href="#beats-on-spoken-words">Beats on words</a> · <a href="#sound-effects">Sounds</a> · <a href="#the-score">The score</a>
</td>
</tr>
</table>

And more: grids and slanted splits of several takes, upright shorts with their own lockup and end card, versions you keep and compare, a project's own shot kinds and commands in [`montage.config.ts`](#project-config), and a cache keyed on each take's line and the git tree it shows, so a take films again only when it must.

## Made with montage

### Chimeron, a game by Pinky Plush

<p align="center">
  <img src="docs/readme/made-with.gif" alt="the game's trailer: a spirit snares a foe with roots, then a comet falls on it; then the logo pops over the town" width="520" />
</p>

The trailer of Chimeron: Spirit Bound, a monster-collecting action RPG, is one `.trailer` file: 89 shots over 2:51, 38 sections, every title and cut, and its whole score written beside the shots. The game films itself: `film battle`, `film play`, `film scene` and `film still` are Chimeron's own shot kinds, so each shot is a fight or a walk the game plays again from its words, and films again when the game changes.

<table>
<tr>
<td width="50%"><img src="docs/readme/made-with-region.webp" alt="a town of the game, the hero as a red spirit on a path, the title Wander a whole region in their skin" /></td>
<td width="50%"><img src="docs/readme/made-with-looks.webp" alt="the hero among spirits of many looks, the title Spirits come in many looks" /></td>
</tr>
<tr>
<td width="50%"><img src="docs/readme/made-with-games.webp" alt="nine minigames playing in a grid, the title Games in every corner" /></td>
<td width="50%"><img src="docs/readme/made-with-logo.webp" alt="the logo Chimeron Spirit Bound over the town from above" /></td>
</tr>
</table>

The two shots of the GIF, as the file writes them (the logo's section plays eight tracks, four shown):

```
section drop2 2bars
  drums k=warKick s=warSnare c=warCrash t=warTimp a=warTimpA B=warBoom R=warRiser
  play * TB.drop
shot combo 3.2s
  film play 258,356 "spheres:full fight:taupinard:50@le-pre-fleuri range:4 reach:7 skills:1 auto*480" team sylvaure,givreon form sylvaure party 60 moves graine-sangsue,maree-de-racines/comete-glaciaire zoom 0.75 pitch 50 look flotte player her
  from 1s
  title "Snare it…" at 0.4s for 1.4s style line place top
  title "…drop the sky on it." at 1.9s for 1.3s style line place top
  flash at 3s for 0.2s
  shake at 3s for 0.4s strength 0.7
  cut hard

section logo 3bars grid 4
  play lead "v15:@brass:A4/4 E5/12 | F#5/4 D5/28"
  play padA "v13:@choir:F#4/48"
  play bass "v14:@lowstr:D2/48"
  play drums "v15:B/16 | -/32"
shot logo 6s
  film still 320,406 zoom 2.6 time 19:40 player him
  push 1.06
  title "Chimeron\nSpirit Bound" at 0s for 6s style logo in pop 0.4s
  shake at 0s for 0.5s strength 0.8
  title "Coming soon." at 3s for 2.4s style line in letters 0.6s
```

The pre-alpha trailer, an earlier cut, is on [YouTube](https://youtu.be/e_01WHHhO08). The game: [pinkyplushstudio.com](https://www.pinkyplushstudio.com/chimeron-spirit-bound).

## Start

You need [Bun](https://bun.sh) 1.3 or later and `ffmpeg` on the PATH.

```sh
bunx rvlib-montage init             # → trailer/hello/main.trailer and montage.config.ts
bunx rvlib-montage trailer/hello    # → trailer/hello/out/hello.mp4, offline, in seconds
```

`npx rvlib-montage …` works the same when Bun is installed. To keep the command, or to use the engine in a program:

```sh
bun add -g rvlib-montage            # the command, anywhere
bun add rvlib-montage               # the engine, in a program (Embedding it, below)
```

The examples of this repository build from a clone: `bun src/cli.ts examples/tour`, `examples/envelopes`, and `examples/hello`, whose music is a score written in the file; `bun src/cli.ts shot hello examples/stage` draws the stage shot alone.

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
| `rvlib-montage init [name]` | a first film, `trailer/<name>/main.trailer` (default `hello`), a `montage.config.ts` when the repo has none, and its start and end images: `rvlib-montage trailer/<name>` builds it in seconds, offline |
| `rvlib-montage cast <script.json> [--out <file.cast>]` | a terminal session recorded for real from a script and kept as an asciicast, for `film cast` (Envelopes and terminals) |
| `rvlib-montage thumbnail [recipe] [file]` | the start image (or end image) from a frame of a shot preview, by a recipe; `thumbnail list` names them (below, Thumbnails) |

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
| `presets` | presets every cut reads, `+<name>` on a film or title line (`presets: { claim: 'size 74 place top in rise' }`); a cut's own `preset` of the same name wins |
| `voice`, `voices` | the voice every `voice "<line>"` reads, and the others for `voice "<line>" by <name>`: an ElevenLabs id (`eleven`, with `stability`, `similarity`, `speed`, `model`), a clip comfy-ts clones (`clone`), a voice comfy-ts designs (`design`, `line`, `seed`, `comfy`), or your own takes (`record`). A line is made once and kept by its words and its voice |
| `comfy`, `elevenKey` | the comfy-ts module folder the free generators run; the argv that prints the ElevenLabs key (`ELEVENLABS_API_KEY` wins) |
| `films` | shot kinds of the project: `film app tour <words>` runs the command (marks `{out}` `{seconds}` `{w}` `{h}` `{fps}` `{args}`) or the function, which writes `out`. `words` types each word at its line; `version` films every take of the kind again |
| `thumbnails` | thumbnail recipes by name, each over a built-in (`from`); `default` the one a bare `rvlib-montage thumbnail` makes (below, Thumbnails) |
| `commands` | `rvlib-montage <name> [args]`: a command or a function |
| `trailer` | the unit's hooks: sounds by id, the paths a take's world is, content checks, a line's own take (see Embedding it) |
| `guard` | a function over the cut's public words, each refusal a line |

A project CLI still works: the `cli` script of `package.json` answers `<cli> commands --json` with its film rows, and a kind of the config wins on the same name.

## Thumbnails: the first frame and the last

**Why every video opens on its thumbnail.** Reddit lets you pick a frame of the video as its picture, never upload one, and its picker starts at frame 0. X, Bluesky, Threads and the players of Discord and GitHub show a frame of the video too. So the picture a feed shows is the video's first frame. Every build holds the cut's start image as its first 3 frames (0.1 s at 30 fps, the sound delayed as long) and copies it beside the mp4 as `out/<cut>-thumbnail.jpg`, the file a venue that takes an upload (YouTube) gets. A landscape video ends on its end image the same way, its last 3 frames, silent: the picture a stopped player or a looping feed rests on, and the one YouTube's end screen is laid on.

So the header of a cut that ships names both: `thumbnail <image>` and `endcard <image>` (or `endcard none` for a film that is never public). A build that ships refuses a cut without them; `--mock`, a shot or a section preview builds without them. A good first frame:

- shows the product at work, its interesting part large, never a logo on black or a title card alone;
- says what it is in a few words a phone can read: the name, one line;
- looks like the project's other videos: one recipe per project, so they read as one family;
- an upright short's cover is a frame as it is, where its title stands whole.

**Make one.** `rvlib-montage thumbnail [recipe]` films the shot preview of the frame it takes (`rvlib-montage shot <name>`, made again when the cut was saved after it), draws the recipe on it and writes `<cut>-thumbnail.jpg` (an end image: `<cut>-endcard.png`) beside the `.trailer`, then prints the header line to write. A flag wins over the recipe's field: `--shot <name> --at <s>` the frame, `--crop x,y,w,h` its interesting part (pixels, or shares when every value is 1 or less; about 16:10 reads best), `--title --line --chip --badge` the words, `--layout --place --wordmark --tag --figure --studio` a poster's parts, `--video <mp4>` or `--frame <still>` another source, `--plain`, `--out`. A text too long to read at YouTube's small size is refused, never cut. The picture is 1280x720, a jpg under YouTube's 2 MB.

| recipe | what it makes |
|---|---|
| `plain` | a frame of the product as it is, nothing drawn |
| `card` | the frame as a tilted card beside the brand's mark, name and line (a chip for an install line, a ribbon for a badge) |
| `poster` | the frame fills the picture, the name huge on one side, labels as pills, cut out figures on the other side, a studio mark in a free corner: a game's look |
| `logo` | the brand's logo over a frame, centred |
| `upright` | an upright short's cover: its first titled shot's first frame, as it is |
| `endcard` | the end image: the cut's final frame, before a fade out, as it is |

With no recipe named: the project's `default`, else `upright` for an upright cut, `card` when the project has a brand, else `plain`. A project keeps its own in `montage.config.ts`, so every video comes out of one family:

```ts
thumbnails: {
    // a developer tool: the panel at work, cropped, the tagline and the install line
    default: { from: 'card', shot: 'panel', at: 5.2, crop: '515,272,705,432', line: 'ComfyUI, typed.', chip: 'bun add comfy-ts' },
    // a game: the world fills the picture, its lettering, two characters, the labels and the studio's mark
    poster: { from: 'poster', wordmark: 'art/logo.png', figures: ['art/hero.png', 'art/spirit.png:flip'], tags: ['co-op', 'roguelike'], studio: 'art/studio.png', badge: 'pre-alpha' },
    // the end image a little before the last frame
    endcard: { from: 'endcard', at: 2.4 },
},
```

Any command makes one too: a `commands` entry of the config, or your own script, that writes the jpg the `thumbnail` word names. `makeThumbnail`, `renderCard` and `renderPoster` are exported for a program.

<!-- language: written by `bun scripts/language.ts` from src/language.ts; edit there, never here -->
## The language

```
# a comment, on its own line or after the words
trailer launch
size 1280x720
thumbnail launch-thumbnail.jpg
endcard launch-endcard.png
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

A file is the header, then its shots in order; a `section` line, and the `play`, `mark`, `defaults` and `stop` lines under it, may stand between them. A word in quotes holds spaces.

### The header

| line | what it does | example |
|---|---|---|
| `trailer <name>` | the cut's name: its outputs are named after it | `trailer launch` |
| `size <W>x<H>` | the frame in pixels, even, 160x90 to 3840x3840 (default 1920x1080) | `size 1280x720` |
| `fps <n>` | frames a second, a whole number up to 60 (default 30) | `fps 30` |
| `thumbnail <image>` | the start image the video opens on, its first 3 frames, copied beside the mp4; a build that ships needs it: an image you supply: any frame works, and `rvlib-montage shot <name>` writes nine frames of a shot to pick from | `thumbnail launch-thumbnail.jpg` |
| `endcard <image> \| endcard none` | the end image a landscape cut ends on, its last 3 frames (the picture a YouTube end screen sits on); `none` for a film never made public; an image you supply: any frame works, and `rvlib-montage shot <name>` writes nine frames of a shot to pick from | `endcard launch-endcard.png` |
| `music <file\|id\|"prompt"\|run "<cmd>"> [<words>]` | the song the cut opens on; its words are the shot line `music`'s | `music assets/theme.mp3 from 2s fade-out 1s` |
| `duck <dB> [sfx <dB>]` | how far the music drops under a voice, -40 to 0 dB (default -10), and under each sfx | `duck -12dB sfx -4dB` |
| `master <n> LUFS` | the mix's loudness, -30 to -8 LUFS, under a -1 dBTP limiter | `master -14 LUFS` |
| `fade-in <time>` | the picture fades in from black at the start | `fade-in 0.5s` |
| `cuts keep time` | each shot's cut out is added to its written length, so every shot starts where the written lengths put it | `cuts keep time` |
| `vertical [mark left\|right] [outro card\|none\|<video>]` | an upright short (1080x1920 unless `size` says): a lockup over every frame, a watermark in a bottom corner, then an outro and an end card, drawn from the look's `vertical`<br>`mark` the bottom corner the watermark sits in; `outro` what follows the short: the end card (default), nothing, or a video then the end card | `vertical mark left outro none` |
| `band "<text>" [over]` | a thin band of words across the top of every frame, the picture scaled under it; `over` lays it over the picture instead | `band "WIP: alpha version"` |
| `watermark [<image>] ["<words>"] [<corner>] [from <shot>] [to <shot>]` | a small mark in a corner of a landscape cut (default the brand's logo, top-right, the whole cut); corners `top-left`, `top-right`, `bottom-left`, `bottom-right` | `watermark assets/logo.png "v1.2" bottom-right from demo` |
| `defaults <line> <words>` | what every line of that kind starts from, in every shot; a line's own word wins, a section's defaults win over these (Defaults) | `defaults voice by narrator at 0.3s` |
| `sound <name> <file\|"prompt"> [<words>]` | a sound effect named once for the cut: `sfx <name>` plays it, and the montage page says its name; over the project's `sounds` and the built-in sound of the same name<br>`for` a prompt's length (default 2 s); `seed` another seed is another take; `hit` a made sound keeps its first hit alone | `sound pop assets/pop.flac` |
| `preset <name> <words>` | words named once and used as `+<name>` on a film or title line; a later word of the line wins | `preset hero style big in pop out fade` |
| `base <id>` | the global process a page film reaches (the dev server it films), as the host resolves it | `base web` |
| `score tempo <bpm> [<words>]` | opens the music written in the file: its tracks and sections follow (The score)<br>`tempo` beats a minute, 20 to 400; `meter` beats a bar (default 4); `grid` rows a beat (default 4); `reverb` `<seconds> <mix>`: the room, 0.1 to 10 s, mixed 0 to 1; `fade-in` the score fades in over this time; `volume` the score's volume, 0 to 4 | `score tempo 110 reverb 2 0.25` |
| `track <name> <instrument> [volume <v>]` | a voice of the score and the instrument it plays (Instruments, or `gm:<program>`); 16 at most<br>`volume` the track's volume, 0 to 4 | `track lead pluck volume 0.6` |
| `drums <letter>=<instrument> …` | the letters a pattern plays as drums, over the default kit (k s h o c x); under a section, for that section | `drums k=kick s=clap` |
| `code` | a block of TypeScript under it, indented: constants and helpers every `play` reads, and `export const instruments` for your own | `code ⏎   const CH = 'Am \| F \| C \| G'` |

### Sections

| line | what it does | example |
|---|---|---|
| `section <name> <length> [tempo <bpm>] [meter <n>] [grid <n>]` | a part of the timeline: the shot under it lands on its start; under a score it is also what each track plays<br>`tempo` its own tempo, 20 to 400; `meter` its beats a bar, 1 to 16; `grid` its rows a beat, 1 to 32 | `section drop 8bars tempo 128` |
| `play <track\|*> <expression>` | what a track plays over its section, TypeScript over the helpers; `*` a record of tracks; a quoted string is a melody | `play lead mel('A4/2 C5/2 E5/4')` |
| `mark <name> at <time>` | a named moment of the section, from its start: a title, an sfx or a cut lands on it (`at <name>+0.5s`) | `mark hit at 2beats` |
| `defaults [<line>] <words>` | what every line of that kind in the section's shots starts from, over the header's (Defaults); a bare `defaults <words>` is the film words | `defaults cut fade 0.3s` |
| `stop at <time>` | the score and its room cut dead there, from the section's start | `stop at 1bar` |

### A shot

Every line under a `shot` line belongs to it, up to the next `shot`, `footage` or `section`.

| line | what it does | example |
|---|---|---|
| `shot <name> [<length>]` | a shot of the cut, in the order written; with no length, the section it opens, else `defaults shot` | `shot rally 3s` |
| `footage <name> <length>` | a take filmed like a shot and never cut in: a grid or a split reads it; it takes `film`, `from` and `frame` only | `footage rings 4s` |
| `film <kind> …` | what the shot shows, one line a shot (Film lines); option lines indented under it read as its words | `film card` |
| `title "<text>" [<words>]` | words over the shot; `*word*` in the accent, `\n` breaks a line (Titles) | `title "Two paddles, one *ball*" style line in rise` |
| `progress "<a>\|<b>\|…" every <time> [at <time>] [place top\|bottom]` | a row of steps, each named in turn, one notch filled each `every`<br>`at` when the first step shows; `every` how long each step stands; `place` top (default) or bottom | `progress "draw\|cut\|ship" every 1s` |
| `sfx <file\|name\|"prompt"\|run "<cmd>"> [<words>]` | a sound effect at a moment of the shot: a file, a name (the project's `sounds`, else a built-in sound, Sound effects), or a quoted prompt, made by [comfy-ts](https://www.npmjs.com/package/comfy-ts) on a GPU box, from the module folder `montage.config.ts` names (`comfy`); with no folder the build fails on it while `check` passes it. A file, or a `run` command, needs neither<br>`at` its moment in the shot: a time, a section or mark and a time from it, or words a voice says (`"the coin"+0.2s`); `volume` 0 to 4 (default 1); `for` a made sound's length (default 2 s); `seed` another seed is another take of a made sound; `every` with times: the time between two plays; `times` with every: how many plays, 2 to 500; `hit` a made sound keeps its first hit alone | `sfx pop at 0.25s every 0.12s times 9 volume 0.5` |
| `voice "<line>" [by <voice>] \| voice file <path> [clean [from <t>] [to <t>]] \| voice run "<cmd>"` | a spoken line, read by the voice `montage.config.ts` names (`voice`, `voices`): an ElevenLabs voice needs its key, a designed or cloned one comfy-ts and its folder; with none, the house narrator, which comfy-ts designs; or a recorded file, levelled<br>`at` its moment in the shot: a time, or words a voice written above it says (`"the coin"`); `volume` 0 to 4 (default 1); `by` another voice of `voices`, by its name; `seed` another seed is another read; `clean` a recorded file made clean before it plays (noise, silence, level); `from` with clean: the part kept starts here, in the file's own time; `to` with clean: the part kept ends here | `voice file assets/intro.wav at 0.5s clean` |
| `music <file\|id\|none\|"prompt"\|run "<cmd>"> [<words>]` | the music changes as the shot starts, a crossfade over its fade-in; `none` for silence; a `.mid` file plays through FluidSynth; a quoted prompt is made by [comfy-ts](https://www.npmjs.com/package/comfy-ts) on a GPU box, from the module folder `montage.config.ts` names (`comfy`); with no folder the build fails on it while `check` passes it. A file, or a `run` command, needs neither<br>`from` where in the song it starts; `fade-in` its fade in, and the crossfade from the music before; `fade-out` its fade out at the end of the cut; `volume` 0 to 4 (default 1); `by` the engine a prompt is made by: `stable-audio` or `ace-step`; `for` a made song's length; `seed` another seed is another take; `take` which take of a song id the project's sound resolver keeps; `variant` it plays only in this music variant (`--variant <name>`); the first named is the default | `music assets/drop.mp3 fade-in 0.5s volume 0.8` |
| `cut <kind> [<time>]` | how the shot leaves for the next one (Cuts); default 0.5 s, a drawn cut its own; the last shot ends on `fade`, `dip-black` or `dip-white` | `cut fade 0.4s` |
| `starts on <section\|mark> [+\|-<time>]` | the shot lands on that moment: the shot before it is fitted to end there | `starts on drop -1beat` |
| `from <time>` | skip this much of the take at its start | `from 1.5s` |
| `push <zoom>` | a slow push in to this zoom over the shot, 1 to 3 | `push 1.15` |
| `frame <factor> [at <x>,<y>]` | crop the take by this factor, 1 to 3, about its middle or a point (0 to 1 across and down) | `frame 1.4 at 0.3,0.6` |
| `lift <gamma>` | lift the dark tones of the take, 1 to 2 | `lift 1.3` |
| `shake [at <time>] [for <time>] [strength <n>]` | the picture shakes (default 0.4 s, strength 1, 0.2 to 3)<br>`at` when it starts; `for` how long it shakes; `strength` how hard, 0.2 to 3 | `shake at 1s strength 2` |
| `flash [at <time>] [for <time>]` | a white flash (default 0.25 s)<br>`at` when it flashes; `for` how long | `flash at 1s` |
| `layer <thing> [<words>]` | a thing a `film stage` draws over its ground, in the order written (The stage) | `layer stamp "DONE" pos 1000,400 rot -10 in slam 0.14s` |
| `wrap browser\|window\|phone [<words>]` | the shot in an envelope over the brand's ground (Envelopes and terminals): its take fills the envelope's box; a page or a cast wrapped films at the box's shape<br>`url` the browser's address bar (default: a page film's http url); `title` the browser's tab, the window's title bar (default: a cast's file name in a window); `on` what lies under it: a colour or a picture (default: the brand's ground); `scale` its height, a share of the frame's, 0.3 to 1 (browser 0.86, window 0.84, phone 0.9); `shadow` its shadow, 0 to 1 (default 0.5); `light` the light chrome; dark by default | `wrap browser url "example.com/pricing"` |

### Film lines

| line | what it does | example |
|---|---|---|
| `clip <video>` | the file itself (.mp4, .webm, .mov, .mkv) | `clip assets/rally.mp4` |
| `recording <name>` | a take of the host's screen recorder, found by its name; the bare command has no recorder | `recording demo` |
| `image <picture>` | the picture held for the shot (.png, .jpg, .webp) | `image assets/poster.png` |
| `card [<#colour>]` | the brand's ground, for a title or an end card (the house colours with no brand); a colour: a flat field of it | `card #ffffff` |
| `run "<command>" [still] [reads <file>,…]` | any command that writes the take at `{out}`; marks `{seconds}`, `{w}`, `{h}`, `{fps}`; filmed once, then kept<br>`still` the command writes an image, held for the shot; `reads` the files it reads: their content is part of the take's key | `run "ffmpeg -f lavfi -i testsrc2=s={w}x{h}:r={fps}:d={seconds} {out}"` |
| `url <route> [viewport <W>x<H>] [wait <time>] [still]` | a page of the dev url (a route) or any http url; filmed by the machine's Chrome or Chromium, which montage drives itself (`MONTAGE_CHROME` names another), or by a host's browser (`setHost({ filmUrl })`); the bare command films an http url, a route (`/pricing`) needs a host that serves the repo<br>`viewport` the page's css size; `wait` how long it waits before it films; `still` a png of the page, else a clip of its largest canvas | `url /pricing viewport 1280x800 wait 1s` |
| `cast <file.cast \| script.json> [from <time>] [speed <k>] [idle <time>] [trickle <n>] [theme dark\|light] [font "<family>"] [viewport <W>x<H>]` | a terminal session drawn by xterm.js: an asciicast replayed, or a script recorded for real in a pty each time the take films, its keys typed with a human rhythm (Envelopes and terminals); the terminal fills the take, its cells as big as they fit<br>`from` the cast time the take starts at; `speed` cast seconds a second of the take, 0.1 to 20; `idle` a pause longer than this is cut to it; `trickle` a burst printed at once spread at this many lines a second; `theme` dark (default) or light; `font` a Google Fonts family (default JetBrains Mono); `viewport` the take's frame in pixels (default: the shot's, or its envelope's box) | `cast demo.cast speed 1.5 idle 0.6s` |
| `page <route> [viewport <W>x<H>] [wait <time>] [step <hook>] [still] <words>` | a page filmed frame by frame: before each frame it calls `window[step](t)` (default `__trailerStep`), then waits for its `shot-ready` mark; its other words are the url's query; filmed by the machine's Chrome or Chromium, which montage drives itself (`MONTAGE_CHROME` names another), or by a host's browser (`setHost({ filmUrl })`); the bare command films an http url, a route (`/pricing`) needs a host that serves the repo | `page /look theme dark` |
| `grid <a>,<b>,… [pop <time>] [grow <s>,<s>]` | up to nine takes of other shots or footage in one frame, each playing<br>`pop` cell i pops in at i times this; `grow` nine cells grow out of the first, settled on 2 by 2 then on all nine at these seconds | `grid a,b,c,d pop 0.2s` |
| `split <a>,<b>[,<c>] [angle <deg>] [slide <time>]` | two or three takes cut by slanted seams, each pane sliding in<br>`angle` the seams lean this far from upright, 0 to 70; `slide` how long each pane slides in (default 0.3 s) | `split a,b angle 40` |
| `stage [<picture> \| paper <#colour> \| card] [rate <n>]` | a picture the engine draws itself: a ground (the card by default), then the shot's `layer` lines over it (The stage)<br>`rate` drawings a second, 1 to 120 (default every frame); 12 gives the cut out look | `stage paper #fad28c rate 12` |
| `<words>` | a film kind of `montage.config.ts`, or a film row of the project's own CLI: the engine runs `<cli> <words> --out <file> [--seconds <n>]` (A project's own film rows) | `scene intro speed 2` |

**A take films once.** A take is keyed on its film line, its recipe files and the git tree it shows. It films again on `--refilm`, never in silence; a take of an older tree stays, and the timeline says what moved.

### Cuts

`cut <kind> [<time>]`, the frames from the shot before to the next:

| cut | what it does | frames |
|---|---|---|
| `hard` | no transition: the next shot starts on the next frame | <img src="docs/words/cut-hard.png" alt="hard" height="40"> |
| `fade` | a crossfade | <img src="docs/words/cut-fade.png" alt="fade" height="40"> |
| `fade-fast` | a crossfade on a fast curve | <img src="docs/words/cut-fade-fast.png" alt="fade-fast" height="40"> |
| `fade-slow` | a crossfade on a slow curve | <img src="docs/words/cut-fade-slow.png" alt="fade-slow" height="40"> |
| `dissolve` | a grain dissolve: the pixels change at random | <img src="docs/words/cut-dissolve.png" alt="dissolve" height="40"> |
| `grays` | through gray tones into the next | <img src="docs/words/cut-grays.png" alt="grays" height="40"> |
| `blur` | a horizontal blur from one to the next | <img src="docs/words/cut-blur.png" alt="blur" height="40"> |
| `dip-black` | fades to black, then up on the next | <img src="docs/words/cut-dip-black.png" alt="dip-black" height="40"> |
| `dip-white` | fades to white, then down on the next | <img src="docs/words/cut-dip-white.png" alt="dip-white" height="40"> |
| `slide-left` | both slide left, the next pushing the first out | <img src="docs/words/cut-slide-left.png" alt="slide-left" height="40"> |
| `slide-right` | both slide right, the next pushing the first out | <img src="docs/words/cut-slide-right.png" alt="slide-right" height="40"> |
| `slide-up` | both slide up, the next pushing the first out | <img src="docs/words/cut-slide-up.png" alt="slide-up" height="40"> |
| `slide-down` | both slide down, the next pushing the first out | <img src="docs/words/cut-slide-down.png" alt="slide-down" height="40"> |
| `cover-left` | the next slides in leftward over the first | <img src="docs/words/cut-cover-left.png" alt="cover-left" height="40"> |
| `cover-right` | the next slides in rightward over the first | <img src="docs/words/cut-cover-right.png" alt="cover-right" height="40"> |
| `cover-up` | the next slides in upward over the first | <img src="docs/words/cut-cover-up.png" alt="cover-up" height="40"> |
| `cover-down` | the next slides in downward over the first | <img src="docs/words/cut-cover-down.png" alt="cover-down" height="40"> |
| `reveal-left` | the first slides out left, uncovering the next | <img src="docs/words/cut-reveal-left.png" alt="reveal-left" height="40"> |
| `reveal-right` | the first slides out right, uncovering the next | <img src="docs/words/cut-reveal-right.png" alt="reveal-right" height="40"> |
| `reveal-up` | the first slides out up, uncovering the next | <img src="docs/words/cut-reveal-up.png" alt="reveal-up" height="40"> |
| `reveal-down` | the first slides out down, uncovering the next | <img src="docs/words/cut-reveal-down.png" alt="reveal-down" height="40"> |
| `wipe-left` | a hard edge sweeps left | <img src="docs/words/cut-wipe-left.png" alt="wipe-left" height="40"> |
| `wipe-right` | a hard edge sweeps right | <img src="docs/words/cut-wipe-right.png" alt="wipe-right" height="40"> |
| `wipe-up` | a hard edge sweeps up | <img src="docs/words/cut-wipe-up.png" alt="wipe-up" height="40"> |
| `wipe-down` | a hard edge sweeps down | <img src="docs/words/cut-wipe-down.png" alt="wipe-down" height="40"> |
| `smooth-left` | a soft edge sweeps left | <img src="docs/words/cut-smooth-left.png" alt="smooth-left" height="40"> |
| `smooth-right` | a soft edge sweeps right | <img src="docs/words/cut-smooth-right.png" alt="smooth-right" height="40"> |
| `smooth-up` | a soft edge sweeps up | <img src="docs/words/cut-smooth-up.png" alt="smooth-up" height="40"> |
| `smooth-down` | a soft edge sweeps down | <img src="docs/words/cut-smooth-down.png" alt="smooth-down" height="40"> |
| `slice-left` | the next comes in as slices, leftward | <img src="docs/words/cut-slice-left.png" alt="slice-left" height="40"> |
| `slice-right` | the next comes in as slices, rightward | <img src="docs/words/cut-slice-right.png" alt="slice-right" height="40"> |
| `slice-up` | the next comes in as slices, upward | <img src="docs/words/cut-slice-up.png" alt="slice-up" height="40"> |
| `slice-down` | the next comes in as slices, downward | <img src="docs/words/cut-slice-down.png" alt="slice-down" height="40"> |
| `wind-left` | ragged streaks blow the first away to the left | <img src="docs/words/cut-wind-left.png" alt="wind-left" height="40"> |
| `wind-right` | ragged streaks blow the first away to the right | <img src="docs/words/cut-wind-right.png" alt="wind-right" height="40"> |
| `wind-up` | ragged streaks blow the first away upward | <img src="docs/words/cut-wind-up.png" alt="wind-up" height="40"> |
| `wind-down` | ragged streaks blow the first away downward | <img src="docs/words/cut-wind-down.png" alt="wind-down" height="40"> |
| `whip-left` | a whip pan: both fly past left, blurred (drawn, 0.35 s) | <img src="docs/words/cut-whip-left.png" alt="whip-left" height="40"> |
| `whip-right` | a whip pan: both fly past right, blurred (drawn, 0.35 s) | <img src="docs/words/cut-whip-right.png" alt="whip-right" height="40"> |
| `whip-up` | a whip pan: both fly past up, blurred (drawn, 0.35 s) | <img src="docs/words/cut-whip-up.png" alt="whip-up" height="40"> |
| `whip-down` | a whip pan: both fly past down, blurred (drawn, 0.35 s) | <img src="docs/words/cut-whip-down.png" alt="whip-down" height="40"> |
| `squeeze-h` | the first squeezes to a vertical line, the next opens out | <img src="docs/words/cut-squeeze-h.png" alt="squeeze-h" height="40"> |
| `squeeze-v` | the first squeezes to a horizontal line, the next opens out | <img src="docs/words/cut-squeeze-v.png" alt="squeeze-v" height="40"> |
| `zoom` | zooms into the first, onto the next | <img src="docs/words/cut-zoom.png" alt="zoom" height="40"> |
| `wipe-tl` | a wipe from the top left corner | <img src="docs/words/cut-wipe-tl.png" alt="wipe-tl" height="40"> |
| `wipe-tr` | a wipe from the top right corner | <img src="docs/words/cut-wipe-tr.png" alt="wipe-tr" height="40"> |
| `wipe-bl` | a wipe from the bottom left corner | <img src="docs/words/cut-wipe-bl.png" alt="wipe-bl" height="40"> |
| `wipe-br` | a wipe from the bottom right corner | <img src="docs/words/cut-wipe-br.png" alt="wipe-br" height="40"> |
| `diag-tl` | a diagonal edge from the top left | <img src="docs/words/cut-diag-tl.png" alt="diag-tl" height="40"> |
| `diag-tr` | a diagonal edge from the top right | <img src="docs/words/cut-diag-tr.png" alt="diag-tr" height="40"> |
| `diag-bl` | a diagonal edge from the bottom left | <img src="docs/words/cut-diag-bl.png" alt="diag-bl" height="40"> |
| `diag-br` | a diagonal edge from the bottom right | <img src="docs/words/cut-diag-br.png" alt="diag-br" height="40"> |
| `radial` | a clock hand sweeps round | <img src="docs/words/cut-radial.png" alt="radial" height="40"> |
| `open-h` | doors open from the middle, left and right | <img src="docs/words/cut-open-h.png" alt="open-h" height="40"> |
| `close-h` | doors close to the middle, from left and right | <img src="docs/words/cut-close-h.png" alt="close-h" height="40"> |
| `open-v` | doors open from the middle, up and down | <img src="docs/words/cut-open-v.png" alt="open-v" height="40"> |
| `close-v` | doors close to the middle, from top and bottom | <img src="docs/words/cut-close-v.png" alt="close-v" height="40"> |
| `circle` | a circle opens from the middle | <img src="docs/words/cut-circle.png" alt="circle" height="40"> |
| `circle-close` | a circle closes to the middle | <img src="docs/words/cut-circle-close.png" alt="circle-close" height="40"> |
| `circle-crop` | a circle closes to black, then opens on the next | <img src="docs/words/cut-circle-crop.png" alt="circle-crop" height="40"> |
| `rect-crop` | a rectangle closes to black, then opens on the next | <img src="docs/words/cut-rect-crop.png" alt="rect-crop" height="40"> |
| `pixel` | pixelates, then resolves on the next | <img src="docs/words/cut-pixel.png" alt="pixel" height="40"> |
| `glitch` | the picture tears (colours split, bands torn sideways, grain) round a flicker to the next (drawn, 0.3 s) | <img src="docs/words/cut-glitch.png" alt="glitch" height="40"> |
| `leak` | two soft lights of the look burn across a dissolve (drawn, 0.8 s) | <img src="docs/words/cut-leak.png" alt="leak" height="40"> |

### Titles

**Styles.**

| style | what it is | example | frame |
|---|---|---|---|
| `logo` | the logo over a large word, a subtitle on the next line, a soft shade round them; the logo is the brand's | `title "Pong\nfree in your browser" style logo` | <img src="docs/words/style-logo.png" alt="logo" height="40"> |
| `big` | a strong display line in the upper third, thick edge, accent stroke inside | `title "LEVEL UP" style big` | <img src="docs/words/style-big.png" alt="big" height="40"> |
| `caption` | words on a plate led by an accent dot, at the bottom (the default style) | `title "Two paddles, one *ball*"` | <img src="docs/words/style-caption.png" alt="caption" height="40"> |
| `corner` | a word chip in the bottom left corner (top left at `place top`) | `title "new" style corner` | <img src="docs/words/style-corner.png" alt="corner" height="40"> |
| `line` | a tagline: light words centred low on a soft dark band | `title "Made for small screens" style line` | <img src="docs/words/style-line.png" alt="line" height="40"> |
| `short` | a short's caption: large words in the middle of an upright frame | `title "We gave the fans their own *tees*" style short` | <img src="docs/words/style-short.png" alt="short" height="40"> |

**Words.** After the text, in any order:

| word | what it does | example |
|---|---|---|
| `style` | a built in style, or a style the brand names (`trailer.styles`): the `styles` of `montage.config.ts` (Project config), or of the brand a host loads | `style big` |
| `at` | when it shows in the shot: a time, a section or mark and a time from it, or words a voice of the shot says | `at 0.5s` |
| `for` | how long it stands (default to the shot's end) | `for 2s` |
| `place` | `top`, `middle` or `bottom` | `place top` |
| `knock` | at this time it tips and flies out (its exit, in place of `out`) | `knock 1.5s` |
| `in` | how it comes in: a move and its time (Moves) | `in pop 0.4s` |
| `out` | how it goes out: a move played backwards | `out fade` |
| `+<preset>` | the words of a header preset, in place | `+hero` |
| `font` | a font file, or a Google Fonts family fetched and kept | `font "Bebas Neue"` |
| `weight` | the font weight, 100 to 1000 | `weight 700` |
| `size` | the size in pixels of a frame 1080 tall, 6 to 600 | `size 140` |
| `color` | the fill (Colours) | `color #ffb547` |
| `gradient` | two to four colours top to bottom, each `<colour>[@<share>]` | `gradient light,accent@0.7` |
| `outline` | `<px>[,<colour>]`: a stroke outside the letters | `outline 10,#2a1020` |
| `inner` | `<px>[,<colour>]`: a stroke inside the outline | `inner 4,accent` |
| `drop` | `<px>[,<colour>]`: a hard drop under the letters | `drop 8,edge` |
| `shadow` | `<px>[,<colour>[,<fall>]]`: a soft shadow, its blur and how far it falls | `shadow 24,#000000aa,10` |
| `glow` | `<px>[,<colour>]`: a soft glow round the letters | `glow 30,accent` |
| `fit` | logo: the widest share of the frame the word takes, 0.1 to 1 | `fit 0.6` |
| `sub` | logo and big: the subtitle's height to the word's, 0.05 to 1 | `sub 0.4` |
| `gap` | logo: the space between the word and its subtitle, a share of the word | `gap 0.2` |
| `middle` | logo: the word's middle at this share of the frame's height | `middle 0.45` |
| `shade` | logo and big: the soft shade round the words, 0 for none, up to 2 | `shade 0` |

**Moves**, for `in` and `out` (an exit plays its move backwards), each with its own time unless a time follows it:

| move | what it does | frames |
|---|---|---|
| `none` | no move: it is there, then gone | <img src="docs/words/move-none.png" alt="none" height="40"> |
| `fade` | fades | <img src="docs/words/move-fade.png" alt="fade" height="40"> |
| `rise` | fades in rising a little | <img src="docs/words/move-rise.png" alt="rise" height="40"> |
| `drop` | fades in dropping a little | <img src="docs/words/move-drop.png" alt="drop" height="40"> |
| `slide` | fades in sliding from the left | <img src="docs/words/move-slide.png" alt="slide" height="40"> |
| `pop` | pops up from small, a little past its size | <img src="docs/words/move-pop.png" alt="pop" height="40"> |
| `shake` | shakes into place | <img src="docs/words/move-shake.png" alt="shake" height="40"> |
| `blur` | comes into focus | <img src="docs/words/move-blur.png" alt="blur" height="40"> |
| `wipe` | wipes on from the left | <img src="docs/words/move-wipe.png" alt="wipe" height="40"> |
| `typewriter` | letter by letter, as typed | <img src="docs/words/move-typewriter.png" alt="typewriter" height="40"> |
| `letters` | letter by letter, each rising in turn | <img src="docs/words/move-letters.png" alt="letters" height="40"> |
| `wave` | letter by letter, each bouncing up in a wave | <img src="docs/words/move-wave.png" alt="wave" height="40"> |

**Colours.** `#rgb`, `#rrggbb`, `#rrggbbaa` (its last two digits the alpha), or a colour of the look:

| colour | what it is |
|---|---|
| `light` | the look's light: words over footage |
| `edge` | the look's dark edge under words |
| `accent` | the look's key colour: `*word*`, the caption's dot, the chip |

### The stage

`film stage` draws the shot itself: a ground, then its `layer` lines over it in the order written, each a thing with its place and its motion. A value is a number or a `{TypeScript}` expression over `t` (seconds into the shot), `d` (its length) and `i` (the copy of `each`), with the names of the `code` block.

```
shot hello 6s
  film stage paper #fad28c rate 12
  layer rays color #ffe6b4
  layer cutout figure.svg bust name hero pos 640,720 anchor 0.5,1 in rise 0.4s
  layer badge "Ada" on hero pos -40,-110 in pop 0.3s at 0.6s
  layer stamp "DONE" pos 1000,400 rot -10 in slam 0.14s at 3.2s
  layer confetti fall 300 count 90 at 3.2s
```

**Things**, the first word of a layer:

| line | what it does | example |
|---|---|---|
| `image <picture\|svg> [cover \| fit <W>x<H>] [frame <px>[,<bottom px>]] [paper <#c>]` | a picture or an svg file<br>`cover` scaled to fill the frame, as a ground is; `fit` scaled down into a box of pixels; `frame` a paper border, its bottom wider: a print; `paper` the frame's colour | `image photo.jpg fit 400x300 frame 14,40` |
| `cutout <picture\|svg> [lift [subject "<name>"]] [bust] [edge <px>] [height <px>] [nudge <dx>,<dy>] [head <n>]` | a picture with an alpha drawn as a paper cut out: a white edge, its colour lifted<br>`lift` a photo with no alpha: its subject lifted from its background first, on the GPU box (the module `cutout` of the comfy-ts folder `montage.config.ts` names (`comfy`)), kept by the photo's bytes; `subject` with lift: what to lift, by its name ("the dog"); default the main subject; `bust` crop head and shoulders from the alpha; `edge` the white edge, 0 to 60 px (default 6); `height` its height in pixels (default 520); `nudge` with bust: move the crop, `<dx>,<dy>` in head widths (numbers or expressions, read once a copy); `head` with bust: the head's share (a number or an expression) | `cutout figure.svg bust edge 8` |
| `label "<text>" [pad <x>,<y>] [<paper words>]` | words on a torn paper label<br>`pad` the paper round the words, in pixels across and down | `label "A shot the engine draws" pad 30,12` |
| `stamp "<text>" [<paper words>]` | words as an ink stamp | `stamp "DONE" ink #288c46` |
| `bubble "<text>" [tail left\|right] [<paper words>]` | a speech bubble<br>`tail` the side its tail points from: left (default) or right | `bubble "Hello!" tail right` |
| `badge "<text>" [head "<word>"] [<paper words>]` | a name badge<br>`head` the word over the name | `badge "Ada" head "HELLO"` |
| `note "<text>" [<paper words>]` | a post-it note | `note "call back"` |
| `rays [color <#c>] [spin <n>] [count <n>]` | light rays turning about the layer's place<br>`color` their colour; `spin` turns a second, -20 to 20; `count` how many, 2 to 64 | `rays color #ffe6b4 count 12` |
| `confetti [count <n>] [fall <px>] [size <min>,<max>] [colors <#c>,…] [seed <word>] [round]` | paper confetti: still, or falling from the layer's `at`<br>`count` how many, 1 to 2000; `fall` pixels a second they fall (0: still); `size` their size in pixels; `colors` their colours; `seed` another seed, another scatter; `round` dots in place of paper bits | `confetti fall 300 count 90` |
| `fill <#colour>` | the whole frame in one colour, under the layer's alpha | `fill #000000 alpha 0.5` |

**Paper words**, on a label, a stamp, a bubble, a badge or a note: `size` the size of its words, 6 to 600 px; `font` a font family; `weight` 100 to 900; `ink` the colour of its words; `paper` the colour of its paper.

**Words** every layer takes:

| word | what it does | example |
|---|---|---|
| `pos` | where it stands, in pixels of the frame | `pos 640,360` |
| `anchor` | the point of the thing at `pos`, 0 to 1 across and down (default the middle) | `anchor 0.5,1` |
| `scale` | its scale, one value or across,down | `scale 1.4` |
| `rot` | its turn in degrees | `rot -6` |
| `alpha` | its opacity, 0 to 1 | `alpha {t / d}` |
| `flip` | mirrored | `flip` |
| `at` | when it appears, from the shot's start; or words a voice of the shot says | `at "the coin"+0.1s` |
| `until` | when it goes; or words a voice says | `until 4s` |
| `in` | how it comes in: an entrance and its time | `in pop 0.3s` |
| `out` | how it goes out at `until`: an exit and its time | `out fade 0.3s` |
| `boil` | degrees of jitter, a new angle 12 times a second: the cut out look | `boil 2` |
| `hop` | a hop: its period in seconds and its height in pixels | `hop 0.42,16` |
| `reveal` | how much of it shows from its left edge, 0 to 1 | `reveal {t / 2}` |
| `shadow` | a soft shadow: `<dx>,<dy>,<blur>,<opacity>`, or alone for the paper look's | `shadow` |
| `each` | copies, each with its own `i` from 0 | `each 6` |
| `name` | a name another layer rides with `on` | `name hero` |
| `on` | the layer it rides: its place, turn and scale are the parent's, then its own | `on hero` |
| `seed` | the seed of its jitter and confetti (default its line) | `seed 3` |
| `clip` | only this rectangle of the frame shows it: `<x>,<y>,<w>,<h>` in pixels | `clip 0,0,640,720` |

**Entrances**, for `in`: `pop` pops up from small, a little past its size; `rise` rises into place; `drop` drops into place; `fade` fades in; `slam` slams down from large, as a stamp; `grow` grows from nothing. **Exits**, for `out`: `fade` fades out; `shrink` shrinks to nothing; `sink` sinks away; `fly` flies off.

### Envelopes and terminals

`wrap` shows a shot in a browser, a window or a phone over the brand's ground; `film cast` films a terminal. Together they show a command line tool as it runs. Every envelope works on any shot but a grid or a split: a clip, an image, a page, a cast, a stage. Example: `examples/envelopes`.

```
shot terminal 4s
  film cast demo.cast speed 1.5 idle 0.6s
  wrap window title "my-project"

shot site 3s
  film url http://localhost:5173/pricing
  wrap browser

shot phone 3s
  film image screen.png
  wrap phone on #f2e8d5
```

**Envelopes**:

| envelope | what it draws | frame |
|---|---|---|
| `wrap browser` | a Chrome like window: its tabs and lights, back, forward, reload and the address bar | <img src="docs/words/wrap-browser.png" alt="browser" height="40"> |
| `wrap window` | a desktop window: its title bar and three lights | <img src="docs/words/wrap-window.png" alt="window" height="40"> |
| `wrap phone` | a modern phone: its frame and side buttons, the status bar with the time, the island, the signal and the battery | <img src="docs/words/wrap-phone.png" alt="phone" height="40"> |

**A cast** <img src="docs/words/film-cast.png" alt="cast" height="40"> replays an asciicast v2 file as it is (`asciinema rec`, or a recording kept from a script's take, `<take>.cast` beside it). A script, json, is recorded for real each time its take films, so `--refilm` shows what the command prints now:

| field | what it is |
|---|---|
| `cols, rows` | the terminal's size in cells |
| `cmd` | the command as a list of words: `["bash", "--norc", "--noprofile", "-i"]` |
| `cwd, env` | the folder it runs in, from the script's own; its variables, `$NAME` the caller's |
| `steps` | in order, each `{ wait?, cap?, optional?, pause?, type?, cps?, steady?, end? }`: wait for a pattern the output prints (`cap` seconds at most, `optional` skips it when it never prints), pause, type the keys (`\r` enter, `\u001b[B` down) at `cps` keys a second with a human rhythm (`steady` an even one), then rest `end` seconds |
| `max, kill, drain` | the most seconds it records (180); stop the command after the last step; seconds of output kept after it (1.5) |
| `hide` | patterns cut from what it prints before it is kept; a match the cut missed fails the recording |

### Times

| form | what it is |
|---|---|
| `1.5s, 400ms, 0:04` | seconds, milliseconds, minutes and seconds |
| `2bars, 1beat, 1bar+2beats` | under a tempo (a score, or a section with `tempo`) |
| `drop, drop+0.5s, hit-1beat` | an `at`: a section or a mark, and a time from it |
| `"the coin", "the coin"+0.2s` | an `at`: the moment a voice of the shot starts saying these words, and a time from it (Beats on spoken words) |

### Defaults

A word written on every line of a kind is written once: `defaults <line> <words>` in the header for every shot, under a section for its shots. The lines: `cut` the cut of every shot that writes none (the last one only a fade or a dip); `title` a title's words; `voice` a voice's words (a word a line's form does not take is passed over: `by` on a recorded file); `sfx` an sfx's words; `film` a declared film row's words (each row reads the words it declares); `shot` the length of a shot line that names none. A line's own word wins, a section's over the header's.

```
defaults cut fade 0.3s
defaults voice by narrator at 0.35s
defaults title style line place top
defaults shot 2.069s

shot open
  film clip open.mp4
  voice "Every story starts somewhere."
  title "*Once*"
```

### Beats on spoken words

An `at` in quotes is words a voice of the shot says: the moment it starts saying them, and a signed time glued after it (`"the coin"+0.2s`). A title, an sfx, a shake, a flash, a layer's `at` and `until`, and a voice after another all take one; in a stage's expression, `said("the coin")` is the same second. Each voice is heard once by ElevenLabs Scribe, its words' times kept by its sound's bytes, so a file holds no second measured by hand and a new take moves every beat with it. `rvlib-montage check` says the beats it can place from the words already heard; the build hears the rest.

```
shot found 6s
  film stage paper #fad28c
  voice file takes/found.wav clean
  layer stamp "FOUND" pos 960,540 in slam 0.14s at "under the binder"
  sfx stamp at "under the binder"
  title "the *coin*" at "the coin"+0.2s
```

### Sound effects

`sfx <name>` plays a sound by its name: the project's own (`sounds` of `montage.config.ts`: a file, a prompt made on the GPU box, or a built-in sound moved in pitch), else one of the built-in sounds, drawn by the engine itself with no file and no network. `every <time> times <n>` plays it n times, a run of pops in one line. A line's `seed` draws a built-in sound's noise another way.

| sound | what it is |
|---|---|
| `pop` | a short round pop, a bubble or a thing that appears |
| `click` | a dry click, a button pressed |
| `tick` | a clock's tick |
| `ding` | a bright bell, one note |
| `boing` | a spring: a wobbling note that settles |
| `whoosh` | air rushing past, a thing flying by |
| `swoosh` | a quick, high whoosh, a swipe |
| `sparkle` | a shower of tiny high chimes, magic or a find |
| `stamp` | a rubber stamp slammed on paper: a thump and a slap |
| `kaching` | a till: a mechanical clack, then a bright ching |
| `applause` | a crowd clapping, about two seconds |
| `alarm` | an alarm clock ringing, about a second |

### The score

Music composed in the file, beside the shots it scores: `score` and its `track`, `drums` and `code` lines in the header, then under each `section` a `play` line a track. The synth renders it offline with no dependency; `rvlib-montage score` plays and draws it alone.

```
score tempo 110 reverb 2 0.25
track lead pluck volume 0.6
track kick kick
code
  const CH = 'Am7 | Fmaj7 | C | G'

section open 4bars
  play lead voice(CH, 1, 64)
  play kick rep('k - h - ', 8)
```

**Notes**, one token a grid row, spaces between:

| token | what it is |
|---|---|
| `C4 C#4 Db4` | a note, octave 0 to 8 |
| `D4+F4+A4` | a chord: its notes start and hold together |
| `.` | hold the note before |
| `-` | silence |
| `k` | a drum letter |
| `\|` | nothing: a bar line for the eye |
| `v8:C4` | from this note on, the volume 0 to 15 (15 the instrument's own) |
| `@bell:C6` | from this note on, another instrument |

**Helpers**, read with no import:

| helper | what it does | example |
|---|---|---|
| `mel(text, unit = 1)` | a melody in shorthand: `E5/4` holds four rows, `-/2` two rows of silence | `mel('A4/2 C5/2 E5/4 -/2')` |
| `rep(part, n)` | a part n times | `rep('k - h - ', 8)` |
| `seq(...parts)` | parts one after the other | `seq(rep('k - ', 4), 's s s s')` |
| `transpose(text, semis)` | every note moved by semitones; drums, holds and rests kept | `transpose(LEAD, 12)` |
| `chart(text, bar = 16)` | a chord chart (`'Am7 \| F \| C \| G'`) as segments of rows | `chart('Am \| F')` |
| `parseChord(sym)` | a chord symbol (`'F#m7'`, `'G/B'`) as its root and tones | `parseChord('Bbmaj7')` |
| `bass(chart, style, oct = 2, bar = 16, beat = 4)` | a bass line over a chart, in a style (Bass styles) | `bass('Am \| F', 'octave')` |
| `arp(chart, shape, oct = 4, step = 2, bar = 16)` | an arpeggio: shape indexes the chord tones upward, one a step | `arp('Am \| F', [0, 1, 2, 1])` |
| `voice(chart, which, floor, bar = 16, restrike = 0)` | one tone of each chord at or above a midi floor; stack two or three for a pad | `voice('Am \| F', 1, 64)` |
| `chords(chart, floor, bar = 16, restrike = 0)` | each chord whole as one chord token, for strings, brass or a stab | `chords('Am \| F', 57)` |
| `midiToNote(midi)` | a midi number as a note (`60` is `C4`) | `midiToNote(60)` |
| `rest(n)` | n rows of silence | `rest(16)` |
| `gm(name \| program, { kit })` | a General MIDI instrument as data, for `export const instruments` | `gm('warm-pad')` |
| `INST` | the built in instruments as data, to start your own from | `{ ...INST.lead, vol: 0.3 }` |
| `KIT` | the default drum letters | `KIT.k` |
| `additive(levels, samples = 64)` | one cycle of a wave from its harmonic levels, for a `wave` instrument | `additive([1, 0.5, 0.25])` |

**Bass styles**, for `bass`:

| style | what it plays |
|---|---|
| `hold` | the root held the whole chord |
| `half` | the root, then the fifth at half |
| `quarter` | the root on every beat |
| `octave` | eighths bouncing root and octave |
| `drive` | straight eighths on the root, an octave jump on the last |
| `gallop` | an eighth and two sixteenths a beat |
| `walk` | quarters: root, third, fifth, a step to the next root |
| `waltz` | the root on the beat, the fifth on beats 2 and 3 |
| `pulse` | the root on beats 1 and 3, rests between |

**Instruments**, for `track` and `drums`:

| instrument | what it is |
|---|---|
| `lead` | a square lead with vibrato |
| `lead25` | a thinner pulse lead with vibrato |
| `flute` | a soft triangle flute |
| `ocarina` | a round triangle ocarina |
| `reed` | a reedy wave |
| `keys` | electric keys |
| `glock` | a glockenspiel |
| `cello` | a bowed saw cello |
| `bell` | a sine bell with a long ring |
| `pluck` | a short thin pluck |
| `arp` | a short pulse for arpeggios, panned right |
| `harmony` | a pulse for a second voice |
| `pad` | a soft filtered saw pad |
| `strings` | filtered saw strings |
| `brass` | filtered saw brass |
| `bass` | a triangle bass |
| `bassPulse` | a filtered pulse bass |
| `bassSaw` | a filtered saw bass |
| `sub` | a sine sub bass |
| `kick` | a kick drum |
| `snare` | a noise snare |
| `clap` | a hand clap |
| `hat` | a closed hat |
| `openhat` | an open hat |
| `crash` | a crash cymbal |
| `tom` | a tom |
| `shaker` | a shaker |

**Drum letters**, the default kit: `k` kick, `s` snare, `h` closed hat, `o` open hat, `c` crash, `x` shaker.

**Your own instruments**: `export const instruments = { … }` in the `code` block replaces the built in set (each `{ osc, vol, env, … }`, src/score/pattern.ts). **General MIDI**: `gm:<program>` on a track or a drum letter plays through FluidSynth, `gm:<drum>` a drum key; `rvlib-montage sound gm` lists the 128 programs, the drum keys and the kits.

### A project's own film rows

A film line that is no core kind is a film kind of `montage.config.ts` (`films`, Project config), or a film row of the project's own CLI, in any language:

| what | how |
|---|---|
| `"cli"` script of package.json | the command the engine asks `<cli> commands --json`, then runs for each film row |
| `--out <file>`, `--seconds <n>` | where the row writes its take, and for how long |
| `SK_TRAILER_SIZE`, `SK_TRAILER_FPS` | the cut's frame (`1280x720`) and frames a second, in its environment |
| `SK_TRAILER_DRAFT=1` | a draft build (`--draft`, half size) |
| `states <rle>` on its output | the parts of each frame a cut must not land on (`dialog*12,-*30`) |
| `@<file>` words | a recipe file: its text is the row's, its content in the take's key |

**A row**, as `commands --json` answers it (an array, or `{ commands: [...] }`):

| field | what it is |
|---|---|
| `path` | the words a film line starts with (`["scene"]`, or `"scene intro"`) |
| `film` | `still`: it writes one image at `--out`; `clip`: a video of `--seconds` |
| `words` | the words it takes and their types: each checked at its line, its value handed plain |
| `stamp` | the repo paths its takes film: their content is the take's world, over the unit's `stamp` |
| `version` | a bump films every take of the row again |
| `length` | `own`: it films as long as it plays (no `--seconds`) |
| `description` | one line, for the errors that list the rows |
| `sources` | the files whose content the answer depends on: the answer is kept and asked again when one changes |

**Word types**, for a row's `words` (each `{ type, arg?, optional?, min?, max?, values?, count?, pattern?, doc? }`):

| type | what it takes |
|---|---|
| `number` | a number, between `min` and `max` |
| `int` | a whole number |
| `enum` | one of its `values` |
| `point` | `count` numbers joined by commas (2 by default) |
| `time` | a time of the language, handed as seconds |
| `length` | a length of the language, handed as seconds |
| `cues` | `name@<time>` words, handed as `name@<seconds>` joined by commas |
| `file` | a file: found beside the .trailer, then in the repo, its content in the take's key |
| `text` | any text, quoted when it holds a space |
| `word` | one word, matched by `pattern` when it has one |
| `flag` | a word alone, no value |

### What a line needs

Every line works with Bun and ffmpeg alone, except:

| line | what it needs |
|---|---|
| `film url`, `film page` | filmed by the machine's Chrome or Chromium, which montage drives itself (`MONTAGE_CHROME` names another), or by a host's browser (`setHost({ filmUrl })`); the bare command films an http url, a route (`/pricing`) needs a host that serves the repo |
| `film cast` | Chrome or Chromium, as `film url`; a script, Bun's pty (Bun 1.3.5 or later) and python3 to make it the command's terminal; the font from Google Fonts once |
| `film recording` | a host's screen recorder (`setHost({ recording })`) |
| a brand, its styles, a logo, voices | `montage.config.ts` (Project config), or a host |
| `sfx "<prompt>"`, `music "<prompt>"`, a designed or cloned voice | comfy-ts on the PATH and the module folder `montage.config.ts` names (`comfy`) |
| a voice by ElevenLabs | `ELEVENLABS_API_KEY`, or the `elevenKey` argv of `montage.config.ts` |
| an `at` on spoken words, `said("…")` | its voices heard once by ElevenLabs Scribe (its key, as a voice's), each kept by its sound's bytes |
| `layer cutout … lift` | comfy-ts on the PATH and the module `cutout` of the comfy-ts folder `montage.config.ts` names (`comfy`) |
| a `.mid` file, a `gm:` track | `fluidsynth` and the GeneralUser GS soundfont in `~/.local/share/soundfonts/` (`SK_SOUNDFONT` names another) |
| `font "<family>"` | the network once: Google Fonts, kept in `~/.cache/rvlib-montage/fonts` (`MONTAGE_FONT_CACHE` names another) |
<!-- /language -->

## Embedding it

A program sets a host once, before it builds: where the engine caches, the brand, the guard over a cut's public words, a recorder, a browser that films pages, a plan of who films what. Each hook has a default, so the engine runs alone.

```ts
import { setHost, load, build, trailerFile } from 'rvlib-montage'

setHost({ cacheDir: (root) => `${root}/.cache/video`, loadBrand: async () => ({ name: 'Pong', palette: { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' } }) })
const l = await load(trailerFile(undefined, root, root), root)
await build(l, { refilm: null, final: false, say: console.log, cwd: root })
```

A repo plugs its own words in with one unit, `trailer({ sound, stamp, check, take, states, page })`, returned by the host's `loadUnit`: sounds resolved by id, the paths a take's world is, content checks, a film line's own take.

<!-- embedding: written by `bun scripts/language.ts` from src/language.ts; edit there, never here -->
**The unit**, `trailer({ … })`, each field optional:

| field | what it is |
|---|---|
| `sound` | sounds by id: `{ sfx, voice, music }`, each a function returning an audio file |
| `stamp` | the paths a take's world is (`['src', 'public']`); default the whole tree |
| `ref` | the commit a take's world is read at (`main`): an uncommitted edit moves nothing |
| `check` | in process, before filming: findings on the content the language cannot know |
| `take` | one film line's take when its words change what its row says (its version, length, world, recipe) |
| `states` | the `states` parts a cut may land on (`ignore`) and parts a shot never opens or ends on (`underWay`) |
| `holes` | a clip take that drops its picture for a few frames is filmed again once, then refused |
| `page` | the words a `film page` takes (`{ words }`): each checked at its line, made the url's query |

**The brand** a host's `loadBrand` returns: `{ name, tagline?, palette: { bg, accent, ink }, trailer? }`, its `trailer` the look and the voices. The look's fields are those of `brand.look` in `montage.config.ts`, and its sound fields the config's own:

| look | what it is |
|---|---|
| `ground` | the card's ground, middle then edge |
| `light` | words over footage |
| `edge` | the dark edge under words |
| `band` | the soft band behind a `line` title |
| `accent` | the key colour |
| `plate` | the caption's plate: `{ fill, line, ink, shadow }` |
| `chip` | the corner chip: `{ fill, ink, line }` |
| `font` | the face: `{ file \| family, weight }` |
| `logo` | the image a `logo` title draws, or `false` |
| `subtitle` | a logo's subtitle: `{ color, glow }` |
| `short` | the words of a short: `{ font, light, edge, accent, band, lit }` |
| `vertical` | what a vertical short wears (below) |
| `styles` | text styles by name, each a title's words (`big font "Bebas Neue" in letters`); one named like a built in style gives it defaults |

| vertical | what it is |
|---|---|
| `lockup` | over every frame: `{ image \| name, tag }`, or `false` |
| `watermark` | a bottom corner: `{ image, text, corner }`, or `false` |
| `end` | the end card: `{ image, name, lines, seconds }`, or `false` |

| sound | what it is |
|---|---|
| `comfy` | the comfy-ts module folder the free generators run (voices, sfx, music) |
| `elevenKey` | the argv that prints the ElevenLabs key (`ELEVENLABS_API_KEY` wins) |
| `voice` | the voice every `voice "<line>"` reads: `{ eleven }`, `{ clone }`, `{ design }` or `{ record }` |
| `voices` | more voices by name, for `voice "<line>" by <name>` |
| `sounds` | sound effects by name, for `sfx <name>`: a file, `{ file }`, `{ prompt, seconds?, hit?, seed? }` made on the GPU box, or `{ synth, pitch?, seed? }` a built-in sound moved in pitch; over a built-in sound of the same name |
<!-- /embedding -->

## Links

- [npm](https://www.npmjs.com/package/rvlib-montage): the package
- [CHANGELOG.md](CHANGELOG.md): what each version adds
- [examples/](examples/): the tour, the stage, the envelopes and the score, each a `.trailer` that builds from a clone
- [comfy-ts](https://www.npmjs.com/package/comfy-ts): the sounds and voices a prompt makes on a GPU box
- [Issues](https://github.com/rvion/rvlib-montage/issues): a bug, a word you miss

## License

MIT
