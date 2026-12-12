import { describe, expect, test } from 'bun:test'
import { type FilmVerb, parseTrailer } from '../src/grammar.ts'
import { wordsProblem } from '../src/words.ts'

const VERBS: FilmVerb[] = [
    {
        path: ['take'],
        film: 'clip',
        words: {
            clip: { type: 'enum', values: ['walk', 'lift'] },
            cam: { type: 'point', count: 4 },
            bounce: { type: 'number', min: 0, max: 2 },
            lights: { type: 'cues' },
            hold: { type: 'time' },
            data: { type: 'file' },
            hud: { type: 'flag' },
        },
        stamp: ['src/world'],
    },
    { path: ['still'], film: 'clip', words: { at: { type: 'point', arg: 1 }, legs: { type: 'text', arg: 2, optional: true }, zoom: { type: 'number', min: 0.2, max: 12 } } },
]

const parse = (body: string) => parseTrailer(`trailer x\nfps 10\n${body}`, { verbs: VERBS })

describe('a row that declares its words', () => {
    test('its words on the film line or on option lines under it, each value made plain, cues in seconds of the take', () => {
        const { trailer: t, errors } = parse(`section s 4s tempo 120
  mark key at 1beat
shot a 4s
  film take clip walk
    cam 0.45,0.08,1.05,1.18
    lights rim@0 key@key fill@key+1beat
    hold 2beats
    hud
  from 0.5s
`)
        expect(errors).toEqual([])
        expect(t.shots[0]!.film).toMatchObject({ kind: 'cli', typed: true, stamp: ['src/world'], argv: ['take', 'clip', 'walk', 'cam', '0.45,0.08,1.05,1.18', 'lights', 'rim@0.5,key@1,fill@1.5', 'hold', '1.5', 'hud'] })
    })

    test('an unknown word, a value out of its type and a missing positional fail at their own lines', () => {
        const { errors } = parse(`shot a 2s
  film take clip run
    bounce 3
    colour red
shot b 2s
  film still zoom 2
`)
        expect(errors.map((e) => [e.line, e.message])).toEqual([
            [4, 'film take: clip wants walk|lift, got run'],
            [5, 'film take: bounce wants a number from 0 to 2, got 3'],
            [6, 'film take: unknown word colour (take takes clip cam bounce lights hold data hud)'],
            [8, 'film still: <at> is missing (still takes <at> <legs>? zoom)'],
        ])
    })

    test('positionals fill in order, an optional one passed over when the word does not fit it', () => {
        const { trailer: t, errors } = parse('shot a 2s\n  film still 3,4 zoom 2\nshot b 2s\n  film still 3,4 "right*30" zoom 2\n')
        expect(errors).toEqual([])
        expect(t.shots.map((s) => (s.film as { argv: string[] }).argv)).toEqual([
            ['still', '3,4', 'zoom', '2'],
            ['still', '3,4', 'right*30', 'zoom', '2'],
        ])
    })

    test('a preset puts its words in place, a section\'s defaults follow every line\'s own words, the line\'s own word wins', () => {
        const { trailer: t, errors } = parse(`preset hands = cam 0.45,0.08,1.05,1.18 bounce 1
section s 4s
  defaults clip lift hud
shot a 2s
  film take +hands
shot b 2s
  film take clip walk
`)
        expect(errors).toEqual([])
        expect(t.shots.map((s) => (s.film as { argv: string[] }).argv)).toEqual([
            ['take', 'cam', '0.45,0.08,1.05,1.18', 'bounce', '1', 'clip', 'lift', 'hud'],
            ['take', 'clip', 'walk', 'hud'],
        ])
        expect(parse('shot a 2s\n  film take +nope\n').errors[0]!.message).toBe('film: no preset nope (preset <name> <words> in the header)')
    })

    test('a moment in a footage block, which is never cut in, fails at its line', () => {
        const { errors } = parse('section s 2s\n  mark m at 1s\nshot a 2s\n  film still 1,2\nfootage f 2s\n  film take lights a@m\n')
        expect(errors.map((e) => e.line)).toEqual([8])
    })

    test('control: a row with no declaration takes its words as written, option lines appended', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nshot a 2s\n  film free a b\n    c d\n', { verbs: [{ path: ['free'], film: 'clip' }] })
        expect(errors).toEqual([])
        expect((t.shots[0]!.film as { argv: string[] }).argv).toEqual(['free', 'a', 'b', 'c', 'd'])
    })

    test('a declaration names known types', () => {
        expect(wordsProblem({ zoom: { type: 'number' } })).toBeNull()
        expect(wordsProblem({ zoom: { type: 'float' } })).toContain('type is one of')
        expect(wordsProblem({ mode: { type: 'enum' } })).toBe('word mode: an enum names its values')
    })
})

describe('a length and a time', () => {
    const V: FilmVerb[] = [{ path: ['take'], film: 'clip', words: { hold: { type: 'length', max: 4 }, at: { type: 'time' } } }]
    test('a length is a duration: plain seconds, never moved by the shot\'s from; a mark is no length', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nsection s 4s tempo 120\n  mark m at 1s\nshot a 2s\n  film take hold 2beats at 2beats\n  from 0.5s\n', { verbs: V })
        expect(errors).toEqual([])
        expect((t.shots[0]!.film as { argv: string[] }).argv).toEqual(['take', 'hold', '1', 'at', '1.5'])
        expect(parseTrailer('trailer x\nsection s 4s\n  mark m at 1s\nshot a 2s\n  film take hold m\n', { verbs: V }).errors[0]!.message).toContain('hold wants a length')
        expect(parseTrailer('trailer x\nshot a 2s\n  film take hold 5s\n', { verbs: V }).errors[0]!.message).toContain('from 0 to 4 s')
    })
})

describe('film page', () => {
    test('its words a query, a cue made seconds of the take, its own words apart; a declared page checks them', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nsection s 4s tempo 120\n  mark hit at 2beats\nshot a 2s\n  film page /look viewport 800x600 step draw\n    clip walk\n    lights rim@0 key@hit\n', {})
        expect(errors).toEqual([])
        expect(t.shots[0]!.film).toEqual({ kind: 'page', line: 5, route: '/look', query: ['clip', 'walk', 'lights', 'rim@0,key@1'], step: 'draw', viewport: [800, 600] })
        const declared = parseTrailer('trailer x\nshot a 2s\n  film page /look clip run hud\n', { pageWords: { clip: { type: 'enum', values: ['walk'] }, hud: { type: 'flag' } } })
        expect(declared.errors.map((e) => e.message)).toEqual(['film page: clip wants walk, got run'])
        expect(parseTrailer('trailer x\nshot a 2s\n  film page /look still\n', {}).trailer.shots[0]!.film).toMatchObject({ kind: 'page', still: true, step: '__trailerStep', query: [] })
    })
})
