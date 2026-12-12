// a comfy-ts module run on the GPU box: its vars as flags, the file at `out`, its progress on stderr, a loud failure
// that names the box when it is down. The modules sit in the folder the brand names (`trailer.comfy`)
import { killGroup } from './run.ts'

/** the module `name` of the folder `comfy`, or a loud error when no folder is named */
export function comfyModule(comfy: string | undefined, name: string): string {
    if (!comfy) throw new Error(`no comfy-ts module folder for ${name}: name it in the brand (trailer.comfy) or pass --comfy <folder>`)
    return `${comfy}/${name}`
}

/** a module run that has not answered in this long is killed, loud */
const COMFY_TIMEOUT_S = 15 * 60

export async function comfyRun(module: string, vars: Record<string, string | number | boolean | undefined>, out: string): Promise<void> {
    if (Bun.which('comfy-ts') == null) throw new Error(`comfy-ts is not on PATH, and ${module} is a comfy-ts module. Install it: bun add -g comfy-ts`)
    const args = ['comfy-ts', 'run', module]
    for (const [k, v] of Object.entries(vars)) if (v !== undefined) args.push(`--${k}`, String(v))
    args.push('--out', out, '--json')
    const p = Bun.spawn(args, { stdout: 'pipe', stderr: 'inherit', detached: true })
    let timedOut = false
    const timer = setTimeout(() => {
        timedOut = true
        killGroup(p.pid)
    }, COMFY_TIMEOUT_S * 1000)
    const text = await new Response(p.stdout).text()
    const code = await p.exited.finally(() => clearTimeout(timer))
    if (timedOut) throw new Error(`comfy-ts run ${module} did not answer in ${COMFY_TIMEOUT_S} s and was killed. Is the GPU box up?`)
    const last = text.trim().split('\n').at(-1) ?? ''
    let res: { ok?: boolean; error?: string } = {}
    try {
        res = JSON.parse(last) as typeof res
    } catch {
        // not json: the tail below says what happened
    }
    if (code !== 0 || res.ok === false) {
        const why = res.error ?? text.trim().split('\n').slice(-3).join(' ')
        throw new Error(`comfy-ts run ${module} failed (exit ${code}): ${why || 'no output'}. Is the GPU box up?`)
    }
}
