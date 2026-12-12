import { describe, expect, test } from 'bun:test'
import { type FilmVerb, gridCells, parseTrailer, placeOf, starts } from '../src/grammar.ts'

const VERBS: FilmVerb[] = [
    { path: ['still'], film: 'clip' },
    { path: ['play'], film: 'clip', version: 3, length: 'own' },
    { path: ['ui'], film: 'still' },
]

describe('footage blocks, grids and splits', () => {
    const CUT = `trailer x
size 1080x1920
shot hook 2s
  film grid a,b,c,d pop 0.2s
  title "We gave the fans their own *tees*" style short
  progress "one|two|three" every 1.5s
shot pair 2s
  film split a,b
shot nine 3s
  film grid a,b,c,d,e,f,g,h,i grow 1s,2s
footage a 3s
  film still 1,2
  from 0.5s
  frame 1.4
footage b 2s
  film play 3,4 "right*30"
footage c 2s
  film still 5,6
footage d 2s
  film still 7,8
footage e 2s
  film still 1,1
footage f 2s
  film still 2,2
footage g 2s
  film still 3,3
footage h 2s
  film still 4,4
footage i 2s
  film still 5,5
`
    test('a footage block is filmed like a shot and never cut in; a grid and a split name blocks or shots', () => {
        const { trailer: t, errors } = parseTrailer(CUT, { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots.map((s) => s.name)).toEqual(['hook', 'pair', 'nine'])
        expect(t.footage.map((s) => [s.name, s.length, s.from])).toEqual([['a', 3, 0.5], ['b', 2, 0], ['c', 2, 0], ['d', 2, 0], ['e', 2, 0], ['f', 2, 0], ['g', 2, 0], ['h', 2, 0], ['i', 2, 0]])
        expect(t.shots[0]!.film).toEqual({ kind: 'grid', line: 4, cells: ['a', 'b', 'c', 'd'], pop: 0.2 })
        expect(t.shots[1]!.film).toEqual({ kind: 'split', line: 8, cells: ['a', 'b'], angle: 56, slide: 0.3 })
        expect(t.shots[2]!.film).toMatchObject({ kind: 'grid', grow: [1, 2], pop: 0 })
        expect(gridCells(t, ['a', 'nope']).map((c) => c?.name)).toEqual(['a', undefined])
        // the footage blocks never move the cut
        expect(starts(t)).toEqual([0, 2, 4])
    })

    test('a footage block takes film, from and frame only; a cell plays a take or an image (a still held); a grid grows only from nine', () => {
        const bad = parseTrailer(
            `trailer x
shot g 2s
  film grid a,card,ghost
shot s 2s
  film split a,b,c,d
shot card 2s
  film card
shot n 2s
  film grid a,b grow 1s,2s
footage a 2s
  film still 1,2
  title "no"
footage b 2s
  film ui bag
footage c 2s
  film image c.png
`,
            { verbs: VERBS },
        ).errors
        expect(bad.map((e) => [e.line, e.message])).toEqual([
            [3, 'film grid: card is a card, a cell plays a take or an image'],
            [3, 'film grid: no shot or footage ghost in this file'],
            [5, 'film split: 2 to 3 cells, got 4'],
            [9, 'film grid … grow: it grows out of one cell into four, then nine: it wants nine cells, got 2'],
            [12, 'footage a is never cut in: it takes film, from and frame, never title'],
        ])
    })

    test('a name is one shot or block of the file', () => {
        const { errors } = parseTrailer('trailer x\nshot a 2s\n  film card\nfootage a 2s\n  film still 1,2\n', { verbs: VERBS })
        expect(errors).toEqual([{ line: 4, message: 'footage a: a is already a shot or footage of this file' }])
    })
})

describe('a short\'s words', () => {
    test('progress is one title a step, each standing its beat; its later steps may run past the shot', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nshot a 2s\n  film card\n  progress "find|fight|catch" at 0.5s every 1s place bottom\nshot b 3s\n  film card\n', { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots[0]!.titles.map((ti) => [ti.text, ti.at, ti.for, ti.style, ti.step, ti.place])).toEqual([
            ['find', 0.5, 1, 'progress', { i: 1, n: 3 }, 'bottom'],
            ['fight', 1.5, 1, 'progress', { i: 2, n: 3 }, 'bottom'],
            ['catch', 2.5, 1, 'progress', { i: 3, n: 3 }, 'bottom'],
        ])
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n  progress "one" every 1s\n', {}).errors[0]!.message).toBe('progress wants two or more step names, "<a>|<b>|…"')
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n  progress "a|b"\n', {}).errors[0]!.message).toBe('progress wants every <time>: how long each step stands')
    })

    test('a short stands in the middle unless placed, a progress bar at the top', () => {
        expect(placeOf({ style: 'short' })).toBe('middle')
        expect(placeOf({ style: 'short', place: 'bottom' })).toBe('bottom')
        expect(placeOf({ style: 'progress' })).toBe('top')
        expect(placeOf({ style: 'caption' })).toBe('bottom')
    })
})

describe('film rows', () => {
    test('a row\'s version and length ride on its film lines; a recipe word stays as written', () => {
        const { trailer: t, errors } = parseTrailer('trailer x\nshot a 2s\n  film play 1,2 @walk.legs team a,b\nshot b 2s\n  film still 3,4\n', { verbs: VERBS })
        expect(errors).toEqual([])
        expect(t.shots[0]!.film).toEqual({ kind: 'cli', line: 3, argv: ['play', '1,2', '@walk.legs', 'team', 'a,b'], output: 'clip', version: 3, length: 'own' })
        expect(t.shots[1]!.film).toEqual({ kind: 'cli', line: 5, argv: ['still', '3,4'], output: 'clip' })
    })
})
