// what the engine asks of the program it runs in: where it caches, the repo's brand and unit, the words a cut may say
// in public, a page filmed through a browser, a plan of who films what. Each hook has a default, so the engine runs
// alone; a host (a toolkit that embeds montage) sets its own once with `setHost` before it builds.
//
// the one constraint a reader breaks first: the host lives on a global symbol, never in a module variable, so two
// copies of this file in one process (a linked checkout beside an install) still see the one host that was set.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { cpus, homedir } from 'node:os'
import { join } from 'node:path'
import { trailer, type TrailerUnit } from './adapter.ts'
import { brandWithConfig, forgetConfig, loadConfig } from './config.ts'
import type { Film } from './grammar.ts'
import type { BrandLike, TrailerLookInput } from './look.ts'
import type { TrailerSoundInput } from './sound/brand.ts'
import type { CutPlan, ItemAnswer, TakeFacts } from './shot-state.ts'

/** a `film url` or `film page` line */
export type UrlFilm = Extract<Film, { kind: 'url' | 'page' }>

/** what a page take films to */
export interface UrlTake {
    root: string
    base: string | null
    size: readonly [number, number]
    fps: number
    /** null: a still */
    seconds: number | null
    /** absolute: a .png for a still, a .mp4 for a clip */
    out: string
    say: (l: string) => void
}

/** a brand as the engine reads it: its palette, name and trailer section (look.ts, sound/brand.ts) */
export type HostBrand = BrandLike & { trailer?: TrailerLookInput & TrailerSoundInput }

export interface Host {
    /** the name a person types to run the engine, in the lines it prints */
    command: string
    /** the command a made sound runs (`<it> voice …`, `<it> sfx …`): part of each sound's cache key */
    soundCommand: string
    /** the folder the engine caches in for a repo: `<it>/trailer/<part>`, `<it>/sound` */
    cacheDir(root: string): string
    /** the repo's recorded voice takes, `<it>/takes/<voice>` */
    voiceDir(root: string): string
    /** fonts fetched from Google Fonts, shared by every repo of the machine */
    fontCache(): string
    /** the repo's trailer unit (adapter.ts), null when it has none; read once a process, `forgetUnit` reads it again */
    loadUnit(root: string): Promise<TrailerUnit | null>
    forgetUnit(root: string): void
    /** the repo's brand: null with none, a string when it fails to load */
    loadBrand(root: string): Promise<HostBrand | null | string>
    /** the logo a `logo` title draws when the brand names none, repo relative; null with none */
    identityLogo(root: string): Promise<string | null>
    /** the guard over a cut's public words: each refusal of `texts`, none when it passes; null when the repo has none */
    guard(root: string): Promise<((input: { texts: string[] }) => string[]) | null>
    /** the file a `film recording <name>` plays */
    recording(ref: string, root: string): Promise<string>
    /** how many takes film at once */
    browserLanes(root: string): Promise<number>
    /** film a page at `o.out`; the line that says what was filmed */
    filmUrl(f: UrlFilm, o: UrlTake): Promise<string>
    /** the plan of who films which shot again, and the answer on each version it names */
    shotPlan(root: string, file: string): Promise<{ plan: CutPlan; items: (id: string) => ItemAnswer | null }>
    /** each take's facts after a check or a build, for a page that reads them without loading the cut */
    writeFacts(root: string, file: string, facts: TakeFacts): void
    /** a kept video made to open on its start image; null when the host does not cover in place */
    coverKept: ((root: string, video: string, picture: string) => Promise<{ did: string; seconds: number }>) | null
    /** a kept version's video fetched back from where the host stores renders; null when it has none */
    versionVideoBack(root: string, trailer: string, version: string): Promise<string | null>
    /** the shots of a build's shelf a host's store let go, fetched back before a keep; the names it could not fetch */
    shotsBack(root: string, folder: string): Promise<string[]>
    /** a secret by name (an ElevenLabs key); null when the host has none */
    secret(name: string): Promise<string | null>
    /** the line a local sound waits on while the machine is full, else null */
    machineFull(): string | null
}

const KEY = Symbol.for('rvlib-montage.host')

/** the config's unit, made once a read of the config */
const configUnit = (root: string): TrailerUnit | null => {
    const c = loadConfig(root)
    return c?.trailer ? trailer(c.trailer) : null
}

/** the host of a program that embeds nothing: caches under `.montage/`, its brand, voices, unit and guard from the
 *  repo's `montage.config.ts` (config.ts), no plan */
export const DEFAULT_HOST: Host = {
    command: 'rvlib-montage',
    soundCommand: 'rvlib-montage sound',
    cacheDir: (root) => {
        // the folder ignores itself, as out/ does: a take's world never holds the cache, whatever the repo's .gitignore says
        const dir = join(root, '.montage')
        if (!existsSync(join(dir, '.gitignore'))) {
            mkdirSync(dir, { recursive: true })
            writeFileSync(join(dir, '.gitignore'), '*\n')
        }
        return join(dir, 'cache')
    },
    voiceDir: (root) => join(root, '.montage', 'voice'),
    fontCache: () => process.env.MONTAGE_FONT_CACHE || join(homedir(), '.cache', 'rvlib-montage', 'fonts'),
    loadUnit: async (root) => configUnit(root),
    forgetUnit: (root) => forgetConfig(root),
    loadBrand: async (root) => {
        try {
            return brandWithConfig(loadConfig(root), null, root)
        } catch (e) {
            return (e as Error).message
        }
    },
    identityLogo: async () => null,
    guard: async (root) => loadConfig(root)?.guard ?? null,
    recording: async (ref) => {
        throw new Error(`film recording ${ref}: this program has no recorder; film clip <file> reads a video`)
    },
    browserLanes: async () => Math.max(1, Math.min(4, Math.floor(cpus().length / 4))),
    filmUrl: async (f) => {
        throw new Error(`film ${f.kind} ${f.route}: this program films no page; film run "<command writing {out}>" films anything a command can record`)
    },
    shotPlan: async () => ({ plan: { shots: {} }, items: () => null }),
    writeFacts: () => undefined,
    coverKept: null,
    versionVideoBack: async () => null,
    shotsBack: async () => [],
    secret: async () => null,
    machineFull: () => null,
}

type Holder = { [KEY]?: Host }

/** the host the engine runs in */
export const host = (): Host => (globalThis as Holder)[KEY] ?? DEFAULT_HOST

/** set the host; a hook left out keeps the default */
export function setHost(h: Partial<Host>): void {
    ;(globalThis as Holder)[KEY] = { ...DEFAULT_HOST, ...h }
}

/** the engine's cache for a repo: `trailer/<part>` under the host's cache folder */
export const trailerCache = (root: string, part: 'footage' | 'pieces' | 'titles' | 'sound' | 'score'): string => join(host().cacheDir(root), 'trailer', part)
