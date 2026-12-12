// a lock across processes beside a file: `<path>.lock`, a dir holding the owner's pid, waited on while its owner
// lives and taken over once it is gone.
//
// the one constraint a reader breaks first: the dir is made with mkdir, which is atomic; a plain file written then
// read back lets two processes both think they won.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const alive = (pid: number): boolean => {
    if (!Number.isInteger(pid) || pid <= 0) return false
    try {
        process.kill(pid, 0)
        return true
    } catch (e) {
        return (e as { code?: string }).code === 'EPERM'
    }
}

export type Locked<T> = { ok: true; value: T } | { ok: false; aborted: true }

/** `fn` under the lock of `path`; `onWait` once when another process holds it; `abort` ends the wait */
export async function withLock<T>(path: string, o: { pollMs?: number; onWait?: () => void; abort?: () => boolean }, fn: () => Promise<T>): Promise<Locked<T>> {
    const dir = `${path}.lock`
    const pidFile = join(dir, 'pid')
    let said = false
    for (;;) {
        try {
            mkdirSync(dir)
            writeFileSync(pidFile, String(process.pid))
            break
        } catch (e) {
            if ((e as { code?: string }).code !== 'EEXIST') throw e
        }
        let owner = Number.NaN
        try {
            owner = Number(readFileSync(pidFile, 'utf8'))
        } catch {
            /* its owner is writing its pid */
        }
        if (!Number.isNaN(owner) && !alive(owner)) {
            rmSync(dir, { recursive: true, force: true })
            continue
        }
        if (o.abort?.()) return { ok: false, aborted: true }
        if (!said) o.onWait?.()
        said = true
        await Bun.sleep(o.pollMs ?? 200)
    }
    try {
        return { ok: true, value: await fn() }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}
