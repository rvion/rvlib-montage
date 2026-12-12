// a title's face: a font file of the repo, or a Google Fonts family fetched once per weight into the machine's cache
// (every repo shares it). Each face is drawn under a name of its own, and one that does not register fails loud: a
// title never falls back to another face in silence
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite } from './util/atomic-write.ts'
import { slugOf } from './util/slug.ts'
import { canvasLib } from './util/canvas-lib.ts'
import { host } from './host.ts'

/** the canvas's fonts, loaded at the first font asked: the package's entry reaches this file (assets/kits/identity-kit.ts),
 *  and a server that imports the entry draws nothing */
const fonts = (): typeof import('@napi-rs/canvas').GlobalFonts => canvasLib().GlobalFonts

/** a `font` word that names a file; any other names a Google Fonts family */
export const isFontFile = (w: string): boolean => /\.(ttf|otf|woff2?)$/i.test(w)

export const fontCache = (): string => host().fontCache()


/** where a Google Fonts family at a weight is kept */
export const googleFile = (family: string, weight: number): string => join(fontCache(), `${slugOf(family)}-${weight}.ttf`)

/** a Google Fonts family at a weight, fetched when the cache lacks it: the css answer names a truetype file to a plain
 *  agent */
export async function googleFont(family: string, weight: number): Promise<string> {
    const file = googleFile(family, weight)
    if (existsSync(file)) return file
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replaceAll('%20', '+')}:wght@${weight}`
    // a network that hangs fails the command in seconds, never stalls it
    const css = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    if (!css.ok) throw new Error(`font "${family}" weight ${weight}: Google Fonts has no such family at that weight (HTTP ${css.status}); check its name and weights on fonts.google.com, or name a font file of the repo (.ttf .otf .woff .woff2)`)
    const src = /url\((https:[^)]+)\)/.exec(await css.text())?.[1]
    if (!src) throw new Error(`font "${family}" weight ${weight}: Google Fonts answered with no font file (${url})`)
    const got = await fetch(src, { signal: AbortSignal.timeout(30_000) })
    if (!got.ok) throw new Error(`font "${family}" weight ${weight}: its file did not download (HTTP ${got.status}, ${src})`)
    mkdirSync(fontCache(), { recursive: true })
    atomicWrite(file, new Uint8Array(await got.arrayBuffer()))
    return file
}

const registered = new Map<string, string>()

/** the name a face file is drawn under, its own: two files never share a family, and a file that does not load fails */
export function registerFont(abs: string): string {
    const had = registered.get(abs)
    if (had) return had
    if (!existsSync(abs)) throw new Error(`the font file ${abs} is missing`)
    const name = `F${new Bun.CryptoHasher('sha1').update(abs).digest('hex').slice(0, 12)}`
    fonts().registerFromPath(abs, name)
    if (!fonts().has(name)) throw new Error(`the font file ${abs} does not load: a .ttf, .otf, .woff or .woff2 face`)
    registered.set(abs, name)
    return name
}

/** a family the machine draws, never a stand in: a name it lacks fails loud */
export function hasFamily(family: string): boolean {
    return family.split(',').some((f) => fonts().has(f.trim().replace(/^["']|["']$/g, '')))
}
