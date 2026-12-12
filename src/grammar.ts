import { type Layer, LayerError, layerExprs, layerLine, SAID_CALL } from './layer.ts'
import { type Wrap, WrapError, wrapLine, wrapViewport } from './wrap.ts'
import { MOVES, type Move, type MoveKind } from './motion.ts'
import { type LineWord, type Moment, slotText, type Typed, typedFilm, type Words } from './words.ts'

// the trailer language, its core words: one text file → the shots, their films, titles, sounds and cuts. Pure: no
// file, no process; a film word that is not a core kind is looked up in the project CLI's film rows the caller
// passes in. Every error carries its line, all at once, and a file with one error never builds

export type TitleStyle = 'logo' | 'big' | 'caption' | 'corner' | 'line' | 'short' | 'progress'
/** the styles a title line names; `progress` is its own line's */
export const TITLE_STYLES: readonly TitleStyle[] = ['logo', 'big', 'caption', 'corner', 'line', 'short']
/** the ways a cut moves, as its words spell them: `slide-left` moves the picture left */
const DIRS = ['left', 'right', 'up', 'down'] as const
/** every cut, its word and what draws it: an ffmpeg xfade transition by name, or `drawn` by the core (graph.ts) */
export const CUTS = {
    hard: null,
    fade: 'fade',
    'fade-fast': 'fadefast',
    'fade-slow': 'fadeslow',
    dissolve: 'dissolve',
    grays: 'fadegrays',
    blur: 'hblur',
    'dip-black': 'fadeblack',
    'dip-white': 'fadewhite',
    ...Object.fromEntries(DIRS.flatMap((d) => [
        [`slide-${d}`, `slide${d}`],
        [`cover-${d}`, `cover${d}`],
        [`reveal-${d}`, `reveal${d}`],
        [`wipe-${d}`, `wipe${d}`],
        [`smooth-${d}`, `smooth${d}`],
        [`slice-${d}`, { left: 'hlslice', right: 'hrslice', up: 'vuslice', down: 'vdslice' }[d]],
        [`wind-${d}`, { left: 'hlwind', right: 'hrwind', up: 'vuwind', down: 'vdwind' }[d]],
        [`whip-${d}`, 'drawn'],
    ])),
    'squeeze-h': 'squeezeh',
    'squeeze-v': 'squeezev',
    zoom: 'zoomin',
    ...Object.fromEntries(['tl', 'tr', 'bl', 'br'].flatMap((c) => [
        [`wipe-${c}`, `wipe${c}`],
        [`diag-${c}`, `diag${c}`],
    ])),
    radial: 'radial',
    'open-h': 'horzopen',
    'close-h': 'horzclose',
    'open-v': 'vertopen',
    'close-v': 'vertclose',
    circle: 'circleopen',
    'circle-close': 'circleclose',
    'circle-crop': 'circlecrop',
    'rect-crop': 'rectcrop',
    pixel: 'pixelize',
    glitch: 'drawn',
    leak: 'drawn',
} as Readonly<Record<CutKind, string | null>>
export const CUT_KINDS = Object.keys(CUTS) as readonly CutKind[]
export type CutKind = 'hard' | 'fade' | 'fade-fast' | 'fade-slow' | 'dissolve' | 'grays' | 'blur' | 'dip-black' | 'dip-white'
    | `${'slide' | 'cover' | 'reveal' | 'wipe' | 'smooth' | 'slice' | 'wind' | 'whip'}-${(typeof DIRS)[number]}`
    | 'squeeze-h' | 'squeeze-v' | 'zoom' | `${'wipe' | 'diag'}-${'tl' | 'tr' | 'bl' | 'br'}` | 'radial'
    | 'open-h' | 'close-h' | 'open-v' | 'close-v' | 'circle' | 'circle-close' | 'circle-crop' | 'rect-crop' | 'pixel' | 'glitch' | 'leak'
/** a drawn cut's length when its line names none: a whip snaps, a leak burns slowly */
export const CUT_SECONDS: Partial<Record<CutKind, number>> = { 'whip-left': 0.35, 'whip-right': 0.35, 'whip-up': 0.35, 'whip-down': 0.35, glitch: 0.3, leak: 0.8 }
export const CORE_FILMS = ['clip', 'recording', 'image', 'card', 'run', 'url', 'page', 'cast', 'grid', 'split', 'stage'] as const

/** the most frames a second a cut runs at */
export const FPS_MAX = 60
const DEFAULT_CUT_S = 0.5

/** how long a take films: what the shot shows rounded up to 2 s (`steps`, the default), exactly that (`exact`), or as
 *  long as it plays (`own`: no --seconds, the key holds none) */
export type TakeLength = 'steps' | 'exact' | 'own'

/** a film row of the project CLI: a still writes one image at `--out`, a clip a video of `--seconds` */
export interface FilmVerb {
    path: string[]
    film: 'still' | 'clip'
    /** the words the row takes and their types (words.ts): every word checked at its line, values handed plain */
    words?: Words
    /** the paths the row's takes film: their world, over the unit's `stamp` */
    stamp?: string[]
    /** the row's take version: a bump films every take of the row again */
    version?: number | string
    /** `own`: the row films as long as it plays */
    length?: 'own'
    description?: string
}

/** a grid holds at most this many cells, 3 by 3 */
export const GRID_MAX = 9
/** a growing grid eases out over this long before each settle */
export const GROW_S = 1
/** a split's seams lean this far from upright by default: two panes top left and bottom right, three slanted columns */
export const SPLIT_ANGLE: Readonly<Record<number, number>> = { 2: 56, 3: 14 }
/** a split's panes slide in this long by default */
export const SPLIT_SLIDE = 0.3

export type Film =
    /** a video file; `recording`: a take of the screen recorder (`film recording <name>`), its file found at load */
    | { kind: 'clip'; line: number; path: string; recording?: string }
    | { kind: 'image'; line: number; path: string }
    /** `color`: a flat field of that colour in place of the brand's ground */
    | { kind: 'card'; line: number; color?: string }
    /** any command that writes the take at `{out}`; `still`: it writes an image, held for the shot; `reads`: the files
     *  the command reads, their content part of the take's key */
    | { kind: 'run'; line: number; cmd: string; still?: true; reads?: string[] }
    /** a film row of the project CLI, its words as written: `<cli> <argv> --out <file> [--seconds <n>]`; its row's take
     *  version and length when the row has them */
    | {
          kind: 'cli'
          line: number
          argv: string[]
          output: 'still' | 'clip'
          version?: number | string
          length?: 'own'
          /** the row declares its words: argv holds them plain */
          typed?: true
          /** argv slots that are files as written: the build finds them and keys their content */
          files?: number[]
          /** the paths the row's takes film */
          stamp?: string[]
      }
    /** a page of the repo's dev url (a route) or any http url, through the house shot service; `viewport` its css
     *  size, `wait` before it films; `still`: a png, else a clip of the page's largest canvas */
    | { kind: 'url'; line: number; route: string; viewport?: [number, number]; wait?: number; still?: true }
    /** a page filmed frame by frame through the house shot service: `window[step](t)` before each frame, then its ready
     *  mark; `query` its words (`key value`, cues made seconds of the take) as the url's query, in the order written */
    | { kind: 'page'; line: number; route: string; query: string[]; flags?: string[]; step: string; viewport?: [number, number]; wait?: number; still?: true; at?: number }
    /** a terminal session drawn by xterm.js (cast/film.ts): an asciicast replayed, or a script recorded in a pty each time
     *  the take films; `file` the path found at load, never part of the take's key; `viewport` the take's frame */
    | { kind: 'cast'; line: number; path: string; file?: string; viewport?: [number, number]; from?: number; speed?: number; idle?: number; trickle?: number; theme?: 'dark' | 'light'; font?: string }
    /** other shots' or footage blocks' takes tiled, each cell playing live; `pop`: cell i pops in at i times it; `grow`:
     *  nine cells growing out of the first, settled on the 2 by 2 block then the whole at these seconds */
    | { kind: 'grid'; line: number; cells: string[]; pop: number; grow?: [number, number] }
    /** two or three takes side by side, cut by slanted seams `angle` degrees from upright, each pane sliding in */
    | { kind: 'split'; line: number; cells: string[]; angle: number; slide: number }
    /** a picture the engine draws itself (stage.ts): a ground, then the shot's `layer` lines over it, `rate` drawings a
     *  second */
    | { kind: 'stage'; line: number; ground: StageGround; rate: number | null }

/** a stage's ground: a picture cropped to the frame, a paper of one colour with its grain, or the brand's card */
export type StageGround = { image: string } | { paper: string } | { card: true }

/** the vertical short: a lockup over every frame, a watermark in a bottom corner, then the outro and the end card,
 *  each drawn from the brand's `trailer.vertical` data (vertical.ts) */
export interface Vertical {
    line: number
    /** the watermark's corner, over the brand's own */
    mark?: 'left' | 'right'
    /** what follows the short: the end card (the default), a clip then the end card, or nothing */
    outro: 'card' | 'none' | { clip: string }
}

/** a thin band of words across the top of every frame (`band "<text>" [over]`): in a strip of its own, the picture
 *  scaled under it so it covers nothing; `over`: laid over the picture's top instead */
export interface Band {
    line: number
    text: string
    over: boolean
}

/** the frames a video opens on its start image and ends on its end image: frame 0 for a venue that picks one, the
 *  frame a stopped player or a looping feed rests on; a tenth of a second at 30 fps */
export const COVER_FRAMES = 3

/** the start image every build opens the cut on, its first COVER_FRAMES frames (wiki tools/trailer/index.md,
 *  required): `thumbnail <image>`, a jpg or png the project supplies, its path from the .trailer's folder; the
 *  thumbnail a venue that takes an upload shows, kept beside the kept video */
export interface Thumbnail {
    line: number
    file: string
}

/** the end image every landscape cut ends on, its last COVER_FRAMES frames (`endcard <image>`, required on a landscape
 *  cut): the picture YouTube suggests uploading for its end screen, kept beside the kept video; `file` null for
 *  `endcard none`, a film that is never public */
export interface EndCard {
    line: number
    file: string | null
}

/** an upright frame (a short, `vertical` or a size taller than wide): no end screen, so no end image */
export const upright = (t: Pick<Trailer, 'size' | 'vertical'>): boolean => t.vertical !== null || t.size[1] > t.size[0]

/** an image a cut names as its start or end image */
export const COVER_IMAGE = /\.(jpe?g|png)$/i
/** a word that names a file of some type: never a moment (`panel+5.2`) */
const FILE_LIKE = /\.[a-z][a-z0-9]{1,4}$/i
export const THUMBNAIL_FORM = 'thumbnail <image>, a jpg or png from the .trailer\'s folder'
export const ENDCARD_FORM = "endcard <image>, a png or jpg from the .trailer's folder, or endcard none for a film that is never public (a private pitch)"

/** a moment and the words of a drawn card written where the file goes (`thumbnail <moment>[+<s>] [crop …] ["<line>"]
 *  [chip …] [badge …] [title …] [plain]`): turned into the command that makes that image */
type OldThumbnail = { at: string; plus: number; flags: [string, string][]; plain: boolean }

const shell = (v: string): string => (/^[\w.,+/@:-]+$/.test(v) ? v : JSON.stringify(v))
const n2 = (v: number): string => String(+v.toFixed(2))

/** the shot a moment of the cut falls in and the seconds into it: the frame a shot preview shows there */
function shotAtMoment(t: Pick<Trailer, 'shots'>, at: number): { name: string; offset: number } {
    const st = starts(t)
    let i = 0
    while (i + 1 < t.shots.length && st[i + 1]! <= at) i++
    return { name: t.shots[i]?.name ?? '<shot>', offset: Math.max(0, at - (st[i] ?? 0)) }
}

/** the command that makes an image from a frame of a shot preview (`<command> thumbnail`, which films the preview, never
 *  ships, so it builds before the cut has its images), run in the .trailer's folder, then the line to write; the file
 *  named after the cut (`<stem>-thumbnail.jpg`, `<stem>-endcard.png`), so the cuts of one folder never share one */
const imageHint = (t: Pick<Trailer, 'shots'>, at: number, flags: string[], word: 'thumbnail' | 'endcard', stem: string, command: string): string => {
    const s = shotAtMoment(t, at)
    const file = `${stem}-${word === 'thumbnail' ? 'thumbnail.jpg' : 'endcard.png'}`
    return `make it in the .trailer's folder from a frame of the shot preview: ${command} thumbnail${word === 'endcard' ? ' endcard' : ''} ${stem}.trailer --shot ${s.name} --at ${n2(s.offset)}${flags.map((x) => ` ${x}`).join('')}, which writes ${file}, then write: ${word} ${file}`
}

/** how a cut makes its start image: the frame of `old` when the cut had a drawn line, its recipe kept, else the first
 *  titled shot that films the product (its words are the hook) half way in, else the first titled one, else the first;
 *  an upright cut's frame plain, on its shot's first frame; `command` the one a person types to run the engine */
export function thumbnailHint(t: Pick<Trailer, 'shots' | 'size' | 'vertical' | 'sections' | 'timelineAt'>, stem: string, old: OldThumbnail | null = null, plain = false, command = 'rvlib-montage'): string {
    const up = upright(t)
    let at: number
    if (old) at = (momentAt(t, old.at, false) ?? 0) + old.plus
    else {
        const titled = t.shots.filter((x) => x.titles.length > 0)
        const s = titled.find((x) => x.film !== null && x.film.kind !== 'card' && x.film.kind !== 'image') ?? titled[0] ?? t.shots[0]
        const i = s ? t.shots.indexOf(s) : -1
        at = i < 0 ? 0 : starts(t)[i]! + (up ? 0 : s!.length / 2)
    }
    const flags = (old?.flags ?? []).map(([k, v]) => `--${k === 'words' ? 'line' : k} ${shell(k === 'crop' ? asShares(v, t.size) : v)}`)
    return imageHint(t, at, [...flags, ...(up || plain || old?.plain ? ['--plain'] : [])], 'thumbnail', stem, command)
}

/** a pixel crop of the full cut as shares of its frame, so it shows the same part of a draft's smaller frame */
const asShares = (crop: string, [W, H]: readonly [number, number]): string => {
    const v = crop.split(',').map(Number)
    if (v.every((x) => x <= 1)) return crop
    return [v[0]! / W, v[1]! / H, v[2]! / W, v[3]! / H].map((x) => +x.toFixed(4)).join(',')
}

/** how a landscape cut makes its end image: the last frame its ending holds, before a fade out */
export function endcardHint(t: Pick<Trailer, 'shots' | 'fps'>, stem: string, command = 'rvlib-montage'): string {
    const last = t.shots.at(-1)
    // half a frame before the last one starts: the seek keeps the first frame at or after it
    const at = total(t) - (last && last.cut.seconds > 0 ? last.cut.seconds : 0) - 1.5 / t.fps
    return imageHint(t, Math.max(0, at), [], 'endcard', stem, command)
}

export const WATERMARK_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
/** a small mark in a corner of a landscape cut, over every frame from one shot to another
 *  (`watermark [<image>] ["<words>"] [<corner>] [from <shot>] [to <shot>]`): the image (default: the brand's logo),
 *  words beside it, the corner (default: top-right), the first and last shot that wear it (default: the whole cut) */
export interface Watermark {
    line: number
    image: string | null
    text: string | null
    corner: (typeof WATERMARK_CORNERS)[number]
    from: string | null
    to: string | null
}

/** the size a vertical short films at when the file names none */
export const VERTICAL_SIZE: [number, number] = [1080, 1920]

export interface Title {
    line: number
    text: string
    at: number
    /** null: to the shot's end */
    for: number | null
    style: TitleStyle
    /** where a caption sits: the bottom by default; `middle` centres a big title on both axes */
    place?: TitlePlace
    /** knocked off the frame from this second of its shot: it tips and flies out */
    knock?: number
    /** a `progress` line's step: the i-th of n notches filled under its name */
    step?: { i: number; n: number }
    /** the brand style it wears (`trailer.styles`); its `style` is the built in one under it */
    named?: string
    /** its look over its style's own */
    fx?: TitleFx
    /** how it comes in and goes out, over its style's own */
    in?: Move
    out?: Move
}

/** where a title stands: as `place` says; a short's caption in the frame's middle, a progress bar at the top; else
 *  the bottom */
export type TitlePlace = 'top' | 'middle' | 'bottom'
export const placeOf = (ti: Pick<Title, 'place' | 'style'>): TitlePlace => ti.place ?? (ti.style === 'short' ? 'middle' : ti.style === 'progress' ? 'top' : 'bottom')

/** a colour as a line writes it: `#rgb`, `#rrggbb`, `#rrggbbaa`, or one of the look's (titles.ts resolves it) */
export const LOOK_COLOURS = ['light', 'edge', 'accent'] as const

/** a title's look over its style's: its face (a font file or a Google Fonts family), weight, size in pixels of a frame
 *  1080 tall, fill (a gradient's colours each `colour[@share]`, top to bottom), and its outline, inner stroke, drop,
 *  shadow (and its fall) and glow, each a size in those pixels and a colour; a logo's layout (LOGO_WORDS) */
export interface TitleFx {
    font?: string
    weight?: number
    size?: number
    color?: string
    gradient?: string[]
    outline?: { px: number; color?: string }
    inner?: { px: number; color?: string }
    drop?: { px: number; color?: string }
    shadow?: { px: number; color?: string; dy?: number }
    glow?: { px: number; color?: string }
    /** the widest share of the frame's width the word takes */
    fit?: number
    /** the subtitle's height to the word's (a big title: its lines after the first break, to the first's) */
    sub?: number
    /** the space between the word and its subtitle, a share of the word's height */
    gap?: number
    /** the word's middle at this share of the frame's height (default: the whole block's middle at 0.48) */
    middle?: number
    /** the soft shade round the logo, its radius a share of the frame's longer side; 0 for none (a big title: a scrim
     *  round its words, its alpha at the middle, so they read over a busy picture) */
    shade?: number
}

/** the look words only a logo title reads, `sub` and `shade` a big title too */
export const LOGO_WORDS = ['fit', 'sub', 'gap', 'middle', 'shade'] as const
const BIG_TOO: readonly string[] = ['sub', 'shade']

/** how a made sound is made (design call 9): its seed, the voice or engine it is made `by`, its length (`for`), an sfx
 *  trimmed to its first `hit` */
export interface SoundGen {
    seed?: number
    by?: string
    for?: number
    hit?: true
}

/** a sound a command writes at `{out}` (marks `{out}`, `{seconds}`), and the files it reads, keyed by their content */
export interface SoundRun {
    cmd: string
    reads?: string[]
    /** the work runs on another machine (ElevenLabs, the comfy box): it never waits on this machine's load */
    remote?: true
    /** the work is a second of ffmpeg on this machine (his take levelled): it never waits on the load either, which is
     *  for a render that loads it (FluidSynth) */
    light?: true
}

export interface Sfx {
    line: number
    /** a file, an id the repo's sound resolver knows, or a prompt (`prompt`); `run` for a run's sound */
    id: string
    /** the name the line wrote, when a header `sound` line gave its file or prompt */
    name?: string
    /** the id is a quoted prompt the house makes from */
    prompt?: true
    gen?: SoundGen
    run?: SoundRun
    at: number
    volume: number
}

export interface Voice {
    line: number
    /** a line the repo's voice resolver finds by its text, or a recorded file */
    text?: string
    file?: string
    gen?: SoundGen
    run?: SoundRun
    /** a recorded file made clean before it plays (sound/clean.ts): `from` and `to` the part kept, in its own seconds */
    clean?: { from: number; to: number | null }
    at: number
    volume: number
}

export interface Shake {
    line: number
    at: number
    for: number
    strength: number
}

export interface Flash {
    line: number
    at: number
    for: number
}

export interface Cut {
    line: number
    kind: CutKind
    seconds: number
}

/** a section as its first shot sees it: the shot starts when the timeline reaches `at` */
export interface SectionRef {
    line: number
    name: string
    at: number
}

export interface Music {
    line: number
    /** a file, `none`, an id the repo's sound resolver knows, or a prompt (`prompt`); `run` for a run's music */
    song: string
    prompt?: true
    gen?: SoundGen
    run?: SoundRun
    /** it plays only in this music variant (`sk trailer --variant <name>`) */
    variant?: string
    take?: string
    from: number
    fadeIn: number
    fadeOut: number
    volume: number
}

export interface Shot {
    line: number
    name: string
    length: number
    /** the shot opens this section: the shot before it is fitted so it lands on its start */
    section?: SectionRef
    /** `starts on`: the moment it lands on, a section or a mark, and a time from it */
    lands?: { line: number; on: string; offset: number }
    /** the length the file wrote, when a section fitted this shot to another */
    written?: number
    /** `cuts keep time`: the seconds of its cut out added to its written length, so the next shot starts where the
     *  written lengths put it */
    keptCut?: number
    film: Film | null
    titles: Title[]
    sfx: Sfx[]
    voices: Voice[]
    cut: Cut
    /** seconds of footage skipped at its start */
    from: number
    /** a slow push in to this zoom over the shot */
    push: number | null
    /** the footage cropped about its middle by this factor */
    frame: number | null
    /** the shot's dark tones lifted by this gamma, 1 to 2 */
    lift?: number
    /** the point the crop is taken about, 0 to 1 across and down the footage; absent: its middle */
    frameAt?: [number, number]
    shakes: Shake[]
    flashes: Flash[]
    /** the music changes as the shot starts: a crossfade over its fade-in, `none` for silence */
    music: Music | null
    /** its own line failed: nothing else is checked against it */
    broken?: true
    /** broken by its film line alone: its length and its place on the cut still hold, so a parse that does not know a
     *  film word (the hub's, with no project CLI) times the cut as the build does */
    filmOnly?: true
    /** a `footage` block: filmed, never cut in */
    offcut?: true
    /** a stage's things, in draw order (`layer` lines, layer.ts) */
    layers?: Layer[]
    /** the envelope the shot is shown in (`wrap`, wrap.ts) */
    wrap?: Wrap
    /** the moments on words its voices say, placed once they are heard (sound/word-times.ts) */
    beats?: Beat[]
}

/** a moment on words a voice of the shot says (`at "<words>"`): the value its path names on the shot (`['titles', 0,
 *  'at']`) is set to the second the words start, plus `offset`; `expr`: a layer's expressions read it as
 *  `said("<words>")` */
export interface Beat {
    line: number
    said: string
    offset: number
    into: (string | number)[]
    expr?: true
}

/** the lines a `defaults` line gives words to: `film` a declared film row's words, `shot` the length of a shot line
 *  that names none */
export const DEFAULT_LINES = ['film', 'cut', 'title', 'voice', 'sfx', 'shot'] as const
export type DefaultLine = (typeof DEFAULT_LINES)[number]
/** the words each kind of line starts from, in the order written; a line's own word wins */
export type Defaults = Partial<Record<DefaultLine, Word[]>>

/** the tempo a line counts bars and beats in */
export interface Clock {
    bpm: number
    /** beats in a bar */
    meter: number
    /** rows a beat is written in */
    grid: number
}

export interface Mark {
    line: number
    name: string
    /** seconds from its section's start */
    at: number
}

/** a part of the timeline in bars: its shots land on its start, and the stitch caches it as one piece. Under a
 *  score, it is also a part of the music: what each track plays over it */
export interface Section {
    line: number
    name: string
    clock: Clock | null
    /** where it starts on the timeline, seconds */
    at: number
    seconds: number
    marks: Mark[]
    /** `defaults <words>`: what every declared film line of the section starts from */
    defaults?: Word[]
    /** `defaults <line> <words>`: what each kind of line of the section's shots starts from */
    given?: Defaults
    /** its drum letters over the score's */
    drums: Record<string, string>
    plays: Play[]
}

/** `play <track> <expression>`: what a track plays over its section, TypeScript; `*` a record of tracks */
export interface Play {
    line: number
    track: string
    expr: string
}

/** the cut's own music, written in the file (score/score.ts compiles it, score/synth.ts renders it) */
export interface Score {
    line: number
    /** the first section's clock: the score line's own */
    clock: Clock
    reverb?: { seconds: number; mix: number }
    fadeIn: number
    volume: number
    tracks: { line: number; name: string; instrument: string; volume: number }[]
    /** drum letter → instrument, every section */
    drums: Record<string, string>
    /** the `code` block, its lines at their own line numbers (the others blank) */
    code: { line: number; text: string } | null
    /** `stop at <time>`: the score and its room cut dead there, seconds from the first section's start */
    stop?: { line: number; at: number }
}

/** the voices a score holds at most */
export const TRACKS_MAX = 16
/** the music a score starts with: the render's lead, so its first note is never cut */
export const SCORE_LEAD = 0.05
/** the score in the cut's music cues */
export const SCORE = '@score'

/** the loudness a `master` line may ask, LUFS: a whisper's floor to a club's ceiling, the -1 dBTP limiter between */
export const MASTER_RANGE = [-30, -8] as const

export interface Trailer {
    name: string
    /** the `code` block, its lines at their own line numbers: the score's helpers and the stage's expressions read it */
    code?: { line: number; text: string }
    /** `footage` blocks: filmed like shots, never cut in; a grid or a split reads them */
    footage: Shot[]
    size: [number, number]
    fps: number
    music: Music | null
    /** dB the music drops under a voice line, negative */
    duck: number
    /** dB the music drops under each sfx, negative; null: none */
    duckSfx: number | null
    /** the integrated loudness the mix is brought to, LUFS (`master -14 LUFS`); null: each sound at its own volume */
    master: number | null
    fadeIn: number
    shots: Shot[]
    sections: Section[]
    /** the cut's own music; null: none */
    score: Score | null
    /** where the timeline of the sections (and the score) starts on the cut: the first landed shot's start less its moment */
    timelineAt: number | null
    /** `cuts keep time`: a timed cut runs into the next shot's written time, never off the clock */
    cutsKeepTime?: true
    /** the cut is a vertical short (`vertical`), finished with the brand's lockup, watermark and end card */
    vertical: Vertical | null
    /** the band across the top of every frame (`band "<text>"`); null: none */
    band: Band | null
    /** the mark in a corner of a landscape cut (`watermark …`); null: none */
    watermark: Watermark | null
    /** the start image, the video's first frames (`thumbnail <image>`); null: none */
    thumbnail: Thumbnail | null
    /** the end image, the video's last frames (`endcard <image>`, `endcard none`); null: none */
    endcard: EndCard | null
    /** the global process whose url a `film url` route resolves against (`base <id>`); null: the repo's one */
    base: string | null
    /** the music variants the file names, and the one it was read as (null: it names none) */
    variants: string[]
    variant: string | null
    /** the header's `defaults <line> <words>`: what each kind of line of every shot starts from */
    defaults?: Defaults
}

export interface TrailerError {
    line: number
    message: string
}

interface Word {
    text: string
    quoted: boolean
    /** an option line's word keeps its own line */
    line?: number
    /** a time glued after a closing quote, `"<words>"+0.2s`: a beat's offset from the word */
    tail?: string
}

/** a line's words: a quoted run is one word (quoted), `#` outside quotes ends the line. Only double quotes quote, as in
 *  the full language, so a word opening on a single quote is refused: it would reach a command with the quotes inside */
/** a hex colour at `k` (`#rgb`, `#rrggbb`, `#rrggbbaa`, then the word's end, a comma or a gradient place `@`): a word, never a comment */
const colourAt = (line: string, k: number): boolean => /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})(?=[\s,"@]|$)/i.test(line.slice(k))

/** the index of the brace that closes the one at `k`, past strings and template strings; -1 when none does */
function braceEnd(line: string, k: number): number {
    let depth = 0
    for (let i = k; i < line.length; i++) {
        const c = line[i]!
        if (c === '"' || c === "'" || c === '`') {
            const end = line.indexOf(c, i + 1)
            if (end < 0) return -1
            i = end
        } else if (c === '{') depth++
        else if (c === '}' && --depth === 0) return i
    }
    return -1
}

export function tokens(line: string): { words: Word[] } | { error: string } {
    const words: Word[] = []
    let i = 0
    while (i < line.length) {
        const c = line[i]!
        if (c === ' ' || c === '\t') {
            i++
            continue
        }
        if (c === '#' && !colourAt(line, i)) break
        if (c === "'") {
            const end = line.indexOf("'", i + 1)
            const word = end < 0 ? line.slice(i).split(/[\s#]/)[0]! : line.slice(i, end + 1)
            return { error: `${word} opens on a single quote: the language quotes with double quotes only, write "${word.slice(1, end < 0 ? undefined : -1)}"` }
        }
        if (c === '"') {
            const end = line.indexOf('"', i + 1)
            if (end < 0) return { error: 'a quote is not closed' }
            // a signed time glued to the closing quote is the beat's offset: `at "the coin"+0.2s`
            const tail = /^[+-]\d[^\s"#]*/.exec(line.slice(end + 1))?.[0]
            words.push({ text: line.slice(i + 1, end), quoted: true, ...(tail ? { tail } : {}) })
            i = end + 1 + (tail?.length ?? 0)
            continue
        }
        let j = i
        // a `{…}` run is a stage expression: its spaces, quotes and `#` are its own, up to the brace that closes it
        while (j < line.length && line[j] !== ' ' && line[j] !== '\t' && line[j] !== '"' && (line[j] !== '#' || (j === i || line[j - 1] === ',') && colourAt(line, j))) {
            if (line[j] === '{') {
                const close = braceEnd(line, j)
                if (close < 0) return { error: 'a { is not closed: a stage expression ends on its own line' }
                j = close + 1
                continue
            }
            j++
        }
        words.push({ text: line.slice(i, j), quoted: false })
        i = j
    }
    return { words }
}

class LineError extends Error {}
const bad = (message: string): never => {
    throw new LineError(message)
}

/** the clock the line being read counts bars and beats in: each section's, from its line on */
let clock: Clock | null = null

/** `1.5s`, `400ms`, `m:ss(.f)`, and at a clock `2bars`, `1beat`, as seconds; terms add up with `+` (`1bar+0.5beat`) */
export function parseTime(s: string, c: Clock | null = null): number | null {
    let total = 0
    for (const term of s.split('+')) {
        let m = /^(\d+(?:\.\d+)?)s$/.exec(term)
        if (m) total += Number(m[1])
        else if ((m = /^(\d+)ms$/.exec(term))) total += Number(m[1]) / 1000
        else if ((m = /^(\d+):([0-5]\d(?:\.\d+)?)$/.exec(term))) total += Number(m[1]) * 60 + Number(m[2])
        else if ((m = /^(\d+(?:\.\d+)?)(bars?|beats?)$/.exec(term)) && c) total += (Number(m[1]) * (m[2]!.startsWith('bar') ? c.meter : 1) * 60) / c.bpm
        else return null
    }
    return total
}

const TIMES = '1.5s, 400ms, 0:04, 2bars, 1beat, 1bar+2beats'
const time = (what: string, w: Word | undefined): number => {
    if (!w || w.quoted) return bad(`${what} wants a time (${TIMES})`)
    const v = parseTime(w.text, clock)
    if (v !== null) return v
    if (/bar|beat/.test(w.text) && !clock) return bad(`${what}: ${w.text} counts bars and beats, which need a tempo (section <name> <length> tempo <bpm>)`)
    return bad(`${what} wants a time (${TIMES}), got ${w.text}`)
}

/** a section's or a mark's name as an `at` reads it: words of a letter and more, joined by `-` */
const MOMENT = '[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*'

/** a moment named on the timeline, and a time from it */
interface MarkAt {
    mark: string
    offset: number
}

/** a moment on words a voice of the shot says, and a time from them (`"the coin"+0.2s`) */
interface SaidAt {
    said: string
    offset: number
}

/** a quoted word as a beat: its words, and the signed time glued after it */
const saidAt = (w: Word, k: string): SaidAt => {
    if (w.text.trim() === '') return bad(`${k}: the words in quotes are empty`)
    const sign = w.tail?.[0] === '-' ? -1 : 1
    const off = w.tail ? (parseTime(w.tail.slice(1), clock) ?? bad(`${k}: ${w.tail} after "${w.text}" is no time (${TIMES})`)) : 0
    return { said: w.text, offset: sign * off }
}

/** an `at`: a time, a section or mark with an offset (`drop`, `drop-1beat`, `title+0.5s`), or words a voice of the
 *  shot says (`"the coin"`, `"the coin"+0.2s`) */
const when = (w: Word | undefined, k: string): number | MarkAt | SaidAt => {
    if (w?.quoted) return saidAt(w, k)
    const m = w && !w.quoted ? new RegExp(`^(${MOMENT})(?:([+-])(\\d.*))?$`).exec(w.text) : null
    if (!m) return time(k, w)
    const off = m[3] === undefined ? 0 : (parseTime(m[3], clock) ?? bad(`${k}: ${m[3]} after ${m[1]} is no time (${TIMES})`))
    return { mark: m[1]!, offset: m[2] === '-' ? -off : off }
}
const num = (what: string, w: Word | undefined, lo: number, hi: number): number => {
    const n = w && !w.quoted ? Number(w.text) : Number.NaN
    if (!Number.isFinite(n) || n < lo || n > hi) return bad(`${what} wants a number from ${lo} to ${hi}${w ? `, got ${w.text}` : ''}`)
    return n
}
const word = (what: string, w: Word | undefined, re = /^[a-z0-9][a-z0-9:_.,=+-]*$/i): string => {
    if (!w || w.quoted || !re.test(w.text)) return bad(`${what} wants a word${w ? `, got ${w.quoted ? `"${w.text}"` : w.text}` : ''}`)
    return w.text
}
const quoted = (what: string, w: Word | undefined): string => {
    if (!w || !w.quoted) return bad(`${what} wants a quoted text${w ? `, got ${w.text}` : ''}`)
    if (w.text.trim() === '') return bad(`${what}: the text is empty`)
    if (w.tail) return bad(`${what}: "${w.text}"${w.tail}: a time glued to a quote is a beat's, for an at`)
    return w.text
}
/** a file path or an id, bare or quoted */
const pathWord = (what: string, w: Word | undefined): string => {
    if (!w || w.text.trim() === '' || (!w.quoted && /\s/.test(w.text))) return bad(`${what} wants a file${w ? `, got ${w.text}` : ''}`)
    if (w.tail) return bad(`${what}: "${w.text}"${w.tail}: a time glued to a quote is a beat's, for an at`)
    return w.text
}

/** `WxH` in pixels, each side from `lo` to `hi` */
const sizeWord = (what: string, w: Word | undefined, lo: number, hi: number): [number, number] => {
    const m = w && !w.quoted ? /^(\d+)x(\d+)$/.exec(w.text) : null
    const [x, y] = [Number(m?.[1]), Number(m?.[2])]
    if (!m || x < lo || y < lo || x > hi || y > hi) return bad(`${what} wants WxH, from ${lo} to ${hi} a side${w ? `, got ${w.text}` : ''}`)
    return [x, y]
}

/** a colour word: `#rgb`, `#rrggbb`, `#rrggbbaa` (its last two digits the alpha), or the look's light, edge or accent */
const colour = (k: string, text: string | undefined): string => {
    if (!text || !/^(#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8}|light|edge|accent)$/i.test(text)) return bad(`${k} wants a colour: #rgb, #rrggbb, #rrggbbaa, ${LOOK_COLOURS.join(', ')}${text ? `, got ${text}` : ''}`)
    return text
}
/** `<px>[,<colour>]`: an outline, a shadow or a glow, its size in pixels of a frame 1080 tall */
const sized = (w: Word | undefined, k: string): { px: number; color?: string } => {
    if (!w || w.quoted) return bad(`${k} wants <px>[,<colour>] (10, or 10,#2a1020)`)
    const [a, c, more] = w.text.split(',')
    const px = Number(a)
    if (!Number.isFinite(px) || px < 0 || px > 300 || more !== undefined) return bad(`${k} wants <px>[,<colour>], its size 0 to 300, got ${w.text}`)
    return { px, ...(c !== undefined ? { color: colour(k, c) } : {}) }
}
/** `<px>[,<colour>[,<fall>]]`: a shadow's blur, its colour and how far it falls (default a third of its blur) */
const shadowWord = (w: Word | undefined, k: string): { px: number; color?: string; dy?: number } => {
    const [head, ...fall] = w && !w.quoted ? w.text.split(',') : []
    const wrong = (): never => bad(`${k} wants <px>[,<colour>[,<fall>]], its fall 0 to 300, got ${w!.text}`)
    if (fall.length > 2) return wrong()
    const base = sized(w && fall.length === 2 ? { ...w, text: `${head},${fall[0]}` } : w, k)
    if (fall.length < 2) return base
    const dy = Number(fall[1])
    if (!/^\d+(\.\d+)?$/.test(fall[1]!) || dy > 300) return wrong()
    return { ...base, dy }
}
/** a title's look words, in TitleFx */
const FX_WORDS = ['font', 'weight', 'size', 'color', 'gradient', 'outline', 'inner', 'drop', 'shadow', 'glow', ...LOGO_WORDS] as const
const TITLE_WORDS: Record<string, (w: Word | undefined, k: string) => unknown> = {
    style: (w, k) => word(k, w, /^[a-z][a-z0-9-]*$/),
    at: when,
    for: (w, k) => time(k, w),
    place: (w, k) => {
        const pl = word(k, w)
        return pl === 'top' || pl === 'middle' || pl === 'bottom' ? pl : bad(`${k} wants top|middle|bottom, got ${pl}`)
    },
    knock: (w, k) => time(k, w),
    font: (w, k) => pathWord(k, w),
    weight: (w, k) => {
        const v = num(k, w, 100, 1000)
        return Number.isInteger(v) ? v : bad(`${k} wants a whole number from 100 to 1000, got ${w?.text}`)
    },
    size: (w, k) => num(k, w, 6, 600),
    color: (w, k) => colour(k, w && !w.quoted ? w.text : undefined),
    gradient: (w, k) => {
        const cs = w && !w.quoted ? w.text.split(',') : []
        if (cs.length < 2 || cs.length > 4) bad(`${k} wants two to four colours, top to bottom: light,accent (a colour's place colour@0.6)`)
        return cs.map((c) => {
            const [col, at] = c.split('@')
            if (at !== undefined && !/^(0(\.\d+)?|1(\.0+)?)$/.test(at)) bad(`${k}: a colour's place is a share from 0 to 1, got ${c}`)
            return at === undefined ? colour(k, col) : `${colour(k, col)}@${at}`
        })
    },
    outline: sized,
    inner: sized,
    drop: sized,
    shadow: shadowWord,
    glow: sized,
    fit: (w, k) => num(k, w, 0.1, 1),
    sub: (w, k) => num(k, w, 0.05, 1),
    gap: (w, k) => num(k, w, 0, 1),
    middle: (w, k) => num(k, w, 0, 1),
    shade: (w, k) => num(k, w, 0, 2),
}

/** a title's words, in order, each `+<preset>` in place; `in` and `out` take a move and, when the next word is a
 *  time, its length. A word the line itself writes twice is an error; a preset's word gives way to a later one */
function readTitleWords(raw: Word[], presets: ReadonlyMap<string, Word[]>, what = 'title', under: readonly Word[] = []): Record<string, unknown> {
    type Own = Word & { own?: true }
    const expand = (w: Word, own: boolean): Own[] => {
        if (w.quoted || !/^\+[a-z][a-z0-9-]*$/.test(w.text)) return [own ? { ...w, own: true } : w]
        return presets.get(w.text.slice(1)) ?? bad(`${what}: no preset ${w.text.slice(1)} (preset <name> <words> in the header${presets.size ? `: ${[...presets.keys()].join(', ')}` : ''})`)
    }
    // the defaults first, as a preset's words: the line's own words win
    const words: Own[] = [...under.flatMap((w) => expand(w, false)), ...raw.flatMap((w) => expand(w, true))]
    const values: Record<string, unknown> = {}
    const written = new Set<string>()
    for (let i = 0; i < words.length; i++) {
        const w = words[i]!
        if (w.quoted) bad(`${what}: a quoted text "${w.text}" where a word was expected`)
        if (w.own) {
            if (written.has(w.text)) bad(`${what}: ${w.text} given twice`)
            written.add(w.text)
        }
        if (w.text === 'in' || w.text === 'out') {
            const kind = word(`${what} ${w.text}`, words[i + 1])
            if (!(MOVES as readonly string[]).includes(kind)) bad(`${what} ${w.text} wants ${MOVES.join('|')}, got ${kind}`)
            i++
            const next = words[i + 1]
            const seconds = next && !next.quoted && /^\d/.test(next.text) ? time(`${what} ${w.text} ${kind}`, next) : undefined
            if (seconds !== undefined) i++
            values[w.text] = { kind: kind as MoveKind, ...(seconds !== undefined ? { seconds } : {}) }
            continue
        }
        const f = TITLE_WORDS[w.text]
        if (!f) bad(`${what}: unknown word ${w.text} (title takes ${[...Object.keys(TITLE_WORDS), 'in', 'out', '+<preset>'].join(', ')})`)
        values[w.text] = f!(words[++i], `${what} ${w.text}`)
    }
    return values
}

/** a title's look words out of read values */
const fxOf = (v: Record<string, unknown>): TitleFx => Object.fromEntries(FX_WORDS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) as TitleFx
const builtInStyle = (st: string): st is TitleStyle => (TITLE_STYLES as readonly string[]).includes(st)
/** a logo word on a title of another style fails: nothing would read it */
const logoOnly = (style: TitleStyle, fx: TitleFx | undefined): void => {
    const odd = LOGO_WORDS.filter((w) => fx?.[w] !== undefined && !(style === 'big' && BIG_TOO.includes(w)))
    if (style !== 'logo' && odd.length > 0) bad(`title ${odd.join(', ')}: a logo's words, this title is ${style}`)
}

/** the brand's text styles (`trailer.styles`, each a title's words by name) laid under each title: the defaults of
 *  its built in style, then the brand style it names, then its own words, a later one winning. A brand style names
 *  the built in style under it (default caption) and holds look words, `place`, `in` and `out` only. Run again, it
 *  gives the same titles. Every error at the title's line */
export function resolveStyles(t: Pick<Trailer, 'shots'>, styles: Readonly<Record<string, string>>): TrailerError[] {
    const errors: TrailerError[] = []
    const read = (name: string): Record<string, unknown> => {
        const tk = tokens(styles[name]!)
        if ('error' in tk) return bad(`the brand's style ${name}: ${tk.error}`)
        const v = readTitleWords(tk.words, new Map(), `the brand's style ${name}`)
        const odd = Object.keys(v).filter((k) => !['style', 'place', 'in', 'out', ...FX_WORDS].includes(k))
        if (odd.length > 0) bad(`the brand's style ${name} holds look words, place, in and out, never ${odd.join(', ')}`)
        return v
    }
    for (const s of t.shots)
        for (const ti of s.titles) {
            if (ti.style === 'progress') continue
            try {
                let base: string = ti.style
                let named: Record<string, unknown> = {}
                if (ti.named) {
                    if (styles[ti.named] === undefined) bad(`title style wants ${[...TITLE_STYLES, ...Object.keys(styles).filter((k) => !builtInStyle(k))].join('|')}, got ${ti.named}`)
                    named = read(ti.named)
                    base = (named.style as string | undefined) ?? 'caption'
                    if (!builtInStyle(base)) bad(`the brand's style ${ti.named} is over ${base}, which is no built in style (${TITLE_STYLES.join('|')})`)
                }
                const defaults = styles[base] !== undefined ? read(base) : {}
                if (defaults.style !== undefined) bad(`the brand's style ${base} gives the defaults of the built in ${base}: it names no style of its own`)
                const under = { ...defaults, ...named }
                ti.style = base as TitleStyle
                const fx = { ...fxOf(under), ...ti.fx }
                logoOnly(ti.style, fx)
                if (Object.keys(fx).length > 0) ti.fx = fx
                if (under.place && !ti.place) ti.place = under.place as TitlePlace
                if (under.in && !ti.in) ti.in = under.in as Move
                if (under.out && !ti.out && ti.knock === undefined) ti.out = under.out as Move
            } catch (e) {
                if (!(e instanceof LineError)) throw e
                errors.push({ line: ti.line, message: e.message })
            }
        }
    return errors
}

/** the brand styles a cut names: a title's style word that is no built in style */
export const namedStyles = (t: Pick<Trailer, 'shots'>): string[] => [...new Set(t.shots.flatMap((s) => s.titles.flatMap((ti) => (ti.named ? [ti.named] : []))))]

/** the `key value` pairs after a line's fixed words; `flags` take no value */
function pairs(
    what: string,
    rest: Word[],
    valued: Record<string, (w: Word | undefined, key: string) => unknown>,
    flags: readonly string[] = [],
): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (let i = 0; i < rest.length; i++) {
        const k = rest[i]!
        if (k.quoted) bad(`${what}: a quoted text "${k.text}" where a word was expected`)
        if (k.text in out) bad(`${what}: ${k.text} given twice`)
        if (flags.includes(k.text)) {
            out[k.text] = true
            continue
        }
        const f = valued[k.text]
        if (!f) bad(`${what}: unknown word ${k.text} (${what} takes ${[...Object.keys(valued), ...flags].join(', ') || 'nothing more'})`)
        out[k.text] = f!(rest[++i], `${what} ${k.text}`)
    }
    return out
}

/** a line's pairs over its defaults: the defaults' words this line's form takes (a `by` is no recorded file's), then
 *  its own words, which win */
function pairsUnder(
    what: string,
    rest: Word[],
    valued: Record<string, (w: Word | undefined, key: string) => unknown>,
    flags: readonly string[],
    under: readonly Word[],
): Record<string, unknown> {
    if (under.length === 0) return pairs(what, rest, valued, flags)
    const kept: Word[] = []
    for (let i = 0; i < under.length; i++) {
        const k = under[i]!
        if (flags.includes(k.text)) kept.push(k)
        else if (valued[k.text]) kept.push(k, under[++i]!)
        // a word of the kind this form does not take: a flag of the kind alone, else a key and its value
        else if (!LINE_FLAGS.includes(k.text)) i++
    }
    return { ...pairs(`${what} (its defaults, line ${under[0]!.line})`, kept, valued, flags), ...pairs(what, rest, valued, flags) }
}

/** the flags a defaults line may give a line, across its forms */
const LINE_FLAGS = ['clean', 'hit']

/** the film row a line's words start with: the longest row path at their head */
export function verbOf(words: readonly string[], verbs: readonly FilmVerb[]): FilmVerb | null {
    let best: FilmVerb | null = null
    for (const v of verbs)
        if (v.path.length <= words.length && v.path.every((p, i) => words[i] === p) && v.path.length > (best?.path.length ?? 0)) best = v
    return best
}

/** what a film line may start with in this repo, for its errors */
const filmWords = (verbs: readonly FilmVerb[] | null): string =>
    `${CORE_FILMS.join(', ')}${verbs === null ? '; no project CLI answers `<cli> commands --json` (the `cli` script of package.json)' : verbs.length === 0 ? '; the project CLI has no film row' : `, or a film row of the project CLI: ${verbs.map((v) => v.path.join(' ')).join(', ')}`}`

/** a film line: a core kind when its words fit that kind's form (`clip <video file>`), else a film row of the project
 *  CLI (its `clip <scene>` row), else the core kind's error */
/** what a film line of a declared row reads past its words: its section's defaults, the header's presets, a time */
interface FilmContext {
    /** its section's film defaults */
    defaults: Word[]
    /** the header's film defaults: each row reads the words it declares */
    wide: Word[]
    /** a row read some of the header's film defaults */
    wideRead: () => void
    presets: ReadonlyMap<string, Word[]>
    time: (text: string) => Moment | null
    /** a slot that waits on a moment, resolved once the shots have landed */
    later: (f: { argv: string[] }, slot: Typed['times'][number]) => void
    /** the words a `film page` takes, when the repo declares them (its trailer unit's `page`) */
    pageWords?: Words
    errors: TrailerError[]
}

/** a film line's words with every `+<preset>` put in place */
function expandPresets(ws: Word[], line: number, presets: ReadonlyMap<string, Word[]>): Word[] {
    return ws.flatMap((w) => {
        if (w.quoted || !/^\+[a-z][a-z0-9-]*$/.test(w.text)) return [w]
        const p = presets.get(w.text.slice(1)) ?? bad(`film: no preset ${w.text.slice(1)} (preset <name> <words> in the header${presets.size ? `: ${[...presets.keys()].join(', ')}` : ''})`)
        return p.map((x) => ({ ...x, line: w.line ?? line }))
    })
}

/** `film page <route> [viewport WxH] [wait t] [step <hook>] [still] <words>`: the words a query, typed when the repo
 *  declares them, else `key value` (a value of cues, `name@<time>` words, made seconds of the take) */
function pageFilm(ws: Word[], line: number, c: FilmContext): Extract<Film, { kind: 'page' }> {
    const route = pathWord('film page', ws[1])
    if (!/^(\/|https?:\/\/)/.test(route)) bad(`film page wants a route of the dev url (/look) or an http url, got ${route}`)
    const own: Record<string, unknown> = {}
    const rest: Word[] = []
    const RESERVED: Record<string, (w: Word | undefined, k: string) => unknown> = { viewport: (w, k) => sizeWord(k, w, 16, 7680), wait: at, step: (w, k) => word(k, w, /^[A-Za-z_$][A-Za-z0-9_$]*$/) }
    for (let i = 2; i < ws.length; i++) {
        const w = ws[i]!
        if (!w.quoted && w.text === 'still') own.still = true
        else if (!w.quoted && RESERVED[w.text]) {
            if (w.text in own) bad(`film page: ${w.text} given twice`)
            own[w.text] = RESERVED[w.text]!(ws[++i], `film page ${w.text}`)
        } else rest.push(w)
    }
    // a page's words are its query, key=value: a positional has no key to write
    for (const [k, w] of Object.entries(c.pageWords ?? {})) if (w.arg !== undefined) bad(`film page: ${k} declares arg ${w.arg}, and a page word has a key (it is the url's query): drop its arg`)
    // undeclared words: a key, then one value, or cue words while they come
    const words: Words = c.pageWords ?? {}
    if (!c.pageWords)
        for (let i = 0; i < rest.length; i++) {
            const k = rest[i]!
            if (k.quoted || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(k.text)) bad(`film page: ${k.quoted ? `"${k.text}"` : k.text} is no word of the query: write key value`)
            const cue = (w: Word | undefined): boolean => !!w && !w.quoted && /^[^@\s]+@\S+$/.test(w.text)
            words[k.text] = { type: cue(rest[i + 1]) ? 'cues' : 'text' }
            if (cue(rest[i + 1])) while (cue(rest[i + 1])) i++
            else if (!rest[++i]) bad(`film page ${k.text} wants a value`)
        }
    const at2 = (w: Word): LineWord => ({ text: w.text, quoted: w.quoted, line: w.line ?? line })
    const typed = typedFilm(['page'], words, rest.map(at2), c.pageWords ? underRow(c, words).map(at2) : [], c.time)
    c.errors.push(...typed.errors)
    const f: Extract<Film, { kind: 'page' }> = {
        kind: 'page',
        line,
        route,
        query: typed.argv.slice(1),
        ...(Object.entries(words).some(([, s]) => s.type === 'flag') ? { flags: Object.entries(words).filter(([, s]) => s.type === 'flag').map(([k]) => k) } : {}),
        step: (own.step as string | undefined) ?? '__trailerStep',
        ...(own.viewport ? { viewport: own.viewport as [number, number] } : {}),
        ...(own.wait !== undefined ? { wait: own.wait as number } : {}),
        ...(own.still ? { still: true as const } : {}),
    }
    // the query's slots sit one word to the left of the typed argv's (its `page` path word dropped)
    for (const slot of typed.times) c.later({ argv: f.query }, { ...slot, index: slot.index - 1 })
    return f
}

/** the defaults a declared row starts from: the header's words it declares (a word it does not take is another row's,
 *  dropped with its value), then its section's, every one of which it must take; a section's key wins over the header's */
function underRow(c: FilmContext, declared: Words): Word[] {
    const keyed = (w: Word | undefined): boolean => !!w && !w.quoted && declared[w.text] !== undefined && declared[w.text]!.arg === undefined
    const own = new Set(c.defaults.filter(keyed).map((w) => w.text))
    const wide: Word[] = []
    for (let i = 0; i < c.wide.length; i++) {
        const k = c.wide[i]!
        const flag = keyed(k) && declared[k.text]!.type === 'flag'
        const value = flag ? [] : c.wide[i + 1] && !keyed(c.wide[i + 1]) ? [c.wide[i + 1]!] : []
        i += value.length
        if (keyed(k) && !own.has(k.text)) wide.push(k, ...value)
    }
    if (wide.length > 0) c.wideRead()
    return [...wide, ...c.defaults]
}

function filmLine(raw: Word[], line: number, verbs: readonly FilmVerb[] | null, c?: FilmContext): Film {
    const ws = c ? expandPresets(raw, line, c.presets) : raw
    const kind = ws[0] && !ws[0].quoted ? ws[0].text : ''
    if (kind === 'page' && c) return pageFilm(ws, line, c)
    const argv = ws.map((w) => w.text)
    const v = verbs && verbOf(argv, verbs)
    if ((CORE_FILMS as readonly string[]).includes(kind)) {
        try {
            return coreFilm(kind, ws, line)
        } catch (e) {
            if (!(e instanceof LineError) || !v) throw e
        }
    }
    if (!v) return bad(`film: unknown kind ${kind || '(none)'} (${filmWords(verbs)})`)
    if (argv.some((a) => a === '--out' || a.startsWith('--out=') || a === '--seconds' || a.startsWith('--seconds='))) bad(`film ${v.path.join(' ')}: the trailer gives --out and --seconds itself`)
    const marks = { ...(v.version !== undefined ? { version: v.version } : {}), ...(v.length ? { length: v.length } : {}), ...(v.stamp ? { stamp: v.stamp } : {}) }
    if (!v.words || !c) return { kind: 'cli', line, argv, output: v.film, ...marks }
    const at = (w: Word): LineWord => ({ text: w.text, quoted: w.quoted, line: w.line ?? line })
    const typed = typedFilm(v.path, v.words, ws.slice(v.path.length).map(at), underRow(c, v.words).map(at), c.time)
    c.errors.push(...typed.errors)
    const f: Extract<Film, { kind: 'cli' }> = { kind: 'cli', line, argv: typed.argv, output: v.film, typed: true, ...(typed.files.length ? { files: typed.files } : {}), ...marks }
    for (const slot of typed.times) c.later(f, slot)
    return f
}

/** a list of `min` to `max` different shot or footage names */
function cellList(what: string, w: Word | undefined, min: number, max: number): string[] {
    const list = word(what, w, /^[a-z0-9][a-z0-9-]*(?:,[a-z0-9][a-z0-9-]*)*$/)
    const cells = list.split(',')
    if (cells.length < min || cells.length > max) bad(`${what}: ${min} to ${max} cells, got ${cells.length}`)
    if (new Set(cells).size !== cells.length) bad(`${what}: a cell named twice in ${list}`)
    return cells
}

function coreFilm(kind: string, ws: Word[], line: number): Film {
    switch (kind) {
        case 'clip': {
            const path = pathWord('film clip', ws[1])
            if (!/\.(mp4|webm|mov|mkv)$/i.test(path)) bad(`film clip wants a video file (.mp4, .webm, .mov, .mkv), got ${path}`)
            pairs(`film clip ${path}`, ws.slice(2), {})
            return { kind, line, path }
        }
        case 'recording': {
            const ref = ws[1]?.text ?? ''
            if (!/^([a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*$/.test(ref)) bad(`film recording wants a recording's name, or <repo>/<name> (the host's recorder lists them), got ${ref || 'nothing'}`)
            pairs(`film recording ${ref}`, ws.slice(2), {})
            return { kind: 'clip', line, path: '', recording: ref }
        }
        case 'image': {
            const path = pathWord('film image', ws[1])
            if (!/\.(png|jpe?g|webp)$/i.test(path)) bad(`film image wants an image file (.png, .jpg, .webp), got ${path}`)
            pairs(`film image ${path}`, ws.slice(2), {})
            return { kind, line, path }
        }
        case 'card': {
            // a colour alone: the card a flat field of it, the brand's ground left aside
            const c = ws[1] && !ws[1].quoted && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(ws[1].text) ? ws[1].text : null
            pairs('film card', ws.slice(c ? 2 : 1), {})
            return { kind, line, ...(c ? { color: c } : {}) }
        }
        case 'run': {
            const cmd = quoted('film run', ws[1])
            if (!cmd.includes('{out}')) bad('film run wants {out} in its command: the file the command writes the take to')
            const p = pairs('film run', ws.slice(2), { reads: (w, k) => pathWord(k, w).split(',') }, ['still'])
            return { kind, line, cmd, ...(p.still ? { still: true as const } : {}), ...(p.reads ? { reads: p.reads as string[] } : {}) }
        }
        case 'url': {
            const route = pathWord('film url', ws[1])
            if (!/^(\/|https?:\/\/)/.test(route)) bad(`film url wants a route of the dev url (/pricing) or an http url, got ${route}`)
            const p = pairs(`film url ${route}`, ws.slice(2), { viewport: (w, k) => sizeWord(k, w, 16, 7680), wait: at }, ['still'])
            return {
                kind,
                line,
                route,
                ...(p.viewport ? { viewport: p.viewport as [number, number] } : {}),
                ...(p.wait !== undefined ? { wait: p.wait as number } : {}),
                ...(p.still ? { still: true as const } : {}),
            }
        }
        case 'cast': {
            const path = pathWord('film cast', ws[1])
            if (!/\.(cast|json)$/i.test(path)) bad(`film cast wants an asciicast (.cast) or a script to record (.json), got ${path}`)
            const p = pairs(`film cast ${path}`, ws.slice(2), {
                from: at,
                speed: (w, k) => num(k, w, 0.1, 20),
                idle: at,
                trickle: (w, k) => num(k, w, 1, 1000),
                theme: (w, k) => word(k, w, /^(dark|light)$/),
                font: (w, k) => (w ? w.text : bad(`${k} wants a font family, "JetBrains Mono"`)),
                viewport: (w, k) => sizeWord(k, w, 16, 7680),
            })
            return { kind, line, path, ...(p as Omit<Extract<Film, { kind: 'cast' }>, 'kind' | 'line' | 'path'>) }
        }
        case 'grid': {
            const cells = cellList('film grid', ws[1], 1, GRID_MAX)
            const p = pairs(`film grid ${cells.join(',')}`, ws.slice(2), {
                pop: at,
                grow: (w, k) => {
                    const t = word(k, w, /^\d+(?:\.\d+)?s,\d+(?:\.\d+)?s$/)
                    const v = t.split(',').map((x) => Number(x.slice(0, -1)))
                    return v[0]! >= GROW_S && v[1]! >= v[0]! + GROW_S ? v : bad(`${k} wants two settles at least ${GROW_S}s apart, the first at ${GROW_S}s or later, got ${t}`)
                },
            })
            if (p.grow && cells.length !== 9) bad(`film grid … grow: it grows out of one cell into four, then nine: it wants nine cells, got ${cells.length}`)
            if (p.grow && p.pop) bad('film grid: grow or pop, not both')
            return { kind, line, cells, pop: (p.pop as number) ?? 0, ...(p.grow ? { grow: p.grow as [number, number] } : {}) }
        }
        case 'split': {
            const cells = cellList('film split', ws[1], 2, 3)
            const p = pairs(`film split ${cells.join(',')}`, ws.slice(2), { angle: (w, k) => num(k, w, 0, 70), slide: at })
            return { kind, line, cells, angle: (p.angle as number) ?? SPLIT_ANGLE[cells.length] ?? 0, slide: (p.slide as number) ?? SPLIT_SLIDE }
        }
        case 'stage': {
            // film stage [<picture> | paper <#colour> | card] [rate <n>]
            let k = 1
            let ground: StageGround = { card: true }
            const w = ws[1]
            if (w && !w.quoted && w.text === 'paper') {
                const c = ws[2]?.text ?? ''
                if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) bad(`film stage paper wants a colour, #rgb or #rrggbb${c ? `, got ${c}` : ''}`)
                ground = { paper: c }
                k = 3
            } else if (w && !w.quoted && w.text === 'card') k = 2
            else if (w && (w.quoted || w.text !== 'rate')) {
                const path = pathWord('film stage', w)
                if (!/\.(png|jpe?g|webp)$/i.test(path)) bad(`film stage wants a picture (.png, .jpg, .webp), paper <#colour> or card, got ${path}`)
                ground = { image: path }
                k = 2
            }
            const p = pairs('film stage', ws.slice(k), { rate: (x, key) => num(key, x, 1, 120) })
            return { kind, line, ground, rate: (p.rate as number) ?? null }
        }
    }
    return bad(`film: unknown kind ${kind}`)
}

const volume = (w: Word | undefined, k: string) => num(k, w, 0, 4)
const at = (w: Word | undefined, k: string) => time(k, w)

/** a cut's words, `<kind> [<time>]`: a shot's `cut` line, or a `defaults cut` line */
function cutOf(rest: Word[]): { kind: CutKind; seconds: number } {
    const k = word('cut', rest[0])
    if (!(CUT_KINDS as readonly string[]).includes(k)) bad(`cut: unknown kind ${k} (${CUT_KINDS.join(', ')})`)
    const seconds = k === 'hard' ? 0 : rest[1] ? time(`cut ${k}`, rest[1]) : (CUT_SECONDS[k as CutKind] ?? DEFAULT_CUT_S)
    if (k === 'hard' && rest[1]) bad('cut hard takes no time')
    if (rest.length > 2) bad(`cut ${k}: unknown word ${rest[2]?.text}`)
    return { kind: k as CutKind, seconds }
}

/** a short hash of a text (FNV-1a), base 36: a layer's seed from its words */
const fnv = (text: string): string => {
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    return (h >>> 0).toString(36)
}

/** how many times an sfx plays with `every` */
const SFX_TIMES_MAX = 500

/** a music cue that is silence */
export const NO_MUSIC = 'none'

/** the cut's opening cue fades in this long when it starts inside its song and names no fade-in */
export const OPENING_FADE_IN = 0.25

/** `music <file|id|none> [take k] [from t] [fade-in t] [fade-out t] [volume v]`; `opening`: the cut's own */
/** `<kind> run "<cmd {out}>" [reads <file>,…]`: the run form of a sound line, and the words after it; null when the
 *  line is no run */
function soundRun(kind: string, rest: Word[]): { run: SoundRun; rest: Word[] } | null {
    if (!(rest[0] && !rest[0].quoted && rest[0].text === 'run' && rest[1]?.quoted)) return null
    const cmd = quoted(`${kind} run`, rest[1])
    if (!cmd.includes('{out}')) bad(`${kind} run wants {out} in its command: the file the command writes the sound to`)
    let more = rest.slice(2)
    let reads: string[] | undefined
    if (more[0]?.text === 'reads' && !more[0].quoted) {
        reads = pathWord(`${kind} run reads`, more[1]).split(',')
        more = more.slice(2)
    }
    return { run: { cmd, ...(reads ? { reads } : {}) }, rest: more }
}

/** the words a made sound takes, read off a line's pairs */
const genOf = (p: Record<string, unknown>): { gen?: SoundGen } => {
    const g: SoundGen = { ...(p.seed !== undefined ? { seed: p.seed as number } : {}), ...(p.by ? { by: p.by as string } : {}), ...(p.for !== undefined ? { for: p.for as number } : {}), ...(p.hit ? { hit: true as const } : {}) }
    return Object.keys(g).length ? { gen: g } : {}
}
const seedWord = (w: Word | undefined, k: string): number => {
    const v = num(k, w, 0, 2 ** 31 - 1)
    return Number.isInteger(v) ? v : bad(`${k} wants a whole number, got ${w?.text}`)
}
const byWord = (w: Word | undefined, k: string): string => word(k, w, /^[a-zA-Z0-9][a-zA-Z0-9:_./-]*$/)

/** an sfx's words */
const SFX_WORDS: Record<string, (w: Word | undefined, key: string) => unknown> = {
    at: when,
    volume,
    for: at,
    seed: seedWord,
    every: at,
    times: (w, k) => {
        const v = num(k, w, 2, SFX_TIMES_MAX)
        return Number.isInteger(v) ? v : bad(`${k} wants a whole number from 2 to ${SFX_TIMES_MAX}, got ${w?.text}`)
    },
}
/** a voice's words, across its forms: a made line takes `by` and `seed`, a recorded file `from` and `to` */
const VOICE_WORDS: Record<string, (w: Word | undefined, key: string) => unknown> = { at: when, volume, by: byWord, seed: seedWord, from: at, to: at }

function musicLine(raw: Word[], n: number, opening = false): Music {
    const r = soundRun('music', raw)
    const rest = r ? [{ text: 'run', quoted: false }, ...r.rest] : raw
    const prompt = !r && rest[0]?.quoted === true
    const song = r ? 'run' : prompt ? quoted('music', rest[0]) : pathWord('music', rest[0])
    const p = pairs(`music ${r ? 'run' : song}`, rest.slice(1), {
        take: (w, k) => word(k, w, /^[a-z0-9][a-z0-9-]*$/),
        from: at,
        'fade-in': at,
        'fade-out': at,
        volume,
        by: byWord,
        for: at,
        seed: seedWord,
        variant: (w, k) => word(k, w, /^[a-z0-9][a-z0-9-]*$/),
    })
    return {
        line: n,
        song,
        ...(prompt ? { prompt: true as const } : {}),
        ...(r ? { run: r.run } : {}),
        ...genOf(p),
        ...(p.variant ? { variant: p.variant as string } : {}),
        ...(p.take ? { take: p.take as string } : {}),
        from: (p.from as number) ?? 0,
        fadeIn: (p['fade-in'] as number | undefined) ?? (opening && ((p.from as number | undefined) ?? 0) > 0 ? OPENING_FADE_IN : 0),
        fadeOut: (p['fade-out'] as number) ?? 0,
        volume: (p.volume as number) ?? 1,
    }
}

/**
 * the lines the language reads as TypeScript, taken out before the words are read (their lines blank, so every line
 * keeps its number): the `code` block (its indented lines under a margin `code` line) and each `play` line with the
 * deeper indented lines that continue it. A line whose first mark is `#` is off in both.
 */
export function scoreLines(text: string): { lines: string[]; code: Score['code']; plays: (Play & { section: number })[]; errors: TrailerError[] } {
    const lines = text.split('\n')
    const errors: TrailerError[] = []
    const plays: (Play & { section: number })[] = []
    let code: Score['code'] = null
    let section = -1
    const indent = (l: string): number => l.length - l.trimStart().length
    const off = (l: string): boolean => l.trimStart().startsWith('#')
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!
        if (/^section\s/.test(l)) section++
        if (/^code\s*(#.*)?$/.test(l)) {
            const head = i + 1
            if (code) errors.push({ line: head, message: `code is already written on line ${code.line}: one code block a file` })
            const body: string[] = Array.from({ length: head }, () => '')
            lines[i] = ''
            for (let j = i + 1; j < lines.length; j++) {
                const b = lines[j]!
                if (b.trim() !== '' && !off(b) && indent(b) === 0) break
                body.push(off(b) ? '' : b.replace(/^( {2}|\t)/, ''))
                lines[j] = ''
                i = j
            }
            code ??= { line: head, text: body.join('\n') }
            continue
        }
        const m = /^(\s*)play(?:\s+(\S+))?(?:\s+(.*))?$/.exec(l)
        if (!m || off(l)) continue
        const at = i + 1
        const parts = [m[3] ?? '']
        lines[i] = ''
        for (let j = i + 1; j < lines.length; j++) {
            const b = lines[j]!
            // deeper lines continue the expression; a closing bracket at the play's own indent ends it, and is its
            const close = indent(b) === (m[1] ?? '').length && /^[)\]}]/.test(b.trimStart())
            if (b.trim() !== '' && !off(b) && indent(b) <= (m[1] ?? '').length && !close) break
            if (!off(b)) parts.push(b)
            if (close) {
                lines[j] = ''
                i = j
                break
            }
            lines[j] = ''
            i = j
        }
        const track = m[2] ?? ''
        const expr = parts.join('\n').trim()
        if (!/^(\*|[a-zA-Z][a-zA-Z0-9]*)$/.test(track)) errors.push({ line: at, message: `play wants a track and what it plays: play <track> <expression>${track ? `, got ${track}` : ''}` })
        else if (expr === '') errors.push({ line: at, message: `play ${track}: nothing to play` })
        else if (section < 0) errors.push({ line: at, message: `play ${track}: a play belongs to a section, write it under one` })
        else plays.push({ line: at, track, expr, section })
    }
    return { lines, code, plays, errors }
}

export interface ParseOptions {
    /** the project CLI's film rows; null when the repo has no project CLI */
    verbs?: readonly FilmVerb[] | null
    /** the words a `film page` takes, when the repo's trailer unit declares them */
    pageWords?: Words
    /** the music variant the cut is read as; default the first the file names */
    variant?: string
    /** the .trailer file's stem: the commands an error prints name the cut's own files by it */
    stem?: string
    /** the project's presets (montage.config.ts): `+<name>` reads them as a header `preset` of the file, which wins */
    presets?: Readonly<Record<string, string>>
}

/** the music variants a file names, in order: its music lines' `variant <name>` words */
export function variantsOf(text: string): string[] {
    const out: string[] = []
    for (const l of text.split('\n')) {
        const m = /^\s*music\s.*\svariant\s+([a-z0-9][a-z0-9-]*)\b/.exec(l.replace(/"[^"]*"/g, '""'))
        if (m && !out.includes(m[1]!)) out.push(m[1]!)
    }
    return out
}

/** the file as a trailer, and every error with its line */
/** a film line's option lines: the lines under it indented deeper, each `key value`, taken out before the words are
 *  read (their lines blank, so every line keeps its number) and kept by the film line's number */
export function filmOptionLines(lines: string[]): Map<number, { line: number; text: string }[]> {
    const out = new Map<number, { line: number; text: string }[]>()
    const indent = (l: string): number => l.length - l.trimStart().length
    for (let i = 0; i < lines.length; i++) {
        const m = /^(\s*)film(\s|$)/.exec(lines[i]!)
        if (!m) continue
        const head = i + 1
        const own: { line: number; text: string }[] = []
        for (let j = i + 1; j < lines.length; j++) {
            const l = lines[j]!
            if (l.trim() === '' || l.trimStart().startsWith('#')) continue
            if (indent(l) <= m[1]!.length) break
            own.push({ line: j + 1, text: l })
            lines[j] = ''
            i = j
        }
        if (own.length) out.set(head, own)
    }
    return out
}

export function parseTrailer(text: string, o: ParseOptions = {}): { trailer: Trailer; errors: TrailerError[] } {
    const verbs = o.verbs ?? null
    const variants = variantsOf(text)
    const variant = o.variant ?? variants[0] ?? null
    const t: Trailer = { name: '', footage: [], size: [1920, 1080], fps: 30, music: null, duck: -10, duckSfx: null, master: null, fadeIn: 0, shots: [], sections: [], score: null, timelineAt: null, vertical: null, band: null, watermark: null, thumbnail: null, endcard: null, base: null, variants, variant }
    let oldThumbnail: { line: number; old: OldThumbnail } | null = null
    let endcardOld: number | null = null
    /** a music line of another variant plays elsewhere; one of this variant takes the place of the line with none */
    const mine = (m: Music, had: Music | null, what: string): boolean => {
        if (m.variant !== undefined && m.variant !== variant) return false
        // the variant's line came first: the plain one under it stands aside, whatever their order
        if (had && had.variant !== undefined && m.variant === undefined) return false
        if (had && (had.variant !== undefined || m.variant === undefined)) bad(`${what} already ${had.variant ? `plays variant ${had.variant}` : 'plays its music'} on line ${had.line}`)
        return true
    }
    const errors: TrailerError[] = []
    /** a section's defaults that some film of it cannot read, by the defaults line */
    const unread: { line: number; section: string; films: string[] }[] = []
    const seen = new Set<string>()
    let shot: Shot | null = null
    let pending: SectionRef | null = null
    let current: Section | null = null
    /** the `at`s that name a mark, set once every shot has landed */
    const refs: { line: number; shot: Shot; ref: MarkAt; set: (at: number) => void }[] = []
    /** an `at` as a number now: a time as it is, a mark set once the shots have landed, words of a voice set once it is
     *  heard (`into` the path of the value on the shot, `plus` added to its moment) */
    const landAt = (v: unknown, line: number, s: Shot, set: (at: number) => void, into: (string | number)[], plus = 0): number => {
        // rounded to the microsecond: 1.15 + 2 × 0.15 is 1.45, as written by hand, never 1.4500000000000002
        if (typeof v !== 'object' || v === null) return plus ? +(((v as number | undefined) ?? 0) + plus).toFixed(6) : ((v as number | undefined) ?? 0)
        if ('said' in v) {
            const b = v as SaidAt
            ;(s.beats ??= []).push({ line, said: b.said, offset: b.offset + plus, into })
            return 0
        }
        refs.push({ line, shot: s, ref: v as MarkAt, set: (at) => set(at + plus) })
        return plus
    }
    /** the words each kind of line starts from where it stands: the header's, then its section's */
    const under = (k: DefaultLine): Word[] => [...(t.defaults?.[k] ?? []), ...(current?.given?.[k] ?? [])]
    /** the section in scope when each shot opened: its defaults' cut is laid once every line is read */
    const scopeOf = new Map<Shot, Section | null>()
    /** the header's film defaults, read by some declared film row */
    let headerFilmRead = false
    /** each `defaults cut` line read at its own clock, by the defaults it belongs to */
    const cutGiven = new Map<Defaults, Cut>()
    /** the header's `sound <name> …` lines: an sfx of that name plays it */
    const sounds = new Map<string, { line: number; id: string; prompt?: true; gen?: SoundGen }>()
    clock = null
    const pre = scoreLines(text)
    errors.push(...pre.errors)
    const lines = pre.lines
    const options = filmOptionLines(lines)
    const presets = new Map<string, Word[]>()
    for (const [name, text] of Object.entries(o.presets ?? {})) {
        const tk = tokens(text)
        if ('error' in tk) errors.push({ line: 1, message: `preset ${name} of montage.config.ts: ${tk.error}` })
        else presets.set(name, tk.words.map((w) => ({ ...w, line: 1 })))
    }
    /** the presets the file writes itself: one name once, over the project's */
    const ownPresets = new Set<string>()
    /** the film slots that wait on a moment: resolved once the shots have landed, each plus its shot's `from` */
    const slots: { shot: Shot; film: { argv: string[] }; slot: Typed['times'][number] }[] = []
    /** a time as a declared word reads it, at the clock of its line; null when it is none */
    const momentWord = (w: string): Moment | null => {
        const m = new RegExp(`^(${MOMENT})(?:([+-])(\\d.*))?$`).exec(w)
        // a bare number is seconds, as a cue of a take counts them
        if (!m) return /^\d+(\.\d+)?$/.test(w) ? Number(w) : parseTime(w, clock)
        const off = m[3] === undefined ? 0 : parseTime(m[3], clock)
        return off === null ? null : { mark: m[1]!, offset: m[2] === '-' ? -off : off }
    }
    for (let n = 1; n <= lines.length; n++) {
        const tk = tokens(lines[n - 1]!)
        if ('error' in tk) {
            errors.push({ line: n, message: tk.error })
            // its own line failed: the shot is not also told it films nothing
            if (shot && /^\s*film(\s|$)/.test(lines[n - 1]!)) filmFailed(shot)
            continue
        }
        const ws = tk.words
        if (ws.length === 0) continue
        const head = ws[0]!
        const rest = ws.slice(1)
        const once = (key: string): void => {
            if (seen.has(key)) bad(`${key} given twice`)
            seen.add(key)
        }
        try {
            if (head.quoted) bad(`a line starts with a word, got "${head.text}"`)
            if (head.text === 'section') {
                const name = word('section', rest[0], /^[a-z0-9][a-z0-9-]*$/)
                const last = t.sections.at(-1)
                if (t.sections.some((x) => x.name === name)) bad(`section ${name} is already a section of this file`)
                const p = pairs(`section ${name}`, rest.slice(2), {
                    tempo: (w, k) => num(k, w, 20, 400),
                    meter: (w, k) => num(k, w, 1, 16),
                    grid: (w, k) => num(k, w, 1, 32),
                })
                const base = last?.clock ?? t.score?.clock ?? null
                if (!base && !p.tempo && (p.meter || p.grid)) bad(`section ${name}: meter and grid count in a tempo, give it tempo <bpm>`)
                clock = p.tempo || base ? { ...(base ?? { bpm: 120, meter: 4, grid: 4 }), ...(p.tempo ? { bpm: p.tempo as number } : {}), ...(p.meter ? { meter: p.meter as number } : {}), ...(p.grid ? { grid: p.grid as number } : {}) } : null
                // never rounded: the score judges it in rows of its grid, and a bar at 110 bpm has endless decimals
                const seconds = time(`section ${name}`, rest[1])
                if (seconds <= 0) bad(`section ${name}: its length must be above 0`)
                const at = last ? +(last.at + last.seconds).toFixed(6) : 0
                current = { line: n, name, clock, at, seconds, marks: [], drums: {}, plays: [] }
                t.sections.push(current)
                pending = { line: n, name, at }
                continue
            }
            if (head.text === 'drums') {
                const into = current?.drums ?? (shot === null && t.score ? t.score.drums : bad('drums names the score\'s drum letters: write it after the score line, or under a section'))
                if (rest.length === 0) bad('drums wants <letter>=<instrument> …')
                for (const w of rest) {
                    const m = !w.quoted ? /^([A-Za-z])=([a-zA-Z][a-zA-Z0-9]*(?::[a-z0-9-]+)?)$/.exec(w.text) : null
                    if (!m) bad(`drums wants <letter>=<instrument>, got ${w.text}`)
                    into[m![1]!] = m![2]!
                }
                continue
            }
            if (head.text === 'stop') {
                const sec = current ?? bad('a stop is a moment of a section: write it under one')
                const sc = t.score ?? bad('stop cuts the score dead: write score tempo <bpm> in the header')
                if (sc.stop) bad(`the score already stops on line ${sc.stop.line}`)
                if (rest[0]?.text !== 'at' || rest.length !== 2) bad('stop wants at <time>, from its section\'s start')
                const at = time('stop', rest[1])
                if (at > sec.seconds) bad(`stop at ${+at.toFixed(3)} s is past section ${sec.name}'s ${+sec.seconds.toFixed(3)} s`)
                sc.stop = { line: n, at: +(sec.at + at).toFixed(6) }
                continue
            }
            if (head.text === 'defaults') {
                // the header's for every shot, a section's for its own; `defaults <words>` under a section is its film words
                const sec = current
                if (!sec && shot !== null) bad('defaults gives words to the lines after it: write it in the header, or under a section')
                const named = rest[0] && !rest[0].quoted && (DEFAULT_LINES as readonly string[]).includes(rest[0].text) ? (rest[0].text as DefaultLine) : null
                if (!named && !sec) bad(`defaults <line> <words>: the line is one of ${DEFAULT_LINES.join(', ')} (defaults cut fade 0.3s)`)
                const kind = named ?? 'film'
                const words = (named ? rest.slice(1) : rest).map((w) => ({ ...w, line: n }))
                const into = sec ? (sec.given ??= {}) : (t.defaults ??= {})
                if (into[kind]) bad(`${sec ? `section ${sec.name}` : 'the header'} already has its ${kind} defaults`)
                if (words.length === 0) bad(`defaults ${kind} wants words: defaults ${kind} ${kind === 'shot' ? '<length>' : kind === 'cut' ? '<kind> [<time>]' : '<word> <value> …'}`)
                // read once here, so a wrong word is said at its own line
                if (kind === 'cut') cutGiven.set(into, { line: n, ...cutOf(words) })
                else if (kind === 'shot') {
                    if (words.length > 1) bad(`defaults shot <length>: the length a shot line that names none takes, got ${words.map((w) => w.text).join(' ')}`)
                    if (time('defaults shot', words[0]) <= 0) bad('defaults shot: its length must be above 0')
                } else if (kind === 'title') readTitleWords([], presets, 'defaults title', words)
                else if (kind === 'sfx') pairs('defaults sfx', words, SFX_WORDS, ['hit'])
                else if (kind === 'voice') pairs('defaults voice', words, VOICE_WORDS, ['clean'])
                into[kind] = words
                if (kind === 'film' && sec) sec.defaults = words
                continue
            }
            if (head.text === 'mark') {
                const sec = current ?? bad('a mark is a moment of a section: write it under one')
                const name = word('mark', rest[0], new RegExp(`^${MOMENT}$`))
                if (rest[1]?.text !== 'at' || rest.length !== 3) bad(`mark ${name} wants at <time>, from its section's start`)
                if (t.sections.some((x) => x.name === name || x.marks.some((m) => m.name === name))) bad(`mark ${name}: ${name} already names a section or a mark`)
                const at = time(`mark ${name}`, rest[2])
                if (at >= sec.seconds) bad(`mark ${name} at ${+at.toFixed(3)} s is past section ${sec.name}'s ${+sec.seconds.toFixed(3)} s`)
                sec.marks.push({ line: n, name, at })
                continue
            }
            if (head.text === 'footage') {
                // a block filmed like a shot and never cut in: only a grid or a split reads it
                const open: Shot = { line: n, name: rest[0]?.text ?? '', length: 0, film: null, titles: [], sfx: [], voices: [], cut: { line: n, kind: 'hard', seconds: 0 }, from: 0, push: null, frame: null, shakes: [], flashes: [], music: null, broken: true, offcut: true }
                shot = open
                t.footage.push(open)
                const name = word('footage', rest[0], /^[a-z0-9][a-z0-9-]*$/)
                if ([...t.shots, ...t.footage].some((s) => s !== open && s.name === name)) bad(`footage ${name}: ${name} is already a shot or footage of this file`)
                const length = time(`footage ${name}`, rest[1])
                if (length <= 0) bad(`footage ${name}: its length must be above 0`)
                if (rest.length > 2) bad(`footage ${name} ${rest[1]?.text}: unknown word ${rest[2]?.text} (a footage line is footage <name> <length>)`)
                open.name = name
                open.length = length
                delete open.broken
                continue
            }
            if (head.text === 'shot') {
                // a bad shot line still opens a shot, so its own lines never read as the header's or the shot before's
                const open: Shot = { line: n, name: rest[0]?.text ?? '', length: 0, film: null, titles: [], sfx: [], voices: [], cut: { line: n, kind: 'hard', seconds: 0 }, from: 0, push: null, frame: null, shakes: [], flashes: [], music: null, broken: true }
                shot = open
                t.shots.push(open)
                const name = word('shot', rest[0], /^[a-z0-9][a-z0-9-]*$/)
                if ([...t.shots, ...t.footage].some((s) => s !== open && s.name === name)) bad(`shot ${name} is already a shot or footage of this file`)
                // no length: the section it opens, else the `defaults shot` length where it stands
                const opens = pending ? t.sections.find((x) => x.name === pending!.name) : undefined
                const given = under('shot')
                const length = rest[1]
                    ? time(`shot ${name}`, rest[1])
                    : opens
                      ? opens.seconds
                      : given.length
                        ? time('defaults shot', given.at(-1))
                        : bad(`shot ${name} wants its length (shot ${name} 3s): a shot that opens a section takes the section's, and \`defaults shot <length>\` gives every other one`)
                if (length <= 0) bad(`shot ${name}: its length must be above 0`)
                if (rest.length > 2) bad(`shot ${name} ${rest[1]?.text}: unknown word ${rest[2]?.text} (a shot line is shot <name> [<length>])`)
                open.name = name
                open.length = length
                if (pending) open.section = pending
                pending = null
                scopeOf.set(open, current)
                delete open.broken
                continue
            }
            if (shot === null) {
                switch (head.text) {
                    case 'trailer':
                        once('trailer')
                        t.name = word('trailer', rest[0], /^[a-z0-9][a-z0-9-]*$/)
                        if (rest.length > 1) bad(`trailer ${t.name}: unknown word ${rest[1]?.text}`)
                        break
                    case 'size': {
                        once('size')
                        const m = rest[0] && !rest[0].quoted ? /^(\d+)x(\d+)$/.exec(rest[0].text) : null
                        const w = Number(m?.[1])
                        const h = Number(m?.[2])
                        if (!m || w < 160 || h < 90 || w > 3840 || h > 3840 || w % 2 || h % 2)
                            bad(`size wants WxH, even, from 160x90 to 3840x3840${rest[0] ? `, got ${rest[0].text}` : ''}`)
                        t.size = [w, h]
                        break
                    }
                    case 'cuts':
                        once('cuts')
                        if (rest.map((w) => w.text).join(' ') !== 'keep time') bad(`cuts wants keep time: cuts keep time${rest.length ? `, got cuts ${rest.map((w) => w.text).join(' ')}` : ''}`)
                        t.cutsKeepTime = true
                        break
                    case 'fps':
                        once('fps')
                        t.fps = num('fps', rest[0], 1, FPS_MAX)
                        if (!Number.isInteger(t.fps)) bad(`fps wants a whole number, got ${rest[0]?.text}`)
                        break
                    case 'music': {
                        const m = musicLine(rest, n, true)
                        if (m.song === NO_MUSIC) bad('music none is a shot\'s cue, the header names the song the cut opens on')
                        if (mine(m, t.music, 'the header')) t.music = m
                        break
                    }
                    case 'duck': {
                        once('duck')
                        const drop = (w: Word | undefined, what: string): number => {
                            const m = w && !w.quoted ? /^(-?\d+(?:\.\d+)?)(?:dB)?$/.exec(w.text) : null
                            const db = Number(m?.[1])
                            if (!m || db > 0 || db < -40) bad(`${what} wants a drop in dB from -40 to 0 (-10dB)${w ? `, got ${w.text}` : ''}`)
                            return db
                        }
                        t.duck = drop(rest[0], 'duck')
                        if (rest.length > 1) {
                            if (rest[1]!.text !== 'sfx' || rest.length !== 3) bad(`duck takes its drop, then sfx and the drop under each sfx (duck -10dB sfx -5dB), got ${rest.slice(1).map((w) => w.text).join(' ')}`)
                            t.duckSfx = drop(rest[2], 'duck sfx')
                        }
                        break
                    }
                    case 'master': {
                        once('master')
                        const [v, unit, ...more] = rest
                        const m = v && !v.quoted ? /^(-?\d+(?:\.\d+)?)(LUFS)?$/.exec(v.text) : null
                        const lufs = Number(m?.[1])
                        const said = m?.[2] ? unit === undefined : unit?.text === 'LUFS' && !unit.quoted && more.length === 0
                        if (!m || !said || lufs < MASTER_RANGE[0] || lufs > MASTER_RANGE[1])
                            bad(`master wants the cut's loudness from ${MASTER_RANGE[0]} to ${MASTER_RANGE[1]} LUFS (master -14 LUFS)${rest.length ? `, got ${rest.map((w) => w.text).join(' ')}` : ''}`)
                        t.master = lufs
                        break
                    }
                    case 'fade-in':
                        once('fade-in')
                        t.fadeIn = time('fade-in', rest[0])
                        break
                    case 'vertical': {
                        once('vertical')
                        const p = pairs('vertical', rest, {
                            mark: (w, k) => {
                                const c = word(k, w)
                                return c === 'left' || c === 'right' ? c : bad(`${k} wants left|right, got ${c}`)
                            },
                            outro: (w, k) => {
                                const o = pathWord(k, w)
                                if (o === 'card' || o === 'none') return o
                                if (!/\.(mp4|webm|mov|mkv)$/i.test(o)) bad(`${k} wants card, none or a video file, got ${o}`)
                                return { clip: o }
                            },
                        })
                        t.vertical = { line: n, outro: (p.outro as Vertical['outro'] | undefined) ?? 'card', ...(p.mark ? { mark: p.mark as 'left' | 'right' } : {}) }
                        break
                    }
                    case 'band': {
                        once('band')
                        const [text, ...more] = rest
                        if (!text?.quoted || text.text.trim() === '' || more.some((w) => w.quoted || w.text !== 'over') || more.length > 1)
                            bad(`band wants its words in quotes, then over or nothing (band "WIP - alpha version"), got ${rest.map((w) => (w.quoted ? `"${w.text}"` : w.text)).join(' ') || 'nothing'}`)
                        t.band = { line: n, text: text!.text, over: more.length === 1 }
                        break
                    }
                    case 'watermark': {
                        once('watermark')
                        const w: Watermark = { line: n, image: null, text: null, corner: 'top-right', from: null, to: null }
                        const said = new Set<string>()
                        const one = (k: string): void => {
                            if (said.has(k)) bad(`watermark: ${k} is written twice`)
                            said.add(k)
                        }
                        for (let i = 0; i < rest.length; i++) {
                            const x = rest[i]!
                            if (x.quoted) {
                                one('its words')
                                if (x.text.trim() === '') bad('watermark: empty words')
                                w.text = x.text
                            } else if ((WATERMARK_CORNERS as readonly string[]).includes(x.text)) {
                                one('the corner')
                                w.corner = x.text as Watermark['corner']
                            } else if (x.text === 'from' || x.text === 'to') {
                                one(x.text)
                                w[x.text] = word(`watermark ${x.text}`, rest[++i], /^[a-z][a-z0-9-]*$/)
                            } else if (/[./]/.test(x.text)) {
                                one('the image')
                                w.image = x.text
                            } else bad(`watermark: ${x.text}? it takes an image path, words in quotes, a corner (${WATERMARK_CORNERS.join(', ')}), from <shot>, to <shot>`)
                        }
                        t.watermark = w
                        break
                    }
                    case 'thumbnail': {
                        once('thumbnail')
                        const [first, ...more] = rest
                        if (first && !COVER_IMAGE.test(first.text) && FILE_LIKE.test(first.text)) bad(`thumbnail ${first.text}: ${THUMBNAIL_FORM}`)
                        if (first && COVER_IMAGE.test(first.text)) {
                            if (more.length > 0) bad(`thumbnail takes its image alone: ${THUMBNAIL_FORM}`)
                            t.thumbnail = { line: n, file: first.text }
                            break
                        }
                        // a moment and words: read loosely, so the error names the command that makes that image
                        const m = first && !first.quoted ? /^([a-z0-9][a-z0-9.-]*?)(?:\+(\d+(?:\.\d+)?))?$/.exec(first.text) : null
                        if (!m) bad(`thumbnail names the start image the video opens on: ${THUMBNAIL_FORM}`)
                        const old: OldThumbnail = { at: m![1]!, plus: Number(m![2] ?? 0), flags: [], plain: false }
                        for (let i = 0; i < more.length; i++) {
                            const x = more[i]!
                            if (x.quoted) old.flags.push(['words', x.text])
                            else if (x.text === 'plain') old.plain = true
                            else if (more[i + 1]) old.flags.push([x.text, more[++i]!.text])
                        }
                        oldThumbnail = { line: n, old }
                        break
                    }
                    case 'endcard': {
                        once('endcard')
                        const [first, ...more] = rest
                        if (first && !first.quoted && first.text === 'none') {
                            if (more.length > 0) bad('endcard none takes nothing more: no end image')
                            t.endcard = { line: n, file: null }
                        } else if (first && !COVER_IMAGE.test(first.text) && FILE_LIKE.test(first.text)) bad(`endcard ${first.text}: ${ENDCARD_FORM}`)
                        else if (first && COVER_IMAGE.test(first.text)) {
                            if (more.length > 0) bad(`endcard takes its image alone: ${ENDCARD_FORM}`)
                            t.endcard = { line: n, file: first.text }
                        } else endcardOld = n
                        break
                    }
                    case 'preset': {
                        const name = word('preset', rest[0], /^[a-z][a-z0-9-]*$/)
                        if (ownPresets.has(name)) bad(`preset ${name} is already a preset of this file`)
                        ownPresets.add(name)
                        const words = rest.slice(1)[0]?.text === '=' && !rest[1]!.quoted ? rest.slice(2) : rest.slice(1)
                        if (words.length === 0) bad(`preset ${name} wants film words: preset ${name} <word> <value> …`)
                        presets.set(name, words.map((w) => ({ ...w, line: n })))
                        break
                    }
                    case 'sound': {
                        // a sound effect named once for this cut: a file, or a prompt and its words
                        const name = word('sound', rest[0], /^[a-z][a-z0-9-]*$/)
                        if (sounds.has(name)) bad(`sound ${name} is already a sound of this file, on line ${sounds.get(name)!.line}`)
                        const src = rest[1] ?? bad(`sound ${name} wants a file or a "prompt": sound ${name} assets/${name}.wav`)
                        const p = pairs(`sound ${name}`, rest.slice(2), src.quoted ? { for: at, seed: seedWord } : {}, src.quoted ? ['hit'] : [])
                        sounds.set(name, { line: n, id: src.quoted ? quoted(`sound ${name}`, src) : pathWord(`sound ${name}`, src), ...(src.quoted ? { prompt: true as const } : {}), ...genOf(p) })
                        break
                    }
                    case 'base':
                        once('base')
                        t.base = word('base', rest[0], /^[a-z0-9][a-z0-9-]*$/)
                        if (rest.length > 1) bad(`base ${t.base}: unknown word ${rest[1]?.text} (base <the id of a global process of this repo>)`)
                        break
                    case 'score': {
                        once('score')
                        if (t.sections.length > 0) bad('score opens the music the sections play: write it before the first section')
                        const sc: Score = { line: n, clock: { bpm: 120, meter: 4, grid: 4 }, fadeIn: 0, volume: 1, tracks: [], drums: {}, code: pre.code }
                        // reverb takes two values, so the words are read here rather than by pairs
                        const p: Record<string, number> = {}
                        for (let i = 0; i < rest.length; i++) {
                            const k = rest[i]!.text
                            if (rest[i]!.quoted || !['tempo', 'meter', 'grid', 'reverb', 'fade-in', 'volume'].includes(k))
                                bad(`score: unknown word ${k} (score takes tempo, meter, grid, reverb, fade-in, volume)`)
                            if (k in p) bad(`score: ${k} given twice`)
                            if (k === 'reverb') {
                                sc.reverb = { seconds: num('score reverb <seconds> <mix>', rest[i + 1], 0.1, 10), mix: num('score reverb <seconds> <mix>', rest[i + 2], 0, 1) }
                                p[k] = 1
                                i += 2
                            } else if (k === 'fade-in') p[k] = time('score fade-in', rest[++i])
                            else p[k] = num(`score ${k}`, rest[++i], k === 'tempo' ? 20 : k === 'volume' ? 0 : 1, k === 'tempo' ? 400 : k === 'grid' ? 32 : k === 'volume' ? 4 : 16)
                        }
                        if (p.tempo === undefined) bad('score wants its tempo: score tempo <bpm>')
                        sc.clock = { bpm: p.tempo!, meter: p.meter ?? 4, grid: p.grid ?? 4 }
                        sc.fadeIn = p['fade-in'] ?? 0
                        sc.volume = p.volume ?? 1
                        t.score = sc
                        clock = sc.clock
                        break
                    }
                    case 'track': {
                        const sc = t.score ?? bad('a track is a voice of the score: write score tempo <bpm> first')
                        const name = word('track', rest[0], /^[a-zA-Z][a-zA-Z0-9]*$/)
                        const instrument = word(`track ${name}`, rest[1], /^[a-zA-Z][a-zA-Z0-9]*(:[a-z0-9-]+)?$/)
                        if (sc.tracks.some((x) => x.name === name)) bad(`track ${name} is already a track of the score`)
                        if (sc.tracks.length >= TRACKS_MAX) bad(`track ${name}: the score holds ${TRACKS_MAX} tracks at most`)
                        const p = pairs(`track ${name}`, rest.slice(2), { volume })
                        sc.tracks.push({ line: n, name, instrument, volume: (p.volume as number) ?? 1 })
                        break
                    }
                    default:
                        bad(`unknown word ${head.text} before the first shot (trailer, size, fps, cuts, music, duck, master, fade-in, vertical, band, watermark, thumbnail, endcard, base, preset, sound, score, track, drums, section, defaults, shot)`)
                }
                continue
            }
            const s: Shot = shot
            if (s.offcut && !['film', 'from', 'frame'].includes(head.text)) bad(`footage ${s.name} is never cut in: it takes film, from and frame, never ${head.text}`)
            switch (head.text) {
                case 'film':
                    if (s.film) bad(`shot ${s.name} already films on line ${s.film.line}: one film line a shot`)
                    {
                        // its option lines, each word keeping its own line
                        const more: Word[] = []
                        for (const o of options.get(n) ?? []) {
                            const tk = tokens(o.text)
                            if ('error' in tk) errors.push({ line: o.line, message: tk.error })
                            else more.push(...tk.words.map((w) => ({ ...w, line: o.line })))
                        }
                        const f = (s.film = filmLine([...rest.map((w) => ({ ...w, line: n })), ...more], n, verbs, {
                            defaults: s.offcut ? [] : (current?.defaults ?? []),
                            wide: s.offcut ? [] : (t.defaults?.film ?? []),
                            wideRead: () => void (headerFilmRead = true),
                            presets,
                            time: momentWord,
                            later: (film, slot) => slots.push({ shot: s, film, slot }),
                            ...(o.pageWords ? { pageWords: o.pageWords } : {}),
                            errors,
                        }))
                        // a film that reads no declared words drops the section's defaults: said once, at the defaults line
                        const takes = f.kind === 'cli' ? f.typed === true : f.kind === 'page' && o.pageWords !== undefined
                        if (!s.offcut && current?.defaults && !takes) {
                            const at = current.defaults[0]!.line ?? n
                            const what = f.kind === 'cli' ? `film ${f.argv[0]} declares no words` : f.kind === 'page' ? 'film page declares no words (the trailer unit\'s page)' : `film ${f.kind} is a core film`
                            if (!unread.some((u) => u.line === at)) unread.push({ line: at, section: current.name, films: [] })
                            const u = unread.find((x) => x.line === at)!
                            if (!u.films.includes(what)) u.films.push(what)
                        }
                    }
                    break
                case 'title': {
                    const text = quoted('title', rest[0])
                    const p = readTitleWords(rest.slice(1), presets, 'title', under('title'))
                    const st = p.style === undefined ? 'caption' : word('title style', { text: p.style as string, quoted: false }, /^[a-z][a-z0-9-]*$/)
                    const ti: Title = {
                        line: n,
                        text,
                        at: 0,
                        for: (p.for as number) ?? null,
                        // a brand style is laid in by resolveStyles, once the brand is read
                        style: builtInStyle(st) ? st : 'caption',
                        ...(builtInStyle(st) ? {} : { named: st }),
                        ...(p.place ? { place: p.place as TitlePlace } : {}),
                        ...(p.knock !== undefined ? { knock: p.knock as number } : {}),
                        ...(p.in ? { in: p.in as Move } : {}),
                        ...(p.out ? { out: p.out as Move } : {}),
                    }
                    const fx = fxOf(p)
                    if (!ti.named) logoOnly(ti.style, fx)
                    if (Object.keys(fx).length > 0) ti.fx = fx
                    if (ti.knock !== undefined && ti.out) bad('title: knock is its exit, give out or knock, not both')
                    ti.at = landAt(p.at, n, s, (v) => (ti.at = v), ['titles', s.titles.length, 'at'])
                    if (ti.knock !== undefined && (ti.knock <= ti.at || (ti.for !== null && ti.knock >= ti.at + ti.for)))
                        bad(`title knock ${ti.knock}s: inside the title's own span, after its at`)
                    s.titles.push(ti)
                    break
                }
                case 'progress': {
                    const names = quoted('progress', rest[0]).split('|').map((x) => x.trim())
                    if (names.length < 2 || names.some((x) => x === '')) bad('progress wants two or more step names, "<a>|<b>|…"')
                    const p = pairs('progress', rest.slice(1), {
                        at: when,
                        every: at,
                        place: (w, k) => {
                            const pl = word(k, w)
                            return pl === 'top' || pl === 'bottom' ? pl : bad(`${k} wants top|bottom, got ${pl}`)
                        },
                    })
                    const every = (p.every as number | undefined) ?? bad('progress wants every <time>: how long each step stands')
                    names.forEach((text, k) => {
                        const ti: Title = { line: n, text, at: 0, for: every, style: 'progress', step: { i: k + 1, n: names.length }, ...(p.place ? { place: p.place as 'top' | 'bottom' } : {}) }
                        ti.at = landAt(p.at, n, s, (v) => (ti.at = v), ['titles', s.titles.length, 'at'], k * every)
                        s.titles.push(ti)
                    })
                    break
                }
                case 'sfx': {
                    const r = soundRun('sfx', rest)
                    const words = r ? r.rest : rest.slice(1)
                    const prompt = !r && rest[0]?.quoted === true
                    const id = r ? 'run' : prompt ? quoted('sfx', rest[0]) : pathWord('sfx', rest[0])
                    const p = pairsUnder(`sfx ${r ? 'run' : id}`, words, SFX_WORDS, ['hit'], under('sfx'))
                    if ((p.every === undefined) !== (p.times === undefined)) bad(`sfx ${r ? 'run' : id}: every and times go together, the time between two plays and how many (every 0.15s times 3)`)
                    // `every … times n`: n plays, each `every` after the one before
                    const plays = (p.times as number | undefined) ?? 1
                    // a sound the header names: its file or its prompt, the line's own seed and length over its
                    const own = !r && !prompt ? sounds.get(id) : undefined
                    const src = own ? { id: own.id, name: id, ...(own.prompt ? { prompt: true as const } : {}), gen: { ...own.gen, ...genOf(p).gen } } : { id, ...(prompt ? { prompt: true as const } : {}), ...genOf(p) }
                    for (let k = 0; k < plays; k++) {
                        const x: Sfx = { line: n, ...src, ...(r ? { run: r.run } : {}), at: 0, volume: (p.volume as number) ?? 1 }
                        x.at = landAt(p.at, n, s, (v) => (x.at = v), ['sfx', s.sfx.length, 'at'], k * ((p.every as number | undefined) ?? 0))
                        s.sfx.push(x)
                    }
                    break
                }
                case 'voice': {
                    const r = soundRun('voice', rest)
                    const fileForm = !r && rest[0] && !rest[0].quoted && rest[0].text === 'file'
                    const src = r ? { run: r.run } : fileForm ? { file: pathWord('voice file', rest[1]) } : { text: quoted('voice', rest[0]) }
                    const p = pairsUnder('voice', r ? r.rest : rest.slice(fileForm ? 2 : 1), { at: when, volume, ...(fileForm || r ? {} : { by: byWord, seed: seedWord }), ...(fileForm ? { from: at, to: at } : {}) }, fileForm ? ['clean'] : [], under('voice'))
                    if ((p.from !== undefined || p.to !== undefined) && !p.clean) bad('voice file: from and to are the part a clean take keeps: write clean too')
                    if (p.from !== undefined && p.to !== undefined && (p.to as number) <= (p.from as number)) bad('voice file: to must come after from')
                    const clean = p.clean ? { clean: { from: (p.from as number) ?? 0, to: (p.to as number) ?? null } } : {}
                    const v: Voice = { line: n, ...src, ...clean, ...genOf(p), at: 0, volume: (p.volume as number) ?? 1 }
                    v.at = landAt(p.at, n, s, (x) => (v.at = x), ['voices', s.voices.length, 'at'])
                    s.voices.push(v)
                    break
                }
                case 'cut': {
                    if (s.cut.line !== s.line) bad(`shot ${s.name} already cuts on line ${s.cut.line}`)
                    s.cut = { line: n, ...cutOf(rest) }
                    break
                }
                case 'music': {
                    if (t.score && t.sections.length > 0) bad('music: the score plays from its first section on; a song plays only before it')
                    const m = musicLine(rest, n)
                    if (mine(m, s.music, `shot ${s.name}`)) s.music = m
                    break
                }
                case 'starts': {
                    if (s.lands) bad(`shot ${s.name} already lands on line ${s.lands.line}`)
                    if (rest[0]?.text !== 'on' || !rest[1] || rest.length > 3) bad('starts wants on <section|mark> [+|-<time>]')
                    const on = word('starts on', rest[1], /^[a-z0-9][a-z0-9-]*$/)
                    const o2 = rest[2] && !rest[2].quoted ? /^([+-])(.+)$/.exec(rest[2].text) : null
                    if (rest[2] && !o2) bad(`starts on ${on}: the time from it is signed, +0.5s or -1beat, got ${rest[2].text}`)
                    const off = o2 ? time(`starts on ${on}`, { text: o2[2]!, quoted: false }) : 0
                    s.lands = { line: n, on, offset: o2?.[1] === '-' ? -off : off }
                    break
                }
                case 'from':
                    s.from = time('from', rest[0])
                    if (rest.length > 1) bad(`from: unknown word ${rest[1]?.text}`)
                    break
                case 'push':
                    s.push = num('push', rest[0], 1, 3)
                    if (rest.length > 1) bad(`push: unknown word ${rest[1]?.text}`)
                    break
                case 'lift':
                    s.lift = num('lift', rest[0], 1, 2)
                    if (rest.length > 1) bad(`lift: unknown word ${rest[1]?.text}`)
                    break
                case 'frame':
                    if (s.frame !== null) bad(`shot ${s.name} already frames its footage`)
                    s.frame = num('frame', rest[0], 1, 3)
                    if (rest[1]?.text === 'at' && !rest[1].quoted) {
                        const m = /^(\d*\.?\d+),(\d*\.?\d+)$/.exec(rest[2] && !rest[2].quoted ? rest[2].text : '')
                        if (!m || Number(m[1]) > 1 || Number(m[2]) > 1) bad(`frame at wants a point <x>,<y>, each 0 to 1 across and down the frame${rest[2] ? `, got ${rest[2].text}` : ''}`)
                        else s.frameAt = [Number(m[1]), Number(m[2])]
                        if (rest.length > 3) bad(`frame: unknown word ${rest[3]?.text}`)
                    } else if (rest.length > 1) bad(`frame: unknown word ${rest[1]?.text}`)
                    break
                case 'shake': {
                    const p = pairs('shake', rest, { at: when, for: at, strength: (w, k) => num(k, w, 0.2, 3) })
                    const x: Shake = { line: n, at: 0, for: (p.for as number) ?? 0.4, strength: (p.strength as number) ?? 1 }
                    x.at = landAt(p.at, n, s, (v) => (x.at = v), ['shakes', s.shakes.length, 'at'])
                    s.shakes.push(x)
                    break
                }
                case 'flash': {
                    const p = pairs('flash', rest, { at: when, for: at })
                    const x: Flash = { line: n, at: 0, for: (p.for as number) ?? 0.25 }
                    x.at = landAt(p.at, n, s, (v) => (x.at = v), ['flashes', s.flashes.length, 'at'])
                    s.flashes.push(x)
                    break
                }
                case 'wrap': {
                    if (s.wrap) bad(`shot ${s.name} already wraps on line ${s.wrap.line}`)
                    try {
                        s.wrap = wrapLine(rest, n)
                    } catch (e) {
                        if (e instanceof WrapError) bad(e.message)
                        throw e
                    }
                    break
                }
                case 'layer': {
                    try {
                        const i = (s.layers ??= []).length
                        // a quoted at or until is words a voice of the shot says: placed once it is heard
                        const l = layerLine(expandPresets(rest, n, presets), n, (what, w, beat) => {
                            if (!beat || !w?.quoted) return time(what, w as Word | undefined)
                            landAt(saidAt(w as Word, what), n, s, () => undefined, ['layers', i, beat])
                            return 0
                        })
                        // its jitter's seed from its own words, never its line: an edit above it draws it the same
                        const text = rest.map((w) => (w.quoted ? JSON.stringify(w.text) : w.text)).join(' ')
                        const own = `${s.name}:${fnv(text)}`
                        const twin = s.layers.filter((x) => x.seed === own || x.seed.startsWith(`${own}:`)).length
                        const stable = twin ? `${own}:${twin}` : own
                        const given = rest.some((w) => !w.quoted && w.text === 'seed')
                        if (l.thing.kind === 'confetti') {
                            if (!given) l.thing.seed = stable
                            l.seed = stable
                        } else if (!given) l.seed = stable
                        s.layers.push(l)
                        // `said("<words>")` in an expression: the second the words start, set once heard
                        const said = new Set(layerExprs(l).flatMap((e) => [...e.expr.matchAll(SAID_CALL)].map((m) => (m[1] ?? m[2])!)))
                        for (const words of said) (s.beats ??= []).push({ line: n, said: words, offset: 0, into: ['layers', i], expr: true })
                    } catch (e) {
                        if (e instanceof LayerError) bad(e.message)
                        throw e
                    }
                    break
                }
                default:
                    bad(`unknown word ${head.text} in shot ${s.name} (film, title, progress, sfx, voice, music, starts, cut, from, push, frame, lift, shake, flash, layer, wrap, shot)`)
            }
        } catch (e) {
            if (!(e instanceof LineError)) throw e
            errors.push({ line: n, message: e.message })
            if (shot && head.text === 'film') filmFailed(shot)
        }
    }
    if (!seen.has('trailer')) errors.push({ line: 1, message: 'the file names its trailer first: trailer <name>' })
    if (o.variant !== undefined && !variants.includes(o.variant)) errors.push({ line: 1, message: `--variant ${o.variant}: this cut names ${variants.length ? `the variants ${variants.join(', ')}` : 'no music variant (music … variant <name>)'}` })
    // a variant other than the first renders beside it: out/<name>-<variant>.mp4
    if (variant !== null && variant !== variants[0]) t.name = `${t.name}-${variant}`
    if (t.shots.length === 0) errors.push({ line: lines.length, message: 'no shot: a trailer has at least one shot <name> <length>' })
    if (t.vertical && !seen.has('size')) t.size = [...VERTICAL_SIZE]
    else if (t.vertical && t.size[0] >= t.size[1]) errors.push({ line: t.vertical.line, message: `vertical: a short is filmed upright, its size taller than wide (1080x1920), not ${t.size.join('x')}` })
    clock = null
    for (const pl of pre.plays) {
        const sec = t.sections[pl.section]
        if (!sec) continue
        if (!t.score) errors.push({ line: pl.line, message: `play ${pl.track}: a play is the score's: write score tempo <bpm> in the header` })
        else if (pl.track !== '*' && !t.score.tracks.some((x) => x.name === pl.track))
            errors.push({ line: pl.line, message: `play ${pl.track}: no track ${pl.track} (${t.score.tracks.map((x) => x.name).join(', ') || 'the score has no track: track <name> <instrument>'})` })
        else if (sec.plays.some((x) => x.track === pl.track)) errors.push({ line: pl.line, message: `play ${pl.track}: section ${sec.name} already plays it` })
        else sec.plays.push({ line: pl.line, track: pl.track, expr: pl.expr })
    }
    const staged = [...t.shots, ...t.footage].some((s) => s.film?.kind === 'stage')
    if (pre.code && !t.score && !staged) errors.push({ line: pre.code.line, message: 'code is the score\'s and the stage\'s: write score tempo <bpm> in the header, or a shot that films stage' })
    // the stage reads the code block too, score or none
    if (pre.code) t.code = pre.code
    for (const s of t.shots) {
        const f = s.film
        if (!s.wrap || !f) continue
        if (f.kind === 'grid' || f.kind === 'split') errors.push({ line: s.wrap.line, message: `wrap: shot ${s.name} films ${f.kind}, which lays out its own cells; wrap the shots it reads` })
        // a page or a terminal wrapped films at the shape of the envelope's box, so nothing of it is cropped
        else if ((f.kind === 'url' || f.kind === 'page' || f.kind === 'cast') && !f.viewport) f.viewport = wrapViewport(s.wrap, t.size, f.kind === 'cast' ? 'cast' : 'page')
    }
    for (const s of [...t.shots, ...t.footage]) {
        if (s.layers?.length && s.film && s.film.kind !== 'stage') errors.push({ line: s.layers[0]!.line, message: `layer: shot ${s.name} films ${s.film.kind}; a layer is a thing of a stage (film stage <ground>)` })
        const names = new Set((s.layers ?? []).flatMap((l) => (l.name ? [l.name] : [])))
        for (const l of s.layers ?? []) if (l.on && !names.has(l.on)) errors.push({ line: l.line, message: `layer on ${l.on}: no layer of shot ${s.name} is named ${l.on}` })
    }
    if (t.score && t.sections.length === 0) errors.push({ line: t.score.line, message: 'the score has no section: section <name> <length> under the header, its plays under it' })
    // a shot with no cut line takes the cut its section's defaults give, else the header's; the last shot only a cut
    // the cut may end on, else it ends hard as before
    t.shots.forEach((s, i) => {
        if (s.cut.line !== s.line) return
        const given = cutGiven.get(scopeOf.get(s)?.given ?? {}) ?? (t.defaults ? cutGiven.get(t.defaults) : undefined)
        if (!given || (i === t.shots.length - 1 && given.seconds > 0 && !['fade', 'dip-black', 'dip-white'].includes(given.kind))) return
        s.cut = { ...given }
    })
    if (t.defaults?.film && !headerFilmRead) errors.push({ line: t.defaults.film[0]!.line ?? 1, message: 'defaults film: no film line of this cut is a declared row that takes these words (a core film reads none)' })
    if (t.cutsKeepTime) keepCutsInTime(t)
    errors.push(...landShots(t))
    if (t.endcard?.file && upright(t)) errors.push({ line: t.endcard.line, message: "endcard: an upright short has no end screen on YouTube, so no end image: write the start image alone" })
    if (t.watermark) {
        const w = t.watermark
        if (t.vertical) errors.push({ line: w.line, message: 'watermark: a vertical short wears its brand\'s own watermark (vertical), this word is for a landscape cut' })
        const at = (name: string | null): number => (name === null ? -2 : t.shots.findIndex((x) => x.name === name))
        for (const k of ['from', 'to'] as const) if (at(w[k]) === -1) errors.push({ line: w.line, message: `watermark ${k} ${w[k]}: no shot of that name (${t.shots.map((x) => x.name).join(', ')})` })
        if (at(w.from) >= 0 && at(w.to) >= 0 && at(w.to) < at(w.from)) errors.push({ line: w.line, message: `watermark: ${w.to} comes before ${w.from}` })
    }
    // a moment and words where the file goes: the command that makes the image from that same recipe
    if (oldThumbnail) errors.push({ line: oldThumbnail.line, message: `thumbnail names the start image the video opens on, a file the project supplies, never a moment to draw: ${THUMBNAIL_FORM}; ${thumbnailHint(t, o.stem ?? 'main', oldThumbnail.old)}` })
    if (endcardOld !== null) errors.push({ line: endcardOld, message: `endcard names the end image the video ends on, a file the project supplies: ${ENDCARD_FORM}; ${endcardHint(t, o.stem ?? 'main')}` })
    if (t.score && t.sections.length > 0 && t.timelineAt === null && !t.shots.some((s) => s.broken))
        errors.push({ line: t.score.line, message: 'no shot lands on a section, so the score never plays: put a shot under a section, or starts on <section>' })
    for (const r of refs) {
        const i = t.shots.indexOf(r.shot)
        const m = momentOf(t, r.ref.mark)
        if (m === null || t.timelineAt === null) errors.push({ line: r.line, message: `at ${r.ref.mark}: no section or mark ${r.ref.mark} in this file` })
        else r.set(+(t.timelineAt + m + r.ref.offset - (starts(t)[i] ?? 0)).toFixed(4))
    }
    // a page still is the page stepped to its shot's from: the moment is part of its take
    for (const s of t.shots) if (s.film?.kind === 'page' && s.film.still) s.film.at = s.from
    for (const p of slots) {
        const i = t.shots.indexOf(p.shot)
        const parts = p.slot.parts.map((x) => {
            if (typeof x.at === 'number') return { name: x.name, seconds: x.at + p.shot.from }
            const m = momentOf(t, x.at.mark)
            if (i < 0) errors.push({ line: x.line, message: `film: ${x.at.mark} is a moment of the cut, and footage ${p.shot.name} is never cut in: write seconds` })
            else if (m === null || t.timelineAt === null) errors.push({ line: x.line, message: `film: no section or mark ${x.at.mark} in this file` })
            else return { name: x.name, seconds: +(t.timelineAt + m + x.at.offset - (starts(t)[i] ?? 0) + p.shot.from).toFixed(4) }
            return { name: x.name, seconds: 0 }
        })
        // a moment of the take lies in its footage: from 0 to where the shot stops showing it
        const end = p.shot.from + p.shot.length
        p.slot.parts.forEach((x, k) => {
            const sec = parts[k]!.seconds
            if (sec < -1e-4 || sec > end + 1e-4)
                errors.push({ line: x.line, message: `film: ${x.name ? `${x.name}@` : ''}${+sec.toFixed(4)}s of the footage is outside the take (0 to ${+end.toFixed(4)}s, its from plus its length)` })
        })
        p.film.argv[p.slot.index] = slotText(parts)
    }
    for (const u of unread) errors.push({ line: u.line, message: `defaults of section ${u.section}: ${u.films.join(', ')}, so it drops them; give its words on its film line` })
    errors.push(...structure(t), ...grids(t))
    // a section's defaults read by each of its film lines say a wrong word once, at its line
    const said = new Set<string>()
    const once = errors.filter((e) => !said.has(`${e.line} ${e.message}`) && said.add(`${e.line} ${e.message}`))
    return { trailer: t, errors: once.sort((a, b) => a.line - b.line) }
}

/** the least a fitted shot keeps past its cut out */
const FIT_MIN_S = 0.3

/** a shot's film line failed: nothing more is checked against it, and when its own line held, its timing still does */
function filmFailed(s: Shot): void {
    if (!s.broken) s.filmOnly = true
    s.broken = true
}

/** a moment of the cut on its own clock: seconds, a section or a mark, a shot; `end` takes its end; null when nothing
 *  has that name */
export function momentAt(t: Pick<Trailer, 'sections' | 'timelineAt' | 'shots'>, name: string, end: boolean): number | null {
    if (/^\d+(\.\d+)?$/.test(name)) return Number(name)
    if (t.timelineAt !== null) {
        const sec = t.sections.find((s) => s.name === name)
        if (sec) return t.timelineAt + sec.at + (end ? sec.seconds : 0)
        for (const s of t.sections) {
            const m = s.marks.find((x) => x.name === name)
            if (m) return t.timelineAt + s.at + m.at
        }
    }
    const i = t.shots.findIndex((s) => s.name === name)
    return i >= 0 ? starts(t)[i]! + (end ? t.shots[i]!.length : 0) : null
}

/** a section's start, or a mark's moment, in the timeline's seconds; null when no section or mark has that name */
function momentOf(t: Pick<Trailer, 'sections'>, name: string): number | null {
    for (const sec of t.sections) {
        if (sec.name === name) return sec.at
        const m = sec.marks.find((x) => x.name === name)
        if (m) return sec.at + m.at
    }
    return null
}

/**
 * every shot that lands on the timeline starts at its moment: the first one sets where the timeline starts on the cut,
 * and the shot before each later one takes the length that lands it (fitted). An edit inside a section moves nothing
 * past the next landed shot
 */
function landShots(t: Trailer): TrailerError[] {
    const out: TrailerError[] = []
    const timed = (s: Shot): boolean => !s.broken || s.filmOnly === true
    t.shots.forEach((s, i) => {
        if (!timed(s)) return
        const land = s.lands ?? (s.section ? { line: s.section.line, on: s.section.name, offset: 0 } : null)
        if (!land) return
        const moment = momentOf(t, land.on)
        if (moment === null) {
            out.push({ line: land.line, message: `starts on ${land.on}: no section or mark ${land.on} in this file` })
            return
        }
        const st = starts(t)
        if (t.timelineAt === null) {
            t.timelineAt = +((st[i] ?? 0) - moment - land.offset).toFixed(4)
            return
        }
        const prev = t.shots[i - 1]
        if (!prev || !timed(prev)) {
            out.push({ line: land.line, message: `shot ${s.name}: no shot before it to fit` })
            return
        }
        const length = prev.length + (t.timelineAt + moment + land.offset - (st[i] ?? 0))
        if (length - prev.cut.seconds < FIT_MIN_S) {
            out.push({ line: land.line, message: `shot ${s.name} lands on ${land.on}: shot ${prev.name} would last ${+length.toFixed(2)} s, too short; the shots before run ${+(prev.length - length).toFixed(2)} s long` })
            return
        }
        prev.written ??= prev.length
        prev.length = +length.toFixed(4)
    })
    return out
}

/** a film that is one picture held for the shot */
export const isStill = (f: Film | null): boolean =>
    f?.kind === 'card' || f?.kind === 'image' || ((f?.kind === 'run' || f?.kind === 'url' || f?.kind === 'page') && f.still === true) || (f?.kind === 'cli' && f.output === 'still')

/** what the lines say together: a film per shot, titles inside their shot, cuts shorter than what they join */
function structure(t: Trailer): TrailerError[] {
    const out: TrailerError[] = []
    t.shots.forEach((s, i) => {
        if (s.broken) return
        if (!s.film) out.push({ line: s.line, message: `shot ${s.name} films nothing: give it a film line` })
        if (isStill(s.film) && s.film?.kind !== 'page' && s.from > 0) out.push({ line: s.line, message: `shot ${s.name}: its film is a still image, no footage to skip (from)` })
        if ((s.film?.kind === 'grid' || s.film?.kind === 'split') && s.from > 0) out.push({ line: s.line, message: `shot ${s.name}: a ${s.film.kind} has no footage of its own to skip; each cell's from skips its own` })
        // a title may run on over the shots after its own (a caption over a montage), never past the cut's end
        const left = total(t) - (starts(t)[i] ?? 0)
        for (const ti of s.titles) {
            // a progress line's later steps run on over the next shots, as a `for` past its shot does
            if (ti.at >= s.length && !(ti.step && ti.step.i > 1)) out.push({ line: ti.line, message: `title at ${ti.at} s starts past shot ${s.name}'s ${s.length} s` })
            else if (ti.for !== null && ti.at + ti.for > left + 1e-9) out.push({ line: ti.line, message: `title ends ${+(ti.at + ti.for - left).toFixed(2)} s past the cut's end` })
        }
        for (const x of [...s.sfx, ...s.voices]) if (x.at >= s.length) out.push({ line: x.line, message: `${'id' in x ? 'sfx' : 'voice'} at ${x.at} s starts past shot ${s.name}'s ${s.length} s` })
        for (const x of [...s.shakes, ...s.flashes]) if (x.at >= s.length) out.push({ line: x.line, message: `${'strength' in x ? 'shake' : 'flash'} at ${x.at} s starts past shot ${s.name}'s ${s.length} s` })
        const next = t.shots[i + 1]
        if (s.cut.seconds > 0) {
            if (s.cut.seconds >= s.length) out.push({ line: s.cut.line, message: `cut ${s.cut.kind} ${s.cut.seconds} s is as long as shot ${s.name} or longer` })
            else if (next && !next.broken && s.cut.seconds >= next.length - (next.keptCut ?? 0)) out.push({ line: s.cut.line, message: `cut ${s.cut.kind} ${s.cut.seconds} s is as long as the next shot ${next.name} or longer` })
            if (!next && !['fade', 'dip-black', 'dip-white'].includes(s.cut.kind)) out.push({ line: s.cut.line, message: `the last shot ends on fade, dip-black or dip-white, never ${s.cut.kind}` })
        }
        const prev = t.shots[i - 1]
        if (prev && next && prev.cut.seconds < s.length && s.cut.seconds < s.length && prev.cut.seconds + s.cut.seconds >= s.length)
            out.push({ line: s.line, message: `shot ${s.name} is all cut: the cuts in and out (${prev.cut.seconds} s + ${s.cut.seconds} s) leave nothing of its ${s.length} s` })
    })
    const music = t.music
    if (music && music.fadeIn + music.fadeOut > total(t)) out.push({ line: music.line, message: `music fades for longer than the cut's ${total(t).toFixed(2)} s` })
    return out
}

/** the shots and footage blocks a grid's or a split's cells name */
export function gridCells(t: Pick<Trailer, 'shots' | 'footage'>, cells: readonly string[]): (Shot | undefined)[] {
    return cells.map((c) => [...t.footage, ...t.shots].find((s) => s.name === c))
}

/** a cell plays filmed footage: a take that is a clip, never a grid, a split, a card, an image or a still */
/** what a grid's or a split's cell plays: a take (footage, or a still held), or an image file held */
export const isCellFilm = (f: Film | null): boolean => f?.kind === 'image' || f?.kind === 'run' || f?.kind === 'url' || f?.kind === 'page' || f?.kind === 'cli'

/** what a grid or a split names, and what a footage block films */
function grids(t: Trailer): TrailerError[] {
    const out: TrailerError[] = []
    for (const s of [...t.shots, ...t.footage]) {
        if (s.broken || (s.film?.kind !== 'grid' && s.film?.kind !== 'split')) continue
        const f = s.film
        if (s.offcut) {
            out.push({ line: f.line, message: `footage ${s.name}: a ${f.kind} is laid by the stitch, never a footage block` })
            continue
        }
        gridCells(t, f.cells).forEach((c, i) => {
            const name = f.cells[i]
            if (!c) out.push({ line: f.line, message: `film ${f.kind}: no shot or footage ${name} in this file` })
            else if (c.film && !isCellFilm(c.film)) out.push({ line: f.line, message: `film ${f.kind}: ${name} is a ${c.film.kind}, a cell plays a take or an image` })
        })
    }
    for (const s of t.footage) {
        if (s.broken) continue
        if (!s.film) out.push({ line: s.line, message: `footage ${s.name} films nothing: give it a film line` })
        else if (s.film.kind !== 'grid' && s.film.kind !== 'split' && !isCellFilm(s.film)) out.push({ line: s.film.line, message: `footage ${s.name}: a ${s.film.kind} is no footage a grid plays (a take or an image)` })
    }
    return out
}

/** `cuts keep time`: each shot's cut out added to its length, so a shot starts where the written lengths before it put
 *  it and the cut runs over the next shot's first seconds; the last shot's cut stays inside it (the cut ends there) */
export function keepCutsInTime(t: Pick<Trailer, 'shots'>): void {
    t.shots.forEach((s, i) => {
        if (i === t.shots.length - 1 || s.cut.seconds <= 0 || s.keptCut !== undefined) return
        s.keptCut = s.cut.seconds
        s.length = +(s.length + s.cut.seconds).toFixed(4)
    })
}

/** the seconds the timed cuts take off the written lengths, when they do not keep time: each overlaps the two shots it
 *  joins (the last shot's cut ends the cut, inside its own length) */
export const cutsTake = (t: Pick<Trailer, 'shots' | 'cutsKeepTime'>): number =>
    t.cutsKeepTime ? 0 : +t.shots.slice(0, -1).reduce((a, s) => a + s.cut.seconds, 0).toFixed(4)

/** each shot's start on the cut: a cut overlaps the two shots it joins */
export function starts(t: Pick<Trailer, 'shots'>): number[] {
    const out: number[] = []
    let at = 0
    for (const s of t.shots) {
        out.push(at)
        at += s.length - s.cut.seconds
    }
    return out
}

/** the cut's length: the last shot's ending is inside its own length */
export function total(t: Pick<Trailer, 'shots'>): number {
    const last = t.shots.at(-1)
    if (!last) return 0
    return (starts(t).at(-1) ?? 0) + last.length
}

/** the music of the cut, cue by cue: each its start on the cut and its end, a crossfade into the next over the next's
 *  fade-in; a `none` cue is silence and carries no song */
export function musicCues(t: Pick<Trailer, 'music' | 'shots' | 'score' | 'timelineAt'>): { cue: Music; at: number; end: number }[] {
    const st = starts(t)
    const sc = t.score
    const raw: { cue: Music; at: number }[] = [
        ...(t.music ? [{ cue: t.music, at: 0 }] : []),
        ...t.shots.flatMap((s, i) => (s.music ? [{ cue: s.music, at: st[i] ?? 0 }] : [])),
        ...(sc && t.timelineAt !== null ? [{ cue: { line: sc.line, song: SCORE, from: SCORE_LEAD, fadeIn: sc.fadeIn, fadeOut: 0, volume: sc.volume }, at: t.timelineAt }] : []),
    ].sort((a, b) => a.at - b.at)
    const T = total(t)
    return raw
        .map((r, i) => ({ ...r, end: Math.min(T, (raw[i + 1]?.at ?? T) + (raw[i + 1]?.cue.fadeIn ?? 0)) }))
        .filter((r) => r.cue.song !== NO_MUSIC && r.end > r.at)
}
