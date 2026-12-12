// what a phone or a laptop plays of a score: its level above HEARD_HZ beside its full band level, over a sliding window,
// and each stretch where the heard level falls far under its own median while the full band holds, as the score plays
// (wiki tools/trailer/index.md, the score's levels): a section carried by a part under HEARD_HZ (a held sub-bass) reads
// loud on a meter and plays nearly nothing on small speakers. A section quiet in every band is the cut's dynamics
import { biquad } from './dsp.ts'

/** the lowest frequency a phone or a laptop speaker plays */
export const HEARD_HZ = 150
/** the window each level is read over: a listener's short term */
export const WINDOW_S = 3
const HOP_S = 0.5
/** a dip: the heard level this far under its median, and this much further under it than the full band … */
export const DIP_DB = 3
/** … for this long */
export const DIP_S = 3

/** the window centred at `at` seconds: its heard level and its full band level, dB */
export type Heard = { at: number; db: number; full: number }
/** `under`: the heard level's deepest fall under its median; `full`: the full band's level against its own median there */
export type Dip = { from: number; to: number; under: number; full: number; sections: string[] }

const db = (x: number): number => (x > 0 ? 10 * Math.log10(x) : -120)

/** the power of both channels, summed from the start: a window's power is a difference of two */
function cumulative(l: Float32Array, r: Float32Array, n: number): Float64Array {
    const power = new Float64Array(n + 1)
    for (let i = 0; i < n; i++) power[i + 1] = power[i]! + (l[i]! * l[i]! + r[i]! * r[i]!) / 2
    return power
}

/** a stereo render's heard and full band levels every HOP_S, each over WINDOW_S */
export function heardCurve(left: Float32Array, right: Float32Array, rate: number): Heard[] {
    const n = Math.min(left.length, right.length)
    const full = cumulative(left, right, n)
    const [l, r] = [left.slice(0, n), right.slice(0, n)]
    for (const ch of [l, r]) for (let k = 0; k < 2; k++) biquad(ch, n, rate, 'highpass', HEARD_HZ, 0)
    const heard = cumulative(l, r, n)
    const w = Math.round(WINDOW_S * rate)
    const out: Heard[] = []
    for (let a = 0; a + w <= n; a += Math.round(HOP_S * rate))
        out.push({ at: +((a + w / 2) / rate).toFixed(3), db: +db((heard[a + w]! - heard[a]!) / w).toFixed(2), full: +db((full[a + w]! - full[a]!) / w).toFixed(2) })
    return out
}

const medianOf = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1]!

/** the median heard level while the score plays and each run of windows, DIP_S long or longer, whose heard level is
 *  DIP_DB under that median and DIP_DB further under it than the full band is under its own. A window counts when it
 *  lies whole inside sections that play notes and ends before the score's `stop`: a silence the cut wrote (a stop, a
 *  section with no notes) is never a dip */
export function heardDips(curve: readonly Heard[], spans: readonly { name: string; at: number; seconds: number; notes: number }[], stop: number | null): { median: number; dips: Dip[] } {
    const half = WINDOW_S / 2
    const playing = (x: number): boolean => spans.some((s) => s.notes > 0 && x >= s.at - 1e-6 && x <= s.at + s.seconds + 1e-6)
    const counted = curve.filter((h) => playing(h.at - half) && playing(h.at + half) && (stop === null || h.at + half <= stop + 1e-6))
    if (counted.length === 0) return { median: -120, dips: [] }
    const [median, fullMedian] = [medianOf(counted.map((h) => h.db)), medianOf(counted.map((h) => h.full))]
    const dips: Dip[] = []
    let run: Heard[] = []
    const close = (): void => {
        if (run.length === 0) return
        // the run's own span, its windows' centres plus a hop: the time the level stays down
        if (run.at(-1)!.at - run[0]!.at + HOP_S >= DIP_S - 1e-6) {
            const low = run.reduce((a, b) => (b.db < a.db ? b : a))
            dips.push({
                from: +(run[0]!.at - half).toFixed(2),
                to: +(run.at(-1)!.at + half).toFixed(2),
                under: +(median - low.db).toFixed(1),
                full: +(low.full - fullMedian).toFixed(1),
                sections: spans.filter((s) => s.at <= run.at(-1)!.at && s.at + s.seconds > run[0]!.at).map((s) => s.name),
            })
        }
        run = []
    }
    for (const h of counted) {
        const prev = run.at(-1)
        if (prev && h.at - prev.at > HOP_S + 1e-6) close()
        const fall = h.db - median
        if (fall < -DIP_DB && fall - (h.full - fullMedian) < -DIP_DB) run.push(h)
        else close()
    }
    close()
    return { median: +median.toFixed(1), dips }
}

const signed = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`

/** a dip as one line */
export const dipLine = (d: Dip, median: number): string =>
    `score heard level ${d.under.toFixed(1)} dB under its median above ${HEARD_HZ} Hz (${median.toFixed(1)} dB, what a phone or a laptop plays) while its full band stays at ${signed(d.full)} dB, from ${d.from.toFixed(1)} s to ${d.to.toFixed(1)} s (${d.sections.join(', ')}): what carries it lies under ${HEARD_HZ} Hz, so it all but vanishes on small speakers; give it parts with body over ${HEARD_HZ} Hz (a bass with harmonics, pads, a hat)`
