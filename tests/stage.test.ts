import { describe, expect, test } from 'bun:test'
import { parseTrailer, tokens } from '../src/grammar.ts'
import { bustBox } from '../src/paper.ts'

const cut = (body: string, head = ''): ReturnType<typeof parseTrailer> => parseTrailer(`trailer demo\nsize 1280x720\nfps 24\n${head}\nshot a 3s\n${body}\n`)

describe('the stage', () => {
    test('a {…} word is one word, its spaces, quotes and # its own', () => {
        const r = tokens('layer label {`Day ${i + 1}`} pos {sin(t * 2) * 40 + 640},{"#"}')
        expect('words' in r && r.words.map((w) => w.text)).toEqual(['layer', 'label', '{`Day ${i + 1}`}', 'pos', '{sin(t * 2) * 40 + 640},{"#"}'])
        expect(tokens('layer image {a(')).toEqual({ error: 'a { is not closed: a stage expression ends on its own line' })
    })

    test('a stage shot holds its layers in draw order, each value a number or an expression', () => {
        const { trailer, errors } = cut('  film stage paper #fad28c rate 12\n  layer cutout a.png bust name hero pos 640,720 anchor 0.5,1 in rise 0.4s at 0.2s\n  layer badge "Ada" on hero pos -40,-110 at {0.5 + i}')
        expect(errors).toEqual([])
        const s = trailer.shots[0]!
        expect(s.film).toEqual({ kind: 'stage', line: 6, ground: { paper: '#fad28c' }, rate: 12 })
        expect(s.layers!.map((l) => l.thing.kind)).toEqual(['cutout', 'badge'])
        expect(s.layers![0]!.in).toEqual({ kind: 'rise', seconds: 0.4 })
        expect(s.layers![1]!.at).toEqual({ expr: '0.5 + i', line: 8 })
        expect(s.layers![1]!.on).toBe('hero')
    })

    test('the code block reads without a score once a shot films a stage', () => {
        const { trailer, errors } = cut('  film stage card\n  layer image a.png pos {f(t)},0', 'code\n  const f = (t: number) => t * 2\n')
        expect(errors).toEqual([])
        expect(trailer.code?.text).toContain('const f')
        expect(cut('  film card', 'code\n  const f = 1\n').errors.map((e) => e.message)).toEqual(["code is the score's and the stage's: write score tempo <bpm> in the header, or a shot that films stage"])
    })

    test('a wrong layer is refused at its line', () => {
        const msg = (body: string): string[] => cut(body).errors.map((e) => `${e.line}: ${e.message}`)
        expect(msg('  film card\n  layer image a.png')).toEqual(['7: layer: shot a films card; a layer is a thing of a stage (film stage <ground>)'])
        expect(msg('  film stage card\n  layer image a.png on nobody')).toEqual(['7: layer on nobody: no layer of shot a is named nobody'])
        expect(msg('  film stage card\n  layer label "x" out fade 0.2s')).toEqual(['7: layer: out needs until, the time it is gone'])
        expect(msg('  film stage card\n  layer sticker "x"')).toEqual(['7: layer wants a thing first: image, cutout, label, stamp, bubble, badge, note, rays, confetti, fill, got sticker'])
    })

    test('a clean voice keeps the part it names', () => {
        const ok = cut('  film card\n  voice file take.webm clean from 0.4s to 3.2s at 0.5s')
        expect(ok.errors).toEqual([])
        expect(ok.trailer.shots[0]!.voices[0]!.clean).toEqual({ from: 0.4, to: 3.2 })
        expect(cut('  film card\n  voice file take.webm from 0.4s').errors.map((e) => e.message)).toEqual(['voice file: from and to are the part a clean take keeps: write clean too'])
    })

    test("a bust's crop: three head widths across, about the head's middle, from just above it", () => {
        // a 9 wide head on a 30 wide body, in a 40 by 60 mask
        const [w, h] = [40, 60]
        const a = new Uint8Array(w * h)
        for (let y = 10; y < 60; y++) for (let x = 0; x < w; x++) if (y < 25 ? x >= 15 && x < 24 : x >= 5 && x < 35) a[y * w + x] = 255
        expect(bustBox(a, w, h)).toEqual([7, 9, 31, 33])
        // nudged half a head to the right
        expect(bustBox(a, w, h, [0.5, 0])[0]).toBe(11)
    })
})
