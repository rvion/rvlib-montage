// the envelope's line and its box: the box is where the take is scaled and the drawn picture's hole, so both read it
// from one geometry, even on every side and inside the frame; a page or a cast wrapped films at the box's shape
import { describe, expect, test } from 'bun:test'
import { parseTrailer } from '../src/grammar.ts'
import { WRAP_KINDS, wrapGeometry, wrapViewport } from '../src/wrap.ts'

const cut = (shot: string): ReturnType<typeof parseTrailer> => parseTrailer(`trailer x\nsize 1280x720\nshot a 2s\n${shot}\nfootage b 2s\n  film image b.png\nfootage c 2s\n  film image c.png`)

describe('wrap', () => {
    test('the box is even and inside the frame, at every size', () => {
        for (const kind of WRAP_KINDS)
            for (const size of [[1280, 720], [1920, 1080], [1080, 1920], [480, 270]] as const)
                for (const scale of [0.3, 0.86, 1]) {
                    const { box } = wrapGeometry({ kind, scale }, size)
                    expect([box.x, box.y, box.w, box.h].every((v) => v % 2 === 0), `${kind} ${size} ${scale}`).toBe(true)
                    expect(box.x >= 0 && box.y >= 0 && box.x + box.w <= size[0] && box.y + box.h <= size[1], `${kind} ${size} ${scale}`).toBe(true)
                }
    })
    test('a wrapped page or cast films at the shape of its box; a viewport the line gives wins', () => {
        const page = cut('  film url http://localhost:5173/ \n  wrap phone').trailer.shots[0]!.film
        expect(page?.kind === 'url' && page.viewport).toEqual(wrapViewport({ kind: 'phone', scale: 0.9 }, [1280, 720], 'page'))
        expect((page as { viewport: [number, number] }).viewport[0]).toBe(390)
        const cast = cut('  film cast a.cast\n  wrap window').trailer.shots[0]!.film
        const { box } = wrapGeometry({ kind: 'window', scale: 0.84 }, [1280, 720])
        expect(cast?.kind === 'cast' && cast.viewport).toEqual([box.w, box.h])
        const own = cut('  film cast a.cast viewport 800x600\n  wrap window').trailer.shots[0]!.film
        expect(own?.kind === 'cast' && own.viewport).toEqual([800, 600])
    })
    test('a wrong line says what it takes', () => {
        const msg = (shot: string): string[] => cut(shot).errors.map((e) => e.message)
        expect(msg('  film card\n  wrap tablet')[0]).toContain('wrap wants browser, window, phone')
        expect(msg('  film card\n  wrap phone url "x"')[0]).toContain('wrap phone takes on, scale, shadow, light')
        expect(msg('  film card\n  wrap browser on blue')[0]).toContain('a colour (#rgb, #rrggbb) or a picture')
        expect(msg('  film grid b,c\n  wrap browser')[0]).toContain('wrap the shots it reads')
        expect(msg('  film card\n  wrap window\n  wrap phone')[0]).toContain('already wraps')
        expect(msg('  film card\n  wrap browser url "example.com" light on #fff scale 0.7 shadow 0')).toEqual([])
    })
})
