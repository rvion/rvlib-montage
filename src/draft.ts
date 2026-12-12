// a cut's draft (`sk trailer --draft`): the same cut, smaller and quicker, to judge its beats. It reads every take the
// cut has filmed as it is and films a missing one small, under a key of its own (a take's key holds its size), so a
// draft take never stands in a full build or a kept version. Its rate stays the cut's: every take decodes each of its
// frames anyway, and a rate converted down made the stitch slower (8.3 s at 30 fps, 11.9 s at 15 on a 74 s cut). Its
// sound is the cut's own mix, its pieces render under `<name>-draft-<section>`, its mp4 is `out/<name>-draft.mp4`
import { type Refilm, type Take, takesToFilm, type World } from './plan.ts'
import type { Trailer } from './grammar.ts'

/** how a draft is smaller than its cut: each side scaled */
export interface Draft {
    scale: number
}

export const DRAFT: Draft = { scale: 0.5 }

/** the name a draft's pieces, takes and mp4 go under */
export const draftName = (name: string): string => `${name}-draft`

/** the cut as its draft draws it: its size scaled (even sides, as H.264 takes), its own name */
export function draftOf<T extends Pick<Trailer, 'name' | 'size'>>(t: T, d: Draft = DRAFT): T {
    const even = (x: number): number => Math.max(2, 2 * Math.round((x * d.scale) / 2))
    return { ...t, name: draftName(t.name), size: [even(t.size[0]), even(t.size[1])] }
}

/** the takes a draft reads: the cut's own wherever it has one the build would not film again, else the draft's */
export function draftTakes(full: readonly Take[], small: readonly Take[], world: World, refilm: Refilm): Take[] {
    return full.map((tk, i) => (takesToFilm([tk], world, refilm).length === 0 ? tk : small[i]!))
}
