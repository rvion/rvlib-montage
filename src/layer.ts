// a stage's layers as data: `film stage <ground>` draws its picture, `layer <thing> <words>` lines put things on it, in
// draw order. A value is a number or a TypeScript expression in braces over the shot's time `t`, its length `d` and
// the copy `i` (`each`); stage.ts compiles the expressions and draws. The one constraint a reader breaks first: this
// file parses only, it never draws, and the words it takes are the README's (The stage)

/** a number as written, or `{expr}`: an expression the stage evaluates on each picture */
export type Val = number | { expr: string; line: number }
/** a text or a path as written, or `{expr}` */
export type Text = string | { expr: string; line: number }

export const PAPER_THINGS = ['label', 'stamp', 'bubble', 'badge', 'note'] as const
export type PaperThing = (typeof PAPER_THINGS)[number]

export type Thing =
    /** a picture or an svg file; `cover`: scaled to fill the frame as a ground is; `fit`: scaled down into a box;
     *  `frame`: a paper border, its bottom wider (a print) */
    | { kind: 'image'; path: Text; cover: boolean; fit: [number, number] | null; frame: [number, number] | null; paper: string | null }
    /** a picture with an alpha drawn as a paper cut out: a white edge, its colour lifted; `bust` crops head and shoulders */
    | { kind: 'cutout'; path: Text; bust: boolean; edge: number; height: number; nudge: [Val, Val]; head: Val; lift?: Lift }
    /** words on paper, each its own shape: a torn label, an ink stamp, a speech bubble, a name badge, a post-it */
    | { kind: PaperThing; text: Text; size: number; font: string | null; weight: number | null; ink: string | null; paper: string | null; tail: 'left' | 'right'; head: string | null; pad: [number, number] | null }
    /** light rays turning about the layer's place */
    | { kind: 'rays'; color: string; spin: number; count: number }
    /** paper confetti: still, or falling from the layer's `at`; `round`: dots */
    | { kind: 'confetti'; count: number; seed: string; fall: number; size: [number, number]; colors: string[]; round: boolean }
    /** the whole frame in one colour, under the layer's alpha */
    | { kind: 'fill'; color: string }

/** a photo's subject lifted from its background before it is cut out (cutout.ts): by its name, else the main subject */
export interface Lift {
    subject: string | null
}

export const THINGS = ['image', 'cutout', ...PAPER_THINGS, 'rays', 'confetti', 'fill'] as const

export const ENTRANCES = ['pop', 'rise', 'drop', 'fade', 'slam', 'grow'] as const
export type Entrance = (typeof ENTRANCES)[number]
export const EXITS = ['fade', 'shrink', 'sink', 'fly'] as const
export type Exit = (typeof EXITS)[number]

export interface Layer {
    line: number
    thing: Thing
    /** a name another layer is put `on` */
    name: string | null
    /** the layer it rides: its place, turn and scale are the parent's, then its own */
    on: string | null
    /** copies, each with its own `i` from 0 */
    each: number
    pos: [Val, Val] | null
    /** the point of the thing at `pos`, 0 to 1 across and down: the middle by default */
    anchor: [number, number]
    scale: [Val, Val]
    rot: Val
    alpha: Val
    flip: boolean
    /** the seconds it appears and goes, from the shot's start */
    at: Val
    until: Val | null
    in: { kind: Entrance; seconds: number } | null
    out: { kind: Exit; seconds: number } | null
    /** degrees of jitter, a new angle each drawing at 12 a second, the cut out look */
    boil: Val
    /** a hop: its period in seconds and its height in pixels (0 for none) */
    hop: [Val, Val] | null
    /** how much of the thing shows from its left edge, 0 to 1 */
    reveal: Val
    /** a soft shadow under a picture: dx, dy, blur, opacity */
    shadow: [number, number, number, number] | null
    /** the seed of its jitter and its confetti, by default its line */
    seed: string
    /** only this rectangle of the frame shows it: x, y, w, h in pixels of the frame */
    clip: [number, number, number, number] | null
}

export interface LayerWord {
    text: string
    quoted: boolean
    /** a `{…}` word */
    code?: boolean
}

export class LayerError extends Error {}
const bad = (m: string): never => {
    throw new LayerError(m)
}

/** `{a},{b}` or `1,2` split at its top level commas */
export function splitTop(text: string): string[] {
    const out: string[] = []
    let depth = 0
    let cur = ''
    for (const c of text) {
        if (c === '{' || c === '(' || c === '[') depth++
        if (c === '}' || c === ')' || c === ']') depth--
        if (c === ',' && depth === 0) {
            out.push(cur)
            cur = ''
        } else cur += c
    }
    out.push(cur)
    return out
}

const isExpr = (s: string): boolean => s.startsWith('{') && s.endsWith('}')

function valOf(what: string, s: string | undefined, line: number): Val {
    if (s === undefined || s === '') return bad(`${what} wants a number or {expression}`)
    if (isExpr(s)) {
        const expr = s.slice(1, -1).trim()
        if (expr === '') bad(`${what}: the expression is empty`)
        return { expr, line }
    }
    const n = Number(s)
    if (!Number.isFinite(n)) return bad(`${what} wants a number or {expression}, got ${s}`)
    return n
}

function pairOf(what: string, w: LayerWord | undefined, line: number, one = false): [Val, Val] {
    if (!w || w.quoted) return bad(`${what} wants <a>,<b>${one ? ' or <a>' : ''}, each a number or {expression}`)
    const parts = splitTop(w.text)
    if (parts.length === 1 && one) {
        const v = valOf(what, parts[0], line)
        return [v, v]
    }
    if (parts.length !== 2) return bad(`${what} wants <a>,<b>${one ? ' or <a>' : ''}, got ${w.text}`)
    return [valOf(what, parts[0], line), valOf(what, parts[1], line)]
}

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
function colorOf(what: string, w: LayerWord | undefined): string {
    if (!w || w.quoted || !COLOR.test(w.text)) return bad(`${what} wants a colour, #rgb, #rrggbb or #rrggbbaa${w ? `, got ${w.text}` : ''}`)
    return w.text
}

function textOf(what: string, w: LayerWord | undefined, line: number): Text {
    if (!w) return bad(`${what} wants a quoted text or {expression}`)
    if (w.code || (!w.quoted && isExpr(w.text))) return valOf(what, w.text, line) as { expr: string; line: number }
    if (!w.quoted) return bad(`${what} wants a quoted text or {expression}, got ${w.text}`)
    return w.text
}

function pathOf(what: string, w: LayerWord | undefined, line: number): Text {
    if (!w || w.text.trim() === '') return bad(`${what} wants a file or {expression}`)
    if (!w.quoted && isExpr(w.text)) return valOf(what, w.text, line) as { expr: string; line: number }
    if (!w.quoted && /\s/.test(w.text)) bad(`${what} wants a file, got ${w.text}`)
    return w.text
}

function numOf(what: string, w: LayerWord | undefined, lo: number, hi: number): number {
    const n = w && !w.quoted ? Number(w.text) : Number.NaN
    if (!Number.isFinite(n) || n < lo || n > hi) return bad(`${what} wants a number from ${lo} to ${hi}${w ? `, got ${w.text}` : ''}`)
    return n
}

/** what a layer line's thing reads before its own words, and the words left */
function thingOf(ws: LayerWord[], line: number): { thing: Thing; rest: LayerWord[] } {
    const kind = ws[0] && !ws[0].quoted ? ws[0].text : ''
    if (!(THINGS as readonly string[]).includes(kind)) return bad(`layer wants a thing first: ${THINGS.join(', ')}${kind ? `, got ${kind}` : ''}`)
    const own = (words: Record<string, (w: LayerWord | undefined, k: string) => unknown>, flags: string[], from: number): { got: Record<string, unknown>; rest: LayerWord[] } => {
        const got: Record<string, unknown> = {}
        const rest: LayerWord[] = []
        for (let i = from; i < ws.length; i++) {
            const k = ws[i]!
            if (!k.quoted && flags.includes(k.text)) got[k.text] = true
            else if (!k.quoted && words[k.text]) {
                if (k.text in got) bad(`layer ${kind}: ${k.text} given twice`)
                got[k.text] = words[k.text]!(ws[++i], `layer ${kind} ${k.text}`)
            } else rest.push(k)
        }
        return { got, rest }
    }
    switch (kind) {
        case 'image': {
            const path = pathOf('layer image', ws[1], line)
            const box = (w: LayerWord | undefined, k: string): [number, number] => {
                const m = /^(\d+)x(\d+)$/.exec(w?.text ?? '')
                return m ? [Number(m[1]), Number(m[2])] : bad(`${k} wants WxH in pixels`)
            }
            const { got, rest } = own(
                {
                    fit: box,
                    frame: (w, k) => {
                        const p = (w?.text ?? '').split(',').map(Number)
                        return (p.length === 1 || p.length === 2) && p.every((x) => Number.isFinite(x) && x >= 0 && x <= 400) ? [p[0]!, p[1] ?? p[0]!] : bad(`${k} wants <px>[,<bottom px>]`)
                    },
                    paper: (w, k) => colorOf(k, w),
                },
                ['cover'],
                2,
            )
            if (got.cover && (got.fit || got.frame)) bad('layer image: cover fills the frame; fit and frame size a picture of its own')
            return { thing: { kind, path, cover: got.cover === true, fit: (got.fit as [number, number]) ?? null, frame: (got.frame as [number, number]) ?? null, paper: (got.paper as string) ?? null }, rest }
        }
        case 'cutout': {
            const path = pathOf('layer cutout', ws[1], line)
            const { got, rest } = own(
                {
                    edge: (w, k) => numOf(k, w, 0, 60),
                    height: (w, k) => numOf(k, w, 16, 4000),
                    nudge: (w, k) => pairOf(k, w, line),
                    head: (w, k) => valOf(k, w?.text, line),
                    subject: (w, k) => (w?.quoted && w.text.trim() ? w.text : bad(`${k} wants the subject's name in quotes, "the dog"`)),
                },
                ['bust', 'lift'],
                2,
            )
            if ((got.nudge || got.head) && !got.bust) bad('layer cutout: nudge and head move a bust\'s crop: write bust too')
            if (got.subject && !got.lift) bad('layer cutout: subject names what lift cuts out of a photo: write lift too')
            if (got.lift && typeof path !== 'string') bad('layer cutout lift: the photo is a file, never an expression (each lifted photo is made once)')
            const lift = got.lift ? { lift: { subject: (got.subject as string) ?? null } } : {}
            return { thing: { kind, path, bust: got.bust === true, edge: (got.edge as number) ?? 6, height: (got.height as number) ?? 520, nudge: (got.nudge as [Val, Val]) ?? [0, 0], head: (got.head as Val) ?? 1, ...lift }, rest }
        }
        case 'label':
        case 'stamp':
        case 'bubble':
        case 'badge':
        case 'note': {
            const text = textOf(`layer ${kind}`, ws[1], line)
            const { got, rest } = own(
                {
                    size: (w, k) => numOf(k, w, 6, 600),
                    font: (w, k) => (w && w.text.trim() ? w.text : bad(`${k} wants a font family, "Marker Felt"`)),
                    weight: (w, k) => numOf(k, w, 100, 900),
                    ink: (w, k) => colorOf(k, w),
                    paper: (w, k) => colorOf(k, w),
                    tail: (w, k) => (w?.text === 'left' || w?.text === 'right' ? w.text : bad(`${k} wants left|right`)),
                    head: (w, k) => (w?.quoted ? w.text : bad(`${k} wants a quoted word, "HELLO"`)),
                    pad: (w, k) => {
                        const p = (w?.text ?? '').split(',').map(Number)
                        return p.length === 2 && p.every((x) => Number.isFinite(x) && x >= 0 && x <= 400) ? p : bad(`${k} wants <x>,<y> in pixels`)
                    },
                },
                [],
                2,
            )
            if (got.pad && kind !== 'label') bad(`layer ${kind}: pad is a label's`)
            if (got.tail && kind !== 'bubble') bad(`layer ${kind}: tail is a bubble's`)
            if (got.head && kind !== 'badge') bad(`layer ${kind}: head is a badge's`)
            const thing: Thing = {
                kind,
                text,
                size: (got.size as number) ?? DEFAULT_SIZE[kind],
                font: (got.font as string) ?? null,
                weight: (got.weight as number) ?? null,
                ink: (got.ink as string) ?? null,
                paper: (got.paper as string) ?? null,
                tail: (got.tail as 'left' | 'right') ?? 'left',
                head: (got.head as string) ?? null,
                pad: (got.pad as [number, number]) ?? null,
            }
            return { thing, rest }
        }
        case 'rays': {
            const { got, rest } = own({ color: (w, k) => colorOf(k, w), spin: (w, k) => numOf(k, w, -20, 20), count: (w, k) => numOf(k, w, 2, 64) }, [], 1)
            return { thing: { kind, color: (got.color as string) ?? '#ffeca0', spin: (got.spin as number) ?? 0.15, count: (got.count as number) ?? 16 }, rest }
        }
        case 'confetti': {
            const { got, rest } = own(
                {
                    count: (w, k) => numOf(k, w, 1, 2000),
                    seed: (w, k) => (w && !w.quoted ? w.text : bad(`${k} wants a word`)),
                    fall: (w, k) => numOf(k, w, 0, 5000),
                    size: (w, k) => {
                        const p = (w?.text ?? '').split(',').map(Number)
                        return p.length === 2 && p.every((x) => Number.isFinite(x) && x > 0) ? p : bad(`${k} wants <min>,<max> in pixels`)
                    },
                    colors: (w, k) => {
                        const c = (w?.text ?? '').split(',')
                        return c.length > 0 && c.every((x) => COLOR.test(x)) ? c : bad(`${k} wants colours, #e6463c,#3c78d2`)
                    },
                },
                ['round'],
                1,
            )
            return {
                thing: { kind, count: (got.count as number) ?? 110, seed: (got.seed as string) ?? `${line}`, fall: (got.fall as number) ?? 0, size: (got.size as [number, number]) ?? [10, 20], colors: (got.colors as string[]) ?? CONFETTI, round: got.round === true },
                rest,
            }
        }
        case 'fill':
            return { thing: { kind, color: colorOf('layer fill', ws[1]) }, rest: ws.slice(2) }
    }
    return bad(`layer: unknown thing ${kind}`)
}

/** the paper colours confetti takes by default */
export const CONFETTI = ['#e6463c', '#3c78d2', '#fabe32', '#46aa64', '#a05ac8', '#f58232']

export const DEFAULT_SIZE: Record<PaperThing, number> = { label: 56, stamp: 110, bubble: 52, badge: 34, note: 58 }

/** what `said("<words>")` looks like inside an expression, its words captured: the second a voice of the shot starts
 *  saying them (sound/word-times.ts) */
export const SAID_CALL = /\bsaid\(\s*(?:"([^"]*)"|'([^']*)')\s*\)/g

/** a `layer` line's words, after `layer`; `time` reads a time word of the language, and for `at` and `until` (`beat`)
 *  quoted words a voice says */
export function layerLine(ws: LayerWord[], line: number, time: (what: string, w: LayerWord | undefined, beat?: 'at' | 'until') => number): Layer {
    const { thing, rest } = thingOf(ws, line)
    const timeOf = (what: string, w: LayerWord | undefined, beat: 'at' | 'until'): Val => (w && !w.quoted && isExpr(w.text) ? valOf(what, w.text, line) : time(what, w, beat))
    const l: Layer = {
        line,
        thing,
        name: null,
        on: null,
        each: 1,
        pos: null,
        anchor: [0.5, 0.5],
        scale: [1, 1],
        rot: 0,
        alpha: 1,
        flip: false,
        at: 0,
        until: null,
        in: null,
        out: null,
        boil: 0,
        hop: null,
        reveal: 1,
        shadow: null,
        seed: `${line}`,
        clip: null,
    }
    const seen = new Set<string>()
    for (let i = 0; i < rest.length; i++) {
        const k = rest[i]!
        if (k.quoted) bad(`layer: a quoted text "${k.text}" where a word was expected`)
        if (seen.has(k.text)) bad(`layer: ${k.text} given twice`)
        seen.add(k.text)
        const v = (): LayerWord | undefined => rest[++i]
        const what = `layer ${k.text}`
        switch (k.text) {
            case 'pos':
                l.pos = pairOf(what, v(), line)
                break
            case 'anchor': {
                const [a, b] = pairOf(what, v(), line)
                if (typeof a !== 'number' || typeof b !== 'number') bad(`${what} wants two numbers, 0 to 1`)
                l.anchor = [a as number, b as number]
                break
            }
            case 'scale':
                l.scale = pairOf(what, v(), line, true)
                break
            case 'rot':
                l.rot = valOf(what, v()?.text, line)
                break
            case 'alpha':
                l.alpha = valOf(what, v()?.text, line)
                break
            case 'boil':
                l.boil = valOf(what, v()?.text, line)
                break
            case 'reveal':
                l.reveal = valOf(what, v()?.text, line)
                break
            case 'hop':
                l.hop = pairOf(what, v(), line)
                break
            case 'flip':
                l.flip = true
                break
            case 'at':
                l.at = timeOf(what, v(), 'at')
                break
            case 'until':
                l.until = timeOf(what, v(), 'until')
                break
            case 'in':
            case 'out': {
                const kind = v()
                const list: readonly string[] = k.text === 'in' ? ENTRANCES : EXITS
                if (!kind || kind.quoted || !list.includes(kind.text)) bad(`${what} wants ${list.join('|')} and a time${kind ? `, got ${kind.text}` : ''}`)
                const seconds = time(what, v())
                if (k.text === 'in') l.in = { kind: kind!.text as Entrance, seconds }
                else l.out = { kind: kind!.text as Exit, seconds }
                break
            }
            case 'each':
                l.each = numOf(what, v(), 1, 5000)
                if (!Number.isInteger(l.each)) bad(`${what} wants a whole number`)
                break
            case 'name':
            case 'on': {
                const w = v()
                if (!w || w.quoted || !/^[a-z][a-z0-9-]*$/.test(w.text)) bad(`${what} wants a name, a-z 0-9 -`)
                if (k.text === 'name') l.name = w!.text
                else l.on = w!.text
                break
            }
            case 'seed': {
                const w = v()
                if (!w || w.quoted) bad(`${what} wants a word`)
                l.seed = w!.text
                break
            }
            case 'clip': {
                const p = (v()?.text ?? '').split(',').map(Number)
                if (p.length !== 4 || p.some((x) => !Number.isFinite(x))) bad(`${what} wants <x>,<y>,<w>,<h> in pixels of the frame`)
                l.clip = p as [number, number, number, number]
                break
            }
            case 'shadow': {
                // a bare shadow takes the paper look's: 9,11 down right, a blur of 7, 38 % opacity
                const w = rest[i + 1]
                if (w && !w.quoted && /^-?\d/.test(w.text)) {
                    const p = splitTop(w.text).map(Number)
                    if (p.length !== 4 || p.some((x) => !Number.isFinite(x))) bad(`${what} wants <dx>,<dy>,<blur>,<opacity> or nothing`)
                    l.shadow = p as [number, number, number, number]
                    i++
                } else l.shadow = [9, 11, 7, 0.38]
                break
            }
            default:
                bad(`layer ${thing.kind}: unknown word ${k.text} (pos, anchor, scale, rot, alpha, flip, at, until, in, out, boil, hop, reveal, shadow, each, name, on, seed, clip)`)
        }
    }
    if (l.out && l.until === null) bad('layer: out needs until, the time it is gone')
    return l
}

/** every expression of a layer, in a fixed order: the stage compiles them in this order */
export function layerExprs(l: Layer): { key: string; expr: string; line: number }[] {
    const out: { key: string; expr: string; line: number }[] = []
    const add = (key: string, v: Val | Text | null | undefined): void => {
        if (v !== null && v !== undefined && typeof v === 'object') out.push({ key, expr: v.expr, line: v.line })
    }
    if ('path' in l.thing) add('path', l.thing.path)
    if (l.thing.kind === 'cutout') {
        add('nudgeX', l.thing.nudge[0])
        add('nudgeY', l.thing.nudge[1])
        add('head', l.thing.head)
    }
    if ('text' in l.thing) add('text', l.thing.text)
    add('x', l.pos?.[0])
    add('y', l.pos?.[1])
    add('sx', l.scale[0])
    add('sy', l.scale[1])
    add('rot', l.rot)
    add('alpha', l.alpha)
    add('at', l.at)
    add('until', l.until)
    add('boil', l.boil)
    add('hopP', l.hop?.[0])
    add('hopA', l.hop?.[1])
    add('reveal', l.reveal)
    return out
}

/** the files a layer reads as written, its expressions left to the stage */
export const layerFiles = (l: Layer): string[] => ('path' in l.thing && typeof l.thing.path === 'string' ? [l.thing.path] : [])
