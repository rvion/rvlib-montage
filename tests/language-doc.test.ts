// the guard between the code and its reference: every word the parser reads has its line in src/language.ts, every
// example there parses, and the README's written parts are what src/language.ts writes now (bun scripts/language.ts)
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CORE_FILMS, CUT_KINDS, type CutKind, type FilmVerb, LOOK_COLOURS, parseTrailer, TITLE_STYLES } from '../src/grammar.ts'
import * as L from '../src/language.ts'
import { ENTRANCES, EXITS, THINGS } from '../src/layer.ts'
import { MOVES, type MoveKind } from '../src/motion.ts'
import { scoreModule } from '../src/score/score.ts'
import { INST, KIT } from '../src/score/palette.ts'
import { WORD_TYPES } from '../src/words.ts'

const ROOT = join(import.meta.dir, '..')
const FIX = 'run bun scripts/language.ts after a line in src/language.ts'

/** the words a parser source dispatches on: its `case '<word>':` labels and its `head.text === '<word>'` tests */
export function dispatchedWords(source: string): string[] {
    const out = new Set<string>()
    for (const m of source.matchAll(/\bcase '([a-z][a-z0-9-]*)':/g)) out.add(m[1]!)
    for (const m of source.matchAll(/\bhead\.text === '([a-z][a-z0-9-]*)'/g)) out.add(m[1]!)
    return [...out].sort()
}

/** the line words that have a line in the reference */
const documented = new Set([...Object.keys(L.HEADER), ...Object.keys(L.SECTION), ...Object.keys(L.SHOT), ...Object.keys(L.FILMS)])

/** the words of `words` with no line in `docs` */
const missing = (words: Iterable<string>, docs: object): string[] => [...words].filter((w) => !Object.hasOwn(docs, w))

/** the option words a line takes, as the parser says when it meets one it does not know */
function takes(text: string): string[] {
    const errs = parseTrailer(text.replace('@@', 'zzq 1'), { verbs: VERBS }).errors
    const m = errs.map((e) => /unknown word zzq \((?:.* takes )?([^)]*)\)/.exec(e.message)).find((x) => x)
    if (!m) throw new Error(`no « takes » error for:\n${text}\n${JSON.stringify(errs)}`)
    return m[1] === 'nothing more' ? [] : m[1]!.split(', ')
}

const VERBS: FilmVerb[] = [{ path: ['scene'], film: 'clip', words: { name: { type: 'word', arg: 0 }, speed: { type: 'number', optional: true } } }]
const CELLS = ['a', 'b', 'c', 'd'].map((c) => `footage ${c} 2s\n  film image ${c}.png`).join('\n')
const ok = (text: string): string[] => parseTrailer(text, { verbs: VERBS }).errors.map((e) => `${e.line}: ${e.message}`)
/** a line in a shot of footage, a shot after it, so a cut of any kind is no last cut */
const inShot = (line: string, needs = ''): string => `trailer x\n${needs}\nshot demo 4s\n  film clip a.mp4\n  ${line}\nshot end 1s\n  film card`
/** a line in a shot the stage draws */
const onStage = (line: string): string => `trailer x\nshot demo 4s\n  film stage card\n  layer image a.png name hero\n  ${line}\nshot end 1s\n  film card`

describe('the guard itself', () => {
    test('a word the parser dispatches on and the reference lacks is named', () => {
        const source = "switch (head.text) {\n    case 'film':\n    case 'zoomies': {\n}\nif (head.text === 'section') {}"
        expect(dispatchedWords(source)).toEqual(['film', 'section', 'zoomies'])
        expect(missing(dispatchedWords(source), Object.fromEntries([...documented].map((w) => [w, 1])))).toEqual(['zoomies'])
    })
    test('a README whose written part lags the code differs from what the code writes', () => {
        const stale = `# x\n\n${L.LANGUAGE_START}\nold words\n${L.LANGUAGE_END}\n\n${L.EMBED_START}\nold\n${L.EMBED_END}\n`
        expect(L.readmeWith(stale)).not.toBe(stale)
        expect(L.readmeWith(L.readmeWith(stale))).toBe(L.readmeWith(stale))
    })
    test('an option word the reference lacks is found by its line', () => {
        expect(takes(inShot('flash @@'))).toEqual(['at', 'for'])
    })
})

describe('every word of the code has its line', () => {
    test('every line the parser reads', () => {
        const words = dispatchedWords(readFileSync(join(ROOT, 'src/grammar.ts'), 'utf8'))
        expect(missing(words, Object.fromEntries([...documented].map((w) => [w, 1]))), `add a line in src/language.ts, then ${FIX}`).toEqual([])
    })
    test('every thing and word a layer reads', () => {
        const words = dispatchedWords(readFileSync(join(ROOT, 'src/layer.ts'), 'utf8'))
        expect(missing(words, { ...L.LAYER_THINGS, ...L.LAYER_WORDS }), `add a line in src/language.ts, then ${FIX}`).toEqual([])
    })
    test("every valued word of a layer's thing", () => {
        // a thing's own words are the keys of its reader table, `<word>: (w, k) =>`
        const source = readFileSync(join(ROOT, 'src/layer.ts'), 'utf8')
        const words = [...new Set([...source.matchAll(/^\s+([a-z][a-z0-9-]*): \(w, k\) =>/gm)].map((m) => m[1]!))]
        const docs = { ...L.PAPER_WORDS, ...Object.fromEntries(Object.values(L.LAYER_THINGS).flatMap((t) => Object.keys(t.words ?? {})).map((w) => [w, 1])) }
        expect(missing(words, docs), `add the word to its thing's words in src/language.ts, then ${FIX}`).toEqual([])
    })
    test('every word of the tables', () => {
        expect(missing(CUT_KINDS, L.CUT_DOCS)).toEqual([])
        expect(missing(TITLE_STYLES, L.STYLE_DOCS)).toEqual([])
        expect(missing(MOVES, L.MOVE_DOCS)).toEqual([])
        expect(missing(LOOK_COLOURS, L.COLOUR_DOCS)).toEqual([])
        expect(missing(CORE_FILMS, L.FILMS)).toEqual([])
        expect(missing(Object.keys(INST), L.INSTRUMENT_DOCS)).toEqual([])
        expect(missing(Object.keys(KIT), L.KIT_DOCS)).toEqual([])
        expect(missing(WORD_TYPES, L.WORD_TYPE_DOCS)).toEqual([])
        expect(missing(THINGS, L.LAYER_THINGS)).toEqual([])
        expect(missing(ENTRANCES, L.ENTRANCE_DOCS)).toEqual([])
        expect(missing(EXITS, L.EXIT_DOCS)).toEqual([])
    })
    test('every option word of a line', () => {
        const lines: [string, Readonly<Record<string, unknown>> | undefined, string][] = [
            ['score', L.HEADER.score!.words, 'trailer x\nscore tempo 120 @@'],
            ['track', L.HEADER.track!.words, 'trailer x\nscore tempo 120\ntrack t pluck @@'],
            ['vertical', L.HEADER.vertical!.words, 'trailer x\nvertical @@'],
            ['music', L.SHOT.music!.words, 'trailer x\nmusic a.mp3 @@'],
            ['section', L.SECTION.section!.words, 'trailer x\nsection s 2s @@'],
            ['title', L.TITLE_WORD_DOCS, inShot('title "x" @@')],
            ['progress', L.SHOT.progress!.words, inShot('progress "a|b" every 1s @@')],
            ['sfx', L.SHOT.sfx!.words, inShot('sfx a.wav @@')],
            ['sfx run', L.SHOT.sfx!.words, inShot('sfx run "x {out}" @@')],
            ['voice', L.SHOT.voice!.words, inShot('voice "x" @@')],
            ['voice file', L.SHOT.voice!.words, inShot('voice file a.wav @@')],
            ['voice run', L.SHOT.voice!.words, inShot('voice run "x {out}" @@')],
            ['music', L.SHOT.music!.words, inShot('music a.mp3 @@')],
            ['shake', L.SHOT.shake!.words, inShot('shake @@')],
            ['flash', L.SHOT.flash!.words, inShot('flash @@')],
            ['layer', L.LAYER_WORDS, onStage('layer fill #000000 @@')],
            ['film stage', L.FILMS.stage!.words, 'trailer x\nshot demo 2s\n  film stage card @@'],
            ['film cast', L.FILMS.cast!.words, 'trailer x\nshot demo 2s\n  film cast a.cast @@'],
            ...(['browser', 'window', 'phone'] as const).map((k): [string, Readonly<Record<string, unknown>> | undefined, string] => [`wrap ${k}`, L.SHOT.wrap!.words, inShot(`wrap ${k} @@`)]),
            ...(['clip a.mp4', 'image a.png', 'card', 'run "x {out}"', 'url /x', 'grid a,b', 'split a,b'] as const).map(
                (f): [string, Readonly<Record<string, unknown>> | undefined, string] => [`film ${f}`, L.FILMS[f.split(' ')[0] as keyof typeof L.FILMS]!.words, `trailer x\nshot demo 2s\n  film ${f} @@\n${CELLS}`],
            ),
        ]
        const lacking = lines.flatMap(([what, words, text]) => missing(takes(text).filter((w) => !['in', 'out', '+<preset>'].includes(w) || what !== 'title'), words ?? {}).map((w) => `${what} ${w}`))
        expect(lacking, `add the word to the line's words in src/language.ts, then ${FIX}`).toEqual([])
    })
    test('every helper a score reads with no import', () => {
        const text = scoreModule({ line: 1, clock: { bpm: 120, meter: 4, grid: 4 }, fadeIn: 0, volume: 1, tracks: [], drums: {}, code: null }, []).text
        const names = [...text.matchAll(/^import \{([^}]+)\}/gm)].flatMap((m) => m[1]!.split(',').map((x) => x.trim()))
        const consts = [...text.matchAll(/^const ([a-zA-Z]\w*) =/gm)].map((m) => m[1]!).filter((n) => !n.startsWith('__'))
        expect(missing([...names, ...consts], L.HELPER_DOCS)).toEqual([])
        expect(missing(Object.keys(L.HELPER_DOCS), Object.fromEntries([...names, ...consts].map((n) => [n, 1]))), 'a helper the reference names that a score cannot read').toEqual([])
    })
})

describe('every example parses', () => {
    const wrap = (family: string, d: L.LineDoc, key: string): string => {
        const needs = d.needs ?? ''
        if (family === 'header') return `${key === 'trailer' ? '' : 'trailer x\n'}${needs}\n${d.example}\nsection s 2s\nshot demo 2s\n  film card`
        if (family === 'section') return `trailer x\n${needs}\n${d.example}\nshot demo 2s\n  film scene a`
        if (key === 'shot' || key === 'footage') return `trailer x\n${d.example}\n  film image a.png${key === 'footage' ? '\nshot demo 2s\n  film card' : ''}`
        if (key === 'film') return `trailer x\nshot demo 2s\n  ${d.example}`
        if (key === 'layer') return onStage(d.example)
        return inShot(d.example, needs)
    }
    const families: [string, Readonly<Record<string, L.LineDoc>>][] = [['header', L.HEADER], ['section', L.SECTION], ['shot', L.SHOT]]
    for (const [family, docs] of families)
        test(`the ${family} lines`, () => {
            const bad = Object.entries(docs).flatMap(([k, d]) => ok(wrap(family, d, k)).map((e) => `${k}: ${e}`))
            expect(bad).toEqual([])
        })
    test('the film lines', () => {
        const bad = Object.entries(L.FILMS).flatMap(([k, d]) => ok(`trailer x\nshot demo 4s\n  film ${d.example}\n${CELLS}`).map((e) => `${k}: ${e}`))
        expect(bad).toEqual([])
    })
    test('the cuts, styles, title words and moves', () => {
        const bad = [
            ...(Object.keys(L.CUT_DOCS) as CutKind[]).map((k) => L.cutExample(k)),
            ...Object.values(L.STYLE_DOCS).map((d) => d.example!),
            ...Object.entries(L.TITLE_WORD_DOCS).map(([k, d]) => `title "Hi" ${L.LOGO_ONLY.includes(k) || k === 'sub' || k === 'shade' ? 'style logo ' : ''}${d.example}`),
            ...(Object.keys(L.MOVE_DOCS) as MoveKind[]).map((m) => L.moveExample(m)),
        ].flatMap((line) => ok(inShot(line, 'preset hero style big')).map((e) => `${line}: ${e}`))
        expect(bad).toEqual([])
    })
    test('the layer things and words', () => {
        const bad = [
            ...Object.values(L.LAYER_THINGS).map((d) => `layer ${d.example}`),
            ...Object.entries(L.LAYER_WORDS).map(([k, d]) => `layer fill #000000 ${d.example}${k === 'out' ? ' until 3s' : ''}`),
        ].flatMap((line) => ok(onStage(line)).map((e) => `${line}: ${e}`))
        expect(bad).toEqual([])
    })
})

describe('the README', () => {
    test('its written parts are what the code writes now', () => {
        const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
        expect(L.readmeWith(readme) === readme, `README.md lags src/language.ts: ${FIX}`).toBe(true)
    })
    test('every cut, style and move has its frames', () => {
        const lacking = L.stripFiles().filter((f) => !existsSync(join(ROOT, 'docs/words', `${f}.png`)))
        expect(lacking, 'draw them: bun scripts/language.ts --strips').toEqual([])
    })
})
