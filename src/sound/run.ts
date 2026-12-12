// THE one way a trailer makes a sound: a command that writes `{out}`, cached on its words and the content of each file
// it reads. A voice, an sfx, a music bed and a MIDI file are presets of it (presets.ts). The cache is
// `.shipkit/cache/sound/<key>.wav` with `<key>.json` (the command, its measures) and `<key>.png` (its waveform), out of
// the trailer's cache so a trailer prune never deletes a paid line. One sound is made at a time, under nice, and one
// that loads this machine (not `remote`) never starts while the machine is full (busyWait)
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { ffmpeg } from '../ffmpeg.ts'
import type { SoundRun } from '../grammar.ts'
import { measure, measureLine, SOUND_RATE, waveformPng } from './audio.ts'
import { withLock } from '../util/lock.ts'
import { host } from '../host.ts'

/** the folder every made sound of the repo is kept in */
export const soundCache = (root: string): string => join(host().cacheDir(root), 'sound')


export interface RunPlace {
    root: string
    /** the .trailer's folder, where a `reads` file is looked for first */
    dir: string
    /** a music cue's length: `{seconds}` is it rounded up to 10 s */
    seconds?: number
}

/** a music cue's seconds as the command reads them: rounded up to 10, so a small edit makes nothing again */
export const runSeconds = (s: number | undefined): number => Math.max(10, Math.ceil((s ?? 0) / 10) * 10)

const q = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** the command with `{seconds}` filled, each read file found (beside the .trailer first, then from the repo root) and
 *  named in the command by its repo relative path, as a film's `@<file>` is: the command, run at the root, reads the
 *  file the key hashed. Then the key and the cache file */
export function runSpec(r: SoundRun, p: RunPlace): { cmd: string; reads: { path: string; abs: string }[]; key: string; file: string } {
    let cmd = r.cmd.replaceAll('{seconds}', String(runSeconds(p.seconds)))
    if (!cmd.includes('{out}')) throw new Error(`a sound run writes {out}: ${r.cmd}`)
    const reads = (r.reads ?? []).map((given) => {
        const abs = [resolve(p.dir, given), resolve(p.root, given)].find((f) => existsSync(f))
        if (!abs) throw new Error(`sound run reads ${given}: no such file beside the .trailer or from the repo root`)
        const rel = relative(p.root, abs)
        const path = rel.startsWith('..') ? abs : rel
        if (path !== given) cmd = cmd.replace(new RegExp(`(^|[\\s'"=])${escape(given)}(?=$|[\\s'"])`, 'g'), (_, before: string) => `${before}${path}`)
        return { path, abs }
    })
    const h = new Bun.CryptoHasher('sha1').update(cmd)
    for (const x of reads) h.update(`\0${x.path}\0`).update(readFileSync(x.abs))
    const key = h.digest('hex').slice(0, 16)
    return { cmd, reads, key, file: join(soundCache(p.root), `${key}.wav`) }
}

let queue: Promise<unknown> = Promise.resolve()

/** the sounds one build makes. Its stop kills the commands that run (each lock is released as its command exits) and
 *  ends the jobs that wait; a sound made outside a build (the hub's voice takes) belongs to none */
class SoundScope {
    stopped = false
    readonly running = new Set<number>()
    /** the wait for a calm machine, once per build */
    calm: Promise<void> | null = null
    stop(): void {
        this.stopped = true
        for (const pid of this.running) killGroup(pid)
    }
}
const scopes = new AsyncLocalStorage<SoundScope>()

/** `f` with every sound it makes in one scope, stopped when `f` fails: the cut is never written, so its sounds serve
 *  nobody, and a sound left making holds its lock against the next build */
export async function stopSoundsOnFailure<T>(f: () => Promise<T>): Promise<T> {
    const scope = new SoundScope()
    try {
        return await scopes.run(scope, f)
    } catch (e) {
        scope.stop()
        throw e
    }
}

const stoppedError = (key: string): Error => new Error(`sound ${key}: not made, its build failed`)

/** the sound's file, made when the cache misses: the command run in the repo root, its output kept as a 48 kHz wav */
export function soundRun(r: SoundRun, p: RunPlace, say: (line: string) => void): Promise<{ file: string; made: boolean }> {
    const spec = runSpec(r, p)
    if (existsSync(spec.file)) return Promise.resolve({ file: spec.file, made: false })
    const scope = scopes.getStore() ?? null
    const job = queue.then(() => make(spec, p.root, r.remote === true || r.light === true, say, scope))
    queue = job.catch(() => undefined)
    return job
}

/** `fn` under `<key>.lock` beside the sound, across processes (the lease): waited on while another process makes it,
 *  taken over from one that died. Null when the sound was made while this one waited */
export async function underSoundLock<T>(spec: { key: string; file: string }, say: (line: string) => void, scope: SoundScope | null, fn: () => Promise<T>): Promise<T | null> {
    if (scope?.stopped) throw stoppedError(spec.key)
    if (existsSync(spec.file)) return null
    const r = await withLock(
        spec.file.slice(0, -4),
        {
            pollMs: 200,
            onWait: () => say(`sound: ${spec.key} is being made by another process: waiting for it`),
            abort: () => scope?.stopped === true || existsSync(spec.file),
        },
        async () => (existsSync(spec.file) ? null : await fn()),
    )
    if (r.ok) return r.value
    if (scope?.stopped) throw stoppedError(spec.key)
    return null
}

async function make(spec: ReturnType<typeof runSpec>, root: string, remote: boolean, say: (line: string) => void, scope: SoundScope | null): Promise<{ file: string; made: boolean }> {
    mkdirSync(soundCache(root), { recursive: true })
    return (await underSoundLock(spec, say, scope, () => makeLocked(spec, root, remote, say, scope))) ?? { file: spec.file, made: false }
}

/** a command that has not answered in this long is killed, loud: a hung box never stalls a build */
const RUN_TIMEOUT_S = 30 * 60
/** a `.make-*` folder older than this was left by a killed process */
const STALE_MAKE_MS = 60 * 60 * 1000

/** a process group ended: TERM, then KILL 5 s later */
export function killGroup(pid: number): void {
    const kill = (sig: NodeJS.Signals): void => {
        try {
            process.kill(-pid, sig)
        } catch {
            // already gone
        }
    }
    kill('SIGTERM')
    setTimeout(() => kill('SIGKILL'), 5000).unref()
}

const swept = new Set<string>()
let calm: Promise<void> | null = null

/** once per process and repo, before the first sound it makes: the folders killed makes left swept */
function sweep(root: string): void {
    if (swept.has(root)) return
    swept.add(root)
    const cache = soundCache(root)
    for (const e of readdirSync(cache)) {
        const f = join(cache, e)
        if (e.startsWith('.make-') && Date.now() - statSync(f).mtimeMs > STALE_MAKE_MS) rmSync(f, { recursive: true, force: true })
    }
}

/** the line a local sound waits on, or null when the machine has room for it (the host says) */
export const busyWait = (): string | null => host().machineFull()

/** once per build (once per process outside one), before the first sound that loads this machine: a wait while the
 *  machine is full (busyWait), ended by the build's stop. `MONTAGE_SOUND_NOW=1` (or the older `SK_SOUND_NOW=1`) lifts it for a build whose sounds are made elsewhere (a `run` row that calls a service) */
async function waitCalm(say: (line: string) => void, scope: SoundScope | null): Promise<void> {
    if (process.env['MONTAGE_SOUND_NOW'] === '1' || process.env['SK_SOUND_NOW'] === '1') return
    for (let waited = 0, full = busyWait(); full != null; waited += 5, full = busyWait()) {
        if (waited === 0) say(full)
        if (waited > 600) throw new Error(`${full}, for 10 minutes`)
        for (let i = 0; i < 25; i++) {
            if (scope?.stopped) return
            await Bun.sleep(200)
        }
    }
}

async function makeLocked(spec: ReturnType<typeof runSpec>, root: string, remote: boolean, say: (line: string) => void, scope: SoundScope | null): Promise<{ file: string; made: boolean }> {
    sweep(root)
    if (!remote) {
        if (scope) await (scope.calm ??= waitCalm(say, scope))
        else await (calm ??= waitCalm(say, null))
    }
    if (scope?.stopped) throw stoppedError(spec.key)
    const dir = mkdtempSync(join(soundCache(root), '.make-'))
    try {
        const out = join(dir, 'out.wav')
        say(`sound: making ${spec.key}: ${spec.cmd.length > 160 ? `${spec.cmd.slice(0, 157)}…` : spec.cmd}`)
        const t0 = performance.now()
        // its own process group: a timeout kills the command and every child holding its pipes
        const proc = Bun.spawn(['nice', '-n', '15', 'bash', '-c', spec.cmd.replaceAll('{out}', q(out))], { cwd: root, stdout: 'pipe', stderr: 'pipe', detached: true })
        scope?.running.add(proc.pid)
        let timedOut = false
        const timer = setTimeout(() => {
            timedOut = true
            killGroup(proc.pid)
        }, RUN_TIMEOUT_S * 1000)
        const [text, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]).finally(() => {
            clearTimeout(timer)
            scope?.running.delete(proc.pid)
        })
        if (scope?.stopped) throw stoppedError(spec.key)
        if (timedOut) throw new Error(`sound ${spec.key} did not answer in ${RUN_TIMEOUT_S} s and was killed: ${spec.cmd}`)
        for (const l of text.split('\n')) if (/^(ok|ElevenLabs|WARN|designing)/.test(l)) say(`  ${l}`)
        if (code !== 0 || !existsSync(out)) {
            const tail = `${err}\n${text}`.trim().split('\n').slice(-4).join('\n  ')
            throw new Error(`sound ${spec.key} ${code !== 0 ? `exited ${code}` : 'wrote no {out}'}: ${spec.cmd}\n  ${tail}`)
        }
        const wav = join(dir, 'kept.wav')
        await ffmpeg(['-y', '-v', 'error', '-i', out, '-ac', '2', '-ar', String(SOUND_RATE), '-c:a', 'pcm_s16le', wav])
        const m = await measure(wav)
        if (existsSync(`${out}.png`)) renameSync(`${out}.png`, `${spec.file.slice(0, -4)}.png`)
        else await waveformPng(wav, `${spec.file.slice(0, -4)}.png`)
        writeFileSync(`${spec.file.slice(0, -4)}.json`, `${JSON.stringify({ cmd: spec.cmd, reads: spec.reads.map((x) => x.path), made: new Date().toISOString(), ms: Math.round(performance.now() - t0), measures: m }, null, 1)}\n`)
        renameSync(wav, spec.file)
        say(`sound: ${relative(root, spec.file)} in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${measureLine(m)}`)
        return { file: spec.file, made: true }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}
