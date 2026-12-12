import { describe, expect, test } from 'bun:test'
import { parseTrailer } from '../src/grammar.ts'
import { lookOf } from '../src/look.ts'
import { FILM_VERSION, footageKey, isTake, recipeOf, takeIsStill, takeName, type TakeFilm } from '../src/plan.ts'
import { END_FADE, END_S, finishArgs, type FinishInput, finishSeconds, POP_S, popScale, verticalOf } from '../src/vertical.ts'

const BRAND = { name: 'Pong', tagline: 'free in your browser', palette: { bg: '#1d1b2e', accent: '#ffb547', ink: '#fbf5ea' } }

describe('the vertical look, from the brand data', () => {
    test('a repo with no brand: the house look, the repo name, the logo when there is one', () => {
        const vl = verticalOf(null, lookOf(null, 'public/logo.png'), 'my-repo')
        expect(vl.lockup).toEqual({ image: null, logo: 'public/logo.png', name: 'my-repo', tag: null })
        expect(vl.watermark).toEqual({ image: 'public/logo.png', text: null, corner: 'left' })
        expect(vl.end).toEqual({ image: 'public/logo.png', name: 'my-repo', lines: [], seconds: END_S })
        expect(verticalOf(null, lookOf(null), 'my-repo').watermark).toEqual({ image: null, text: 'my-repo', corner: 'left' })
    })

    test('the brand sets any part, leaves one out with false, and the cut picks the corner', () => {
        const brand = { ...BRAND, trailer: { vertical: { lockup: { tag: 'devlog' }, watermark: { text: 'Pong Studio', corner: 'right' as const }, end: false as const } } }
        const vl = verticalOf(brand, lookOf(brand, 'logo.png'), 'x', 'left')
        expect(vl.lockup?.tag).toBe('devlog')
        expect(vl.lockup?.name).toBe('Pong')
        expect(vl.watermark).toEqual({ image: 'logo.png', text: 'Pong Studio', corner: 'left' })
        expect(vl.end).toBeNull()
        expect(verticalOf(BRAND, lookOf(BRAND), 'x').end?.lines).toEqual(['free in your browser'])
    })

    test('the pop grows from 0.8, overshoots, and rests at 1 from POP_S', () => {
        expect(popScale(0)).toBeCloseTo(0.8)
        expect(popScale(0.12)).toBeGreaterThan(1.03)
        expect(popScale(POP_S)).toBe(1)
    })
})

describe('the finish', () => {
    const base: FinishInput = {
        cut: '/c/cut.mp4',
        seconds: 6,
        size: [1080, 1920],
        fps: 30,
        wear: { pattern: '/c/wear-k-%02d.png', frames: 14 },
        mark: null,
        outro: null,
        end: { card: '/c/end.card.png', seconds: END_S, hero: { file: '/c/end.hero.png', x: 280, y: 500 } },
        encoder: 'final',
    }

    test('the cut under its frames, a cross fade into the end card where the cut ends less the fade', () => {
        const g = finishArgs(base, '/o.mp4')
        const graph = g[g.indexOf('-filter_complex') + 1]!
        expect(graph).toContain('[0:v][1:v]overlay=0:0:eof_action=repeat')
        expect(graph).toContain(`xfade=transition=fade:duration=${END_FADE}:offset=${6 - END_FADE}`)
        expect(graph).toContain(`acrossfade=d=${END_FADE}`)
        expect(g.at(-1)).toBe('/o.mp4')
        expect(finishSeconds(base)).toBeCloseTo(6 + END_S - END_FADE)
    })

    test('an outro clip joins on a hard cut under the watermark, the end card fading in after it', () => {
        const g = finishArgs({ ...base, mark: '/c/mark.png', outro: { clip: '/c/outro.mp4', seconds: 4, audio: false } }, '/o.mp4')
        const graph = g[g.indexOf('-filter_complex') + 1]!
        expect(graph).toContain('[v0][v1]concat=n=2:v=1:a=0')
        expect(graph).toContain('anullsrc=r=48000:cl=stereo,atrim=duration=4[a1]')
        expect(graph).toContain(`offset=${6 + 4 - END_FADE}`)
    })

    test('a short that wears nothing and ends on nothing is the cut re-encoded alone', () => {
        const g = finishArgs({ ...base, wear: null, end: null }, '/o.mp4')
        expect(g.filter((x) => x === '-i')).toHaveLength(1)
        expect(g).toContain('[v0]')
    })
})

describe('film url', () => {
    test('a take of its own, keyed by the footage key on its words, a still when it says so', () => {
        const t = parseTrailer('trailer x\nshot a 3s\n  film url /play\nshot b 2s\n  film url /play still\n', {}).trailer
        const [clip, still] = t.shots.map((s) => s.film as TakeFilm)
        expect(isTake(clip!)).toBe(true)
        expect([takeIsStill(clip!), takeIsStill(still!)]).toEqual([false, true])
        expect(takeName(t.shots[0]!, clip!, t)).toBe(`${footageKey([FILM_VERSION, 0], recipeOf(clip!), [1920, 1080], 30, 4)}.mp4`)
        expect(takeName(t.shots[1]!, still!, t)).toEndWith('.png')
    })
})
