// the language reference: every word of the `.trailer` language with one line of meaning and a small example, keyed by
// the word and typed over the grammar's own tables, so a new cut, move, style, film, field or helper fails the
// typecheck until it has its line here. tests/language-doc.test.ts holds the rest (a line, an option word, a helper or
// an example the parser refuses), and the README's language part is written from it: bun scripts/language.ts
import type { TrailerDef } from './adapter.ts'
import type { CORE_FILMS, CutKind, DefaultLine, FilmVerb, LOOK_COLOURS, TitleStyle } from './grammar.ts'
import { LIBRARY } from './sound/library.ts'
import type { ENTRANCES, EXITS, THINGS } from './layer.ts'
import type { TrailerLookInput, VerticalLookInput } from './look.ts'
import type { MoveKind } from './motion.ts'
import type { BassStyle } from './score/compose.ts'
import type { INST, KIT } from './score/palette.ts'
import type { TrailerSoundInput } from './sound/brand.ts'
import type { WrapKind } from './wrap.ts'
import type { WordType } from './words.ts'

/** a line of the language: its form, what it does, a small example; `words` the option words it takes, each its
 *  meaning; `needs` the lines an example needs above it to parse (never shown) */
export interface LineDoc {
    form: string
    means: string
    example: string
    words?: Readonly<Record<string, string>>
    needs?: string
}

/** a word of a table (a cut, a move, a style): what it does, and its example when the plain one does not show it */
export interface WordDoc {
    means: string
    example?: string
}

// what a line needs that the bare command does not give; one place, so a host or a config that gives it edits one line
/** a brand's own title styles */
export const brandNote = 'the `styles` of `montage.config.ts` (Project config), or of the brand a host loads'
/** a sound made from words */
export const promptNote = 'made by [comfy-ts](https://www.npmjs.com/package/comfy-ts) on a GPU box, from the module folder `montage.config.ts` names (`comfy`); with no folder the build fails on it while `check` passes it. A file, or a `run` command, needs neither'
/** a line read aloud */
export const voiceNote = 'read by the voice `montage.config.ts` names (`voice`, `voices`): an ElevenLabs voice needs its key, a designed or cloned one comfy-ts and its folder; with none, the house narrator, which comfy-ts designs'
/** the start and end images */
export const thumbnailNote = 'an image you supply: any frame works, and `rvlib-montage shot <name>` writes nine frames of a shot to pick from'
/** a photo lifted from its background */
export const cutoutNote = 'the module `cutout` of the comfy-ts folder `montage.config.ts` names (`comfy`)'
/** page films */
export const pageNote = 'filmed by the machine\'s Chrome or Chromium, which montage drives itself (`MONTAGE_CHROME` names another), or by a host\'s browser (`setHost({ filmUrl })`); the bare command films an http url, a route (`/pricing`) needs a host that serves the repo'

export const HEADER: Readonly<Record<string, LineDoc>> = {
    trailer: { form: 'trailer <name>', means: "the cut's name: its outputs are named after it", example: 'trailer launch' },
    size: { form: 'size <W>x<H>', means: 'the frame in pixels, even, 160x90 to 3840x3840 (default 1920x1080)', example: 'size 1280x720' },
    fps: { form: 'fps <n>', means: 'frames a second, a whole number up to 60 (default 30)', example: 'fps 30' },
    thumbnail: { form: 'thumbnail <image>', means: `the start image the video opens on, its first 3 frames, copied beside the mp4; a build that ships needs it: ${thumbnailNote}`, example: 'thumbnail launch-thumbnail.jpg' },
    endcard: { form: 'endcard <image> | endcard none', means: `the end image a landscape cut ends on, its last 3 frames (the picture a YouTube end screen sits on); \`none\` for a film never made public; ${thumbnailNote}`, example: 'endcard launch-endcard.png' },
    music: { form: 'music <file|id|"prompt"|run "<cmd>"> [<words>]', means: 'the song the cut opens on; its words are the shot line `music`\'s', example: 'music assets/theme.mp3 from 2s fade-out 1s' },
    duck: { form: 'duck <dB> [sfx <dB>]', means: 'how far the music drops under a voice, -40 to 0 dB (default -10), and under each sfx', example: 'duck -12dB sfx -4dB' },
    master: { form: 'master <n> LUFS', means: "the mix's loudness, -30 to -8 LUFS, under a -1 dBTP limiter", example: 'master -14 LUFS' },
    'fade-in': { form: 'fade-in <time>', means: 'the picture fades in from black at the start', example: 'fade-in 0.5s' },
    cuts: { form: 'cuts keep time', means: "each shot's cut out is added to its written length, so every shot starts where the written lengths put it", example: 'cuts keep time' },
    vertical: {
        form: 'vertical [mark left|right] [outro card|none|<video>]',
        means: "an upright short (1080x1920 unless `size` says): a lockup over every frame, a watermark in a bottom corner, then an outro and an end card, drawn from the look's `vertical`",
        example: 'vertical mark left outro none',
        words: { mark: 'the bottom corner the watermark sits in', outro: 'what follows the short: the end card (default), nothing, or a video then the end card' },
    },
    band: { form: 'band "<text>" [over]', means: 'a thin band of words across the top of every frame, the picture scaled under it; `over` lays it over the picture instead', example: 'band "WIP: alpha version"' },
    watermark: {
        form: 'watermark [<image>] ["<words>"] [<corner>] [from <shot>] [to <shot>]',
        means: "a small mark in a corner of a landscape cut (default the brand's logo, top-right, the whole cut); corners `top-left`, `top-right`, `bottom-left`, `bottom-right`",
        example: 'watermark assets/logo.png "v1.2" bottom-right from demo',
    },
    defaults: {
        form: 'defaults <line> <words>',
        means: 'what every line of that kind starts from, in every shot; a line\'s own word wins, a section\'s defaults win over these (Defaults)',
        example: 'defaults voice by narrator at 0.3s',
    },
    sound: {
        form: 'sound <name> <file|"prompt"> [<words>]',
        means: "a sound effect named once for the cut: `sfx <name>` plays it, and the montage page says its name; over the project's `sounds` and the built-in sound of the same name",
        example: 'sound pop assets/pop.flac',
        words: { for: "a prompt's length (default 2 s)", seed: 'another seed is another take', hit: 'a made sound keeps its first hit alone' },
    },
    preset: { form: 'preset <name> <words>', means: 'words named once and used as `+<name>` on a film or title line; a later word of the line wins', example: 'preset hero style big in pop out fade' },
    base: { form: 'base <id>', means: 'the global process a page film reaches (the dev server it films), as the host resolves it', example: 'base web' },
    score: {
        form: 'score tempo <bpm> [<words>]',
        means: 'opens the music written in the file: its tracks and sections follow (The score)',
        example: 'score tempo 110 reverb 2 0.25',
        words: { tempo: 'beats a minute, 20 to 400', meter: 'beats a bar (default 4)', grid: 'rows a beat (default 4)', reverb: '`<seconds> <mix>`: the room, 0.1 to 10 s, mixed 0 to 1', 'fade-in': 'the score fades in over this time', volume: "the score's volume, 0 to 4" },
    },
    track: { form: 'track <name> <instrument> [volume <v>]', means: 'a voice of the score and the instrument it plays (Instruments, or `gm:<program>`); 16 at most', example: 'track lead pluck volume 0.6', needs: 'score tempo 120', words: { volume: "the track's volume, 0 to 4" } },
    drums: { form: 'drums <letter>=<instrument> …', means: 'the letters a pattern plays as drums, over the default kit (k s h o c x); under a section, for that section', example: 'drums k=kick s=clap', needs: 'score tempo 120' },
    code: { form: 'code', means: 'a block of TypeScript under it, indented: constants and helpers every `play` reads, and `export const instruments` for your own', example: "code\n  const CH = 'Am | F | C | G'", needs: 'score tempo 120' },
}

export const SECTION: Readonly<Record<string, LineDoc>> = {
    section: {
        form: 'section <name> <length> [tempo <bpm>] [meter <n>] [grid <n>]',
        means: 'a part of the timeline: the shot under it lands on its start; under a score it is also what each track plays',
        example: 'section drop 8bars tempo 128',
        words: { tempo: 'its own tempo, 20 to 400', meter: 'its beats a bar, 1 to 16', grid: 'its rows a beat, 1 to 32' },
    },
    play: { form: 'play <track|*> <expression>', means: 'what a track plays over its section, TypeScript over the helpers; `*` a record of tracks; a quoted string is a melody', example: "play lead mel('A4/2 C5/2 E5/4')", needs: 'score tempo 120\ntrack lead pluck\nsection s 2bars' },
    mark: { form: 'mark <name> at <time>', means: "a named moment of the section, from its start: a title, an sfx or a cut lands on it (`at <name>+0.5s`)", example: 'mark hit at 2beats', needs: 'section s 2bars tempo 120' },
    defaults: {
        form: 'defaults [<line>] <words>',
        means: "what every line of that kind in the section's shots starts from, over the header's (Defaults); a bare `defaults <words>` is the film words",
        example: 'defaults cut fade 0.3s',
        needs: 'section s 2s',
    },
    stop: { form: 'stop at <time>', means: 'the score and its room cut dead there, from the section\'s start', example: 'stop at 1bar', needs: 'score tempo 120\nsection s 2bars' },
}

export const SHOT: Readonly<Record<string, LineDoc>> = {
    shot: { form: 'shot <name> [<length>]', means: "a shot of the cut, in the order written; with no length, the section it opens, else `defaults shot`", example: 'shot rally 3s' },
    footage: { form: 'footage <name> <length>', means: 'a take filmed like a shot and never cut in: a grid or a split reads it; it takes `film`, `from` and `frame` only', example: 'footage rings 4s' },
    film: { form: 'film <kind> …', means: 'what the shot shows, one line a shot (Film lines); option lines indented under it read as its words', example: 'film card' },
    title: { form: 'title "<text>" [<words>]', means: 'words over the shot; `*word*` in the accent, `\\n` breaks a line (Titles)', example: 'title "Two paddles, one *ball*" style line in rise' },
    progress: {
        form: 'progress "<a>|<b>|…" every <time> [at <time>] [place top|bottom]',
        means: 'a row of steps, each named in turn, one notch filled each `every`',
        example: 'progress "draw|cut|ship" every 1s',
        words: { at: 'when the first step shows', every: 'how long each step stands', place: 'top (default) or bottom' },
    },
    sfx: {
        form: 'sfx <file|name|"prompt"|run "<cmd>"> [<words>]',
        means: `a sound effect at a moment of the shot: a file, a name (the project's \`sounds\`, else a built-in sound, Sound effects), or a quoted prompt, ${promptNote}`,
        example: 'sfx pop at 0.25s every 0.12s times 9 volume 0.5',
        words: { at: 'its moment in the shot: a time, a section or mark and a time from it, or words a voice says (`"the coin"+0.2s`)', volume: '0 to 4 (default 1)', for: "a made sound's length (default 2 s)", seed: 'another seed is another take of a made sound', every: 'with times: the time between two plays', times: 'with every: how many plays, 2 to 500', hit: 'a made sound keeps its first hit alone' },
    },
    voice: {
        form: 'voice "<line>" [by <voice>] | voice file <path> [clean [from <t>] [to <t>]] | voice run "<cmd>"',
        means: `a spoken line, ${voiceNote}; or a recorded file, levelled`,
        example: 'voice file assets/intro.wav at 0.5s clean',
        words: { at: 'its moment in the shot: a time, or words a voice written above it says (`"the coin"`)', volume: '0 to 4 (default 1)', by: 'another voice of `voices`, by its name', seed: 'another seed is another read', clean: 'a recorded file made clean before it plays (noise, silence, level)', from: 'with clean: the part kept starts here, in the file\'s own time', to: 'with clean: the part kept ends here' },
    },
    music: {
        form: 'music <file|id|none|"prompt"|run "<cmd>"> [<words>]',
        means: `the music changes as the shot starts, a crossfade over its fade-in; \`none\` for silence; a \`.mid\` file plays through FluidSynth; a quoted prompt is ${promptNote}`,
        example: 'music assets/drop.mp3 fade-in 0.5s volume 0.8',
        words: { from: 'where in the song it starts', 'fade-in': 'its fade in, and the crossfade from the music before', 'fade-out': 'its fade out at the end of the cut', volume: '0 to 4 (default 1)', by: 'the engine a prompt is made by: `stable-audio` or `ace-step`', for: "a made song's length", seed: 'another seed is another take', take: "which take of a song id the project's sound resolver keeps", variant: 'it plays only in this music variant (`--variant <name>`); the first named is the default' },
    },
    cut: { form: 'cut <kind> [<time>]', means: 'how the shot leaves for the next one (Cuts); default 0.5 s, a drawn cut its own; the last shot ends on `fade`, `dip-black` or `dip-white`', example: 'cut fade 0.4s' },
    starts: { form: 'starts on <section|mark> [+|-<time>]', means: 'the shot lands on that moment: the shot before it is fitted to end there', example: 'starts on drop -1beat', needs: 'section drop 2bars tempo 120' },
    from: { form: 'from <time>', means: 'skip this much of the take at its start', example: 'from 1.5s' },
    push: { form: 'push <zoom>', means: 'a slow push in to this zoom over the shot, 1 to 3', example: 'push 1.15' },
    frame: { form: 'frame <factor> [at <x>,<y>]', means: 'crop the take by this factor, 1 to 3, about its middle or a point (0 to 1 across and down)', example: 'frame 1.4 at 0.3,0.6' },
    lift: { form: 'lift <gamma>', means: 'lift the dark tones of the take, 1 to 2', example: 'lift 1.3' },
    shake: { form: 'shake [at <time>] [for <time>] [strength <n>]', means: 'the picture shakes (default 0.4 s, strength 1, 0.2 to 3)', example: 'shake at 1s strength 2', words: { at: 'when it starts', for: 'how long it shakes', strength: 'how hard, 0.2 to 3' } },
    flash: { form: 'flash [at <time>] [for <time>]', means: 'a white flash (default 0.25 s)', example: 'flash at 1s', words: { at: 'when it flashes', for: 'how long' } },
    layer: { form: 'layer <thing> [<words>]', means: 'a thing a `film stage` draws over its ground, in the order written (The stage)', example: 'layer stamp "DONE" pos 1000,400 rot -10 in slam 0.14s' },
    wrap: {
        form: 'wrap browser|window|phone [<words>]',
        means: "the shot in an envelope over the brand's ground (Envelopes and terminals): its take fills the envelope's box; a page or a cast wrapped films at the box's shape",
        example: 'wrap browser url "example.com/pricing"',
        words: {
            url: "the browser's address bar (default: a page film's http url)",
            title: "the browser's tab, the window's title bar (default: a cast's file name in a window)",
            on: "what lies under it: a colour or a picture (default: the brand's ground)",
            scale: "its height, a share of the frame's, 0.3 to 1 (browser 0.86, window 0.84, phone 0.9)",
            shadow: 'its shadow, 0 to 1 (default 0.5)',
            light: 'the light chrome; dark by default',
        },
    },
}

/** the envelopes of `wrap`; each has its frame in docs/words/wrap-<kind>.png */
export const WRAP_DOCS: Readonly<Record<WrapKind, string>> = {
    browser: 'a Chrome like window: its tabs and lights, back, forward, reload and the address bar',
    window: 'a desktop window: its title bar and three lights',
    phone: 'a modern phone: its frame and side buttons, the status bar with the time, the island, the signal and the battery',
}

/** a cast script's fields: `film cast <script.json>` records it in a pty each time the take films */
export const CAST_SCRIPT_DOCS: readonly (readonly [string, string])[] = [
    ['cols, rows', "the terminal's size in cells"],
    ['cmd', 'the command as a list of words: `["bash", "--norc", "--noprofile", "-i"]`'],
    ['cwd, env', "the folder it runs in, from the script's own; its variables, `$NAME` the caller's"],
    ['steps', 'in order, each `{ wait?, cap?, optional?, pause?, type?, cps?, steady?, end? }`: wait for a pattern the output prints (`cap` seconds at most, `optional` skips it when it never prints), pause, type the keys (`\\r` enter, `\\u001b[B` down) at `cps` keys a second with a human rhythm (`steady` an even one), then rest `end` seconds'],
    ['max, kill, drain', 'the most seconds it records (180); stop the command after the last step; seconds of output kept after it (1.5)'],
    ['hide', 'patterns cut from what it prints before it is kept; a match the cut missed fails the recording'],
]

/** the things a `layer` line draws */
export const LAYER_THINGS: Readonly<Record<(typeof THINGS)[number], LineDoc>> = {
    image: {
        form: 'image <picture|svg> [cover | fit <W>x<H>] [frame <px>[,<bottom px>]] [paper <#c>]',
        means: 'a picture or an svg file',
        example: 'image photo.jpg fit 400x300 frame 14,40',
        words: { cover: 'scaled to fill the frame, as a ground is', fit: 'scaled down into a box of pixels', frame: 'a paper border, its bottom wider: a print', paper: "the frame's colour" },
    },
    cutout: {
        form: 'cutout <picture|svg> [lift [subject "<name>"]] [bust] [edge <px>] [height <px>] [nudge <dx>,<dy>] [head <n>]',
        means: 'a picture with an alpha drawn as a paper cut out: a white edge, its colour lifted',
        example: 'cutout figure.svg bust edge 8',
        words: { lift: `a photo with no alpha: its subject lifted from its background first, on the GPU box (${cutoutNote}), kept by the photo's bytes`, subject: 'with lift: what to lift, by its name ("the dog"); default the main subject', bust: 'crop head and shoulders from the alpha', edge: 'the white edge, 0 to 60 px (default 6)', height: 'its height in pixels (default 520)', nudge: 'with bust: move the crop, `<dx>,<dy>` in head widths (numbers or expressions, read once a copy)', head: "with bust: the head's share (a number or an expression)" },
    },
    label: { form: 'label "<text>" [pad <x>,<y>] [<paper words>]', means: 'words on a torn paper label', example: 'label "A shot the engine draws" pad 30,12', words: { pad: 'the paper round the words, in pixels across and down' } },
    stamp: { form: 'stamp "<text>" [<paper words>]', means: 'words as an ink stamp', example: 'stamp "DONE" ink #288c46' },
    bubble: { form: 'bubble "<text>" [tail left|right] [<paper words>]', means: 'a speech bubble', example: 'bubble "Hello!" tail right', words: { tail: 'the side its tail points from: left (default) or right' } },
    badge: { form: 'badge "<text>" [head "<word>"] [<paper words>]', means: 'a name badge', example: 'badge "Ada" head "HELLO"', words: { head: 'the word over the name' } },
    note: { form: 'note "<text>" [<paper words>]', means: 'a post-it note', example: 'note "call back"' },
    rays: { form: 'rays [color <#c>] [spin <n>] [count <n>]', means: "light rays turning about the layer's place", example: 'rays color #ffe6b4 count 12', words: { color: 'their colour', spin: 'turns a second, -20 to 20', count: 'how many, 2 to 64' } },
    confetti: {
        form: 'confetti [count <n>] [fall <px>] [size <min>,<max>] [colors <#c>,…] [seed <word>] [round]',
        means: "paper confetti: still, or falling from the layer's `at`",
        example: 'confetti fall 300 count 90',
        words: { count: 'how many, 1 to 2000', fall: 'pixels a second they fall (0: still)', size: 'their size in pixels', colors: 'their colours', seed: 'another seed, another scatter', round: 'dots in place of paper bits' },
    },
    fill: { form: 'fill <#colour>', means: "the whole frame in one colour, under the layer's alpha", example: 'fill #000000 alpha 0.5' },
}

/** the words of a paper thing (label, stamp, bubble, badge, note) */
export const PAPER_WORDS: Readonly<Record<string, string>> = {
    size: 'the size of its words, 6 to 600 px',
    font: 'a font family',
    weight: '100 to 900',
    ink: 'the colour of its words',
    paper: 'the colour of its paper',
}

/** the words every layer takes; a value is a number or a `{TypeScript}` expression over `t` (seconds into the shot), `d` (its length) and `i` (the copy), with the `code` block's names */
export const LAYER_WORDS: Readonly<Record<string, WordDoc>> = {
    pos: { means: 'where it stands, in pixels of the frame', example: 'pos 640,360' },
    anchor: { means: 'the point of the thing at `pos`, 0 to 1 across and down (default the middle)', example: 'anchor 0.5,1' },
    scale: { means: 'its scale, one value or across,down', example: 'scale 1.4' },
    rot: { means: 'its turn in degrees', example: 'rot -6' },
    alpha: { means: 'its opacity, 0 to 1', example: 'alpha {t / d}' },
    flip: { means: 'mirrored', example: 'flip' },
    at: { means: 'when it appears, from the shot\'s start; or words a voice of the shot says', example: 'at "the coin"+0.1s' },
    until: { means: 'when it goes; or words a voice says', example: 'until 4s' },
    in: { means: 'how it comes in: an entrance and its time', example: 'in pop 0.3s' },
    out: { means: 'how it goes out at `until`: an exit and its time', example: 'out fade 0.3s' },
    boil: { means: 'degrees of jitter, a new angle 12 times a second: the cut out look', example: 'boil 2' },
    hop: { means: 'a hop: its period in seconds and its height in pixels', example: 'hop 0.42,16' },
    reveal: { means: 'how much of it shows from its left edge, 0 to 1', example: 'reveal {t / 2}' },
    shadow: { means: 'a soft shadow: `<dx>,<dy>,<blur>,<opacity>`, or alone for the paper look\'s', example: 'shadow' },
    each: { means: 'copies, each with its own `i` from 0', example: 'each 6' },
    name: { means: 'a name another layer rides with `on`', example: 'name hero' },
    on: { means: "the layer it rides: its place, turn and scale are the parent's, then its own", example: 'on hero' },
    seed: { means: 'the seed of its jitter and confetti (default its line)', example: 'seed 3' },
    clip: { means: 'only this rectangle of the frame shows it: `<x>,<y>,<w>,<h>` in pixels', example: 'clip 0,0,640,720' },
}

export const ENTRANCE_DOCS: Readonly<Record<(typeof ENTRANCES)[number], string>> = {
    pop: 'pops up from small, a little past its size',
    rise: 'rises into place',
    drop: 'drops into place',
    fade: 'fades in',
    slam: 'slams down from large, as a stamp',
    grow: 'grows from nothing',
}

export const EXIT_DOCS: Readonly<Record<(typeof EXITS)[number], string>> = {
    fade: 'fades out',
    shrink: 'shrinks to nothing',
    sink: 'sinks away',
    fly: 'flies off',
}

type CoreFilm = (typeof CORE_FILMS)[number]
/** the film kinds; `row` a film row of the project's own CLI */
export const FILMS: Readonly<Record<CoreFilm | 'row', LineDoc>> = {
    clip: { form: 'clip <video>', means: 'the file itself (.mp4, .webm, .mov, .mkv)', example: 'clip assets/rally.mp4' },
    recording: { form: 'recording <name>', means: "a take of the host's screen recorder, found by its name; the bare command has no recorder", example: 'recording demo' },
    image: { form: 'image <picture>', means: 'the picture held for the shot (.png, .jpg, .webp)', example: 'image assets/poster.png' },
    card: { form: 'card [<#colour>]', means: "the brand's ground, for a title or an end card (the house colours with no brand); a colour: a flat field of it", example: 'card #ffffff' },
    run: {
        form: 'run "<command>" [still] [reads <file>,…]',
        means: 'any command that writes the take at `{out}`; marks `{seconds}`, `{w}`, `{h}`, `{fps}`; filmed once, then kept',
        example: 'run "ffmpeg -f lavfi -i testsrc2=s={w}x{h}:r={fps}:d={seconds} {out}"',
        words: { still: 'the command writes an image, held for the shot', reads: 'the files it reads: their content is part of the take\'s key' },
    },
    url: {
        form: 'url <route> [viewport <W>x<H>] [wait <time>] [still]',
        means: `a page of the dev url (a route) or any http url; ${pageNote}`,
        example: 'url /pricing viewport 1280x800 wait 1s',
        words: { viewport: "the page's css size", wait: 'how long it waits before it films', still: 'a png of the page, else a clip of its largest canvas' },
    },
    cast: {
        form: 'cast <file.cast | script.json> [from <time>] [speed <k>] [idle <time>] [trickle <n>] [theme dark|light] [font "<family>"] [viewport <W>x<H>]',
        means: 'a terminal session drawn by xterm.js: an asciicast replayed, or a script recorded for real in a pty each time the take films, its keys typed with a human rhythm (Envelopes and terminals); the terminal fills the take, its cells as big as they fit',
        example: 'cast demo.cast speed 1.5 idle 0.6s',
        words: {
            from: 'the cast time the take starts at',
            speed: 'cast seconds a second of the take, 0.1 to 20',
            idle: 'a pause longer than this is cut to it',
            trickle: 'a burst printed at once spread at this many lines a second',
            theme: 'dark (default) or light',
            font: 'a Google Fonts family (default JetBrains Mono)',
            viewport: "the take's frame in pixels (default: the shot's, or its envelope's box)",
        },
    },
    page: {
        form: 'page <route> [viewport <W>x<H>] [wait <time>] [step <hook>] [still] <words>',
        means: `a page filmed frame by frame: before each frame it calls \`window[step](t)\` (default \`__trailerStep\`), then waits for its \`shot-ready\` mark; its other words are the url's query; ${pageNote}`,
        example: 'page /look theme dark',
    },
    grid: {
        form: 'grid <a>,<b>,… [pop <time>] [grow <s>,<s>]',
        means: 'up to nine takes of other shots or footage in one frame, each playing',
        example: 'grid a,b,c,d pop 0.2s',
        words: { pop: 'cell i pops in at i times this', grow: 'nine cells grow out of the first, settled on 2 by 2 then on all nine at these seconds' },
    },
    split: {
        form: 'split <a>,<b>[,<c>] [angle <deg>] [slide <time>]',
        means: 'two or three takes cut by slanted seams, each pane sliding in',
        example: 'split a,b angle 40',
        words: { angle: 'the seams lean this far from upright, 0 to 70', slide: 'how long each pane slides in (default 0.3 s)' },
    },
    stage: {
        form: 'stage [<picture> | paper <#colour> | card] [rate <n>]',
        means: "a picture the engine draws itself: a ground (the card by default), then the shot's `layer` lines over it (The stage)",
        example: 'stage paper #fad28c rate 12',
        words: { rate: 'drawings a second, 1 to 120 (default every frame); 12 gives the cut out look' },
    },
    row: {
        form: '<words>',
        means: "a film kind of `montage.config.ts`, or a film row of the project's own CLI: the engine runs `<cli> <words> --out <file> [--seconds <n>]` (A project's own film rows)",
        example: 'scene intro speed 2',
    },
}

/** the cuts; each has its frames in docs/words/cut-<kind>.png */
export const CUT_DOCS: Readonly<Record<CutKind, string>> = {
    hard: 'no transition: the next shot starts on the next frame',
    fade: 'a crossfade',
    'fade-fast': 'a crossfade on a fast curve',
    'fade-slow': 'a crossfade on a slow curve',
    dissolve: 'a grain dissolve: the pixels change at random',
    grays: 'through gray tones into the next',
    blur: 'a horizontal blur from one to the next',
    'dip-black': 'fades to black, then up on the next',
    'dip-white': 'fades to white, then down on the next',
    'slide-left': 'both slide left, the next pushing the first out',
    'slide-right': 'both slide right, the next pushing the first out',
    'slide-up': 'both slide up, the next pushing the first out',
    'slide-down': 'both slide down, the next pushing the first out',
    'cover-left': 'the next slides in leftward over the first',
    'cover-right': 'the next slides in rightward over the first',
    'cover-up': 'the next slides in upward over the first',
    'cover-down': 'the next slides in downward over the first',
    'reveal-left': 'the first slides out left, uncovering the next',
    'reveal-right': 'the first slides out right, uncovering the next',
    'reveal-up': 'the first slides out up, uncovering the next',
    'reveal-down': 'the first slides out down, uncovering the next',
    'wipe-left': 'a hard edge sweeps left',
    'wipe-right': 'a hard edge sweeps right',
    'wipe-up': 'a hard edge sweeps up',
    'wipe-down': 'a hard edge sweeps down',
    'smooth-left': 'a soft edge sweeps left',
    'smooth-right': 'a soft edge sweeps right',
    'smooth-up': 'a soft edge sweeps up',
    'smooth-down': 'a soft edge sweeps down',
    'slice-left': 'the next comes in as slices, leftward',
    'slice-right': 'the next comes in as slices, rightward',
    'slice-up': 'the next comes in as slices, upward',
    'slice-down': 'the next comes in as slices, downward',
    'wind-left': 'ragged streaks blow the first away to the left',
    'wind-right': 'ragged streaks blow the first away to the right',
    'wind-up': 'ragged streaks blow the first away upward',
    'wind-down': 'ragged streaks blow the first away downward',
    'whip-left': 'a whip pan: both fly past left, blurred (drawn, 0.35 s)',
    'whip-right': 'a whip pan: both fly past right, blurred (drawn, 0.35 s)',
    'whip-up': 'a whip pan: both fly past up, blurred (drawn, 0.35 s)',
    'whip-down': 'a whip pan: both fly past down, blurred (drawn, 0.35 s)',
    'squeeze-h': 'the first squeezes to a vertical line, the next opens out',
    'squeeze-v': 'the first squeezes to a horizontal line, the next opens out',
    zoom: 'zooms into the first, onto the next',
    'wipe-tl': 'a wipe from the top left corner',
    'wipe-tr': 'a wipe from the top right corner',
    'wipe-bl': 'a wipe from the bottom left corner',
    'wipe-br': 'a wipe from the bottom right corner',
    'diag-tl': 'a diagonal edge from the top left',
    'diag-tr': 'a diagonal edge from the top right',
    'diag-bl': 'a diagonal edge from the bottom left',
    'diag-br': 'a diagonal edge from the bottom right',
    radial: 'a clock hand sweeps round',
    'open-h': 'doors open from the middle, left and right',
    'close-h': 'doors close to the middle, from left and right',
    'open-v': 'doors open from the middle, up and down',
    'close-v': 'doors close to the middle, from top and bottom',
    circle: 'a circle opens from the middle',
    'circle-close': 'a circle closes to the middle',
    'circle-crop': 'a circle closes to black, then opens on the next',
    'rect-crop': 'a rectangle closes to black, then opens on the next',
    pixel: 'pixelates, then resolves on the next',
    glitch: 'the picture tears (colours split, bands torn sideways, grain) round a flicker to the next (drawn, 0.3 s)',
    leak: "two soft lights of the look burn across a dissolve (drawn, 0.8 s)",
}

/** the built in title styles; each has a frame in docs/words/style-<style>.png */
export const STYLE_DOCS: Readonly<Record<Exclude<TitleStyle, 'progress'>, WordDoc>> = {
    logo: { means: "the logo over a large word, a subtitle on the next line, a soft shade round them; the logo is the brand's", example: 'title "Pong\\nfree in your browser" style logo' },
    big: { means: 'a strong display line in the upper third, thick edge, accent stroke inside', example: 'title "LEVEL UP" style big' },
    caption: { means: 'words on a plate led by an accent dot, at the bottom (the default style)', example: 'title "Two paddles, one *ball*"' },
    corner: { means: 'a word chip in the bottom left corner (top left at `place top`)', example: 'title "new" style corner' },
    line: { means: 'a tagline: light words centred low on a soft dark band', example: 'title "Made for small screens" style line' },
    short: { means: "a short's caption: large words in the middle of an upright frame", example: 'title "We gave the fans their own *tees*" style short' },
}

/** a title's words; `style` also names a brand's own style */
export const TITLE_WORD_DOCS: Readonly<Record<string, WordDoc>> = {
    style: { means: `a built in style, or a style the brand names (\`trailer.styles\`): ${brandNote}`, example: 'style big' },
    at: { means: 'when it shows in the shot: a time, a section or mark and a time from it, or words a voice of the shot says', example: 'at 0.5s' },
    for: { means: "how long it stands (default to the shot's end)", example: 'for 2s' },
    place: { means: '`top`, `middle` or `bottom`', example: 'place top' },
    knock: { means: 'at this time it tips and flies out (its exit, in place of `out`)', example: 'knock 1.5s' },
    in: { means: 'how it comes in: a move and its time (Moves)', example: 'in pop 0.4s' },
    out: { means: 'how it goes out: a move played backwards', example: 'out fade' },
    '+<preset>': { means: 'the words of a header preset, in place', example: '+hero' },
    font: { means: 'a font file, or a Google Fonts family fetched and kept', example: 'font "Bebas Neue"' },
    weight: { means: 'the font weight, 100 to 1000', example: 'weight 700' },
    size: { means: 'the size in pixels of a frame 1080 tall, 6 to 600', example: 'size 140' },
    color: { means: 'the fill (Colours)', example: 'color #ffb547' },
    gradient: { means: 'two to four colours top to bottom, each `<colour>[@<share>]`', example: 'gradient light,accent@0.7' },
    outline: { means: '`<px>[,<colour>]`: a stroke outside the letters', example: 'outline 10,#2a1020' },
    inner: { means: '`<px>[,<colour>]`: a stroke inside the outline', example: 'inner 4,accent' },
    drop: { means: '`<px>[,<colour>]`: a hard drop under the letters', example: 'drop 8,edge' },
    shadow: { means: '`<px>[,<colour>[,<fall>]]`: a soft shadow, its blur and how far it falls', example: 'shadow 24,#000000aa,10' },
    glow: { means: '`<px>[,<colour>]`: a soft glow round the letters', example: 'glow 30,accent' },
    fit: { means: 'logo: the widest share of the frame the word takes, 0.1 to 1', example: 'fit 0.6' },
    sub: { means: "logo and big: the subtitle's height to the word's, 0.05 to 1", example: 'sub 0.4' },
    gap: { means: 'logo: the space between the word and its subtitle, a share of the word', example: 'gap 0.2' },
    middle: { means: "logo: the word's middle at this share of the frame's height", example: 'middle 0.45' },
    shade: { means: 'logo and big: the soft shade round the words, 0 for none, up to 2', example: 'shade 0' },
}

/** the words of a title that need the logo style, so an example of one is drawn as a logo */
export const LOGO_ONLY: readonly string[] = ['fit', 'gap', 'middle']

/** the title moves; each has its frames in docs/words/move-<move>.png */
export const MOVE_DOCS: Readonly<Record<MoveKind, string>> = {
    none: 'no move: it is there, then gone',
    fade: 'fades',
    rise: 'fades in rising a little',
    drop: 'fades in dropping a little',
    slide: 'fades in sliding from the left',
    pop: 'pops up from small, a little past its size',
    shake: 'shakes into place',
    blur: 'comes into focus',
    wipe: 'wipes on from the left',
    typewriter: 'letter by letter, as typed',
    letters: 'letter by letter, each rising in turn',
    wave: 'letter by letter, each bouncing up in a wave',
}

/** the colour words: besides #rgb, #rrggbb and #rrggbbaa (its last two digits the alpha) */
export const COLOUR_DOCS: Readonly<Record<(typeof LOOK_COLOURS)[number], string>> = {
    light: "the look's light: words over footage",
    edge: "the look's dark edge under words",
    accent: "the look's key colour: `*word*`, the caption's dot, the chip",
}

export const TIME_DOCS: readonly (readonly [string, string])[] = [
    ['1.5s, 400ms, 0:04', 'seconds, milliseconds, minutes and seconds'],
    ['2bars, 1beat, 1bar+2beats', 'under a tempo (a score, or a section with `tempo`)'],
    ['drop, drop+0.5s, hit-1beat', 'an `at`: a section or a mark, and a time from it'],
    ['"the coin", "the coin"+0.2s', 'an `at`: the moment a voice of the shot starts saying these words, and a time from it (Beats on spoken words)'],
]

/** the lines a `defaults` line gives words to */
export const DEFAULT_LINE_DOCS: readonly (readonly [DefaultLine, string])[] = [
    ['cut', 'the cut of every shot that writes none (the last one only a fade or a dip)'],
    ['title', "a title's words"],
    ['voice', "a voice's words (a word a line's form does not take is passed over: `by` on a recorded file)"],
    ['sfx', "an sfx's words"],
    ['film', "a declared film row's words (each row reads the words it declares)"],
    ['shot', 'the length of a shot line that names none'],
]

/** the helpers every `code` block and `play` line reads with no import */
export const HELPER_DOCS: Readonly<Record<string, LineDoc>> = {
    mel: { form: "mel(text, unit = 1)", means: 'a melody in shorthand: `E5/4` holds four rows, `-/2` two rows of silence', example: "mel('A4/2 C5/2 E5/4 -/2')" },
    rep: { form: 'rep(part, n)', means: 'a part n times', example: "rep('k - h - ', 8)" },
    seq: { form: 'seq(...parts)', means: 'parts one after the other', example: "seq(rep('k - ', 4), 's s s s')" },
    transpose: { form: 'transpose(text, semis)', means: 'every note moved by semitones; drums, holds and rests kept', example: "transpose(LEAD, 12)" },
    chart: { form: 'chart(text, bar = 16)', means: "a chord chart (`'Am7 | F | C | G'`) as segments of rows", example: "chart('Am | F')" },
    parseChord: { form: 'parseChord(sym)', means: "a chord symbol (`'F#m7'`, `'G/B'`) as its root and tones", example: "parseChord('Bbmaj7')" },
    bass: { form: 'bass(chart, style, oct = 2, bar = 16, beat = 4)', means: 'a bass line over a chart, in a style (Bass styles)', example: "bass('Am | F', 'octave')" },
    arp: { form: 'arp(chart, shape, oct = 4, step = 2, bar = 16)', means: 'an arpeggio: shape indexes the chord tones upward, one a step', example: "arp('Am | F', [0, 1, 2, 1])" },
    voice: { form: 'voice(chart, which, floor, bar = 16, restrike = 0)', means: 'one tone of each chord at or above a midi floor; stack two or three for a pad', example: "voice('Am | F', 1, 64)" },
    chords: { form: 'chords(chart, floor, bar = 16, restrike = 0)', means: 'each chord whole as one chord token, for strings, brass or a stab', example: "chords('Am | F', 57)" },
    midiToNote: { form: 'midiToNote(midi)', means: 'a midi number as a note (`60` is `C4`)', example: 'midiToNote(60)' },
    rest: { form: 'rest(n)', means: 'n rows of silence', example: 'rest(16)' },
    gm: { form: 'gm(name | program, { kit })', means: 'a General MIDI instrument as data, for `export const instruments`', example: "gm('warm-pad')" },
    INST: { form: 'INST', means: 'the built in instruments as data, to start your own from', example: '{ ...INST.lead, vol: 0.3 }' },
    KIT: { form: 'KIT', means: 'the default drum letters', example: 'KIT.k' },
    additive: { form: 'additive(levels, samples = 64)', means: 'one cycle of a wave from its harmonic levels, for a `wave` instrument', example: 'additive([1, 0.5, 0.25])' },
}

export const BASS_DOCS: Readonly<Record<BassStyle, string>> = {
    hold: 'the root held the whole chord',
    half: 'the root, then the fifth at half',
    quarter: 'the root on every beat',
    octave: 'eighths bouncing root and octave',
    drive: 'straight eighths on the root, an octave jump on the last',
    gallop: 'an eighth and two sixteenths a beat',
    walk: 'quarters: root, third, fifth, a step to the next root',
    waltz: 'the root on the beat, the fifth on beats 2 and 3',
    pulse: 'the root on beats 1 and 3, rests between',
}

/** the pattern tokens, one a grid row */
export const NOTE_DOCS: readonly (readonly [string, string])[] = [
    ['C4 C#4 Db4', 'a note, octave 0 to 8'],
    ['D4+F4+A4', 'a chord: its notes start and hold together'],
    ['.', 'hold the note before'],
    ['-', 'silence'],
    ['k', 'a drum letter'],
    ['|', 'nothing: a bar line for the eye'],
    ['v8:C4', 'from this note on, the volume 0 to 15 (15 the instrument\'s own)'],
    ['@bell:C6', 'from this note on, another instrument'],
]

export const INSTRUMENT_DOCS: Readonly<Record<keyof typeof INST, string>> = {
    lead: 'a square lead with vibrato',
    lead25: 'a thinner pulse lead with vibrato',
    flute: 'a soft triangle flute',
    ocarina: 'a round triangle ocarina',
    reed: 'a reedy wave',
    keys: 'electric keys',
    glock: 'a glockenspiel',
    cello: 'a bowed saw cello',
    bell: 'a sine bell with a long ring',
    pluck: 'a short thin pluck',
    arp: 'a short pulse for arpeggios, panned right',
    harmony: 'a pulse for a second voice',
    pad: 'a soft filtered saw pad',
    strings: 'filtered saw strings',
    brass: 'filtered saw brass',
    bass: 'a triangle bass',
    bassPulse: 'a filtered pulse bass',
    bassSaw: 'a filtered saw bass',
    sub: 'a sine sub bass',
    kick: 'a kick drum',
    snare: 'a noise snare',
    clap: 'a hand clap',
    hat: 'a closed hat',
    openhat: 'an open hat',
    crash: 'a crash cymbal',
    tom: 'a tom',
    shaker: 'a shaker',
}

/** what each default drum letter plays (KIT) */
export const KIT_DOCS: Readonly<Record<keyof typeof KIT, string>> = { k: 'kick', s: 'snare', h: 'closed hat', o: 'open hat', c: 'crash', x: 'shaker' }

/** the fields of a film row, as `<cli> commands --json` answers it */
export const ROW_FIELDS: Readonly<Record<keyof FilmVerb | 'sources', string>> = {
    path: 'the words a film line starts with (`["scene"]`, or `"scene intro"`)',
    film: '`still`: it writes one image at `--out`; `clip`: a video of `--seconds`',
    words: 'the words it takes and their types: each checked at its line, its value handed plain',
    stamp: "the repo paths its takes film: their content is the take's world, over the unit's `stamp`",
    version: 'a bump films every take of the row again',
    length: '`own`: it films as long as it plays (no `--seconds`)',
    description: 'one line, for the errors that list the rows',
    sources: 'the files whose content the answer depends on: the answer is kept and asked again when one changes',
}

/** the types a row's word declares */
export const WORD_TYPE_DOCS: Readonly<Record<WordType, string>> = {
    number: 'a number, between `min` and `max`',
    int: 'a whole number',
    enum: 'one of its `values`',
    point: '`count` numbers joined by commas (2 by default)',
    time: 'a time of the language, handed as seconds',
    length: 'a length of the language, handed as seconds',
    cues: '`name@<time>` words, handed as `name@<seconds>` joined by commas',
    file: "a file: found beside the .trailer, then in the repo, its content in the take's key",
    text: 'any text, quoted when it holds a space',
    word: 'one word, matched by `pattern` when it has one',
    flag: 'a word alone, no value',
}

/** what the engine hands a film row's command and what it reads back */
export const ROW_CONTRACT: readonly (readonly [string, string])[] = [
    ['`"cli"` script of package.json', 'the command the engine asks `<cli> commands --json`, then runs for each film row'],
    ['`--out <file>`, `--seconds <n>`', 'where the row writes its take, and for how long'],
    ['`SK_TRAILER_SIZE`, `SK_TRAILER_FPS`', "the cut's frame (`1280x720`) and frames a second, in its environment"],
    ['`SK_TRAILER_DRAFT=1`', 'a draft build (`--draft`, half size)'],
    ['`states <rle>` on its output', 'the parts of each frame a cut must not land on (`dialog*12,-*30`)'],
    ['`@<file>` words', "a recipe file: its text is the row's, its content in the take's key"],
]

/** the fields of the trailer unit a host's `loadUnit` returns, `trailer({ … })` */
export const UNIT_DOCS: Readonly<Record<keyof TrailerDef, string>> = {
    sound: 'sounds by id: `{ sfx, voice, music }`, each a function returning an audio file',
    stamp: "the paths a take's world is (`['src', 'public']`); default the whole tree",
    ref: "the commit a take's world is read at (`main`): an uncommitted edit moves nothing",
    check: 'in process, before filming: findings on the content the language cannot know',
    take: "one film line's take when its words change what its row says (its version, length, world, recipe)",
    states: 'the `states` parts a cut may land on (`ignore`) and parts a shot never opens or ends on (`underWay`)',
    holes: 'a clip take that drops its picture for a few frames is filmed again once, then refused',
    page: 'the words a `film page` takes (`{ words }`): each checked at its line, made the url\'s query',
}

/** the brand's `trailer` look, what `loadBrand` returns under `trailer` */
export const LOOK_DOCS: Readonly<Record<keyof TrailerLookInput, string>> = {
    ground: "the card's ground, middle then edge",
    light: 'words over footage',
    edge: 'the dark edge under words',
    band: "the soft band behind a `line` title",
    accent: 'the key colour',
    plate: "the caption's plate: `{ fill, line, ink, shadow }`",
    chip: 'the corner chip: `{ fill, ink, line }`',
    font: 'the face: `{ file | family, weight }`',
    logo: 'the image a `logo` title draws, or `false`',
    subtitle: "a logo's subtitle: `{ color, glow }`",
    short: "the words of a short: `{ font, light, edge, accent, band, lit }`",
    vertical: 'what a vertical short wears (below)',
    styles: 'text styles by name, each a title\'s words (`big font "Bebas Neue" in letters`); one named like a built in style gives it defaults',
}

export const VERTICAL_LOOK_DOCS: Readonly<Record<keyof VerticalLookInput, string>> = {
    lockup: 'over every frame: `{ image | name, tag }`, or `false`',
    watermark: 'a bottom corner: `{ image, text, corner }`, or `false`',
    end: 'the end card: `{ image, name, lines, seconds }`, or `false`',
}

/** the brand's `trailer` sound fields */
export const SOUND_BRAND_DOCS: Readonly<Record<keyof TrailerSoundInput, string>> = {
    comfy: 'the comfy-ts module folder the free generators run (voices, sfx, music)',
    elevenKey: 'the argv that prints the ElevenLabs key (`ELEVENLABS_API_KEY` wins)',
    voice: 'the voice every `voice "<line>"` reads: `{ eleven }`, `{ clone }`, `{ design }` or `{ record }`',
    voices: 'more voices by name, for `voice "<line>" by <name>`',
    sounds: 'sound effects by name, for `sfx <name>`: a file, `{ file }`, `{ prompt, seconds?, hit?, seed? }` made on the GPU box, or `{ synth, pitch?, seed? }` a built-in sound moved in pitch; over a built-in sound of the same name',
}

/** what a line needs beyond Bun and ffmpeg */
export const NEEDS: readonly (readonly [string, string])[] = [
    ['`film url`, `film page`', pageNote],
    ['`film cast`', "Chrome or Chromium, as `film url`; a script, Bun's pty (Bun 1.3.5 or later) and python3 to make it the command's terminal; the font from Google Fonts once"],
    ['`film recording`', "a host's screen recorder (`setHost({ recording })`)"],
    ['a brand, its styles, a logo, voices', '`montage.config.ts` (Project config), or a host'],
    ['`sfx "<prompt>"`, `music "<prompt>"`, a designed or cloned voice', 'comfy-ts on the PATH and the module folder `montage.config.ts` names (`comfy`)'],
    ['a voice by ElevenLabs', '`ELEVENLABS_API_KEY`, or the `elevenKey` argv of `montage.config.ts`'],
    ['an `at` on spoken words, `said("…")`', 'its voices heard once by ElevenLabs Scribe (its key, as a voice\'s), each kept by its sound\'s bytes'],
    ['`layer cutout … lift`', `comfy-ts on the PATH and ${cutoutNote}`],
    ['a `.mid` file, a `gm:` track', '`fluidsynth` and the GeneralUser GS soundfont in `~/.local/share/soundfonts/` (`SK_SOUNDFONT` names another)'],
    ['`font "<family>"`', 'the network once: Google Fonts, kept in `~/.cache/rvlib-montage/fonts` (`MONTAGE_FONT_CACHE` names another)'],
]

// ---- the writer ----

const code = (s: string): string => `\`${s.replaceAll('|', '\\|')}\``
const cell = (s: string): string => s.replaceAll('|', '\\|').replaceAll('\n', ' ')
/** an example in a cell: one line, or its lines joined by ⏎ */
const ex = (s: string): string => code(s.split('\n').join(' ⏎ '))
const table = (head: string[], rows: string[][]): string => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n')
const wordsOf = (d: LineDoc): string => (d.words ? `<br>${Object.entries(d.words).map(([k, v]) => `${code(k)} ${cell(v)}`).join('; ')}` : '')
const lines = (docs: Readonly<Record<string, LineDoc>>): string => table(['line', 'what it does', 'example'], Object.values(docs).map((d) => [code(d.form), `${cell(d.means)}${wordsOf(d)}`, ex(d.example)]))
const img = (file: string, alt: string): string => `<img src="docs/words/${file}.png" alt="${alt}" height="40">`

/** the example of a cut */
export const cutExample = (k: CutKind): string => (k === 'hard' ? 'cut hard' : `cut ${k} 0.5s`)
/** the example of a move */
export const moveExample = (m: MoveKind): string => `title "Hello" in ${m}`

/** the strips a visual word has in docs/words/, by file stem */
export const stripFiles = (): string[] => [...Object.keys(CUT_DOCS).map((k) => `cut-${k}`), ...Object.keys(STYLE_DOCS).map((k) => `style-${k}`), ...Object.keys(MOVE_DOCS).map((k) => `move-${k}`), ...Object.keys(WRAP_DOCS).map((k) => `wrap-${k}`), 'film-cast']

export const LANGUAGE_START = '<!-- language: written by `bun scripts/language.ts` from src/language.ts; edit there, never here -->'
export const LANGUAGE_END = '<!-- /language -->'

/** the README's language part, every word of the code with its line */
export function languageReference(): string {
    const out: string[] = []
    /** blocks, a blank line after each */
    const say = (...s: string[]): void => void out.push(...s.flatMap((b) => [b, '']))
    const fence = (...l: string[]): string => ['```', ...l, '```'].join('\n')
    say('## The language')
    say(
        fence(
        '# a comment, on its own line or after the words',
        'trailer launch',
        'size 1280x720',
        'thumbnail launch-thumbnail.jpg',
        'endcard launch-endcard.png',
        'music assets/theme.mp3 from 2s fade-out 1s',
        '',
        'shot open 2.5s',
        '  film card',
        '  title "Pong\\nfree in your browser" style logo',
        '  cut dip-black 0.5s',
        '',
        'shot rally 3s',
        '  film clip assets/rally.mp4',
        '  title "Two paddles, one *ball*" style line',
        '  sfx assets/hit.wav at 1.2s',
        '  cut fade 0.4s',
        ),
    )
    say('A file is the header, then its shots in order; a `section` line, and the `play`, `mark`, `defaults` and `stop` lines under it, may stand between them. A word in quotes holds spaces.')
    say('### The header', lines(HEADER))
    say('### Sections', lines(SECTION))
    say('### A shot', 'Every line under a `shot` line belongs to it, up to the next `shot`, `footage` or `section`.', lines(SHOT))
    say('### Film lines', lines(FILMS))
    say('**A take films once.** A take is keyed on its film line, its recipe files and the git tree it shows. It films again on `--refilm`, never in silence; a take of an older tree stays, and the timeline says what moved.')
    say('### Cuts', `${code('cut <kind> [<time>]')}, the frames from the shot before to the next:`, table(['cut', 'what it does', 'frames'], (Object.entries(CUT_DOCS) as [CutKind, string][]).map(([k, v]) => [code(k), cell(v), img(`cut-${k}`, k)])))
    say('### Titles')
    say('**Styles.**', table(['style', 'what it is', 'example', 'frame'], (Object.entries(STYLE_DOCS) as [string, WordDoc][]).map(([k, v]) => [code(k), cell(v.means), ex(v.example ?? ''), img(`style-${k}`, k)])))
    say('**Words.** After the text, in any order:', table(['word', 'what it does', 'example'], Object.entries(TITLE_WORD_DOCS).map(([k, v]) => [code(k), cell(v.means), ex(v.example ?? '')])))
    say('**Moves**, for `in` and `out` (an exit plays its move backwards), each with its own time unless a time follows it:', table(['move', 'what it does', 'frames'], (Object.entries(MOVE_DOCS) as [MoveKind, string][]).map(([k, v]) => [code(k), cell(v), img(`move-${k}`, k)])))
    say('**Colours.** `#rgb`, `#rrggbb`, `#rrggbbaa` (its last two digits the alpha), or a colour of the look:', table(['colour', 'what it is'], Object.entries(COLOUR_DOCS).map(([k, v]) => [code(k), cell(v)])))
    say('### The stage')
    say('`film stage` draws the shot itself: a ground, then its `layer` lines over it in the order written, each a thing with its place and its motion. A value is a number or a `{TypeScript}` expression over `t` (seconds into the shot), `d` (its length) and `i` (the copy of `each`), with the names of the `code` block.')
    say(fence('shot hello 6s', '  film stage paper #fad28c rate 12', '  layer rays color #ffe6b4', '  layer cutout figure.svg bust name hero pos 640,720 anchor 0.5,1 in rise 0.4s', '  layer badge "Ada" on hero pos -40,-110 in pop 0.3s at 0.6s', '  layer stamp "DONE" pos 1000,400 rot -10 in slam 0.14s at 3.2s', '  layer confetti fall 300 count 90 at 3.2s'))
    say('**Things**, the first word of a layer:', lines(LAYER_THINGS))
    say(`**Paper words**, on a label, a stamp, a bubble, a badge or a note: ${Object.entries(PAPER_WORDS).map(([k, v]) => `${code(k)} ${cell(v)}`).join('; ')}.`)
    say('**Words** every layer takes:', table(['word', 'what it does', 'example'], Object.entries(LAYER_WORDS).map(([k, v]) => [code(k), cell(v.means), ex(v.example ?? '')])))
    say(`**Entrances**, for \`in\`: ${Object.entries(ENTRANCE_DOCS).map(([k, v]) => `${code(k)} ${v}`).join('; ')}. **Exits**, for \`out\`: ${Object.entries(EXIT_DOCS).map(([k, v]) => `${code(k)} ${v}`).join('; ')}.`)
    say('### Envelopes and terminals')
    say("`wrap` shows a shot in a browser, a window or a phone over the brand's ground; `film cast` films a terminal. Together they show a command line tool as it runs. Every envelope works on any shot but a grid or a split: a clip, an image, a page, a cast, a stage. Example: `examples/envelopes`.")
    say(fence('shot terminal 4s', '  film cast demo.cast speed 1.5 idle 0.6s', '  wrap window title "my-project"', '', 'shot site 3s', '  film url http://localhost:5173/pricing', '  wrap browser', '', 'shot phone 3s', '  film image screen.png', '  wrap phone on #f2e8d5'))
    say('**Envelopes**:', table(['envelope', 'what it draws', 'frame'], (Object.entries(WRAP_DOCS) as [WrapKind, string][]).map(([k, v]) => [code(`wrap ${k}`), cell(v), img(`wrap-${k}`, k)])))
    say(`**A cast** ${img('film-cast', 'cast')} replays an asciicast v2 file as it is (\`asciinema rec\`, or a recording kept from a script's take, \`<take>.cast\` beside it). A script, json, is recorded for real each time its take films, so \`--refilm\` shows what the command prints now:`, table(['field', 'what it is'], CAST_SCRIPT_DOCS.map(([k, v]) => [code(k), cell(v)])))
    say('### Times', table(['form', 'what it is'], TIME_DOCS.map(([k, v]) => [code(k), cell(v)])))
    say('### Defaults')
    say(`A word written on every line of a kind is written once: \`defaults <line> <words>\` in the header for every shot, under a section for its shots. The lines: ${DEFAULT_LINE_DOCS.map(([k, v]) => `${code(k)} ${v}`).join('; ')}. A line's own word wins, a section's over the header's.`)
    say(fence('defaults cut fade 0.3s', 'defaults voice by narrator at 0.35s', 'defaults title style line place top', 'defaults shot 2.069s', '', 'shot open', '  film clip open.mp4', '  voice "Every story starts somewhere."', '  title "*Once*"'))
    say('### Beats on spoken words')
    say("An `at` in quotes is words a voice of the shot says: the moment it starts saying them, and a signed time glued after it (`\"the coin\"+0.2s`). A title, an sfx, a shake, a flash, a layer's `at` and `until`, and a voice after another all take one; in a stage's expression, `said(\"the coin\")` is the same second. Each voice is heard once by ElevenLabs Scribe, its words' times kept by its sound's bytes, so a file holds no second measured by hand and a new take moves every beat with it. `rvlib-montage check` says the beats it can place from the words already heard; the build hears the rest.")
    say(fence('shot found 6s', '  film stage paper #fad28c', '  voice file takes/found.wav clean', '  layer stamp "FOUND" pos 960,540 in slam 0.14s at "under the binder"', '  sfx stamp at "under the binder"', '  title "the *coin*" at "the coin"+0.2s'))
    say('### Sound effects')
    say(`\`sfx <name>\` plays a sound by its name: the project's own (\`sounds\` of \`montage.config.ts\`: a file, a prompt made on the GPU box, or a built-in sound moved in pitch), else one of the built-in sounds, drawn by the engine itself with no file and no network. \`every <time> times <n>\` plays it n times, a run of pops in one line. A line's \`seed\` draws a built-in sound's noise another way.`)
    say(table(['sound', 'what it is'], Object.entries(LIBRARY).map(([k, v]) => [code(k), cell(v.means)])))
    say('### The score')
    say('Music composed in the file, beside the shots it scores: `score` and its `track`, `drums` and `code` lines in the header, then under each `section` a `play` line a track. The synth renders it offline with no dependency; `rvlib-montage score` plays and draws it alone.')
    say(fence('score tempo 110 reverb 2 0.25', 'track lead pluck volume 0.6', 'track kick kick', 'code', "  const CH = 'Am7 | Fmaj7 | C | G'", '', 'section open 4bars', '  play lead voice(CH, 1, 64)', "  play kick rep('k - h - ', 8)"))
    say('**Notes**, one token a grid row, spaces between:', table(['token', 'what it is'], NOTE_DOCS.map(([k, v]) => [code(k), cell(v)])))
    say('**Helpers**, read with no import:', table(['helper', 'what it does', 'example'], Object.values(HELPER_DOCS).map((d) => [code(d.form), cell(d.means), ex(d.example)])))
    say('**Bass styles**, for `bass`:', table(['style', 'what it plays'], Object.entries(BASS_DOCS).map(([k, v]) => [code(k), cell(v)])))
    say('**Instruments**, for `track` and `drums`:', table(['instrument', 'what it is'], Object.entries(INSTRUMENT_DOCS).map(([k, v]) => [code(k), cell(v)])))
    say(`**Drum letters**, the default kit: ${Object.entries(KIT_DOCS).map(([k, v]) => `${code(k)} ${v}`).join(', ')}.`)
    say("**Your own instruments**: `export const instruments = { … }` in the `code` block replaces the built in set (each `{ osc, vol, env, … }`, src/score/pattern.ts). **General MIDI**: `gm:<program>` on a track or a drum letter plays through FluidSynth, `gm:<drum>` a drum key; `rvlib-montage sound gm` lists the 128 programs, the drum keys and the kits.")
    say("### A project's own film rows")
    say("A film line that is no core kind is a film kind of `montage.config.ts` (`films`, Project config), or a film row of the project's own CLI, in any language:", table(['what', 'how'], ROW_CONTRACT.map(([k, v]) => [k, cell(v)])))
    say('**A row**, as `commands --json` answers it (an array, or `{ commands: [...] }`):', table(['field', 'what it is'], Object.entries(ROW_FIELDS).map(([k, v]) => [code(k), cell(v)])))
    say('**Word types**, for a row\'s `words` (each `{ type, arg?, optional?, min?, max?, values?, count?, pattern?, doc? }`):', table(['type', 'what it takes'], Object.entries(WORD_TYPE_DOCS).map(([k, v]) => [code(k), cell(v)])))
    say('### What a line needs', 'Every line works with Bun and ffmpeg alone, except:', table(['line', 'what it needs'], NEEDS.map(([k, v]) => [cell(k), cell(v)])))
    return `${LANGUAGE_START}\n${out.join('\n').trimEnd()}\n${LANGUAGE_END}`
}

/** the embedding reference: the unit's and the brand's fields, under Embedding it */
export function embeddingReference(): string {
    const t = (h: string, d: Readonly<Record<string, string>>): string => table([h, 'what it is'], Object.entries(d).map(([k, v]) => [code(k), cell(v)]))
    return [
        EMBED_START,
        '**The unit**, `trailer({ … })`, each field optional:',
        '',
        t('field', UNIT_DOCS),
        '',
        "**The brand** a host's `loadBrand` returns: `{ name, tagline?, palette: { bg, accent, ink }, trailer? }`, its `trailer` the look and the voices. The look's fields are those of `brand.look` in `montage.config.ts`, and its sound fields the config's own:",
        '',
        t('look', LOOK_DOCS),
        '',
        t('vertical', VERTICAL_LOOK_DOCS),
        '',
        t('sound', SOUND_BRAND_DOCS),
        EMBED_END,
    ].join('\n')
}

export const EMBED_START = '<!-- embedding: written by `bun scripts/language.ts` from src/language.ts; edit there, never here -->'
export const EMBED_END = '<!-- /embedding -->'

/** the README with its written parts in place of the old ones */
export function readmeWith(readme: string): string {
    const swap = (text: string, start: string, end: string, body: string): string => {
        const a = text.indexOf(start)
        const b = text.indexOf(end)
        if (a < 0 || b < a) throw new Error(`README.md has no ${start} … ${end} block`)
        return text.slice(0, a) + body + text.slice(b + end.length)
    }
    return swap(swap(readme, LANGUAGE_START, LANGUAGE_END, languageReference()), EMBED_START, EMBED_END, embeddingReference())
}
