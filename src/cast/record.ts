// a terminal session recorded for real as an asciicast v2 file: a command runs in a pty of a fixed size (Bun.Terminal),
// a script of keys is typed into it, each step waiting first for a pattern in what it printed, and every byte it prints
// is kept with its time. `film cast` replays the file (replay.html).
//
// the script, json: { cols, rows, cmd: [...], cwd?, env?, max?, kill?, drain?, hide?: [regex…],
//   steps: [{ wait?: regex, cap?, optional?, pause?, type?, cps?, steady?, end? }] }
// a step with no `type` only waits; `optional` skips a step whose pattern never prints. `cps` types at about that many
// keys a second with a human rhythm (a word's end and punctuation take longer), `steady` at an even one. `hide` cuts
// each match from what is kept (a line the film must not show); a match the cut missed fails the recording
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'

export interface CastStep {
    /** a pattern the output prints before the step runs */
    wait?: string
    /** seconds the wait may take (default: the script's max) */
    cap?: number
    /** the step is skipped when its pattern never prints */
    optional?: boolean
    /** seconds before it types */
    pause?: number
    /** the keys, escapes included (`\r` enter, `\u001b[B` down) */
    type?: string
    /** keys a second; none: all at once */
    cps?: number
    /** an even rhythm, no human one */
    steady?: boolean
    /** seconds after it typed */
    end?: number
}

export interface CastScript {
    cols: number
    rows: number
    cmd: string[]
    /** from the script's folder */
    cwd?: string
    /** `$NAME` in a value is the caller's variable */
    env?: Record<string, string>
    /** the most seconds it records (default 180) */
    max?: number
    /** the command is stopped after the last step, never awaited */
    kill?: boolean
    /** seconds of output kept after the last step (default 1.5) */
    drain?: number
    hide?: string[]
    steps: CastStep[]
}

/** the script's problems, each a line; none when it reads */
export function scriptProblems(s: unknown): string[] {
    if (typeof s !== 'object' || s === null) return ['a cast script is a json object: { cols, rows, cmd, steps }']
    const o = s as Record<string, unknown>
    const out: string[] = []
    const whole = (k: string, min: number, max: number): void => {
        const v = o[k]
        if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) out.push(`${k} is a whole number, ${min} to ${max}`)
    }
    whole('cols', 10, 400)
    whole('rows', 2, 200)
    if (!Array.isArray(o.cmd) || o.cmd.length === 0 || o.cmd.some((w) => typeof w !== 'string')) out.push('cmd is the command as a list of words: ["bash", "--norc", "-i"]')
    if (!Array.isArray(o.steps)) out.push('steps is a list: [{ "wait": "\\\\$ $", "type": "ls\\r", "cps": 20 }]')
    else
        o.steps.forEach((st, i) => {
            const x = st as Record<string, unknown>
            if (typeof x !== 'object' || x === null) return void out.push(`steps[${i}] is an object`)
            for (const k of Object.keys(x)) if (!['wait', 'cap', 'optional', 'pause', 'type', 'cps', 'steady', 'end'].includes(k)) out.push(`steps[${i}].${k}: unknown (wait, cap, optional, pause, type, cps, steady, end)`)
            if (x.wait !== undefined)
                try {
                    new RegExp(String(x.wait))
                } catch (e) {
                    out.push(`steps[${i}].wait: ${(e as Error).message}`)
                }
        })
    for (const k of Object.keys(o)) if (!['cols', 'rows', 'cmd', 'cwd', 'env', 'max', 'kill', 'drain', 'hide', 'steps'].includes(k)) out.push(`${k}: unknown (cols, rows, cmd, cwd, env, max, kill, drain, hide, steps)`)
    return out
}

/** a new session whose controlling terminal is the pty, then the command */
const CTTY = 'import os,fcntl,termios,sys\ntry: os.setsid()\nexcept OSError: pass\nfcntl.ioctl(0, termios.TIOCSCTTY, 0)\nos.execvp(sys.argv[1], sys.argv[1:])'

/** a small seeded random, so one script types with one rhythm every time */
const rng = (seed: number): (() => number) => {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** the seconds after each key: about 1 / cps, longer after a word or a sign, a few quick runs; even when steady */
export function keyDelays(text: string, cps: number, steady = false, seed = text.length): number[] {
    const r = rng(seed * 7919 + Math.round(cps * 13))
    const base = 1 / cps
    return [...text].map((ch) => {
        if (steady) return base
        let k = 0.55 + r() * 0.9
        if (ch === ' ') k *= 1.5
        else if (/[.,;:!?/\-=]/.test(ch)) k *= 1.9
        if (r() < 0.04) k *= 2.6
        return base * k
    })
}

/** record `script` (its folder `dir`) into `out`, an asciicast v2; what it says when done */
export async function recordCast(script: CastScript, dir: string, out: string): Promise<string> {
    const why = scriptProblems(script)
    if (why.length) throw new Error(`the cast script: ${why.join('; ')}`)
    if (typeof Bun.Terminal !== 'function') throw new Error(`recording a terminal needs Bun's pty (Bun.Terminal), Bun 1.3.5 or later; this is ${Bun.version}`)
    const { cols, rows } = script
    const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TERM: 'xterm-256color', LANG: 'en_US.UTF-8', COLUMNS: String(cols), LINES: String(rows) }
    for (const [k, v] of Object.entries(script.env ?? {})) env[k] = v.replace(/\$([A-Z_][A-Z0-9_]*)/g, (_m, n: string) => process.env[n] ?? '')
    const lines: string[] = [JSON.stringify({ version: 2, width: cols, height: rows, env: { TERM: 'xterm-256color' } })]
    const hide = (script.hide ?? []).map((p) => new RegExp(p, 'g'))
    const kept: string[] = []
    let seen = ''
    let alive = true
    const t0 = performance.now()
    const dec = new TextDecoder()
    const terminal = new Bun.Terminal({
        cols,
        rows,
        name: 'xterm-256color',
        data(_t, bytes) {
            const text = dec.decode(bytes, { stream: true })
            if (!text) return
            seen += text
            let shown = text
            for (const rx of hide) shown = shown.replace(rx, '')
            kept.push(shown)
            lines.push(JSON.stringify([+((performance.now() - t0) / 1000).toFixed(4), 'o', shown]))
        },
        exit() {
            alive = false
        },
    })
    const cwd = script.cwd ? (isAbsolute(script.cwd) ? script.cwd : resolve(dir, script.cwd)) : dir
    // Bun's pty is no controlling terminal: a shell then prints « no job control » and a program that opens /dev/tty
    // fails, so a python found on the PATH makes it one before the command starts
    const py = Bun.which('python3')
    const cmd = py ? [py, '-I', '-c', CTTY, ...script.cmd] : script.cmd
    const proc = Bun.spawn(cmd, { cwd, env, terminal })
    void proc.exited.then(() => (alive = false))
    const cap = script.max ?? 180
    const end = Date.now() + cap * 1000
    const idle = async (s: number): Promise<void> => {
        if (s > 0) await Bun.sleep(s * 1000)
    }
    try {
        for (const [i, step] of script.steps.entries()) {
            if (Date.now() > end) throw new Error(`the recording ran past its max, ${cap} s, at step ${i}`)
            if (step.wait !== undefined) {
                const rx = new RegExp(step.wait)
                const until = Date.now() + (step.cap ?? cap) * 1000
                while (alive && !rx.test(seen) && Date.now() < until) await Bun.sleep(20)
                if (!rx.test(seen)) {
                    if (step.optional) continue
                    throw new Error(`steps[${i}]: "${step.wait}" never printed${alive ? ` in ${step.cap ?? cap} s` : ' before the command ended'}; its last output: ${JSON.stringify(seen.slice(-300))}`)
                }
            }
            seen = ''
            await idle(step.pause ?? 0)
            const text = step.type ?? ''
            if (step.cps) {
                const delays = keyDelays(text, step.cps, step.steady, i + 1)
                for (const [j, ch] of [...text].entries()) {
                    terminal.write(ch)
                    await idle(delays[j]!)
                }
            } else if (text) terminal.write(text)
            await idle(step.end ?? 0)
        }
        if (alive && script.kill) proc.kill()
        const drain = Date.now() + (script.drain ?? 1.5) * 1000
        while (alive && Date.now() < drain) await Bun.sleep(20)
    } finally {
        proc.kill('SIGKILL')
        terminal.close()
    }
    // a match split across two reads survives the cut: the file is refused, never kept
    const left = hide.filter((rx) => new RegExp(rx.source).test(kept.join(''))).map((rx) => rx.source)
    if (left.length) throw new Error(`the recording still shows ${left.join(', ')} (split across two reads): record it again`)
    mkdirSync(dirname(out), { recursive: true })
    const part = `${out}.part`
    rmSync(part, { force: true })
    writeFileSync(part, `${lines.join('\n')}\n`)
    renameSync(part, out)
    return `recorded ${script.cmd.join(' ')} at ${cols}x${rows}: ${lines.length - 1} prints in ${((performance.now() - t0) / 1000).toFixed(1)} s`
}
