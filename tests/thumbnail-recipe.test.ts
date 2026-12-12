// thumbnail recipes as values: a project's recipe over a built-in, the default a cut makes, the frame each takes
import { describe, expect, test } from 'bun:test'
import { defaultRecipe, recipeMoment, recipeNamed } from '../src/thumbnail/recipe.ts'
import type { Trailer } from '../src/grammar.ts'

const shot = (name: string, length: number, film: string | null, titled: boolean, cut = 0) => ({ name, length, film: film ? { kind: film } : null, titles: titled ? [{}] : [], cut: { seconds: cut } })
const cut = (shots: ReturnType<typeof shot>[], size: [number, number] = [1280, 720]) => ({ shots, size, vertical: null, fps: 30 }) as unknown as Pick<Trailer, 'shots' | 'size' | 'vertical' | 'fps'>

describe('thumbnail recipes', () => {
    test("a project's recipe starts from a built-in, its fields winning; an unknown base is an error", () => {
        const own = { default: { from: 'card', shot: 'panel', chip: 'bun add x' }, endcard: { from: 'endcard', at: 1 }, bad: { from: 'nope' } }
        expect(recipeNamed('default', own)).toEqual({ layout: 'card', description: "a frame as a tilted card beside the brand's name and line", from: 'card', shot: 'panel', chip: 'bun add x' })
        expect(recipeNamed('endcard', own)?.makes).toBe('endcard')
        expect(recipeNamed('logo')?.wordmark).toBe('logo')
        expect(recipeNamed('ghost')).toBeNull()
        expect(() => recipeNamed('bad', own)).toThrow('from nope, no recipe of that name')
    })

    test('the default: the project its own, an upright cut its cover, a brand its card, else the frame plain', () => {
        const c = cut([shot('a', 2, 'run', true)])
        expect(defaultRecipe(c, true, { default: {} })).toBe('default')
        expect(defaultRecipe(cut([], [1080, 1920]), true)).toBe('upright')
        expect(defaultRecipe(c, true)).toBe('card')
        expect(defaultRecipe(c, false)).toBe('plain')
    })

    test('the frame: the first titled product shot at its middle, a named shot, the last frame before a fade', () => {
        const c = cut([shot('logo', 2, 'card', true), shot('demo', 4, 'run', true, 0.5), shot('end', 3, 'card', false, 1)])
        expect(recipeMoment(c, {})).toEqual({ shot: 'demo', at: 2 })
        expect(recipeMoment(c, { shot: 'end', at: 0.5 })).toEqual({ shot: 'end', at: 0.5 })
        // the cut ends at 2 + 3.5 + 3 = 8.5 s, its last cut a 1 s fade: the frame at 7.5 s less half a frame, 2 s into end
        expect(recipeMoment(c, { shot: 'last' })).toEqual({ shot: 'end', at: 1.95 })
        expect(() => recipeMoment(c, { shot: 'ghost' })).toThrow('no shot ghost: logo, demo, end')
    })
})
