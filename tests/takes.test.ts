import { describe, expect, test } from 'bun:test'
import { type FilmVerb, parseTrailer, type Shot } from '../src/grammar.ts'
import { momentOf } from '../src/passage.ts'
import { recipeText, specOf, type TakeFilm, takeName, takeSeconds } from '../src/plan.ts'
import { keepListed } from '../src/prune.ts'
import { decodeStates, edgeChanges, encodeStates, statesOf } from '../src/states.ts'
import { flatShare, HOLE_H, HOLE_W, holeFrames } from '../src/holes.ts'
import { specFor } from '../src/footage.ts'
import type { TrailerUnit } from '../src/adapter.ts'

const VERBS: FilmVerb[] = [
    { path: ['still'], film: 'clip' },
    { path: ['play'], film: 'clip', version: 1, length: 'own' },
]
const shotOf = (text: string): { s: Shot; f: TakeFilm; t: ReturnType<typeof parseTrailer>['trailer'] } => {
    const { trailer: t, errors } = parseTrailer(`trailer x\n${text}`, { verbs: VERBS })
    expect(errors).toEqual([])
    return { s: t.shots[0]!, f: t.shots[0]!.film as TakeFilm, t }
}

describe('how long a take films', () => {
    test('what the shot shows rounded up to 2 s, exactly that, or as long as it plays', () => {
        const { s, f } = shotOf('shot a 3.3s\n  film still 1,2\n  from 0.4s\n')
        expect(takeSeconds(s, f)).toBe(4)
        expect(takeSeconds(s, f, 'exact')).toBe(3.7)
        expect(takeSeconds(s, f, 'own')).toBeNull()
        // a row marked own films with no seconds
        const p = shotOf('shot a 3s\n  film play 1,2 "right*30"\n')
        expect(takeSeconds(p.s, p.f)).toBeNull()
    })
})

describe('a take\'s key', () => {
    test('a row\'s version bump films its takes again', () => {
        const { s, f, t } = shotOf('shot a 3s\n  film play 1,2 "right*30"\n')
        expect(takeName(s, f, t)).not.toBe(takeName(s, { ...f, version: 2 } as TakeFilm, t))
    })

    test('a recipe file keys its take on its content, its comments and blank lines left out', () => {
        const { f } = shotOf('shot a 3s\n  film play 1,2 @walk.legs\n')
        const a = specOf(f, { '@walk.legs': recipeText('right*30   # to the bench\n\nwait*10\n') })
        const b = specOf(f, { '@walk.legs': recipeText('# the walk\nright*30\nwait*10 # stand\n') })
        const c = specOf(f, { '@walk.legs': recipeText('right*31\nwait*10\n') })
        expect(a.recipe).toEqual(b.recipe)
        expect(a.recipe).not.toEqual(c.recipe)
        // a # inside a quoted word is no comment
        expect(recipeText('say "a # b" # gone')).toBe('say "a # b"')
    })

    test('the unit refines one line: its version, length, a fixed world and what its key reads', () => {
        const { s, f, t } = shotOf('shot a 3s\n  film still 1,2 rev abc long "why"\n')
        const unit = {
            kind: 'trailer',
            take: (x: { argv: string[] }) => ({
                ...(x.argv.includes('rev') ? { world: `rev:${x.argv[x.argv.indexOf('rev') + 1]}` } : {}),
                length: 'exact' as const,
                recipe: x.argv.filter((_, i) => x.argv[i - 1] !== 'long' && x.argv[i] !== 'long'),
            }),
        } as unknown as TrailerUnit
        const got = specFor(s, f, { recipes: new Map(), unit })
        expect(got.spec).toMatchObject({ length: 'exact', world: 'rev:abc', recipe: { recipe: ['still', '1,2', 'rev', 'abc'] } })
        // a reason reworded films nothing again
        const s2 = shotOf('shot a 3s\n  film still 1,2 rev abc long "other"\n')
        expect(takeName(s, f, t, got.spec)).toBe(takeName(s2.s, s2.f, s2.t, specFor(s2.s, s2.f, { recipes: new Map(), unit }).spec))
    })

    test('a recipe word reaches the row as its repo relative path', () => {
        const { s, f } = shotOf('shot a 3s\n  film play 1,2 @walk.legs\n')
        expect(specFor(s, f, { recipes: new Map([['@walk.legs', { path: 'trailer/t/walk.legs', text: 'right*3' }]]), unit: null }).argv).toEqual(['play', '1,2', '@trailer/t/walk.legs'])
    })
})

describe('frame states at a shot\'s edges', () => {
    const rule = { ignore: ['battle'], underWay: ['shift'] }
    test('a change within six frames of an edge is named; an ignored part and a settled middle are not', () => {
        const states = decodeStates('-*20,dialog*10,-*20')
        expect(encodeStates(states)).toBe('-*20,dialog*10,-*20')
        expect(edgeChanges(states, 15, 24, rule)).toEqual(['dialog in 5 frames after its start'])
        expect(edgeChanges(states, 0, 50, rule)).toEqual([])
        expect(edgeChanges(decodeStates('-*10,battle*30'), 8, 20, rule)).toEqual([])
    })
    test('a shot that opens or ends on a change under way is named', () => {
        expect(edgeChanges(decodeStates('shift*5,-*40'), 2, 30, rule)).toEqual(['opens on a shift', 'shift out 3 frames after its start'])
        expect(edgeChanges(decodeStates('-*30,shift*10'), 0, 35, rule)).toEqual(['shift in 6 frames before its end', 'ends on a shift'])
    })
    test('a film says its states on its own line or after a dot', () => {
        expect(statesOf('/tmp/x.mp4 · 4.0 s · states -*20,dialog*4')).toBe('-*20,dialog*4')
        expect(statesOf('filmed\nstates -*3')).toBe('-*3')
        expect(statesOf('no word here')).toBeNull()
    })
})

describe('holes in a take', () => {
    const frames = (shares: number[]): Uint8Array => {
        const n = HOLE_W * HOLE_H
        const rgb = new Uint8Array(shares.length * n * 3)
        shares.forEach((sh, f) => {
            for (let i = 0; i < n; i++) {
                const flat = i < sh * n
                const o = (f * n + i) * 3
                // a flat sky blue, or a noise of mid tones
                rgb[o] = flat ? 120 : 70 + ((i * 37) % 140)
                rgb[o + 1] = flat ? 170 : 70 + ((i * 91) % 140)
                rgb[o + 2] = flat ? 220 : 70 + ((i * 53) % 140)
            }
        })
        return rgb
    }
    test('a run of flat frames standing out from its sides is a hole; a take flat throughout is not', () => {
        const rgb = frames([0.1, 0.1, 0.9, 0.9, 0.1, 0.1])
        const shares = Array.from({ length: 6 }, (_, f) => flatShare(rgb, f))
        expect(holeFrames(shares)).toEqual([2, 3])
        expect(holeFrames([0.9, 0.9, 0.9, 0.9])).toEqual([])
        expect(holeFrames([0.1, 0.35, 0.1])).toEqual([])
    })
})

describe('the verbs over a built cut', () => {
    const { trailer: t } = parseTrailer('trailer x\nshot intro 2s\n  film card\nsection drop 4s tempo 120\n  mark hit at 1beat\nshot a 4s\n  film card\n', {})
    test('a moment is a section, a mark, a shot or seconds, on the video clock', () => {
        expect(momentOf(t, 'drop', false)).toBe(2)
        expect(momentOf(t, 'drop', true)).toBe(6)
        expect(momentOf(t, 'hit', false)).toBe(2.5)
        expect(momentOf(t, 'intro', true)).toBe(2)
        expect(momentOf(t, '3.5', false)).toBe(3.5)
        expect(() => momentOf(t, 'nope', false)).toThrow('no section, mark or shot')
    })
    test('the prune keeps a live file and every file named after it', () => {
        const keep = keepListed(new Set(['abc.mp4']))
        expect([keep('abc.mp4'), keep('abc.mp4.json'), keep('abd.mp4'), keep('abc.mp4x')]).toEqual([true, true, false, false])
    })
})
