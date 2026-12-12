// the helpers a stage's `{…}` expressions and the `code` block read without importing them: easings, the cut out
// motions (pop, hop, boil, slam), seeded chance. Pure, and the same numbers on every machine and every build

export const clamp = (x: number, a = 0, b = 1): number => Math.max(a, Math.min(b, x))
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k
/** ease out, cubic: fast then settling */
export const ease = (k: number): number => 1 - (1 - clamp(k)) ** 3
export const easeIn = (k: number): number => clamp(k) ** 3
export const easeIo = (k: number): number => {
    const x = clamp(k)
    return 3 * x * x - 2 * x * x * x
}
/** past 1 and back: the overshoot of a pop */
export const back = (k: number, s = 2.2): number => {
    const x = clamp(k) - 1
    return x * x * ((s + 1) * x + s) + 1
}
/** 0 before `t0`, then a scale that overshoots and lands on 1 over `dur` */
export const pop = (t: number, t0: number, dur = 0.35): number => (t < t0 ? 0 : back((t - t0) / dur))
/** a stamp slammed down at `t0`: 2.4 times its size, down to 1 over `dur`; 0 before */
export const slam = (t: number, t0: number, dur = 0.14): number => (t < t0 ? 0 : 1 + 1.4 * (1 - ease((t - t0) / dur)))
/** the height of a hop at `t`, negative is up: `amp` pixels every `period` seconds */
export const hop = (t: number, period = 0.5, amp = 18, phase = 0): number => -Math.abs(Math.sin((t / period + phase) * Math.PI)) * amp

/** a number from 0 to 1 of its key alone: the same key, the same number */
export function rnd(...key: unknown[]): number {
    let h = 2166136261
    const s = JSON.stringify(key)
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    // a final mix, so that keys one character apart land far apart
    h ^= h >>> 15
    h = Math.imul(h, 2246822507)
    h ^= h >>> 13
    h = Math.imul(h, 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
}
export const uniform = (a: number, b: number, ...key: unknown[]): number => a + rnd(...key) * (b - a)
export const pick = <T>(list: readonly T[], ...key: unknown[]): T => list[Math.floor(rnd(...key) * list.length) % list.length]!
/** a cut out's life: a small turn, `amp` degrees at most, a new one each drawing at 12 a second */
export const boil = (t: number, seed: unknown, amp = 1.2): number => (rnd('boil', seed, Math.floor(t * 12)) * 2 - 1) * amp

export const { sin, cos, abs, min, max, floor, round, sqrt, PI } = Math
