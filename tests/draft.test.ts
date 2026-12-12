import { describe, expect, test } from 'bun:test'
import { draftOf, draftTakes } from '../src/draft.ts'
import { parseTrailer, type Shot } from '../src/grammar.ts'
import { type Take, takeName } from '../src/plan.ts'

describe('a cut\'s draft', () => {
    test('half its size on even sides, the cut\'s rate, a name of its own', () => {
        const t = parseTrailer('trailer launch\nsize 1366x768\nfps 60\nshot a 2s\n  film card\n', {}).trailer
        const d = draftOf(t)
        expect([d.name, d.size, d.fps]).toEqual(['launch-draft', [684, 384], 60])
        expect(draftOf(t, { scale: 0.25 }).size).toEqual([342, 192])
        // the cut itself is never touched
        expect([t.name, t.size, t.fps]).toEqual(['launch', [1366, 768], 60])
    })

    test('a draft take has a key of its own: it never stands in for the cut\'s take', () => {
        const t = parseTrailer('trailer x\nshot a 3s\n  film run "x {out}"\n', {}).trailer
        const s = t.shots[0]!
        expect(takeName(s, s.film as never, draftOf(t))).not.toBe(takeName(s, s.film as never, t))
    })

    test('it reads the cut\'s takes the build would keep, and films only the rest small', () => {
        const take = (name: string, file: string, world: string | null): Take => ({
            shot: { name } as Shot,
            film: { kind: 'run', line: 1, cmd: '{out}' },
            file,
            stamp: world === null ? null : { world, filmedAt: '', seconds: 2, note: '' },
            spec: { version: null, length: 'steps', world: null, recipe: null },
        })
        const w1 = { id: 'w1', parts: {} }
        // a filmed, b missing, c filmed on an older world
        const full = [take('a', 'A', 'w1'), take('b', 'B', null), take('c', 'C', 'w0')]
        const small = [take('a', 'a', null), take('b', 'b', null), take('c', 'c', null)]
        const files = (r: Parameters<typeof draftTakes>[3]): string[] => draftTakes(full, small, w1, r).map((tk) => tk.file)
        expect(files(null)).toEqual(['A', 'b', 'C'])
        // what --refilm films again is filmed small, never over the cut's own take
        expect(files('stale')).toEqual(['A', 'b', 'c'])
        expect(files(new Set(['a']))).toEqual(['a', 'b', 'C'])
    })
})
