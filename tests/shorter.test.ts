// the words that keep a cut short (defaults, sfx every, a shot's length from its section, a card's colour) read as the
// long form they stand for, and the beats on spoken words land where the voice says the words. Pure: the hearing is
// handed in as words, the built-in sounds drawn in memory
import { describe, expect, test } from 'bun:test'
import { type FilmVerb, parseTrailer, type Shot } from '../src/grammar.ts'
import { shotPreviewFile } from '../src/build.ts'
import { configProblems } from '../src/config.ts'
import { namedSound } from '../src/sound/brand.ts'
import { LIBRARY, synthSamples } from '../src/sound/library.ts'
import { findSaid, placeBeats, type SaidWord, silenceBeats } from '../src/sound/word-times.ts'

const VERBS: FilmVerb[] = [
    { path: ['play'], film: 'clip', words: { at: { type: 'point', arg: 1 }, zoom: { type: 'number' }, player: { type: 'word' } } },
    { path: ['ui'], film: 'still', words: { screen: { type: 'word', arg: 1 } } },
]
const read = (text: string) => parseTrailer(text, { verbs: VERBS })
const ok = (text: string) => {
    const r = read(text)
    expect(r.errors).toEqual([])
    return r.trailer
}
/** the parse as data, line numbers and the header's defaults left out: what the cut is */
const shape = (text: string): unknown => {
    const t = ok(text)
    return JSON.parse(JSON.stringify({ ...t, defaults: undefined, sections: t.sections.map((s) => ({ ...s, given: undefined, defaults: undefined })) }, (k, v) => (k === 'line' ? undefined : v)))
}

describe('defaults stand for the words they repeat', () => {
    test('a header defaults reads as the same words written on each line', () => {
        const long = `trailer d
shot a 2s
  film play 1,2 zoom 0.8 player her
  title "one" style line place top
  voice "Hello there." by narrator at 0.35s
  sfx pop at 0.1s volume 0.5
  cut fade 0.3s
shot b 2s
  film play 3,4 zoom 0.8 player her
  title "two" style line place top at 1s
  voice file b.wav at 0.35s
  cut fade 0.3s
shot c 2s
  film ui menu
  cut fade 0.3s`
        const short = `trailer d
defaults film zoom 0.8 player her
defaults title style line place top
defaults voice by narrator at 0.35s
defaults sfx volume 0.5
defaults cut fade 0.3s
shot a 2s
  film play 1,2
  title "one"
  voice "Hello there."
  sfx pop at 0.1s
shot b 2s
  film play 3,4
  title "two" at 1s
  voice file b.wav
shot c 2s
  film ui menu`
        expect(shape(short)).toEqual(shape(long))
    })
    test("a line's own word wins, and a section's defaults win over the header's", () => {
        const t = ok(`trailer d
defaults cut fade 0.3s
shot a 2s
  film ui x
  cut hard
section s 4s
  defaults cut dip-black 0.5s
shot b 2s
  film ui y
shot c 2s
  film ui z`)
        expect(t.shots.map((s) => `${s.cut.kind} ${s.cut.seconds}`)).toEqual(['hard 0', 'dip-black 0.5', 'dip-black 0.5'])
    })
    test('a default cut the last shot may not end on leaves it hard', () => {
        const t = ok('trailer d\ndefaults cut whip-left\nshot a 2s\n  film card\nshot b 2s\n  film card')
        expect(t.shots.map((s) => s.cut.kind)).toEqual(['whip-left', 'hard'])
    })
    test('a wrong word is said at the defaults line', () => {
        expect(read('trailer d\ndefaults cut zigzag\nshot a 2s\n  film card').errors[0]).toMatchObject({ line: 2 })
        expect(read('trailer d\ndefaults sfx loudness 3\nshot a 2s\n  film card').errors[0]).toMatchObject({ line: 2 })
        expect(read('trailer d\ndefaults film nope 3\nshot a 2s\n  film card').errors[0]?.message).toContain('defaults film')
    })
})

describe('a shot line with no length', () => {
    test('takes the section it opens, else defaults shot', () => {
        const t = ok('trailer d\ndefaults shot 2.069s\nshot a\n  film card\nsection s 3s\nshot b\n  film card')
        expect(t.shots.map((s) => s.length)).toEqual([2.069, 3])
    })
    test('with neither, it asks for one', () => {
        expect(read('trailer d\nshot a\n  film card').errors[0]?.message).toContain('wants its length')
    })
})

test("a layer's jitter seed is its words', so a shorter header draws every stage the same", () => {
    const stage = 'shot a 2s\n  film stage card\n  layer stamp "OK" boil 2\n  layer stamp "OK" boil 2\n  layer confetti count 9'
    const seeds = (text: string) => ok(text).shots[0]!.layers!.map((l) => [l.seed, l.thing.kind === 'confetti' ? l.thing.seed : null])
    const a = seeds(`trailer d\n${stage}`)
    expect(seeds(`trailer d\n# a line more\nfps 30\n\n${stage}`)).toEqual(a)
    expect(new Set(a.map((x) => x[0])).size).toBe(3)
})

describe('sfx every … times', () => {
    test('one line, n plays', () => {
        const t = ok('trailer d\nshot a 2s\n  film card\n  sfx pop at 0.25s every 0.12s times 3 volume 0.5')
        expect(t.shots[0]!.sfx.map((x) => [x.id, x.at, x.volume])).toEqual([['pop', 0.25, 0.5], ['pop', 0.37, 0.5], ['pop', 0.49, 0.5]])
    })
    test('every without times is refused', () => {
        expect(read('trailer d\nshot a 2s\n  film card\n  sfx pop every 0.1s').errors[0]?.message).toContain('go together')
    })
})

test('film card takes a colour', () => {
    expect(ok('trailer d\nshot a 2s\n  film card #ffffff').shots[0]!.film).toMatchObject({ kind: 'card', color: '#ffffff' })
})

describe('beats on spoken words', () => {
    const words = (text: string, from = 0, step = 0.5): SaidWord[] => text.split(' ').map((w, i) => ({ word: w, start: from + i * step, end: from + i * step + 0.4 }))
    test('a phrase is found whatever its case, accents and punctuation', () => {
        const w = words("Il manque un centime, l'équilibre attend.")
        expect(findSaid(w, 'centime')).toBe(1.5)
        expect(findSaid(w, 'L’ÉQUILIBRE')).toBe(2)
        expect(findSaid(w, 'equilibre attend')).toBe(2)
        expect(findSaid(w, 'nothing here')).toBeNull()
    })
    test("each beat lands on its word plus its offset, on the voice's own time", () => {
        const t = ok(`trailer d
shot a 6s
  film stage paper #ffffff
  voice file a.wav at 0.5s
  voice file b.wav at "coin"+0.2s
  title "found" at "under the binder"
  sfx stamp at "the coin" every 0.1s times 2
  shake at "binder"-0.1s
  layer stamp "OK" at "the coin" until "binder"
  layer image x.png pos {said("binder") * 10},0`)
        const s = t.shots[0]!
        const heard = [words('look the coin is under the binder'), words('found it')]
        expect(placeBeats(s, heard).errors).toEqual([])
        expect(s.voices[1]!.at).toBe(0.5 + 1 + 0.2)
        expect(s.titles[0]!.at).toBe(0.5 + 2)
        expect(s.sfx.map((x) => x.at)).toEqual([1, 1.1])
        expect(s.shakes[0]!.at).toBe(0.5 + 3 - 0.1)
        expect([s.layers![0]!.at, s.layers![0]!.until]).toEqual([1, 3.5])
        expect(s.layers![1]!.pos![0]).toEqual({ expr: '(3.5) * 10', line: 10 })
    })
    test('words no voice says are an error that names what each says; an unheard voice waits', () => {
        const s = ok('trailer d\nshot a 4s\n  film card\n  voice file a.wav\n  title "x" at "elephant"').shots[0]!
        expect(placeBeats(structuredClone(s), [words('a small cat')]).errors[0]?.message).toContain('says « a small cat »')
        expect(placeBeats(structuredClone(s), [null])).toEqual({ errors: [], waiting: 1 })
    })
    test('a beat past the shot is refused', () => {
        const s = ok('trailer d\nshot a 2s\n  film card\n  voice file a.wav\n  title "x" at "late"').shots[0]!
        expect(placeBeats(s, [words('very very very very late')]).errors[0]?.message).toContain('outside shot a')
    })
    test('a stage read before its voices are heard reads 0', () => {
        const s: Shot = ok('trailer d\nshot a 2s\n  film stage card\n  voice file a.wav\n  layer image x.png pos {said("hi")},0').shots[0]!
        silenceBeats(s)
        expect(s.layers![0]!.pos![0]).toMatchObject({ expr: '(0)' })
    })
    test('a time glued to a quote is refused where no beat is', () => {
        expect(read('trailer d\nshot a 2s\n  film card\n  title "x"+1s').errors[0]?.message).toContain('glued')
    })
})

describe('sounds by name', () => {
    test('a header sound names a file or a prompt once; the sfx line keeps its name', () => {
        const t = ok('trailer d\nsound pop ../sfx/pop.flac\nsound laugh "a warm laugh" for 3s\nshot a 2s\n  film card\n  sfx pop at 0.1s\n  sfx laugh seed 2\n  sfx ding')
        expect(t.shots[0]!.sfx.map((x) => [x.name, x.id, x.prompt, x.gen])).toEqual([['pop', '../sfx/pop.flac', undefined, {}], ['laugh', 'a warm laugh', true, { for: 3, seed: 2 }], [undefined, 'ding', undefined, undefined]])
    })
    test("the project's sound wins over the built-in one; an unknown name is neither", () => {
        const brand = { sounds: { pop: 'assets/my-pop.wav', thud: { prompt: 'a heavy thud' } } }
        expect(namedSound('pop', brand, Object.keys(LIBRARY))).toEqual({ file: 'assets/my-pop.wav' })
        expect(namedSound('ding', brand, Object.keys(LIBRARY))).toEqual({ synth: 'ding' })
        expect(namedSound('skyfall-thud', brand, Object.keys(LIBRARY))).toBeNull()
    })
    test('every built-in sound is drawn, at its peak, the same each time', () => {
        for (const name of Object.keys(LIBRARY)) {
            const a = synthSamples({ synth: name })
            let peak = 0
            for (const v of a) peak = Math.max(peak, Math.abs(v))
            expect(peak).toBeCloseTo(10 ** (-3 / 20), 3)
            expect(synthSamples({ synth: name })).toEqual(a)
        }
        expect(() => synthSamples({ synth: 'kazoo' })).toThrow('no built-in sound kazoo')
    })
    test('the config says a wrong sound', () => {
        expect(configProblems({ sounds: { pop: { synth: 'pop', prompt: 'x' } } })[0]).toContain('sounds.pop')
        expect(configProblems({ sounds: { pop: { synth: 'pop', pitch: 3 } } })).toEqual([])
    })
})

test("a shot's preview is its cut's: two cuts of one folder never share one", () => {
    expect(shotPreviewFile('/r/trailer/x', '/r/trailer/x/main.trailer', 'arrows')).toBe('/r/trailer/x/out/shot-arrows.mp4')
    expect(shotPreviewFile('/r/trailer/x', '/r/trailer/x/site.trailer', 'arrows')).toBe('/r/trailer/x/out/site-shot-arrows.mp4')
})
