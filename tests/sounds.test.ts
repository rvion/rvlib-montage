import { describe, expect, test } from 'bun:test'
import { parseTrailer, variantsOf } from '../src/grammar.ts'

const head = 'trailer x\nscore tempo 120\ntrack lead gm:flute\ndrums k=gm:kick s=snare\n'

describe('the sound lines of design call 9 (requests R1 and R4 of lane L205)', () => {
    test('a voice by a voice and a seed, an sfx by prompt for a length with its first hit, music by an engine', () => {
        const { trailer: t, errors } = parseTrailer(
            'trailer x\nmusic "warm lofi, rain" by ace-step for 8s seed 7\nshot a 3s\n  film card\n  voice "We gave them tees" by sailor seed 3 at 0.5s\n  sfx "a sword clash" for 1s seed 2 hit at 1s volume 0.8\n  sfx menu-ok\n',
            {},
        )
        expect(errors).toEqual([])
        expect(t.music).toMatchObject({ song: 'warm lofi, rain', prompt: true, gen: { by: 'ace-step', for: 8, seed: 7 } })
        expect(t.shots[0]!.voices[0]).toMatchObject({ text: 'We gave them tees', gen: { by: 'sailor', seed: 3 }, at: 0.5 })
        expect(t.shots[0]!.sfx.map((x) => [x.id, x.prompt ?? false, x.gen ?? null, x.at, x.volume])).toEqual([
            ['a sword clash', true, { for: 1, seed: 2, hit: true }, 1, 0.8],
            ['menu-ok', false, null, 0, 1],
        ])
    })

    test('the run form on all three: a command writing {out}, the files it reads', () => {
        const { trailer: t, errors } = parseTrailer(
            'trailer x\nmusic run "make-song {out} {seconds}" reads song.txt fade-out 1s\nshot a 3s\n  film card\n  voice run "say hi {out}" at 1s\n  sfx run "hit {out}" reads a.json,b.json\n',
            {},
        )
        expect(errors).toEqual([])
        expect(t.music).toMatchObject({ song: 'run', run: { cmd: 'make-song {out} {seconds}', reads: ['song.txt'] }, fadeOut: 1 })
        expect(t.shots[0]!.voices[0]).toMatchObject({ run: { cmd: 'say hi {out}' }, at: 1 })
        expect(t.shots[0]!.sfx[0]).toMatchObject({ id: 'run', run: { cmd: 'hit {out}', reads: ['a.json', 'b.json'] } })
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n  sfx run "no out"\n', {}).errors[0]!.message).toBe('sfx run wants {out} in its command: the file the command writes the sound to')
    })

    test('a General MIDI name on a track and a drum letter', () => {
        const { trailer: t, errors } = parseTrailer(`${head}section s 1bar\n  play lead "C4/16"\nshot a 2s\n  film card\n`, {})
        expect(errors).toEqual([])
        expect(t.score!.tracks[0]!.instrument).toBe('gm:flute')
        expect(t.score!.drums).toEqual({ k: 'gm:kick', s: 'snare' })
    })
})

describe('music variants on one picture (design call 8.7)', () => {
    const CUT = 'trailer x\nmusic theme.mp3\nmusic calm.mp3 variant a\nmusic loud.mp3 variant b from 2s\nshot a 2s\n  film card\nshot b 2s\n  film card\n  music sting.mp3 variant b\n'
    test('the first variant by default, its own lines over the plain one; another renders beside it', () => {
        expect(variantsOf(CUT)).toEqual(['a', 'b'])
        const a = parseTrailer(CUT, {})
        expect(a.errors).toEqual([])
        expect([a.trailer.name, a.trailer.variant, a.trailer.music?.song, a.trailer.shots[1]!.music]).toEqual(['x', 'a', 'calm.mp3', null])
        const b = parseTrailer(CUT, { variant: 'b' })
        expect([b.trailer.name, b.trailer.music?.song, b.trailer.shots[1]!.music?.song]).toEqual(['x-b', 'loud.mp3', 'sting.mp3'])
    })
    test('a variant the file does not name, and two lines of one variant, fail', () => {
        expect(parseTrailer(CUT, { variant: 'c' }).errors[0]!.message).toBe('--variant c: this cut names the variants a, b')
        expect(parseTrailer('trailer x\nmusic a.mp3 variant a\nmusic b.mp3 variant a\nshot a 2s\n  film card\n', {}).errors[0]!.message).toBe('the header already plays variant a on line 2')
    })
    test('control: a cut with no variant reads as before', () => {
        const t = parseTrailer('trailer x\nmusic theme.mp3\nshot a 2s\n  film card\n', {}).trailer
        expect([t.name, t.variant, t.variants, t.music?.song]).toEqual(['x', null, [], 'theme.mp3'])
    })
})

describe('a sound the files do not hold (request R2 of lane L205)', () => {
    test('the repo\'s unit first; its null hands the sound to the house; with no house, the line says who could make it', async () => {
        const { soundFile } = await import('../src/build.ts')
        const { existsSync } = await import('node:fs')
        const { join } = await import('node:path')
        const unit = { kind: 'trailer' as const, sound: { sfx: async (id: string) => (id === 'menu-ok' ? '/sfx/menu-ok.wav' : null) } }
        const l = { root: '/r', file: '/r/trailer/t/main.trailer', unit }
        const req = (text: string, prompt = false) => ({ kind: 'sfx' as const, text, ...(prompt ? { prompt } : {}), line: 7, dir: '/r/trailer/t' })
        expect(await soundFile(l, req('menu-ok'), () => {})).toBe('/sfx/menu-ok.wav')
        // the house maker exists once lane L205 lands src/trailer/sound/index.ts; before it, the refusal names both makers
        if (!existsSync(join(import.meta.dir, '../src/sound/index.ts'))) {
            await expect(soundFile(l, req('whoosh'), () => {})).rejects.toThrow('trailer/t/main.trailer:7: sfx whoosh is no file, and neither a trailer unit')
            await expect(soundFile(l, req('a clash', true), () => {})).rejects.toThrow('sfx "a clash" is no file')
        }
    })
})
