import { describe, expect, test } from 'bun:test'
import { isFileWord } from '../src/build.ts'
import { parseTrailer } from '../src/grammar.ts'
import { mockCard, mockFile, mockPng, mockSounds, voiceWords } from '../src/mock.ts'

// the folders here are no repo: git's answers outside one, from the model

const CUT = `trailer demo
size 1280x720
fps 30

shot open 3s
  film card

section how 4s
shot editor 4s
  film run "exit 7 # the editor page does not exist yet {out} {seconds}"
  voice run "false 'Every node of your own server autocompletes.' {out}"
  voice "A line the house would make." at 2s
  sfx "a soft click"
  sfx sounds/pop.wav at 1s

shot end 2s
  film card
`

describe('a cut\'s mock', () => {
    const parsed = parseTrailer(CUT, {}).trailer
    // a recorded take of a line is a file on disk: the one voice a mock keeps
    const t = { ...parsed, shots: parsed.shots.map((s) => (s.name === 'editor' ? { ...s, voices: [...s.voices, { line: 99, file: 'lines/recorded.wav', at: 3, volume: 1 }] } : s)) }
    const editor = t.shots.find((s) => s.name === 'editor')!

    test('it makes no sound: a voice line or an effect that is no file is left out and counted, a file stays', () => {
        const m = mockSounds(t, isFileWord)
        const e = m.t.shots.find((s) => s.name === 'editor')!
        expect([m.voices, m.sfx]).toEqual([2, 1])
        expect(e.voices.map((v) => v.file)).toEqual(['lines/recorded.wav'])
        expect(e.sfx.map((x) => x.id)).toEqual(['sounds/pop.wav'])
        // the cut itself is never touched
        expect(editor.voices).toHaveLength(3)
    })

    test('the words of every voice line are kept for the placeholders, made or not', () => {
        const m = mockSounds(t, isFileWord)
        expect(m.says['editor']![0]).toBe('Every node of your own server autocompletes.')
        expect(voiceWords({ line: 1, at: 0, volume: 1, run: { cmd: 'x --no-quote {out}' } } as never)).toBe('a voice line')
    })

    test('a placeholder says where the shot sits, what its film row will film and what it says', () => {
        const row = CUT.split('\n')[editor.film!.line - 1]!
        const c = mockCard(t, editor, row, mockSounds(t, isFileWord).says)
        expect(c).toMatchObject({ name: 'editor', where: 'shot 2 of 3 · 4.0 s · how', film: 'film run "exit 7 # the editor page does not exist yet {out} {seconds}"' })
        expect(c.says[0]).toBe('Every node of your own server autocompletes.')
    })

    test('its picture is a png of the cut\'s size', () => {
        const png = mockPng({ name: 'editor', where: 'shot 2 of 3 · 4.0 s', film: 'film run "x"', says: ['one line'] }, [640, 360])
        expect(png.subarray(1, 4).toString()).toBe('PNG')
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([640, 360])
    })

    test('a placeholder is written under a name of its own: never at the take\'s file, so no build reads it as a take', () => {
        expect(mockFile('/c/footage/ab12.mp4')).toBe('/c/footage/ab12.mock.mp4')
        expect(mockFile('/c/footage/ab12.png')).toBe('/c/footage/ab12.mock.png')
    })
})

describe('a cut kept when a version shows it', () => {
    test('the next version of that cut, once a render: a mock keeps no take, the same render is never kept twice', async () => {
        const { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync } = await import('node:fs')
        const { tmpdir } = await import('node:os')
        const { join } = await import('node:path')
        const { mockMark } = await import('../src/build.ts')
        const { keepShown } = await import('../src/passage.ts')
        const root = mkdtempSync(join(tmpdir(), 'keep-shown-'))
        const dir = join(root, 'trailer', 'demo')
        mkdirSync(join(dir, 'out', 'demo-shots'), { recursive: true })
        const file = join(dir, 'main.trailer')
        writeFileSync(file, 'trailer demo\nshot a 2s\n  film card\n')
        writeFileSync(join(dir, 'out', 'demo.mp4'), 'render one')
        // the shelf of an older full build: a mock must not take it
        writeFileSync(join(dir, 'out', 'demo-shots', '01-a.mp4'), 'an old take')
        const l = { root, dir, file, t: { name: 'demo' } } as never
        writeFileSync(mockMark(l), '')
        const said: string[] = []
        expect(keepShown(l, (x) => said.push(x), root)).toBe('v1')
        expect(said[0]).toContain('no take: the cut is a mock')
        expect(readdirSync(join(dir, 'versions', 'v1', 'shots'))).toEqual([])
        expect(existsSync(join(dir, 'versions', 'v1.trailer'))).toBe(true)
        // keeping the same render again makes no version
        expect(keepShown(l, () => undefined, root)).toBeNull()
        // a new render is the version after it
        writeFileSync(join(dir, 'out', 'demo.mp4'), 'render two')
        expect(keepShown(l, () => undefined, root)).toBe('v2')
    })
})
