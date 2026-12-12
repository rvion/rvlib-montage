// git as the engine reads it: one synchronous run, its output, and a scratch object dir so a world stamp never writes
// blobs into the repo's own store.
//
// the one constraint a reader breaks first: `git add` into a throwaway index still writes every blob it hashes into
// the repo's objects, where gc keeps them two weeks. A run that stages for a key uses `scratchObjects`, and drops it.
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export interface GitRun {
    code: number
    out: string
    err: string
}

/** git `args` in `root`; `env` over the process's own */
export function gitSync(root: string, args: readonly string[], env?: Record<string, string>): GitRun {
    const r = Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe', ...(env ? { env: { ...process.env, ...env } } : {}) })
    return { code: r.exitCode ?? 1, out: r.stdout.toString(), err: r.stderr.toString() }
}

export interface ScratchObjects {
    /** spread over a git run's environment */
    env: Record<string, string>
    /** delete what the run wrote */
    drop: () => void
}

const alive = (pid: number): boolean => {
    if (!Number.isInteger(pid) || pid <= 0) return false
    try {
        process.kill(pid, 0)
        return true
    } catch (e) {
        return (e as { code?: string }).code === 'EPERM'
    }
}

let seq = 0

/** a fresh object dir under `parent` for the git runs of one stamp of `root`; the dirs of dead processes swept */
export function scratchObjects(root: string, parent: string): ScratchObjects {
    const common = gitSync(root, ['rev-parse', '--git-common-dir'])
    if (common.code !== 0) throw new Error(`not a git repository: ${root}`)
    const dirOf = common.out.trim()
    const real = process.env.GIT_OBJECT_DIRECTORY ?? join(isAbsolute(dirOf) ? dirOf : join(root, dirOf), 'objects')
    try {
        for (const f of readdirSync(parent)) {
            const m = /^montage-objects-(\d+)-\d+$/.exec(f)
            if (m && Number(m[1]) !== process.pid && !alive(Number(m[1]))) rmSync(join(parent, f), { recursive: true, force: true })
        }
    } catch {
        /* no parent yet */
    }
    const dir = join(parent, `montage-objects-${process.pid}-${seq++}`)
    mkdirSync(dir, { recursive: true })
    const alternates = [real, process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES].filter((x) => x != null && x !== '').join(delimiter)
    return { env: { GIT_OBJECT_DIRECTORY: dir, GIT_ALTERNATE_OBJECT_DIRECTORIES: alternates }, drop: () => rmSync(dir, { recursive: true, force: true }) }
}
