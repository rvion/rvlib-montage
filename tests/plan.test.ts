import { describe, expect, test } from 'bun:test'
import { parseTrailer, type Shot } from '../src/grammar.ts'
import { pieceArgs, type Source } from '../src/graph.ts'
import { lookOf } from '../src/look.ts'
import { cliArgv, entryPath, footageKey, fresh, movedParts, pieces, runCommand, type Take, takeName, takesToFilm, treeEntry, twinStem, worldOfEntries } from '../src/plan.ts'
import { filmRows } from '../src/vocab.ts'

describe('the footage key', () => {
    test('reads its version, its recipe, the frame, the rate and its seconds, each one moving it', () => {
        const recipe = { kind: 'cli', argv: ['still', '9,4'] }
        const k = footageKey([2, 0], recipe, [1280, 720], 30, 2)
        expect(footageKey([2, 1], recipe, [1280, 720], 30, 2)).not.toBe(k)
        expect(footageKey([2, 0], { ...recipe, argv: ['still', '9,5'] }, [1280, 720], 30, 2)).not.toBe(k)
        expect(footageKey([2, 0], recipe, [1920, 1080], 30, 2)).not.toBe(k)
        expect(footageKey([2, 0], recipe, [1280, 720], 60, 2)).not.toBe(k)
        expect(footageKey([2, 0], recipe, [1280, 720], 30, 4)).not.toBe(k)
    })

    test('a take is keyed on what films, never on the line it sits on or the cut around it', () => {
        const a = parseTrailer('trailer x\nshot a 3s\n  film run "x {out}"\n', {}).trailer
        const b = parseTrailer('trailer x\n\n\nshot a 3.5s\n  film run "x {out}"\n  title "t"\n', {}).trailer
        expect(takeName(a.shots[0]!, a.shots[0]!.film as never, a)).toBe(takeName(b.shots[0]!, b.shots[0]!.film as never, b))
        const c = parseTrailer('trailer x\nshot a 4.5s\n  film run "x {out}"\n', {}).trailer
        expect(takeName(c.shots[0]!, c.shots[0]!.film as never, c)).not.toBe(takeName(a.shots[0]!, a.shots[0]!.film as never, a))
    })
})

describe('which takes film', () => {
    const shot = (name: string): Shot => ({ name } as Shot)
    const take = (name: string, file: string, world: string | null): Take => ({
        shot: shot(name),
        film: { kind: 'run', line: 1, cmd: '{out}' },
        file,
        stamp: world === null ? null : { world, filmedAt: '', seconds: 2, note: '' },
        spec: { version: null, length: 'steps', world: null, recipe: null },
    })
    const w1 = { id: 'w1', parts: {} }
    const takes = [take('a', 'k1', null), take('b', 'k2', 'w1'), take('c', 'k3', 'w0'), take('d', 'k3', 'w0')]

    test('a missing take films; a stale one is reported, never filmed without --refilm', () => {
        expect(takesToFilm(takes, w1, null).map((g) => g.map((t) => t.shot.name))).toEqual([['a']])
    })
    test('--refilm alone films the stale ones too, twins on one file once', () => {
        expect(takesToFilm(takes, w1, 'stale').map((g) => g.map((t) => t.shot.name))).toEqual([['a'], ['c', 'd']])
    })
    test('--refilm b films the named shot, fresh or not', () => {
        expect(takesToFilm(takes, w1, new Set(['b'])).map((g) => g.map((t) => t.shot.name))).toEqual([['a'], ['b']])
    })
})

describe('what a film runs', () => {
    test('a project CLI row gets --out, and --seconds for a clip', () => {
        expect(cliArgv(['bun', 'cli.ts'], { kind: 'cli', line: 1, argv: ['clip', 'run'], output: 'clip' }, '/o.mp4', 4)).toEqual(['bun', 'cli.ts', 'clip', 'run', '--out', '/o.mp4', '--seconds', '4'])
        expect(cliArgv(['bun', 'cli.ts'], { kind: 'cli', line: 1, argv: ['shot'], output: 'still' }, '/o.png', null)).toEqual(['bun', 'cli.ts', 'shot', '--out', '/o.png'])
    })
    test('a run command has its marks filled, the file quoted', () => {
        expect(runCommand({ kind: 'run', line: 1, cmd: 'gen {w}x{h}@{fps} {seconds} {out}' }, { out: "/a b'c.mp4", seconds: 4, size: [640, 360], fps: 30 })).toBe("gen 640x360@30 4 '/a b'\\''c.mp4'")
    })
    test('the film rows of a commands --json answer: only rows with the film mark', () => {
        expect(filmRows([{ path: 'shot', film: 'still' }, { path: 'world fly', film: 'clip' }, { path: 'hello' }])).toEqual([
            { path: ['shot'], film: 'still' },
            { path: ['world', 'fly'], film: 'clip' },
        ])
        expect(filmRows({ commands: [{ path: ['clip'], film: 'clip' }] })).toEqual([{ path: ['clip'], film: 'clip' }])
    })
})

describe('the stitch plan', () => {
    const text = (endTitle: string): string =>
        `trailer x\nsize 640x360\nshot a 2s\n  film card\n  title "A"\n  cut fade 0.5s\nsection s 4s\nshot b 2s\n  film card\nshot c 2s\n  film card\n  title "${endTitle}"\n  cut fade 0.5s\n`
    const args = (endTitle: string): string[][] => {
        const t = parseTrailer(text(endTitle), {}).trailer
        const sources: Source[] = t.shots.map(() => ({ image: 'card.png' }))
        const titles = t.shots.map((s) => s.titles.map((ti) => ({ file: `t-${ti.text}.png`, x: 0, y: 0, w: 10, h: 10 })))
        return pieces(t).map((p) => pieceArgs({ t, sources, titles, look: lookOf(null) }, p, 'out.mp4'))
    }

    test('the cut splits at its sections, the pieces tiling its frames', () => {
        const t = parseTrailer(text('C'), {}).trailer
        expect(pieces(t)).toEqual([
            { name: 'start', first: 0, end: 1, chain: 0, from: 0, to: 45 },
            { name: 's', first: 1, end: 3, chain: 0, from: 45, to: 165 },
        ])
    })

    test('a title edit changes the arguments of its own piece only: only that piece renders again', () => {
        const [a, b] = [args('C'), args('C2')]
        expect(a[0]).toEqual(b[0])
        expect(a[1]).not.toEqual(b[1])
    })
})

describe('two cuts of one picture', () => {
    // a long cut and its teaser: another name, one shot swapped in the middle section
    const cut = (name: string, middle: string): string[][] => {
        const t = parseTrailer(`trailer ${name}\nsize 640x360\nsection a 2s\nshot a 2s\n  film card\n  title "A"\nsection b 2s\nshot b 2s\n  film card\nsection c 2s\nshot c 2s\n  film card\n  title "C"\n`, {}).trailer
        const sources: Source[] = t.shots.map((s) => ({ footage: s.name === 'b' ? middle : `${s.name}.mp4`, seconds: 4 }))
        const titles = t.shots.map((s) => s.titles.map((ti) => ({ file: `t-${ti.text}.png`, x: 0, y: 0, w: 10, h: 10 })))
        return pieces(t).map((p) => pieceArgs({ t, sources, titles, look: lookOf(null) }, p, 'out.mp4'))
    }

    test('a section with the same inputs has the same key in both cuts, whatever the cut is named; the swapped one differs', () => {
        const [long, tease] = [cut('launch', 'b.mp4'), cut('launch-tease', 'b2.mp4')]
        expect(tease.length).toBe(3)
        expect(tease[0]).toEqual(long[0])
        expect(tease[1]).not.toEqual(long[1])
        expect(tease[2]).toEqual(long[2])
    })

    test('a render missing under its own name is found under another one with its key, never its own nor a part', () => {
        const names = ['launch-b-1111.mp4', 'launch-c-2222.png', 'launch-c-2222.mp4', 'launch-tease-c-3333.part.mp4', 'launch-tease-c-3333.mp4.42-ab.part']
        expect(twinStem(names, 'launch-tease-c', '2222', 'mp4')).toBe('launch-c')
        expect(twinStem(names, 'launch-c', '2222', 'mp4')).toBeNull()
        expect(twinStem(names, 'launch-tease-c', '3333', 'mp4')).toBeNull()
        expect(twinStem(names, 'launch-tease-c', '1111', 'png')).toBeNull()
    })
})

describe('the world a take was filmed on', () => {
    const staged = ['100644 aaa 0\tREADME.md', '100644 bbb 0\tsrc/app.ts', '100644 ccc 0\tsrc/page/a.ts', '100644 ddd 0\tpublic/logo.png']
    const tree = ['100644 blob aaa\tREADME.md', '100644 blob bbb\tsrc/app.ts', '100644 blob ccc\tsrc/page/a.ts', '100644 blob ddd\tpublic/logo.png']
    const sha12 = (s: string): string => new Bun.CryptoHasher('sha1').update(s).digest('hex').slice(0, 12)

    test('the working tree and a commit of the same content are one world, its id the hash of the staged entries', () => {
        const w = worldOfEntries(staged, null)
        expect(worldOfEntries(tree.map(treeEntry), null)).toEqual(w)
        expect(w.id).toBe(sha12(staged.map((l) => `${l}\n`).join('')))
        expect(Object.keys(w.parts)).toEqual(['README.md', 'public', 'src'])
        expect(Object.keys(worldOfEntries(staged, ['src/page', 'public']).parts)).toEqual(['public', 'src/page'])
    })

    test('an odd name git prints quoted falls in its own part, its bytes read back', () => {
        const odd = '100644 fff 0\t"src/\\303\\251 \\"q\\".ts"'
        expect(entryPath(odd)).toBe('src/é "q".ts')
        expect(Object.keys(worldOfEntries([...staged, odd], ['src']).parts)).toEqual(['src'])
        expect(worldOfEntries([...staged, odd], ['src']).parts.src).not.toBe(worldOfEntries(staged, ['src']).parts.src)
    })

    test('a stale take names the part that moved; a stamp with no parts names none', () => {
        const was = worldOfEntries(staged, null)
        const now = worldOfEntries(staged.map((l) => l.replace('ccc', 'eee')), null)
        const stamp = { world: was.id, parts: was.parts, filmedAt: '', seconds: 2, note: '' }
        expect(fresh(stamp, now)).toBe(false)
        expect(movedParts(stamp, now)).toEqual(['src'])
        expect(movedParts(stamp, was)).toEqual([])
        const { parts: _, ...old } = stamp
        expect(movedParts(old, now)).toBeNull()
    })
})
