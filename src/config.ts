// a project's one place for what montage adds to it: `montage.config.ts` at the repo root, a default export of
// `defineMontage({...})`. Its brand and look, title styles, voices, its own film kinds
// (a command or a function), its own commands and the unit's hooks. The default host reads it; a host that embeds
// montage merges it over its own brand with `brandWithConfig`.
//
// the one constraint a reader breaks first: the file is read with a sync `require`, so a config never awaits at its
// top level, and `forgetConfig` drops it from the module cache before a watch reads it again
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { TrailerDef } from './adapter.ts'
import type { FilmVerb } from './grammar.ts'
import type { TrailerLookInput } from './look.ts'
import { HOUSE_PALETTE } from './look.ts'
import type { ThumbnailRecipe } from './thumbnail/recipe.ts'
import type { SoundDef, TrailerSoundInput, TrailerVoice } from './sound/brand.ts'
import { type Words, wordsProblem } from './words.ts'

/** what a film kind of the config is handed when a take films */
export interface FilmTake {
    root: string
    /** the file to write: a .png for a still, a .mp4 for a clip */
    out: string
    /** a clip's seconds; null for a still */
    seconds: number | null
    size: readonly [number, number]
    fps: number
    /** a draft build: film smaller and quicker when you can */
    draft: boolean
    /** the words of the film line past the kind's name, as its row's argv carries them */
    argv: string[]
    say: (line: string) => void
}

/** a shot kind of the project: `film <name> <words>` in a cut */
export interface FilmKind {
    /** a still is held for the shot; a clip plays */
    film: 'still' | 'clip'
    /** a shell command with the marks `{out}` `{seconds}` `{w}` `{h}` `{fps}` `{args}` (the line's words, quoted; put
     *  after the command when it has no `{args}`), or a function that writes `out` */
    run: string | ((take: FilmTake) => void | Promise<void>)
    description?: string
    /** the words the kind takes and their types, each checked at its line (the film row contract) */
    words?: Words
    /** bump it to film every take of the kind again (a changed function is not seen by the cache) */
    version?: number | string
    /** `own`: the take films as long as the shot plays */
    length?: 'own'
    /** the repo paths a take of this kind shows: its world, over the unit's `stamp` */
    stamp?: string[]
}

/** a command of the project: `rvlib-montage <name> [args]` */
export interface ProjectCommand {
    description: string
    /** a shell command, the args appended; or a function, its number the exit code */
    run: string | ((args: string[], c: { root: string; say: (line: string) => void }) => void | number | Promise<void | number>)
}

export interface MontageConfig {
    /** the brand every cut wears: its name, palette and look (title colours, face, logo, a short's lockup) */
    brand?: { name?: string; tagline?: string; palette?: { bg: string; accent: string; ink: string }; look?: Omit<TrailerLookInput, 'styles'> }
    /** title styles by name: `styles: { hero: 'size 96 color #fff in rise' }`, then `title "…" style hero` */
    styles?: Record<string, string>
    /** the voice every `voice "<line>"` reads: one of `voices` by name, or a voice */
    voice?: string | TrailerVoice
    /** voices by name, for `voice "<line>" by <name>` */
    voices?: Record<string, TrailerVoice>
    /** the comfy-ts module folder the free generators run (a voice may name its own) */
    comfy?: string
    /** argv that prints the ElevenLabs key (ELEVENLABS_API_KEY wins); never the key itself */
    elevenKey?: string[]
    /** sound effects by name, for `sfx <name>`: a file, a prompt made on the GPU box, or a built-in sound moved in pitch */
    sounds?: Record<string, SoundDef>
    /** presets every cut of the project reads: `+<name>` on a film or title line, as a header `preset` would; a cut's
     *  own `preset` of the same name wins */
    presets?: Record<string, string>
    /** thumbnail recipes by name, each over a built-in (`from`): `rvlib-montage thumbnail <name>`; `default` the one a
     *  bare `rvlib-montage thumbnail` makes (thumbnail/recipe.ts) */
    thumbnails?: Record<string, ThumbnailRecipe>
    /** the project's own shot kinds by name (`app tour`: `film app tour <words>`) */
    films?: Record<string, FilmKind>
    /** the project's own commands by name */
    commands?: Record<string, ProjectCommand>
    /** the trailer unit's hooks: sounds by id, a take's world, checks, a line's own take, states, page words */
    trailer?: TrailerDef
    /** the guard over a cut's public words: each refusal of `texts`, none when it passes */
    guard?: (input: { texts: string[] }) => string[]
}

export const CONFIG_FILES = ['montage.config.ts', 'montage.config.js', 'montage.config.mjs'] as const

const NAME = /^[a-z][a-z0-9-]*$/

/** the config's problems, each a line; none when it reads */
export function configProblems(c: unknown): string[] {
    if (typeof c !== 'object' || c === null) return ['the default export is no object: export default defineMontage({ ... })']
    const o = c as Record<string, unknown>
    const out: string[] = []
    const known = new Set(['brand', 'styles', 'voice', 'voices', 'comfy', 'elevenKey', 'sounds', 'presets', 'thumbnails', 'films', 'commands', 'trailer', 'guard'])
    for (const k of Object.keys(o)) if (!known.has(k)) out.push(`unknown key ${k} (the keys: ${[...known].join(', ')})`)
    const rec = (k: string): Record<string, unknown> | null => {
        const v = o[k]
        if (v === undefined) return null
        if (typeof v !== 'object' || v === null || Array.isArray(v)) {
            out.push(`${k} is a record by name`)
            return null
        }
        return v as Record<string, unknown>
    }
    for (const [k, v] of Object.entries(rec('styles') ?? {})) if (typeof v !== 'string') out.push(`styles.${k} is a title line's words, a string`)
    const voices = rec('voices') ?? {}
    if (typeof o.voice === 'string' && !(o.voice in voices)) out.push(`voice ${o.voice} is no voice of voices${Object.keys(voices).length ? ` (${Object.keys(voices).join(', ')})` : ''}`)
    for (const [k, f] of Object.entries(rec('films') ?? {})) {
        const path = k.trim().split(/\s+/)
        if (path.some((p) => !NAME.test(p))) out.push(`films.${k}: a kind's name is words of lowercase letters, digits and -`)
        const kind = f as Partial<FilmKind> | null
        if (kind?.film !== 'still' && kind?.film !== 'clip') out.push(`films.${k}.film is still or clip`)
        if (typeof kind?.run !== 'string' && typeof kind?.run !== 'function') out.push(`films.${k}.run is a command or a function`)
        if (kind?.words !== undefined) {
            const why = wordsProblem(kind.words)
            if (why) out.push(`films.${k}.words: ${why}`)
        }
    }
    for (const [k, c2] of Object.entries(rec('commands') ?? {})) {
        if (!NAME.test(k)) out.push(`commands.${k}: a command name is lowercase letters, digits and -`)
        const cmd = c2 as Partial<ProjectCommand> | null
        if (typeof cmd?.run !== 'string' && typeof cmd?.run !== 'function') out.push(`commands.${k}.run is a command or a function`)
    }
    for (const [k, v] of Object.entries(rec('presets') ?? {})) {
        if (!NAME.test(k)) out.push(`presets.${k}: a preset name is lowercase letters, digits and -`)
        if (typeof v !== 'string' || v.trim() === '') out.push(`presets.${k} is the words it stands for, a string`)
    }
    for (const [k, r] of Object.entries(rec('thumbnails') ?? {})) {
        const t = r as Partial<ThumbnailRecipe> | null
        if (typeof t !== 'object' || t === null) out.push(`thumbnails.${k} is a recipe, an object`)
        else if (t.layout !== undefined && !['plain', 'card', 'poster'].includes(t.layout)) out.push(`thumbnails.${k}.layout is plain, card or poster`)
    }
    if (o.elevenKey !== undefined && (!Array.isArray(o.elevenKey) || o.elevenKey.some((w) => typeof w !== 'string'))) out.push('elevenKey is the argv that prints the key, a list of words')
    for (const [k, d] of Object.entries(rec('sounds') ?? {})) {
        if (!NAME.test(k)) out.push(`sounds.${k}: a sound's name is lowercase letters, digits and -`)
        const x = d as Record<string, unknown> | string | null
        const one = typeof x === 'string' || (typeof x === 'object' && x !== null && ['file', 'prompt', 'synth'].filter((f) => typeof x[f] === 'string').length === 1)
        if (!one) out.push(`sounds.${k} is a file path, { file }, { prompt, seconds?, hit?, seed? } or { synth, pitch?, seed? }`)
    }
    if (o.guard !== undefined && typeof o.guard !== 'function') out.push('guard is a function')
    return out
}

/** the config as written, checked: a project's `montage.config.ts` default export */
export function defineMontage(c: MontageConfig): MontageConfig {
    const why = configProblems(c)
    if (why.length) throw new Error(`montage.config: ${why.join('; ')}`)
    return c
}

/** the config file of a repo, null with none */
export const configFile = (root: string): string | null => CONFIG_FILES.map((f) => join(root, f)).find((f) => existsSync(f)) ?? null

const read = new Map<string, MontageConfig | null>()

/** the repo's config, read once a process (a sync require); null with none; a config that fails is an error naming its file */
export function loadConfig(root: string): MontageConfig | null {
    if (read.has(root)) return read.get(root)!
    const file = configFile(root)
    let c: MontageConfig | null = null
    if (file) {
        try {
            const m = require(file) as { default?: unknown }
            const got = m.default ?? m
            const why = configProblems(got)
            if (why.length) throw new Error(why.join('; '))
            c = got as MontageConfig
        } catch (e) {
            throw new Error(`${basename(file)}: ${(e as Error).message}`)
        }
    }
    read.set(root, c)
    return c
}

/** the config read again on the next call: a watch builds as a fresh process would */
export function forgetConfig(root: string): void {
    read.delete(root)
    const file = configFile(root)
    if (file) delete require.cache[file]
}

/** a brand as the engine reads it (host.ts HostBrand), kept local to avoid an import cycle */
type Brand = { name: string; tagline?: string; palette: { bg: string; accent: string; ink: string }; trailer?: TrailerLookInput & TrailerSoundInput }

/** the repo's name when the config names no brand: its package.json name, else its folder */
const repoName = (root: string): string => {
    try {
        const n = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name?: unknown }).name
        if (typeof n === 'string' && n) return n
    } catch {}
    return basename(root)
}

/** the brand with the config over it: the config's name, palette and look win, its styles and voices join the base's.
 *  `base` null and a config that adds nothing: null, the engine's house look */
export function brandWithConfig<B extends Brand>(c: MontageConfig | null, base: B | null, root: string): B | Brand | null {
    if (!c) return base
    const b = c.brand ?? {}
    const voices = { ...base?.trailer?.voices, ...c.voices }
    const voice = typeof c.voice === 'string' ? c.voices?.[c.voice] : c.voice
    const sound: TrailerSoundInput = {
        ...(voice ? { voice } : {}),
        ...(Object.keys(voices).length ? { voices } : {}),
        ...(c.comfy ? { comfy: c.comfy } : {}),
        ...(c.elevenKey ? { elevenKey: c.elevenKey } : {}),
        ...(c.sounds || base?.trailer?.sounds ? { sounds: { ...base?.trailer?.sounds, ...c.sounds } } : {}),
    }
    const styles = { ...base?.trailer?.styles, ...c.styles }
    const trailer = { ...base?.trailer, ...b.look, ...sound, ...(Object.keys(styles).length ? { styles } : {}) }
    const adds = b.name !== undefined || b.palette !== undefined || b.tagline !== undefined || Object.keys(trailer).length > 0
    if (!base && !adds) return null
    return {
        ...(base ?? {}),
        name: b.name ?? base?.name ?? repoName(root),
        ...(b.tagline ?? base?.tagline ? { tagline: b.tagline ?? base?.tagline } : {}),
        palette: b.palette ?? base?.palette ?? { ...HOUSE_PALETTE },
        ...(Object.keys(trailer).length ? { trailer } : {}),
    } as B | Brand
}

/** the config's film kinds as film rows (vocab.ts): a kind's name is its path */
export function configRows(c: MontageConfig | null): FilmVerb[] {
    return Object.entries(c?.films ?? {}).map(([name, k]) => ({
        path: name.trim().split(/\s+/),
        film: k.film,
        ...(k.words ? { words: k.words } : {}),
        ...(k.version !== undefined ? { version: k.version } : {}),
        ...(k.length ? { length: k.length } : {}),
        ...(k.stamp ? { stamp: k.stamp } : {}),
        ...(k.description ? { description: k.description } : {}),
    }))
}

/** the film kind a row's argv names, by its longest path; its words past the path; null when none of the config's */
export function kindOf(c: MontageConfig | null, argv: readonly string[]): { name: string; kind: FilmKind; rest: string[] } | null {
    let best: { name: string; kind: FilmKind; rest: string[] } | null = null
    for (const [name, kind] of Object.entries(c?.films ?? {})) {
        const path = name.trim().split(/\s+/)
        if (path.length > argv.length || path.some((p, i) => argv[i] !== p)) continue
        if (!best || path.length > best.name.split(/\s+/).length) best = { name, kind, rest: argv.slice(path.length) }
    }
    return best
}

const q = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`

/** a kind's shell command with its marks filled; its words after it when it has no `{args}` */
export function filmCommand(cmd: string, t: Pick<FilmTake, 'out' | 'seconds' | 'size' | 'fps' | 'argv'>): string {
    const args = t.argv.map(q).join(' ')
    const filled = cmd
        .replaceAll('{out}', q(t.out))
        .replaceAll('{seconds}', t.seconds === null ? '0' : String(t.seconds))
        .replaceAll('{w}', String(t.size[0]))
        .replaceAll('{h}', String(t.size[1]))
        .replaceAll('{fps}', String(t.fps))
    return cmd.includes('{args}') ? filled.replaceAll('{args}', args) : args ? `${filled} ${args}` : filled
}

/** an env value under its montage name, else its older `SK_` name */
export const envOf = (name: string, old: string): string | undefined => process.env[name] ?? process.env[old]

/** `<argv> --out <file> [--seconds <n>]` as the row's words, its file and its seconds */
export function rowArgs(argv: readonly string[]): { words: string[]; out: string; seconds: number | null } {
    const words: string[] = []
    let out: string | null = null
    let seconds: number | null = null
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--out') out = argv[++i] ?? null
        else if (argv[i] === '--seconds') seconds = Number(argv[++i])
        else words.push(argv[i]!)
    }
    if (out === null) throw new Error('a film row is called with --out <file>')
    return { words, out, seconds }
}

/** film one row: a kind of the config, else the project CLI's own row; its exit code */
export async function runRow(root: string, argv: readonly string[], say: (line: string) => void): Promise<number> {
    const c = loadConfig(root)
    const { words, out, seconds } = rowArgs(argv)
    const k = kindOf(c, words)
    if (!k) {
        const own = (await import('./vocab.ts')).ownCli(root)
        if (!own) throw new Error(`film ${words.join(' ')}: no kind of montage.config.ts films it, and the repo has no cli script`)
        return Bun.spawn([...own, ...argv], { cwd: root, stdio: ['inherit', 'inherit', 'inherit'] }).exited
    }
    const [w, h] = (envOf('MONTAGE_SIZE', 'SK_TRAILER_SIZE') ?? '1280x720').split('x').map(Number) as [number, number]
    const take: FilmTake = { root, out, seconds, size: [w, h], fps: Number(envOf('MONTAGE_FPS', 'SK_TRAILER_FPS') ?? 30), draft: envOf('MONTAGE_DRAFT', 'SK_TRAILER_DRAFT') === '1', argv: k.rest, say }
    if (typeof k.kind.run === 'function') {
        await k.kind.run(take)
        return 0
    }
    return Bun.spawn(['sh', '-c', filmCommand(k.kind.run, take)], { cwd: root, stdio: ['inherit', 'inherit', 'inherit'] }).exited
}

/** run a command of the config; null when the config has none of that name */
export async function runCommand(root: string, name: string, args: string[], say: (line: string) => void): Promise<number | null> {
    const cmd = loadConfig(root)?.commands?.[name]
    if (!cmd) return null
    if (typeof cmd.run === 'function') return (await cmd.run(args, { root, say })) ?? 0
    return Bun.spawn(['sh', '-c', `${cmd.run}${args.length ? ` ${args.map(q).join(' ')}` : ''}`], { cwd: root, stdio: ['inherit', 'inherit', 'inherit'] }).exited
}
