// THE loader of @napi-rs/canvas for the engine. The package scans every system font when it loads (about
// 100 ms of CPU a process), and most processes that draw put no text on the picture (an icon, a plate, a resize). It
// loads here with the scan held back, and the same scan runs at the first act that needs the machine's fonts: a text
// drawn or measured, a family looked up, an svg decoded (its <text>), an svg's text made a path. The scan is the
// package's own call with the package's own folders, so a picture with text is the same bytes as before.
//
// The one constraint a reader breaks first: a module that draws imports the package through `canvasLib()` (types may
// come from the package itself). A module that requires the package on its own, loaded first, scans at its load, and
// one loaded after gets this copy with the scan still held back until one of the acts above.
import { homedir, platform } from 'os'
import { join } from 'path'

export type CanvasLib = typeof import('@napi-rs/canvas')

const FLAG = 'DISABLE_SYSTEM_FONTS_LOAD'

let lib: CanvasLib | null = null
let fontsOn = false

/** the folders the package's own load hands its scan, beside the system's own */
const userFontDirs = (): string[] => {
    const home = homedir()
    return { win32: [join(home, 'AppData', 'Local', 'Microsoft', 'Windows', 'Fonts')], darwin: ['/Library/Fonts', join(home, 'Library', 'Fonts')], linux: [join('usr', 'local', 'share', 'fonts'), join(home, '.fonts')] }[platform() as string] ?? []
}

/** the machine's fonts, scanned once: a no-op once done, or when the process asked for none (the flag set before) */
export function systemFonts(): void {
    if (fontsOn || lib == null) return
    fontsOn = true
    ;(lib.GlobalFonts as unknown as { enableSystemFonts(dirs: string[]): void }).enableSystemFonts(userFontDirs())
}

/** whether the machine's fonts are scanned in this process: for a test of the deferral */
export const systemFontsScanned = (): boolean => fontsOn

/** a method of `owner` that calls `need` before it runs; a method the package no longer has fails the load, never a
 *  text drawn with no fonts */
function before(owner: Record<string, unknown>, name: string, need: () => void): void {
    const f = owner[name]
    if (typeof f !== 'function') throw new Error(`canvas-lib: the canvas package has no ${name}: its font scan can no longer wait for text (rvlib-montage src/util/canvas-lib.ts)`)
    owner[name] = function (this: unknown, ...a: unknown[]): unknown {
        need()
        return (f as (...x: unknown[]) => unknown).apply(this, a)
    }
}

/** an image source that is an svg: a path, a url or the bytes or text of one */
export const isSvg = (v: unknown): boolean => {
    if (v instanceof URL) return /\.svg$/i.test(v.pathname)
    if (typeof v === 'string') return /\.svg(\?.*)?$/i.test(v) || v.trimStart().startsWith('<')
    if (v instanceof Uint8Array) {
        let i = 0
        while (i < v.length && i < 64 && (v[i] === 0x20 || v[i] === 0x0a || v[i] === 0x0d || v[i] === 0x09 || v[i] === 0xef || v[i] === 0xbb || v[i] === 0xbf)) i++
        return v[i] === 0x3c
    }
    return false
}

/** every act of `m` that needs the machine's fonts calls `need` first: a text drawn or measured, a family looked up
 *  (has and families read getFamilies), an svg decoded or its text made a path */
export function deferScan(m: CanvasLib, need: () => void): void {
    const ctx = Object.getPrototypeOf(m.createCanvas(1, 1).getContext('2d')) as Record<string, unknown>
    for (const n of ['fillText', 'strokeText', 'measureText']) before(ctx, n, need)
    before(m.GlobalFonts as unknown as Record<string, unknown>, 'getFamilies', need)
    const src = Object.getOwnPropertyDescriptor(m.Image.prototype, 'src')
    if (src?.set == null) throw new Error('canvas-lib: the canvas package has no Image src setter: its font scan can no longer wait for an svg (rvlib-montage src/util/canvas-lib.ts)')
    Object.defineProperty(m.Image.prototype, 'src', { ...src, set(this: unknown, v: unknown) { if (isSvg(v)) need(); src.set!.call(this, v) } })
    const out = m as unknown as Record<string, unknown>
    const load = m.loadImage as (...a: unknown[]) => unknown
    const convert = m.convertSVGTextToPath as (...a: unknown[]) => unknown
    out['loadImage'] = (...a: unknown[]): unknown => {
        if (isSvg(a[0])) need()
        return load(...a)
    }
    out['convertSVGTextToPath'] = (...a: unknown[]): unknown => {
        need()
        return convert(...a)
    }
}

/** the canvas package, loaded at the first call with its font scan held back until text needs it */
export function canvasLib(): CanvasLib {
    if (lib != null) return lib
    // loaded already (a module that requires it on its own): its load scanned, unless the process asked for none
    const loaded = require.cache[require.resolve('@napi-rs/canvas')] != null
    // the process asked for no system fonts: the package honours it, and so does the deferral
    if (process.env[FLAG] || loaded) {
        fontsOn = true
        return (lib = require('@napi-rs/canvas') as CanvasLib)
    }
    process.env[FLAG] = '1'
    try {
        lib = require('@napi-rs/canvas') as CanvasLib
    } finally {
        // a child of this process draws with its own fonts
        delete process.env[FLAG]
    }
    // a host that routes every copy of the package to its own hands a module namespace, which takes no patch: the
    // machine's fonts are scanned now, once
    if ((lib as unknown as Record<symbol, unknown>)[Symbol.toStringTag] === 'Module') {
        systemFonts()
        return lib
    }
    deferScan(lib, systemFonts)
    return lib
}

/** the package's createCanvas and loadImage, loaded at their first call */
export const createCanvas = ((...a: Parameters<CanvasLib['createCanvas']>) => canvasLib().createCanvas(...a)) as CanvasLib['createCanvas']
export const loadImage = ((...a: Parameters<CanvasLib['loadImage']>) => canvasLib().loadImage(...a)) as CanvasLib['loadImage']
