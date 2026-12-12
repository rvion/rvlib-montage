// `rvlib-montage thumbnail [recipe] [file|folder]`: a cut's start image (or end image) from a frame of a shot preview,
// made by a recipe and written beside the .trailer as `<stem>-thumbnail.jpg` (`<stem>-endcard.png`), then the line
// the cut's header takes. A flag wins over the recipe's field
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { host } from '../host.ts'
import { loadConfig } from '../config.ts'
import { lookOf } from '../look.ts'
import { LAYOUTS, makeThumbnail, PLACES, type KeptThumbnail, type Layout, type ThumbAsk } from './make.ts'
import type { Place } from './poster.ts'
import { BUILT_IN, defaultRecipe, keptOf, recipeMoment, recipeNamed, type ThumbnailRecipe } from './recipe.ts'

type Say = (line: string) => void
interface Where {
    root: string
    cwd: string
    say: Say
}

export interface ThumbnailFlags {
    recipe?: string
    file?: string
    shot?: string
    at?: string
    video?: string
    frame?: string
    crop?: string
    title?: string
    line?: string
    chip?: string
    badge?: string
    layout?: string
    place?: string
    wordmark?: string
    studio?: string
    tag?: string[]
    figure?: string[]
    out?: string
    plain?: boolean
    refilm?: boolean
}

const oneOf = <T extends string>(what: string, v: string, all: readonly T[]): T => {
    const x = all.find((a) => a === v)
    if (!x) throw new Error(`--${what}: ${all.join(', ')}, not ${v}`)
    return x
}

/** the recipes this project has, built-in and its own, one line each */
export function recipeLines(root: string): string[] {
    const own = loadConfig(root)?.thumbnails ?? {}
    return [...Object.entries(BUILT_IN).filter(([k]) => !(k in own)), ...Object.entries(own)].map(([k, r]) => `  ${k.padEnd(10)} ${recipeNamed(k, own)?.description ?? r.description ?? ''}`)
}

export async function thumbnailVerb(w: Where, f: ThumbnailFlags): Promise<number> {
    const b = await import('../build.ts')
    const file = b.trailerFile(f.file, w.root, w.cwd)
    const l = await b.load(file, w.root, { check: false, missing: 'skip' })
    if (!b.sayErrors(l, w.say, w.cwd)) return 1
    const own = loadConfig(w.root)?.thumbnails ?? {}
    const brand = await host().loadBrand(w.root)
    if (typeof brand === 'string') throw new b.Refused(brand)
    // a host's brand may keep the start of every thumbnail of the repo (a game's poster, its lettering and figures)
    const hostKept = brand && typeof brand === 'object' ? (brand as { thumbnail?: KeptThumbnail }).thumbnail : undefined
    const fallback = defaultRecipe(l.t, brand !== null, own)
    const name = f.recipe ?? (fallback === 'card' && hostKept?.layout === 'poster' ? 'poster' : fallback)
    const r: ThumbnailRecipe = recipeNamed(name, own) ?? (() => { throw new b.Refused(`no thumbnail recipe ${name}: ${[...new Set([...Object.keys(BUILT_IN), ...Object.keys(own)])].join(', ')}`) })()
    const makes = r.makes ?? 'thumbnail'
    const stem = basename(file).replace(/\.trailer$/, '')
    let video = f.video
    let at = f.at !== undefined ? Number(f.at) : undefined
    if (!video && !f.frame) {
        // the frame a shot preview shows: made again when the cut was saved after it
        const m = recipeMoment(l.t, { ...r, ...(f.shot ? { shot: f.shot } : {}), ...(at !== undefined ? { at } : {}) })
        at = m.at
        video = join(l.dir, 'out', `shot-${m.shot}.mp4`)
        if (f.refilm || !existsSync(video) || statSync(video).mtimeMs < statSync(file).mtimeMs) {
            w.say(`the preview of shot ${m.shot}, to take its frame at ${at} s`)
            await b.previewShot(l, m.shot, { refilm: null, final: false, say: w.say, cwd: w.cwd })
        }
    }
    const layout = f.plain ? 'plain' : (f.layout ?? r.layout ?? 'card')
    const look = typeof brand === 'object' && brand ? lookOf(brand, await host().identityLogo(w.root)) : null
    const logoFile = look?.logo ? resolve(w.root, look.logo) : null
    const wordmarkOf = (v: string | undefined): string | undefined => {
        if (v !== 'logo') return v
        if (!logoFile) throw new b.Refused(`recipe ${name} draws the brand's logo, and the brand names none (brand.look.logo in montage.config.ts)`)
        return logoFile
    }
    const ask: ThumbAsk = {
        ...(video ? { video, ...(at !== undefined ? { at } : {}) } : { frame: f.frame! }),
        ...(f.crop ?? r.crop ? { crop: f.crop ?? r.crop } : {}),
        out: f.out ?? join(l.dir, `${stem}-${makes === 'endcard' ? 'endcard.png' : 'thumbnail.jpg'}`),
        ...(layout === 'plain'
            ? { plain: true }
            : {
                  layout: oneOf<Layout>('layout', layout, LAYOUTS),
                  ...(f.title ?? r.title ? { title: f.title ?? r.title } : {}),
                  ...(f.line ? { line: f.line } : {}),
                  ...(f.chip ?? r.chip ? { chip: f.chip ?? r.chip } : {}),
                  ...(f.badge ? { badge: f.badge } : {}),
                  ...(f.place ? { place: oneOf<Place>('place', f.place, PLACES) } : {}),
                  ...(f.wordmark ? { wordmark: wordmarkOf(f.wordmark) } : {}),
                  ...(f.studio ? { studio: f.studio } : {}),
                  ...(f.tag?.length ? { tag: f.tag } : {}),
                  ...(f.figure?.length ? { figure: f.figure } : {}),
              }),
    }
    const kept = { ...hostKept, ...keptOf({ ...r, ...(r.wordmark ? { wordmark: wordmarkOf(r.wordmark) } : {}) }) }
    const guard = await host().guard(w.root)
    const t = await makeThumbnail(w.root, ask, {
        cwd: w.cwd,
        brand: typeof brand === 'object' ? brand : null,
        mark: logoFile && existsSync(logoFile) ? readFileSync(logoFile) : null,
        kept,
        check: guard ? (o) => guard({ texts: o.texts }) : undefined,
        scratch: join(host().cacheDir(w.root), 'thumbnail'),
    })
    const rel = relative(l.dir, t.file)
    w.say(`ok: ${relative(w.cwd, t.file)} (${Math.round(t.bytes / 1000)} KB, recipe ${name}${t.at !== null ? `, at ${t.at} s of ${basename(video ?? '')}` : ''})`)
    for (const n of t.notes) w.say(`note: ${n}`)
    const word = makes === 'endcard' ? l.t.endcard : l.t.thumbnail
    if (word?.file !== rel) w.say(`then write in the header of ${relative(w.cwd, file)}: ${makes} ${rel}`)
    return 0
}
