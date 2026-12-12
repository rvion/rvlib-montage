// a build's phases on one clock, for `sk trailer --profile`: each span its name, its start and its length since the
// process started. A few performance.now calls a phase, so always recorded, printed only when asked. Spans that run
// side by side (the takes, the sections, the mix) overlap: their shares sum past 100 %
export interface Span {
    name: string
    at: number
    ms: number
}

const spans: Span[] = []

/** `fn` timed under `name` */
export async function timed<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
    const at = performance.now()
    try {
        return await fn()
    } finally {
        spans.push({ name, at, ms: performance.now() - at })
    }
}

/** a span measured by its caller: the process's own start, before any module of the build loaded */
export const span = (name: string, at: number, ms: number): void => void spans.push({ name, at, ms })

/** every span by its start, its seconds and its share of the whole run, then the whole run */
export function profileLines(): string[] {
    const wall = performance.now()
    const s = (ms: number): string => (ms / 1000).toFixed(2).padStart(7)
    const w = Math.max(5, ...spans.map((x) => x.name.length))
    return [
        `profile: ${'phase'.padEnd(w)}  start  seconds  share`,
        ...[...spans].sort((a, b) => a.at - b.at).map((x) => `profile: ${x.name.padEnd(w)} ${s(x.at)} ${s(x.ms)}  ${((100 * x.ms) / wall).toFixed(0).padStart(4)} %`),
        `profile: ${'the whole run'.padEnd(w)} ${s(0)} ${s(wall)}   100 %`,
    ]
}
