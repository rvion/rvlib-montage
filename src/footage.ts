// the takes on disk: each film line that writes its own take (a project CLI film row, a `film run`, a `film url`) filmed once into
// `<cache>/trailer/footage/<key>.<ext>`, a stamp beside it naming the world it was filmed on. A take of an older
// world is reported, and filmed again only on --refilm. Written aside then renamed, two at once
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { TrailerFilmLine, TrailerUnit } from './adapter.ts'
import { duration } from './ffmpeg.ts'
import type { Shot, Trailer } from './grammar.ts'
import { cliArgv, isTake, recipeText, recipeWords, runCommand, type Stamp, specOf, type Take, type TakeFilm, type TakeSpec, takeIsStill, takeName, takeSeconds, entryPath, treeEntry, worldOfEntries, type WorldState } from './plan.ts'
import { statesOf } from './states.ts'
import { gitSync, scratchObjects } from './util/git.ts'
import { host, trailerCache } from './host.ts'

export { trailerCache }

/** a recipe file a `@<file>` word names: its repo relative path, its text */
export interface Recipe {
    path: string
    text: string
}

/** what a take reads past its line: the recipe files, the repo's trailer unit */
export interface TakeContext {
    recipes: ReadonlyMap<string, Recipe>
    unit: TrailerUnit | null
}

/** a film line as the unit sees it */
export function filmLineOf(shot: Shot, f: Extract<TakeFilm, { kind: 'cli' }>, c: Pick<TakeContext, 'recipes'>): TrailerFilmLine {
    const files = Object.fromEntries(recipeWords(f.argv).flatMap((w) => (c.recipes.has(w) ? [[w, c.recipes.get(w)!.text]] : [])))
    return { line: f.line, shot: shot.name, argv: f.argv, output: f.output, files }
}

/** a take's spec and the words it runs: its row's defaults, the unit's `take` over them, each `@<file>` resolved */
export function specFor(shot: Shot, f: TakeFilm, c: TakeContext): { spec: TakeSpec; argv?: string[] } {
    // a run keys the files it says it reads, by their content
    if (f.kind === 'run') return { spec: specOf(f, Object.fromEntries((f.reads ?? []).map((p) => [`reads:${p}`, c.recipes.get(`reads:${p}`)?.text ?? '']))) }
    // a cast keys its file by content
    if (f.kind === 'cast') return { spec: specOf(f, { [`cast:${f.path}`]: c.recipes.get(`cast:${f.path}`)?.text ?? '' }) }
    if (f.kind !== 'cli') return { spec: specOf(f) }
    const line = filmLineOf(shot, f, c)
    // a declared file word keys its content, and reaches the row as its repo relative path
    const declared = Object.fromEntries((f.files ?? []).flatMap((i) => (c.recipes.has(`file:${f.argv[i]}`) ? [[`file:${f.argv[i]}`, c.recipes.get(`file:${f.argv[i]}`)!.text]] : [])))
    const base = specOf(f, { ...Object.fromEntries(Object.entries(line.files).map(([w, text]) => [w, recipeText(text)])), ...declared })
    const got = c.unit?.take?.({ ...line, version: base.version, length: base.length })
    const spec: TakeSpec = got
        ? { ...base, version: got.version ?? base.version, length: got.length ?? base.length, world: got.world ?? null, recipe: got.recipe === undefined ? base.recipe : { recipe: got.recipe, files: (base.recipe as { files?: unknown }).files ?? null } }
        : base
    const files = new Set(f.files ?? [])
    return { spec, argv: f.argv.map((w, i) => (files.has(i) ? (c.recipes.get(`file:${w}`)?.path ?? w) : c.recipes.has(w) ? `@${c.recipes.get(w)!.path}` : w)) }
}

/** every shot's and footage block's take, with its stamp when it was filmed */
export function takesOf(t: Trailer, root: string, c: TakeContext = { recipes: new Map(), unit: null }): Take[] {
    const dir = trailerCache(root, 'footage')
    return [...t.shots, ...t.footage].flatMap((shot) => {
        const film = shot.film
        if (!isTake(film) || shot.broken) return []
        const { spec, argv } = specFor(shot, film, c)
        const file = join(dir, takeName(shot, film, t, spec))
        const stampFile = `${file}.json`
        const stamp = existsSync(file) && existsSync(stampFile) ? (JSON.parse(readFileSync(stampFile, 'utf8')) as Stamp) : null
        return [{ shot, film, file, stamp, spec, ...(argv ? { argv } : {}) }]
    })
}

/** a git run's output, null when it fails; `env` names the world's own index and objects. What the last failure said */
let lastGitError = ''
const git = (root: string, args: string[], env?: Record<string, string>): string | null => {
    const r = gitSync(root, args, env)
    if (r.code !== 0) lastGitError = r.err.trim().split('\n').slice(-3).join(' ')
    return r.code === 0 ? r.out : null
}

/** git's entries as lines, the last newline dropped */
const linesOf = (out: string): string[] => (out === '' ? [] : out.replace(/\n$/, '').split('\n'))

/** the folders a world of the whole repo leaves out: the cuts themselves and the house's caches */
const OUTSIDE = ['trailer', '.shipkit']

/**
 * the world the takes show: every file of the repo by its content (`trailer/` and `.shipkit/` left out), or only the
 * `paths` the trailer unit's `stamp` names; a repo with no git: `no-git`. Content addressed, one hash per part
 * (plan.ts worldOfEntries). With no `ref`: the working tree as it stands, staged into a throwaway copy of the index, so
 * the same content dirty or committed is one world and an edit of the cut alone moves nothing; the blobs the add
 * hashes go to a throwaway object dir (util/git.ts), never into the repo's store. With a `ref`: that
 * commit's tree, for a page served from a commit, so an uncommitted edit moves nothing
 */
export function worldStamp(root: string, paths?: readonly string[], ref?: string): WorldState {
    const real = git(root, ['rev-parse', '--git-path', 'index'])
    if (real === null) return { id: 'no-git', parts: {} }
    if (paths) for (const p of paths) if (!existsSync(join(root, p))) throw new Error(`the trailer unit's stamp names a path the repo does not hold: ${p}`)
    if (ref !== undefined) {
        // relative to the root, as ls-files is: a root below the git top level reads the same tree in both modes
        const tree = git(root, ['ls-tree', '-r', ref, ...(paths ? ['--', ...paths] : [])])
        if (tree === null) throw new Error(`the trailer unit's ref names no commit: ${ref}`)
        const lines = linesOf(tree).map(treeEntry)
        const w = worldOfEntries(paths ? lines : lines.filter((l) => !OUTSIDE.includes(entryPath(l).split('/')[0]!)), paths ?? null)
        const empty = (paths ?? []).filter((p) => w.parts[p] === undefined)
        if (empty.length > 0 || lines.length === 0) throw new Error(`the trailer unit's ref ${ref} holds nothing at ${empty.length > 0 ? empty.join(', ') : 'the repo root'}: a take's world would never move`)
        return w
    }
    const spec = paths ? ['--', ...paths] : ['--', '.', ...OUTSIDE.map((p) => `:(exclude)${p}`)]
    const index = join(tmpdir(), `sk-world-${process.pid}-${Math.random().toString(36).slice(2)}`)
    const objects = scratchObjects(root, tmpdir())
    try {
        // a copy of the real index keeps git's stat cache: only the files that changed are read again
        const from = isAbsolute(real.trim()) ? real.trim() : join(root, real.trim())
        if (existsSync(from)) copyFileSync(from, index)
        const env = { ...objects.env, GIT_INDEX_FILE: index }
        if (git(root, ['add', '-A', ...spec], env) === null) throw new Error(`git add into the world's throwaway index failed: ${lastGitError}`)
        const staged = git(root, ['ls-files', '-s', ...spec], env)
        if (staged === null) throw new Error(`git ls-files of the world's throwaway index failed: ${lastGitError}`)
        return worldOfEntries(linesOf(staged), paths ?? null)
    } finally {
        rmSync(index, { force: true })
        objects.drop()
    }
}

export interface FilmContext {
    root: string
    t: Pick<Trailer, 'size' | 'fps' | 'base'>
    world: WorldState
    /** the project CLI's argv, null when the repo has none */
    cli: readonly string[] | null
    /** a clip take that drops its picture is filmed again once, then refused (the unit's `holes`) */
    holes?: boolean
    /** a draft's take (draft.ts): `t` is the draft's size and rate, and the row is told so */
    draft?: boolean
    say: (line: string) => void
}

/** film one take; a failure throws with the shot, its line and what the command said */
export async function filmTake(tk: Take, c: FilmContext): Promise<Take> {
    mkdirSync(trailerCache(c.root, 'footage'), { recursive: true })
    const part = tk.file.replace(/(\.\w+)$/, '.part$1')
    rmSync(part, { force: true })
    const t0 = performance.now()
    const seconds = takeSeconds(tk.shot, tk.film, tk.spec.length)
    const f = tk.film
    const still = takeIsStill(f)
    let said = ''
    for (let attempt = 1; ; attempt++) {
        said = f.kind === 'url' || f.kind === 'page' ? await urlTake(tk, f, part, seconds, c) : f.kind === 'cast' ? await castTake(tk, f, part, seconds, c) : await commandTake(tk, f, part, seconds, c)
        if (still || !c.holes) break
        const holes = await (await import('./holes.ts')).takeHoles(part)
        if (holes.length === 0) break
        const where = `the picture drops out on frames ${holes[0]} to ${holes.at(-1)}`
        if (attempt >= 2) {
            rmSync(part, { force: true })
            throw new Error(`shot ${tk.shot.name} (line ${f.line}): ${where}, twice`)
        }
        c.say(`  ${tk.shot.name}: ${where}, filmed again`)
    }
    const fault = await (await import('./take-fault.ts')).takeFault(part, f, c.t.size, still)
    if (fault) {
        rmSync(part, { force: true })
        throw new Error(`shot ${tk.shot.name} (line ${f.line}): ${fault}`)
    }
    renameSync(part, tk.file)
    const states = statesOf(said)
    const first = (said.split('\n')[0] ?? '').replace(/\s·\sstates \S+/, '').replace(part, '').trim()
    const stamp: Stamp = {
        world: tk.spec.world ?? c.world.id,
        filmedAt: new Date().toISOString(),
        seconds: still ? 0 : duration(tk.file),
        note: first.slice(0, 200),
        ...(states ? { states } : {}),
        ...(tk.spec.world ? { fixed: true as const } : { parts: c.world.parts }),
    }
    writeFileSync(`${tk.file}.json`, JSON.stringify(stamp, null, 2))
    c.say(`  filmed ${tk.shot.name}: ${still ? 'a still' : `${stamp.seconds.toFixed(2)} s`} in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
    return { ...tk, stamp }
}

/** a take a command writes at `part` (a `film run`, a project CLI row); what it said, or a throw with its last lines */
async function commandTake(tk: Take, f: Exclude<TakeFilm, { kind: 'url' | 'page' | 'cast' }>, part: string, seconds: number | null, c: FilmContext): Promise<string> {
    if (f.kind === 'cli' && c.cli === null) throw new Error(`shot ${tk.shot.name} (line ${f.line}): film ${f.argv.join(' ')} needs the project CLI (the cli script of package.json)`)
    const argv = f.kind === 'run' ? ['sh', '-c', runCommand(f, { out: part, seconds, size: c.t.size, fps: c.t.fps })] : cliArgv(c.cli!, f, part, seconds, tk.argv)
    // the cut's frame and rate: a row that films at the cut's size reads them; a draft's row may film smaller and quicker
    // MONTAGE_* names, and the older SK_TRAILER_* ones for the film rows written against them
    const size = `${c.t.size[0]}x${c.t.size[1]}`
    const env = { ...process.env, MONTAGE_SIZE: size, MONTAGE_FPS: String(c.t.fps), SK_TRAILER_SIZE: size, SK_TRAILER_FPS: String(c.t.fps), ...(c.draft ? { MONTAGE_DRAFT: '1', SK_TRAILER_DRAFT: '1' } : {}) }
    const p = Bun.spawn(argv, { cwd: c.root, stdout: 'pipe', stderr: 'pipe', env })
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
    const said = `${out}${err}`.trim()
    if (code !== 0 || !existsSync(part)) {
        rmSync(part, { force: true })
        const shown = f.kind === 'run' ? f.cmd : [...(c.cli ?? []), ...(tk.argv ?? f.argv)].join(' ')
        throw new Error(`shot ${tk.shot.name} (line ${f.line}): ${shown} ${code !== 0 ? `exited ${code}` : `wrote no file at its --out`}${said ? `\n${said.split('\n').slice(-8).join('\n')}` : ''}`)
    }
    return said
}

/** a `film url` take through the host's browser; a throw names the shot, its line and the service's reason */
async function urlTake(tk: Take, f: Extract<TakeFilm, { kind: 'url' | 'page' }>, part: string, seconds: number | null, c: FilmContext): Promise<string> {
    try {
        const note = await host().filmUrl(f, { root: c.root, base: c.t.base, size: c.t.size, fps: c.t.fps, seconds, out: part, say: c.say })
        if (!existsSync(part)) throw new Error('the shot service wrote no file')
        return note
    } catch (e) {
        rmSync(part, { force: true })
        throw new Error(`shot ${tk.shot.name} (line ${f.line}): film ${f.kind} ${f.route}: ${(e as Error).message}`)
    }
}

/** a `film cast` take, the terminal drawn by montage's own browser; a throw names the shot, its line and the reason */
async function castTake(tk: Take, f: Extract<TakeFilm, { kind: 'cast' }>, part: string, seconds: number | null, c: FilmContext): Promise<string> {
    try {
        if (!f.file) throw new Error('its file was not found at load')
        const { filmCast } = await import('./cast/film.ts')
        return await filmCast(f.file, f, { out: part, seconds: seconds ?? 2, size: f.viewport ?? c.t.size, fps: c.t.fps, recordTo: `${tk.file}.cast`, say: c.say })
    } catch (e) {
        rmSync(part, { force: true })
        throw new Error(`shot ${tk.shot.name} (line ${f.line}): film cast ${f.path}: ${(e as Error).message}`)
    }
}
