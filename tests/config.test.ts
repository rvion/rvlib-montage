// montage.config.ts read as values: what it refuses, the brand it makes over a host's, the film rows it adds, the kind
// a row's words name and a kind's command with its marks
import { describe, expect, test } from 'bun:test'
import { brandWithConfig, configProblems, configRows, filmCommand, kindOf, rowArgs, type MontageConfig } from '../src/config.ts'
import { presetOf } from '../src/sound/presets.ts'
import { parseTrailer } from '../src/grammar.ts'

const tour = { film: 'clip' as const, run: 'bun tour.ts {out} {seconds}' }

describe('the config', () => {
    test('a sane config has no problem; a wrong one says each, a good lookalike passes', () => {
        expect(configProblems({ styles: { hero: 'size 96' }, voice: 'narrator', voices: { narrator: { eleven: 'abc' } }, films: { 'app tour': tour } })).toEqual([])
        expect(configProblems({ colour: 1, voice: 'ghost', films: { Tour: { film: 'movie' } }, styles: { a: 1 } })).toEqual([
            'unknown key colour (the keys: brand, styles, voice, voices, comfy, elevenKey, sounds, presets, thumbnails, films, commands, trailer, guard)',
            'styles.a is a title line\'s words, a string',
            'voice ghost is no voice of voices',
            "films.Tour: a kind's name is words of lowercase letters, digits and -",
            'films.Tour.film is still or clip',
            'films.Tour.run is a command or a function',
        ])
    })

    test('the brand: the config wins on the name and palette, its styles and voices join the host brand', () => {
        const base = { name: 'Pong', palette: { bg: '#000', accent: '#f00', ink: '#fff' }, trailer: { styles: { big: 'size 80' }, voices: { old: { eleven: 'x' } } } }
        const c: MontageConfig = { brand: { palette: { bg: '#111', accent: '#0f0', ink: '#eee' } }, styles: { hero: 'size 96' }, voice: 'narrator', voices: { narrator: { design: 'warm', seed: 7, comfy: 'mine' } } }
        const b = brandWithConfig(c, base, '/nowhere')!
        expect(b.name).toBe('Pong')
        expect(b.palette.bg).toBe('#111')
        expect(b.trailer?.styles).toEqual({ big: 'size 80', hero: 'size 96' })
        expect(Object.keys(b.trailer?.voices ?? {})).toEqual(['old', 'narrator'])
        expect(b.trailer?.voice).toEqual({ design: 'warm', seed: 7, comfy: 'mine' })
        expect(brandWithConfig({ films: { tour } }, null, '/nowhere')).toBeNull()
        expect(brandWithConfig(null, base, '/nowhere')).toBe(base)
    })

    test('a voice of the config makes `voice "<line>" by <name>` one native line, its own comfy folder in its words', () => {
        const b = brandWithConfig({ voice: 'narrator', voices: { narrator: { design: 'warm', line: 'Hi.', seed: 7, comfy: 'my-modules' }, liam: { eleven: 'TX3', stability: 0.5 } } }, null, '/r')!
        expect(presetOf({ kind: 'voice', text: 'Hello.' }, b.trailer).cmd).toBe("rvlib-montage sound voice 'Hello.' --design 'warm' --design-line 'Hi.' --design-seed 7 --comfy 'my-modules' --seed 1 --out {out}")
        expect(presetOf({ kind: 'voice', text: 'Hello.', by: 'liam' }, b.trailer).cmd).toBe("rvlib-montage sound voice 'Hello.' --eleven 'TX3' --model 'eleven_v3' --stability 0.5 --seed 1 --out {out}")
    })

    test('film kinds: rows by path, the longest path wins, the marks filled and the words after', () => {
        const c: MontageConfig = { films: { app: { film: 'still', run: 'x' }, 'app tour': { ...tour, version: 2 } } }
        expect(configRows(c).map((r) => [r.path, r.film, r.version])).toEqual([[['app'], 'still', undefined], [['app', 'tour'], 'clip', 2]])
        expect(kindOf(c, ['app', 'tour', 'fast'])?.name).toBe('app tour')
        expect(kindOf(c, ['app', 'home'])?.rest).toEqual(['home'])
        expect(kindOf(c, ['web'])).toBeNull()
        const take = { out: '/o/a b.mp4', seconds: 4, size: [1280, 720] as const, fps: 30, argv: ["it's"] }
        expect(filmCommand('bun tour.ts {out} {seconds} {w}x{h}@{fps}', take)).toBe("bun tour.ts '/o/a b.mp4' 4 1280x720@30 'it'\\''s'")
        expect(filmCommand('run {args} > {out}', take)).toBe("run 'it'\\''s' > '/o/a b.mp4'")
        expect(rowArgs(['app', 'home', '--out', 'f.png'])).toEqual({ words: ['app', 'home'], out: 'f.png', seconds: null })
    })

    test("the project's presets read as the file's own, a file's preset of the same name winning", () => {
        const cut = (head: string): ReturnType<typeof parseTrailer> => parseTrailer(`trailer x\n${head}shot a 2s\n  film card\n  title "Hi" +claim\n`, { verbs: null, presets: { claim: 'size 74 place top' } })
        expect(cut('').errors).toEqual([])
        expect(cut('').trailer.shots[0]!.titles[0]!.fx).toEqual({ size: 74 })
        expect(cut('preset claim size 50\n').trailer.shots[0]!.titles[0]!.fx).toEqual({ size: 50 })
        expect(parseTrailer('trailer x\nshot a 2s\n  film card\n', { verbs: null, presets: { bad: '"open' } }).errors[0]!.message).toContain('preset bad of montage.config.ts')
    })
})
