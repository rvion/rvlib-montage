// the owner's own takes of a trailer's lines (wiki tools/trailer/trailer-sound.md, Your own voice): one take a text,
// `.shipkit/voice/takes/<voice>/<key>.<ext>` with `<key>.txt`, the words he read, beside it. A line's key is its
// words alone (audio tags dropped, spaces folded, case folded), so the same words in two shots or two cuts ask for one
// take, and a cut edited around a line never asks for it again
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { host } from '../host.ts'

/** the audio a browser records or a file brings: the first found is the take */
export const TAKE_EXTS = ['webm', 'ogg', 'm4a', 'mp4', 'wav', 'mp3', 'flac'] as const
export type TakeExt = (typeof TAKE_EXTS)[number]

export const takesDir = (root: string, voice: string): string => join(host().voiceDir(root), 'takes', voice)

/** the words a take is of: tags (`[excited]`) are a direction, never words */
export const takeWords = (text: string): string => text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()

export const takeKey = (text: string): string => new Bun.CryptoHasher('sha1').update(takeWords(text).toLowerCase()).digest('hex').slice(0, 12)

/** how he edited a take on the page, kept beside it as `<key>.json`; a new recording starts with none:
 *  `offset`: where the recording's own 0 sits on the line's time, in seconds (the line starts at 0, so a negative
 *  offset cuts the recording's head, a positive one plays silence first); null: at its first sound, as it was trimmed
 *  `mask`: ranges of the recording's own seconds played silent (a tongue click, a breath) */
export type TakeEdit = { offset: number | null; mask: [number, number][] }
export const OFFSET_LIMIT = 5

/** the take of these words, repo relative, with its mtime and its edit; null when he has not recorded it */
export function takeOf(root: string, voice: string, text: string): ({ path: string; mtime: number } & TakeEdit) | null {
    const dir = takesDir(root, voice)
    if (!existsSync(dir)) return null
    const key = takeKey(text)
    for (const ext of TAKE_EXTS) {
        const f = join(dir, `${key}.${ext}`)
        if (existsSync(f)) return { path: relative(root, join(host().voiceDir(root), 'takes', voice, `${key}.${ext}`)), mtime: statSync(f).mtimeMs, ...editOf(join(dir, `${key}.json`)) }
    }
    return null
}

function editOf(file: string): TakeEdit {
    if (!existsSync(file)) return { offset: null, mask: [] }
    return cleanEdit(JSON.parse(readFileSync(file, 'utf8')))
}

/** an edit as it is kept: the offset within OFFSET_LIMIT, the mask's ranges ordered, merged and at least 5 ms long,
 *  every number to the millisecond */
export function cleanEdit(v: unknown): TakeEdit {
    const o = v as { offset?: unknown; mask?: unknown } | null
    const ms = (n: number): number => Math.round(n * 1000) / 1000
    const offset = typeof o?.offset === 'number' && Number.isFinite(o.offset) ? ms(Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, o.offset))) : null
    const ranges = (Array.isArray(o?.mask) ? o.mask : [])
        .flatMap((r: unknown) => (Array.isArray(r) && typeof r[0] === 'number' && typeof r[1] === 'number' && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? [[ms(Math.max(0, Math.min(r[0], r[1]))), ms(Math.max(r[0], r[1]))] as [number, number]] : []))
        .sort((a, b) => a[0] - b[0])
    const mask: [number, number][] = []
    for (const r of ranges) {
        const last = mask.at(-1)
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
        else mask.push([r[0], r[1]])
    }
    return { offset, mask: mask.filter(([a, b]) => b - a >= 0.005) }
}

/** the take's edit set; none left removes the file */
export function setTakeEdit(root: string, voice: string, text: string, edit: unknown): TakeEdit {
    if (!takeOf(root, voice, text)) throw new Error('no take of these words to edit')
    const e = cleanEdit(edit)
    const file = join(takesDir(root, voice), `${takeKey(text)}.json`)
    if (e.offset === null && e.mask.length === 0) rmSync(file, { force: true })
    else writeFileSync(file, `${JSON.stringify(e)}\n`)
    return e
}

/** his take of these words kept, the one before it replaced */
export function writeTake(root: string, voice: string, text: string, bytes: Uint8Array, ext: TakeExt): string {
    if (bytes.byteLength < 1000) throw new Error(`a take of ${bytes.byteLength} bytes is no recording`)
    dropTake(root, voice, text)
    const dir = takesDir(root, voice)
    mkdirSync(dir, { recursive: true })
    const key = takeKey(text)
    writeFileSync(join(dir, `${key}.${ext}`), bytes)
    writeFileSync(join(dir, `${key}.txt`), `${takeWords(text)}\n`)
    return join(dir, `${key}.${ext}`)
}

export function dropTake(root: string, voice: string, text: string): boolean {
    const dir = takesDir(root, voice)
    if (!existsSync(dir)) return false
    const key = takeKey(text)
    const gone = readdirSync(dir).filter((f) => f.startsWith(`${key}.`))
    for (const f of gone) rmSync(join(dir, f), { force: true })
    return gone.some((f) => !f.endsWith('.txt') && !f.endsWith('.json'))
}
