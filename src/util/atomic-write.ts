// the atomic write: a file replaced whole through a file beside it renamed, so a killed process or a reader at the
// wrong moment never sees half of it.
//
// The one constraint a reader breaks first: the temp name carries the pid, never a fixed `.tmp`, or two writers of
// one file share one temp file and one renames the other's half.
import { chmodSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, join } from 'path'

export type AtomicWriteOpts = {
    /** the file's mode, set before it takes the name: a secret is never readable by others for an instant. Without
     *  it, a file that exists keeps its mode (a script a repair rewrites still runs) and a new one gets the umask's */
    mode?: number
}

/** `path` replaced whole by `content`. The parent dir must exist */
export function atomicWrite(path: string, content: string | Uint8Array, o: AtomicWriteOpts = {}): void {
    const tmp = join(dirname(path), `.${basename(path)}.tmp-${process.pid}`)
    const mode = o.mode ?? statSync(path, { throwIfNoEntry: false })?.mode
    try {
        writeFileSync(tmp, content, mode == null ? undefined : { mode: mode & 0o7777 })
        if (mode != null) chmodSync(tmp, mode & 0o7777)
        renameSync(tmp, path)
    } catch (e) {
        rmSync(tmp, { force: true })
        throw e
    }
}

/** `value` as JSON, ending with a newline: compact by default (a record a tool reads), `indent` for one a person
 *  opens */
export function atomicWriteJson(path: string, value: unknown, o: AtomicWriteOpts & { indent?: number } = {}): void {
    atomicWrite(path, `${JSON.stringify(value, null, o.indent)}\n`, o)
}
