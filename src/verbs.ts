// the verbs over a cut, one function each, the same whichever command line calls them (this package's own cli, or a
// host's): build, check, score, shot, section, levels, clip, keep, footage, watch, prune. Each says its lines through
// `say` and answers an exit code; a refusal throws `Refused`
import { existsSync, watch } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { host } from './host.ts'

export type Say = (line: string) => void

/** where a verb runs: the repo root it reads, the folder its paths are relative to */
export interface Where {
    root: string
    cwd: string
    say: Say
}

/** `--refilm` alone: every stale take; `--refilm a,b`: those shots */
export const refilmOf = (v: string | boolean | undefined): 'stale' | ReadonlySet<string> | null => (v === undefined || v === false ? null : v === true ? 'stale' : new Set(v.split(',')))

/** a cut loaded and checked, its errors said; null when it has one. `preview`: it never ships, so a cut with no start
 *  or end image yet previews, warned, and its frames can make them */
async function loaded(file: string | undefined, w: Where, preview = false) {
    const b = await import('./build.ts')
    const l = await b.load(b.trailerFile(file, w.root, w.cwd), w.root, preview ? { missing: 'warn' } : {})
    return b.sayErrors(l, w.say, w.cwd) ? l : null
}

export async function buildVerb(w: Where, o: { file?: string; refilm?: string | boolean; final?: boolean; variant?: string; draft?: boolean; strip?: boolean; mock?: boolean; profile?: boolean }): Promise<number> {
    const { span, timed, profileLines } = await import('./profile.ts')
    span('start: bun, the cli', 0, performance.now())
    const b = await timed('load: build modules', () => import('./build.ts'))
    const l = await timed('load: parse and check', () => b.load(b.trailerFile(o.file, w.root, w.cwd), w.root, { ...(o.variant !== undefined ? { variant: o.variant } : {}), ...(o.mock ? { missing: 'warn' as const } : {}) }))
    if (!b.sayErrors(l, w.say, w.cwd)) return 1
    try {
        const draft = o.draft ? { draft: (await import('./draft.ts')).DRAFT, strip: o.strip === true } : {}
        await b.build(l, { refilm: refilmOf(o.refilm), final: o.final === true, say: w.say, cwd: w.cwd, ...draft, ...(o.mock ? { mock: true } : {}) })
    } finally {
        if (o.profile) for (const line of profileLines()) w.say(line)
    }
    return 0
}

export async function checkVerb(w: Where, o: { file?: string; variant?: string }): Promise<number> {
    const t0 = performance.now()
    const b = await import('./build.ts')
    const l = await b.load(b.trailerFile(o.file, w.root, w.cwd), w.root, o.variant !== undefined ? { variant: o.variant } : {})
    if (!b.sayErrors(l, w.say, w.cwd)) return 1
    for (const line of await b.planTimeline(l, b.takesOfLoaded(l), await b.worldOf(l), w.cwd)) w.say(line)
    for (const line of await b.soundLines(l)) w.say(`  ${line}`)
    for (const line of await b.beatLines(l)) w.say(`  ${line}`)
    for (const line of await b.fontLines(l)) w.say(`  ${line}`)
    w.say(`ok: checked in ${((performance.now() - t0) / 1000).toFixed(2)} s`)
    return 0
}

export async function scoreVerb(w: Where, o: { file?: string }): Promise<number> {
    const b = await import('./build.ts')
    const l = await b.load(b.trailerFile(o.file, w.root, w.cwd), w.root, { missing: 'skip' })
    if (!b.sayErrors(l, w.say, w.cwd)) return 1
    await b.auditionScore(l, { refilm: null, final: false, say: w.say, cwd: w.cwd })
    return 0
}

export async function shotVerb(w: Where, o: { name: string; file?: string; refilm?: string | boolean }): Promise<number> {
    const l = await loaded(o.file, w, true)
    if (!l) return 1
    await (await import('./build.ts')).previewShot(l, o.name, { refilm: refilmOf(o.refilm), final: false, say: w.say, cwd: w.cwd })
    return 0
}

export async function sectionVerb(w: Where, o: { name: string; file?: string; final?: boolean }): Promise<number> {
    const l = await loaded(o.file, w, true)
    if (!l) return 1
    await (await import('./build.ts')).previewSection(l, o.name, { refilm: null, final: o.final === true, say: w.say, cwd: w.cwd })
    return 0
}

export async function levelsVerb(w: Where, o: { file?: string }): Promise<number> {
    const l = await loaded(o.file, w)
    if (!l) return 1
    await (await import('./passage.ts')).levels(l, w.say, w.cwd)
    return 0
}

/** `rest`: the words after `from`, a moment then a file, or a file alone */
export async function clipVerb(w: Where, o: { from: string; rest: readonly string[]; version?: string; pad?: string }): Promise<number> {
    // the second word is a moment unless it names a file or a folder
    const [a, b] = o.rest
    const isPath = (x: string | undefined): boolean => x !== undefined && (x.endsWith('.trailer') || existsSync(resolve(w.cwd, x)))
    const to = a !== undefined && !isPath(a) ? a : o.from
    const file = a !== undefined && !isPath(a) ? b : a
    const l = await loaded(file, w)
    if (!l) return 1
    const pad = Number(o.pad ?? 0)
    if (!Number.isFinite(pad) || pad < 0) throw new Error(`--pad wants seconds, got ${o.pad}`)
    await (await import('./passage.ts')).clip(l, o.from, to, pad, o.version, w.say, w.cwd)
    return 0
}

export async function keepVerb(w: Where, o: { version: string; file?: string }): Promise<number> {
    const l = await loaded(o.file, w)
    if (!l) return 1
    // a shot the host's store let go comes back first, so the version holds every take
    const lost = await host().shotsBack(l.root, join(l.dir, 'out', `${l.t.name}-shots`))
    if (lost.length > 0) w.say(`WARN ${lost.length} shots not fetched back, kept by their facts only: ${lost.join(', ')}`)
    const p = await import('./passage.ts')
    await p.thumbnailKept(l, p.keep(l, o.version, w.say, w.cwd), w.say, w.cwd)
    return 0
}

export async function footageVerb(w: Where, o: { names: string; file?: string }): Promise<number> {
    const l = await loaded(o.file, w)
    if (!l) return 1
    ;(await import('./passage.ts')).footage(l, o.names.split(','), w.say, w.cwd)
    return 0
}

/** build again after each save in the cut's folder; never returns */
export async function watchVerb(w: Where, o: { file?: string; final?: boolean }): Promise<number> {
    const b = await import('./build.ts')
    const file = b.trailerFile(o.file, w.root, w.cwd)
    let busy = false
    let again = false
    const once = async (): Promise<void> => {
        if (busy) {
            again = true
            return
        }
        busy = true
        try {
            const l = await b.load(file, w.root, { fresh: true })
            if (b.sayErrors(l, w.say, w.cwd)) await b.build(l, { refilm: null, final: o.final === true, say: w.say, cwd: w.cwd })
        } catch (e) {
            w.say(`FAIL: ${e instanceof Error ? e.message : String(e)}`)
        }
        busy = false
        if (again) {
            again = false
            await once()
        }
    }
    await once()
    w.say(`watching ${relative(w.cwd, file)} and its folder's recipes (ctrl-c stops)`)
    let timer: ReturnType<typeof setTimeout> | null = null
    watch(dirname(file), (_, f) => {
        if (!f || f.startsWith('out') || f.startsWith('versions') || f.endsWith('.md')) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void once(), 200)
    })
    await new Promise(() => undefined)
    return 0
}

export async function pruneVerb(w: Where, o: { dry?: boolean }): Promise<number> {
    const { prune, sayPruned } = await import('./prune.ts')
    for (const line of sayPruned(await prune(w.root, { dry: o.dry === true }), o.dry === true)) w.say(line)
    return 0
}
