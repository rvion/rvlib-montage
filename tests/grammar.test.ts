import { describe, expect, test } from 'bun:test'
import { cutsTake, type FilmVerb, parseTime, parseTrailer, starts, total } from '../src/grammar.ts'

const VERBS: FilmVerb[] = [
    { path: ['shot'], film: 'still' },
    { path: ['clip'], film: 'clip' },
    { path: ['world', 'fly'], film: 'clip' },
]

const CUT = `# a comment line
trailer demo
size 1280x720
fps 30
music assets/theme.wav volume 0.6

shot open 2.5s
  film card
  title "Demo\\na tiny studio" style logo   # a comment after words
  cut dip-black 0.5s

section play 5bars tempo 120
shot hero 3s
  film shot hero
  title "Meet the hero"
  cut fade 0.4s

shot run 1bar+2beats
  film clip run --speed 2
  sfx assets/hit.wav at 1beat

shot made 2.5s
  film run "make-clip {out} {seconds}"
  cut fade 0.4s

section outro 2bars
shot end 3s
  film image assets/end.png
  cut dip-black 0.8s
`

describe('the trailer grammar', () => {
    test('times: seconds, ms, m:ss, bars and beats at a clock, terms that add', () => {
        expect(parseTime('1.5s')).toBe(1.5)
        expect(parseTime('400ms')).toBe(0.4)
        expect(parseTime('1:04.5')).toBe(64.5)
        expect(parseTime('2bars', { bpm: 120, meter: 4, grid: 4 })).toBe(4)
        expect(parseTime('1bar+2beats', { bpm: 120, meter: 4, grid: 4 })).toBe(3)
        expect(parseTime('2bars')).toBeNull()
    })

    test('a cut of core films and project CLI rows parses with no error', () => {
        const { trailer: t, errors } = parseTrailer(CUT, { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots.map((s) => s.film?.kind)).toEqual(['card', 'cli', 'cli', 'run', 'image'])
        expect(t.shots[1]!.film).toEqual({ kind: 'cli', line: 14, argv: ['shot', 'hero'], output: 'still' })
        // `clip run` is no video file: the project CLI's clip row takes it
        expect(t.shots[2]!.film).toEqual({ kind: 'cli', line: 19, argv: ['clip', 'run', '--speed', '2'], output: 'clip' })
        expect(t.shots[2]!.length).toBe(3)
        expect(t.shots[2]!.sfx[0]!.at).toBe(0.5)
        expect(t.shots[0]!.titles[0]).toMatchObject({ text: 'Demo\\na tiny studio', style: 'logo' })
    })

    test('a section lands its first shot on its start: the shot before it is fitted', () => {
        const { trailer: t } = parseTrailer(CUT, { verbs: VERBS })
        expect(t.sections.map((x) => [x.name, x.at, x.seconds])).toEqual([['play', 0, 10], ['outro', 10, 4]])
        expect(t.timelineAt).toBe(2)
        // end starts at the timeline's 10 s: the cut's 12 s
        expect(starts(t)[4]).toBeCloseTo(12, 6)
        expect(t.shots[3]!.written).toBe(2.5)
        expect(total(t)).toBeCloseTo(15, 6)
    })

    test('a parse that knows no film word of the project times the cut as the build does (the hub reads it so)', () => {
        const built = parseTrailer(CUT, { verbs: VERBS }).trailer
        const { trailer: t, errors } = parseTrailer(CUT, { verbs: null })
        // hero and run film through the project CLI: their lines fail here, their shots keep their place
        expect(errors.map((e) => e.line)).toEqual([14, 19])
        expect(t.timelineAt).toBe(built.timelineAt)
        expect(starts(t)).toEqual(starts(built))
        expect(t.shots.map((s) => s.length)).toEqual(built.shots.map((s) => s.length))
        // a shot whose own line fails still has no timing to fit
        expect(parseTrailer('trailer x\nsection a 2s\nshot p 1s\n  film card\nshot r 0s\n  film card\nsection b 2s\nshot q 1s\n  film card\n', { verbs: null }).errors.map((e) => e.message)).toContain('shot q: no shot before it to fit')
    })

    test('a core form keeps its word: clip of a video file is the file', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nshot a 2s\n  film clip media/intro.mp4\n  cut fade 0.5s\n', { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots[0]!.film).toEqual({ kind: 'clip', line: 3, path: 'media/intro.mp4' })
    })

    test('film recording names a take of the screen recorder: a clip whose file the load finds', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nshot a 2s\n  film recording arcade/boss-fight\n', { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots[0]!.film).toEqual({ kind: 'clip', line: 3, path: '', recording: 'arcade/boss-fight' })
        expect(parseTrailer('trailer x\nshot a 2s\n  film recording Boss.mp4\n', { verbs: VERBS }).errors[0]!.message).toContain("a recording's name")
    })

    test('an unknown film word fails at its line and lists what this repo films', () => {
        const { errors } = parseTrailer('trailer x\nshot a 2s\n  film above 1,2\n', { verbs: VERBS })
        expect(errors).toEqual([{ line: 3, message: 'film: unknown kind above (clip, recording, image, card, run, url, page, cast, grid, split, stage, or a film row of the project CLI: shot, clip, world fly)' }])
        const none = parseTrailer('trailer x\nshot a 2s\n  film above 1,2\n', { verbs: null }).errors[0]!.message
        expect(none).toContain('no project CLI')
    })

    test('the trailer owns --out and --seconds of a film row', () => {
        const { errors } = parseTrailer('trailer x\nshot a 2s\n  film world fly --out x.mp4\n', { verbs: VERBS })
        expect(errors[0]).toEqual({ line: 3, message: 'film world fly: the trailer gives --out and --seconds itself' })
    })

    test('every error at its line, all at once', () => {
        const { errors } = parseTrailer('size 7x7\ntrailer x\nshot a 2s\n  film card\n  title "x" place left\n  cut swirl\n', { verbs: VERBS })
        expect(errors.map((e) => e.line)).toEqual([1, 5, 6])
    })

    test('a score\'s code and plays are read beside the words, each at its own line', () => {
        const text = ['trailer x', 'score tempo 120', 'code', '  const a = 1', '  // b', 'section s 2bars', '  play lead [', '    1, 2,', '  ]', 'shot a 4s', '  film card', ''].join('\n')
        const { errors, trailer: t } = parseTrailer(text, { verbs: VERBS })
        expect(errors.map((e) => [e.line, e.message.split(':')[0]])).toEqual([[7, 'play lead']])
        expect(errors[0]!.message).toContain('no track lead')
        // the score's tempo counts the section's bars, its code kept at its own lines
        expect(t.sections[0]!.seconds).toBe(4)
        expect(t.score!.code!.text.split('\n')[3]).toBe('const a = 1')
    })
})

describe('film url', () => {
    test('a route or an http url, a still or a clip, its viewport and its wait', () => {
        const text = ['trailer x', 'shot a 2s', '  film url /pricing still', 'shot b 3s', '  film url http://localhost:4808/?c=fox viewport 390x844 wait 1.5s', ''].join('\n')
        const { trailer: t, errors } = parseTrailer(text, { verbs: null })
        expect(errors).toEqual([])
        expect(t.shots.map((s) => s.film)).toEqual([
            { kind: 'url', line: 3, route: '/pricing', still: true },
            { kind: 'url', line: 5, route: 'http://localhost:4808/?c=fox', viewport: [390, 844], wait: 1.5 },
        ])
    })

    test('a word that is neither a route nor a url, or a bad viewport, fails at its line', () => {
        const { errors } = parseTrailer('trailer x\nshot a 2s\n  film url pricing\nshot b 2s\n  film url / viewport 390\n', { verbs: null })
        expect(errors.map((e) => [e.line, e.message.split(',')[0]])).toEqual([
            [3, 'film url wants a route of the dev url (/pricing) or an http url'],
            [5, 'film url / viewport wants WxH'],
        ])
    })

    test('base names the global process the routes start from', () => {
        expect(parseTrailer('trailer x\nbase web-admin\nshot a 2s\n  film url /\n', {}).trailer.base).toBe('web-admin')
        expect(parseTrailer('trailer x\nshot a 2s\n  film url /\n', {}).trailer.base).toBeNull()
    })
})

describe('vertical', () => {
    test('a vertical cut films upright at 1080x1920 unless it names its size, the end card its default outro', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nvertical\nshot a 2s\n  film card\n', {})
        expect(errors).toEqual([])
        expect(t.size).toEqual([1080, 1920])
        expect(t.vertical).toEqual({ line: 2, outro: 'card' })
        expect(parseTrailer('trailer x\nsize 720x1280\nvertical mark right outro none\nshot a 2s\n  film card\n', {}).trailer).toMatchObject({ size: [720, 1280], vertical: { mark: 'right', outro: 'none' } })
        expect(parseTrailer('trailer x\nvertical outro media/outro.mp4\nshot a 2s\n  film card\n', {}).trailer.vertical?.outro).toEqual({ clip: 'media/outro.mp4' })
    })

    test('a landscape size, a bad corner or a bad outro fails at its line', () => {
        expect(parseTrailer('trailer x\nsize 1280x720\nvertical\nshot a 2s\n  film card\n', {}).errors).toEqual([{ line: 3, message: 'vertical: a short is filmed upright, its size taller than wide (1080x1920), not 1280x720' }])
        expect(parseTrailer('trailer x\nvertical mark top\nshot a 2s\n  film card\n', {}).errors[0]).toEqual({ line: 2, message: 'vertical mark wants left|right, got top' })
        expect(parseTrailer('trailer x\nvertical outro theme.mp3\nshot a 2s\n  film card\n', {}).errors[0]).toEqual({ line: 2, message: 'vertical outro wants card, none or a video file, got theme.mp3' })
    })
})

describe('band', () => {
    const cut = (line: string): string => `trailer x\n${line}\nshot a 2s\n  film card\n`
    test('the header names the words of a band across every frame, in its own strip or over the picture', () => {
        expect(parseTrailer(cut('band "WIP - alpha version"'), {})).toMatchObject({ errors: [], trailer: { band: { line: 2, text: 'WIP - alpha version', over: false } } })
        expect(parseTrailer(cut('band "beta" over'), {}).trailer.band).toEqual({ line: 2, text: 'beta', over: true })
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n', {}).trailer.band).toBeNull()
    })

    test('words not in quotes, an empty band, a stray word or a second line fails at its line', () => {
        const want = (got: string): string => `band wants its words in quotes, then over or nothing (band "WIP - alpha version"), got ${got}`
        expect(parseTrailer(cut('band WIP'), {}).errors).toEqual([{ line: 2, message: want('WIP') }])
        expect(parseTrailer(cut('band ""'), {}).errors).toEqual([{ line: 2, message: want('""') }])
        expect(parseTrailer(cut('band "WIP" under'), {}).errors).toEqual([{ line: 2, message: want('"WIP" under') }])
        expect(parseTrailer(cut('band'), {}).errors).toEqual([{ line: 2, message: want('nothing') }])
        expect(parseTrailer(cut('band "a"\nband "b"'), {}).errors[0]?.line).toBe(3)
    })
})

describe('watermark', () => {
    const cut = (line: string): string => `trailer x\n${line}\nshot intro 2s\n  film card\nshot body 2s\n  film card\nshot end 2s\n  film card\n`
    test('the header names a mark in a corner: its image, its words, the corner, the shots that wear it', () => {
        expect(parseTrailer(cut('watermark'), {})).toMatchObject({ errors: [], trailer: { watermark: { line: 2, image: null, text: null, corner: 'top-right', from: null, to: null } } })
        expect(parseTrailer(cut('watermark art/mark.png "my tool" bottom-left from body to body'), {}).trailer.watermark).toEqual({ line: 2, image: 'art/mark.png', text: 'my tool', corner: 'bottom-left', from: 'body', to: 'body' })
        expect(parseTrailer(cut('band "WIP"'), {}).trailer.watermark).toBeNull()
    })

    test('a shot it names that is not in the file, a span backwards, a stray word, a word twice or a short fails at its line', () => {
        const said = (line: string): string[] => parseTrailer(cut(line), {}).errors.map((e) => `${e.line} ${e.message}`)
        expect(said('watermark from nope')).toEqual(['2 watermark from nope: no shot of that name (intro, body, end)'])
        expect(said('watermark from end to intro')).toEqual(['2 watermark: intro comes before end'])
        expect(said('watermark big')).toEqual(['2 watermark: big? it takes an image path, words in quotes, a corner (top-left, top-right, bottom-left, bottom-right), from <shot>, to <shot>'])
        expect(said('watermark top-left top-right')).toEqual(['2 watermark: the corner is written twice'])
        expect(parseTrailer(cut('vertical\nwatermark'), {}).errors.map((e) => e.message)).toContain("watermark: a vertical short wears its brand's own watermark (vertical), this word is for a landscape cut")
    })
})

describe('master', () => {
    const cut = (line: string): string => `trailer x\n${line}\nshot a 2s\n  film card\n`
    test('the header sets the mix\'s loudness, LUFS apart or joined; no line keeps each sound at its own volume', () => {
        expect(parseTrailer(cut('master -14 LUFS'), {})).toMatchObject({ errors: [], trailer: { master: -14 } })
        expect(parseTrailer(cut('master -16.5LUFS'), {}).trailer.master).toBe(-16.5)
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n', {}).trailer.master).toBeNull()
    })

    test('no unit, a loudness out of range, a stray word or a second line fails at its line', () => {
        const want = (got: string): string => `master wants the cut's loudness from -30 to -8 LUFS (master -14 LUFS), got ${got}`
        expect(parseTrailer(cut('master -14'), {}).errors).toEqual([{ line: 2, message: want('-14') }])
        expect(parseTrailer(cut('master -14 dB'), {}).errors).toEqual([{ line: 2, message: want('-14 dB') }])
        expect(parseTrailer(cut('master -3 LUFS'), {}).errors).toEqual([{ line: 2, message: want('-3 LUFS') }])
        expect(parseTrailer(cut('master -14 LUFS loud'), {}).errors).toEqual([{ line: 2, message: want('-14 LUFS loud') }])
        expect(parseTrailer(cut('master'), {}).errors).toEqual([{ line: 2, message: "master wants the cut's loudness from -30 to -8 LUFS (master -14 LUFS)" }])
        expect(parseTrailer(cut('master -14 LUFS\nmaster -12 LUFS'), {}).errors[0]?.line).toBe(3)
    })
})

describe('quotes', () => {
    test('a word opening on a single quote fails at its line; an apostrophe in a word or a double quoted text passes', () => {
        const film = (words: string): ReturnType<typeof parseTrailer> => parseTrailer(`trailer x\nshot a 2s\n  film ${words}\n  title "Don't ask"\n`, { verbs: VERBS })
        expect(film("clip 'clip=walk&cam=low'").errors).toEqual([{ line: 3, message: `'clip=walk&cam=low' opens on a single quote: the language quotes with double quotes only, write "clip=walk&cam=low"` }])
        expect(film("clip 'clip=walk cam").errors[0]!.message).toStartWith("'clip=walk opens on a single quote")
        const ok = film('clip "clip=walk&cam=low" rock\'n\'roll')
        expect(ok.errors).toEqual([])
        expect(ok.trailer.shots[0]!.film).toEqual({ kind: 'cli', line: 3, argv: ['clip', 'clip=walk&cam=low', "rock'n'roll"], output: 'clip' })
        expect(ok.trailer.shots[0]!.titles[0]!.text).toBe("Don't ask")
    })
})

describe('timed cuts and the clock', () => {
    const cut = (head: string, tail = '') => `trailer t
size 640x360
${head}
shot a 2s
  film image a.png
  cut fade 0.5s

shot b 2s
  film image b.png
  cut glitch

shot c 2s
  film image c.png
${tail}`
    test('by default a timed cut overlaps the two shots it joins: the cut runs shorter than written, and says by how much', () => {
        const { trailer, errors } = parseTrailer(cut(''), { verbs: null })
        expect(errors).toEqual([])
        expect(starts(trailer)).toEqual([0, 1.5, 3.2])
        expect(total(trailer)).toBe(5.2)
        expect(cutsTake(trailer)).toBe(0.8)
    })
    test('cuts keep time: each shot starts where the written lengths put it, the last cut ends inside its shot', () => {
        const { trailer, errors } = parseTrailer(cut('cuts keep time', '  cut fade 0.5s\n'), { verbs: null })
        expect(errors).toEqual([])
        expect(starts(trailer)).toEqual([0, 2, 4])
        expect(total(trailer)).toBe(6)
        expect(cutsTake(trailer)).toBe(0)
        expect(trailer.shots.map((s) => s.keptCut ?? null)).toEqual([0.5, 0.3, null])
    })
    test('cuts keep time with a section: the fitted shot still lands the next on its section', () => {
        const text = `trailer t
size 640x360
cuts keep time
music song.mp3

section intro 2bars tempo 120

shot a 1bar
  film image a.png
  cut fade 0.5s

shot b 1bar
  film image b.png
  cut glitch

section verse 2bars tempo 120

shot c 2bars
  film image c.png
`
        const { trailer, errors } = parseTrailer(text, { verbs: null })
        expect(errors).toEqual([])
        expect(starts(trailer)).toEqual([0, 2, 4])
    })
    test('cuts wants keep time', () => {
        const { errors } = parseTrailer(cut('cuts keep'), { verbs: null })
        expect(errors.map((e) => e.message)).toEqual(['cuts wants keep time: cuts keep time, got cuts keep'])
    })
})
