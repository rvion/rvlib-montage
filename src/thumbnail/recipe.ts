// thumbnail recipes: how a cut's start image (`thumbnail`) or end image (`endcard`) is made, by name. The built-in
// ones cover what projects do (a frame plain, a card beside the name, a poster over the world, the logo over a frame,
// an upright short's cover, the end frame); a project adds or reshapes its own under `thumbnails` in montage.config.ts.
// A recipe names a moment of the cut, the frame a shot preview shows there, and what is drawn on it. Pure
import { starts, total, upright, type Trailer } from '../grammar.ts'
import type { KeptThumbnail, Layout } from './make.ts'
import type { Place } from './poster.ts'

export interface ThumbnailRecipe {
    /** a built-in recipe this one starts from, its fields under these */
    from?: string
    /** `plain`: the frame as it is; `card`: the frame as a tilted card beside the words; `poster`: the frame fills the
     *  picture, the words over it */
    layout?: 'plain' | Layout
    /** the shot whose frame it is: `first` the first titled shot that films the product, `last` the cut's last frame */
    shot?: string
    /** seconds into the shot; default its middle, an upright cut's first frame, the last shot's final frame */
    at?: number
    /** `x,y,w,h` of the frame: pixels, or shares when every value is 1 or less */
    crop?: string
    title?: string
    line?: string
    chip?: string
    badge?: string
    place?: Place
    /** the name as a picture; `logo` the brand's logo */
    wordmark?: string
    studio?: string
    tags?: string[]
    /** cut outs on the free side, `<png>:flip` mirrored */
    figures?: string[]
    /** what it makes: the start image (the default) or the end image */
    makes?: 'thumbnail' | 'endcard'
    description?: string
}

/** the recipes every project has */
export const BUILT_IN: Readonly<Record<string, ThumbnailRecipe>> = {
    plain: { layout: 'plain', description: 'a frame of the product as it is, nothing drawn' },
    card: { layout: 'card', description: "a frame as a tilted card beside the brand's name and line" },
    poster: { layout: 'poster', place: 'left', description: 'the frame fills the picture, the name huge on one side' },
    logo: { layout: 'poster', place: 'center', wordmark: 'logo', description: "the brand's logo over a frame" },
    upright: { layout: 'plain', at: 0, description: "an upright short's cover: its first titled shot's first frame, as it is" },
    endcard: { layout: 'plain', shot: 'last', makes: 'endcard', description: "the end image: the cut's final frame, as it is" },
}

/** a recipe by name, a project's over a built-in of its `from`; null when neither has it */
export function recipeNamed(name: string, own: Readonly<Record<string, ThumbnailRecipe>> = {}): ThumbnailRecipe | null {
    const r = own[name] ?? BUILT_IN[name]
    if (!r) return null
    const base = r.from !== undefined ? (r.from === name && own[name] ? BUILT_IN[name] : recipeNamed(r.from, own)) : null
    if (r.from !== undefined && !base) throw new Error(`thumbnail recipe ${name}: from ${r.from}, no recipe of that name`)
    return { ...base, ...r }
}

/** the recipe a cut makes when none is named: the project's `default`, else an upright cut's cover, else a card when
 *  there is a brand to draw with, else the frame plain */
export function defaultRecipe(t: Pick<Trailer, 'size' | 'vertical'>, branded: boolean, own: Readonly<Record<string, ThumbnailRecipe>> = {}): string {
    if (own.default) return 'default'
    return upright(t) ? 'upright' : branded ? 'card' : 'plain'
}

/** the shot a moment of the cut falls in and the seconds into it: the frame a shot preview shows there */
export function shotAtMoment(t: Pick<Trailer, 'shots'>, at: number): { name: string; offset: number } {
    const st = starts(t)
    let i = 0
    while (i + 1 < t.shots.length && st[i + 1]! <= at) i++
    return { name: t.shots[i]?.name ?? '', offset: Math.max(0, at - (st[i] ?? 0)) }
}

/** a shot's middle to the millisecond, an upright cut's first frame */
const middle = (t: Pick<Trailer, 'size' | 'vertical'>, s: { length: number }): number => (upright(t) ? 0 : Math.round((s.length / 2) * 1000) / 1000)

/** the frame a recipe takes: a shot and the seconds into its preview */
export function recipeMoment(t: Pick<Trailer, 'shots' | 'size' | 'vertical' | 'fps'>, r: ThumbnailRecipe): { shot: string; at: number } {
    if (t.shots.length === 0) throw new Error('the cut has no shot to take a frame from')
    if (r.shot === 'last') {
        const last = t.shots.at(-1)!
        // half a frame before the last one starts: the seek keeps the first frame at or after it; before a fade out
        const end = total(t) - (last.cut.seconds > 0 ? last.cut.seconds : 0) - 1.5 / t.fps
        const m = shotAtMoment(t, Math.max(0, end))
        return { shot: m.name, at: r.at ?? Math.round(m.offset * 1000) / 1000 }
    }
    if (r.shot !== undefined && r.shot !== 'first') {
        const s = t.shots.find((x) => x.name === r.shot)
        if (!s) throw new Error(`no shot ${r.shot}: ${t.shots.map((x) => x.name).join(', ')}`)
        return { shot: s.name, at: r.at ?? middle(t, s) }
    }
    // the first titled shot that films the product (its words are the hook), else the first titled one, else the first
    const titled = t.shots.filter((x) => x.titles.length > 0)
    const s = titled.find((x) => x.film !== null && x.film.kind !== 'card' && x.film.kind !== 'image') ?? titled[0] ?? t.shots[0]!
    return { shot: s.name, at: r.at ?? middle(t, s) }
}

/** what a recipe keeps under the ask, for the drawing: its poster's parts and words */
export const keptOf = (r: ThumbnailRecipe): KeptThumbnail => ({
    ...(r.layout && r.layout !== 'plain' ? { layout: r.layout } : {}),
    ...(r.place ? { place: r.place } : {}),
    ...(r.wordmark ? { wordmark: r.wordmark } : {}),
    ...(r.figures ? { figures: r.figures } : {}),
    ...(r.studio ? { studio: r.studio } : {}),
    ...(r.tags ? { tags: r.tags } : {}),
    ...(r.line ? { line: r.line } : {}),
    ...(r.badge ? { badge: r.badge } : {}),
})
