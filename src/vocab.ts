// the film words of a repo: its project CLI's film rows (the CLI kit's `film: 'still' | 'clip'` mark), read from
// `<cli> commands --json`, the `cli` script of package.json. Read only when a film line does not read as a core
// film (build.ts load), so a cut of core films never spawns anything; an answer that names its `sources` is kept in
// rows.json and asked again only when the content of one of them changes
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { FilmVerb } from './grammar.ts'
import { type Words, wordsProblem } from './words.ts'
import { atomicWriteJson } from './util/atomic-write.ts'
import { host } from './host.ts'
import { configRows, loadConfig } from './config.ts'

/** the `cli` script of package.json as argv, null when there is none */
export function ownCli(root: string): string[] | null {
    const pkg = join(root, 'package.json')
    if (!existsSync(pkg)) return null
    const cli = (JSON.parse(readFileSync(pkg, 'utf8')) as { scripts?: Record<string, string> }).scripts?.cli
    if (typeof cli !== 'string' || cli.trim() === '') return null
    return cli.trim().split(/\s+/)
}

/** the verb of montage's own command line that films a row: a kind of the config, else the project CLI's row */
export const ROW_VERB = 'row'

/** the argv that films a row: montage's `row` verb when the config declares film kinds (it hands the others to the
 *  `cli` script), else the `cli` script; null when the repo has neither */
export function projectCli(root: string): string[] | null {
    if (configRows(loadConfig(root)).length === 0) return ownCli(root)
    return [process.execPath, join(import.meta.dir, 'cli.ts'), ROW_VERB, root]
}

const isRowCli = (cli: readonly string[]): boolean => cli[2] === ROW_VERB && cli[1] === join(import.meta.dir, 'cli.ts')

/** a row's declared words, checked: a declaration that is no declaration is the CLI's error, said loud */
function wordsOf(path: string[], words: unknown): { words?: Words } {
    if (words === undefined) return {}
    const why = wordsProblem(words)
    if (why !== null) throw new Error(`the film row ${path.join(' ')} declares its words wrong: ${why}`)
    return { words: words as Words }
}

/** the film rows in a `commands --json` answer: an array of rows, or `{ commands: [...] }` */
export function filmRows(json: unknown): FilmVerb[] {
    const rows = Array.isArray(json) ? json : Array.isArray((json as { commands?: unknown })?.commands) ? (json as { commands: unknown[] }).commands : []
    return rows.flatMap((r) => {
        const o = r as { path?: unknown; film?: unknown; version?: unknown; length?: unknown; description?: unknown; words?: unknown; stamp?: unknown }
        if (o.film !== 'still' && o.film !== 'clip') return []
        const path = Array.isArray(o.path) ? o.path.map(String) : typeof o.path === 'string' ? o.path.trim().split(/\s+/) : []
        if (path.length === 0) return []
        return [
            {
                path,
                film: o.film,
                ...(typeof o.version === 'number' || typeof o.version === 'string' ? { version: o.version } : {}),
                ...(o.length === 'own' ? { length: 'own' as const } : {}),
                ...wordsOf(path, o.words),
                ...(Array.isArray(o.stamp) && o.stamp.length > 0 ? { stamp: o.stamp.map(String) } : {}),
                ...(typeof o.description === 'string' ? { description: o.description } : {}),
            },
        ]
    })
}

const asked = new Map<string, FilmVerb[]>()

/** the CLI's last answer, kept with the content of each file it named as its `sources` */
interface Kept {
    cli: string
    sources: Record<string, string>
    answer: unknown
}

export const rowsFile = (root: string): string => join(host().cacheDir(root), 'trailer', 'rows.json')

const digest = (file: string): string | null => {
    try {
        return Bun.hash(readFileSync(file)).toString(36)
    } catch {
        return null
    }
}

/** the kept answer while every source holds the content it had, else null */
function keptAnswer(root: string, cli: string): unknown {
    let k: Kept
    try {
        k = JSON.parse(readFileSync(rowsFile(root), 'utf8')) as Kept
    } catch {
        return null
    }
    if (k.cli !== cli || typeof k.sources !== 'object' || k.sources === null) return null
    for (const [p, h] of Object.entries(k.sources)) if (digest(resolve(root, p)) !== h) return null
    return k.answer ?? null
}

/** the answer kept when it names its sources and none of them was written while the CLI ran */
function keep(root: string, cli: string, answer: unknown, asked: number): void {
    const named = (answer as { sources?: unknown } | null)?.sources
    if (!Array.isArray(named) || named.length === 0) return
    const sources: Record<string, string> = {}
    for (const p of named.map(String)) {
        const abs = resolve(root, p)
        const h = digest(abs)
        if (h === null || statSync(abs).mtimeMs >= asked) return
        sources[p] = h
    }
    const file = rowsFile(root)
    mkdirSync(dirname(file), { recursive: true })
    atomicWriteJson(file, { cli, sources, answer } satisfies Kept)
}

/** the rows asked again on the next read: a watch builds as a fresh process would */
export const forgetVocab = (): void => asked.clear()

/** what the project CLI answers `commands --json`, run in the repo: its exit, stdout and stderr */
export type AskCli = (argv: readonly string[], cwd: string) => { code: number | null; out: string; err: string }
const askInChild: AskCli = (argv, cwd) => {
    const r = Bun.spawnSync([...argv], { cwd, stdout: 'pipe', stderr: 'pipe' })
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

/** the project CLI's film rows; null when the repo has no project CLI. A CLI that does not answer is an error. Asked
 *  once per process (the prune and a watch read many cuts), and not at all while its last answer's sources hold */
export function readVocab(root: string, cli: readonly string[] | null, ask: AskCli = askInChild): FilmVerb[] | null {
    if (cli === null) return null
    if (isRowCli(cli)) {
        // the config's kinds are read in process; the project CLI's rows beside them, a kind of the config winning
        const own = ownCli(root)
        const mine = configRows(loadConfig(root))
        const names = new Set(mine.map((r) => r.path.join(' ')))
        return [...mine, ...((own ? readVocab(root, own, ask) : null) ?? []).filter((r) => !names.has(r.path.join(' ')))]
    }
    const line = cli.join(' ')
    const k = `${root}\0${line}`
    const had = asked.get(k)
    if (had) return had
    const kept = keptAnswer(root, line)
    if (kept !== null) {
        const rows = filmRows(kept)
        asked.set(k, rows)
        return rows
    }
    const at = Date.now()
    const r = ask([...cli, 'commands', '--json'], root)
    const text = r.out
    try {
        if (r.code !== 0) throw new Error(`exit ${r.code}`)
        const answer: unknown = JSON.parse(text)
        const rows = filmRows(answer)
        asked.set(k, rows)
        keep(root, line, answer, at)
        return rows
    } catch (e) {
        throw new Error(`the project CLI (${cli.join(' ')}) did not answer \`commands --json\` with its rows: ${(e as Error).message}${r.err.length ? `\n${r.err.trim().split('\n').slice(-4).join('\n')}` : ''}`)
    }
}
