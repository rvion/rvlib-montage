// the signal blocks the score's synth is made of, each a pure function over Float32Arrays: the ADSR points, the biquad
// (the Web Audio formulas, so an instrument sounds as it does in a browser synth), the compressor, the soft ceiling and
// an FFT convolution for the room. Hot loops sit in top level functions over their arrays, no closure per sample

/** [seconds from note start, gain] points; the last one is 0 at release end. A note released during its attack or
 *  decay releases from the level it reached, never from the peak, so a short note never clicks */
export function envPoints(env: { a: number; d: number; s: number; r: number }, dur: number, peak: number): [number, number][] {
    const a = Math.max(0.001, env.a)
    const d = Math.max(0, env.d)
    const s = Math.max(0, Math.min(1, env.s)) * peak
    const r = Math.max(0.005, env.r)
    const off = Math.max(0, dur)
    const pts: [number, number][] = [[0, 0]]
    if (off <= a) pts.push([off, peak * (off / a)])
    else {
        pts.push([a, peak])
        if (off <= a + d) pts.push([off, d === 0 ? s : peak + (s - peak) * ((off - a) / d)])
        else {
            pts.push([a + d, s])
            pts.push([off, s])
        }
    }
    const last = pts[pts.length - 1]
    pts.push([(last?.[0] ?? off) + r, 0])
    return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1]?.[0] || p[1] !== pts[i - 1]?.[1])
}

/** multiplies `buf` (its first sample at `t0` seconds after the note start) by the envelope's points */
export function applyEnvelope(buf: Float32Array, n: number, t0: number, rate: number, pts: readonly [number, number][]): void {
    let k = 1
    for (let i = 0; i < n; i++) {
        const t = t0 + i / rate
        while (k < pts.length - 1 && t > pts[k]![0]) k++
        const p = pts[k - 1]!
        const q = pts[k]!
        const g = t >= q[0] ? q[1] : q[0] === p[0] ? q[1] : p[1] + (q[1] - p[1]) * ((t - p[0]) / (q[0] - p[0]))
        buf[i] = buf[i]! * (t < 0 ? 0 : g)
    }
}

export type FilterType = 'lowpass' | 'highpass' | 'bandpass'

/** a biquad in place, Web Audio's coefficients: lowpass and highpass read q in dB, bandpass as a plain q */
export function biquad(buf: Float32Array, n: number, rate: number, type: FilterType, freq: number, q: number): void {
    const f = Math.max(1, Math.min(rate / 2 - 1, freq))
    const w0 = (2 * Math.PI * f) / rate
    const cw = Math.cos(w0)
    const sw = Math.sin(w0)
    let b0: number, b1: number, b2: number
    let alpha: number
    if (type === 'bandpass') {
        alpha = sw / (2 * Math.max(1e-4, q))
        b0 = alpha
        b1 = 0
        b2 = -alpha
    } else {
        alpha = sw / (2 * 10 ** (q / 20))
        const sign = type === 'lowpass' ? 1 : -1
        b0 = (1 - sign * cw) / 2
        b1 = sign * (1 - sign * cw)
        b2 = b0
    }
    const a0 = 1 + alpha
    biquadRun(buf, n, b0 / a0, b1 / a0, b2 / a0, (-2 * cw) / a0, (1 - alpha) / a0)
}

function biquadRun(buf: Float32Array, n: number, b0: number, b1: number, b2: number, a1: number, a2: number): void {
    let z1 = 0
    let z2 = 0
    for (let i = 0; i < n; i++) {
        const x = buf[i]!
        const y = b0 * x + z1
        z1 = b1 * x - a1 * y + z2
        z2 = b2 * x - a2 * y
        buf[i] = y
    }
}

const CEILING = 0.98
const KNEE = 0.7

/** linear below the knee, tanh into the ceiling above it (slope 1 at the knee, so the join is smooth) */
export function softClip(x: number): number {
    const a = Math.abs(x)
    if (a <= KNEE) return x
    return Math.sign(x) * (KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE)))
}

export interface CompressorDef {
    /** dB */
    threshold: number
    /** dB */
    knee: number
    ratio: number
    /** seconds */
    attack: number
    release: number
}

const lin = (db: number): number => 10 ** (db / 20)
const dbOf = (x: number): number => 20 * Math.log10(Math.max(1e-12, x))

/** the static curve of a browser compressor: a knee shaped by `k`, then the ratio's line; the knee's `k` is searched so
 *  the curve meets the ratio's slope at the knee's top, and the output is lifted by its makeup gain */
function staticCurve(c: CompressorDef): { saturate: (x: number) => number; makeup: number } {
    const linThr = lin(c.threshold)
    const kneeThrDb = c.threshold + c.knee
    const kneeThr = lin(kneeThrDb)
    const slope = 1 / c.ratio
    const kneeCurve = (x: number, k: number): number => (x < linThr ? x : linThr + (1 - Math.exp(-k * (x - linThr))) / k)
    const slopeAt = (x: number, k: number): number => {
        if (x < linThr) return 1
        const x2 = x * 1.001
        return (dbOf(kneeCurve(x2, k)) - dbOf(kneeCurve(x, k))) / (dbOf(x2) - dbOf(x))
    }
    let lo = 0.1
    let hi = 10000
    let k = 5
    for (let i = 0; i < 15; i++) {
        if (slopeAt(kneeThr, k) < slope) hi = k
        else lo = k
        k = Math.sqrt(lo * hi)
    }
    const yKneeDb = dbOf(kneeCurve(kneeThr, k))
    const saturate = (x: number): number => (x < kneeThr ? kneeCurve(x, k) : lin(yKneeDb + slope * (dbOf(x) - kneeThrDb)))
    return { saturate, makeup: (1 / saturate(1)) ** 0.6 }
}

/** the release a browser compressor takes at 15, 10, 5 and 0 dB from its target, shares of its release time */
const RELEASE_ZONES = [0.09, 0.16, 0.42, 0.98] as const
/** a browser compressor sets its envelope's rate once a division of this many frames */
const DIVISION = 32

/** a stereo compressor in place, as a browser's (its dynamics compressor kernel): 6 ms of lookahead; a detector on the
 *  louder channel's attenuation that lets go over 2.5 ms; a gain that attacks at a rate set by the deepest attenuation
 *  it chases and releases faster the more it compresses (a curve through the four release zones); a sine warp on the
 *  gain, the makeup on top */
export function compress(l: Float32Array, r: Float32Array, rate: number, c: CompressorDef): void {
    const { saturate, makeup } = staticCurve(c)
    // the attenuation in dB of input, 0.05 dB a step, from -60 dB up to +24 dB
    const lo = -60
    const step = 0.05
    const table = new Float32Array(Math.ceil((24 - lo) / step) + 2)
    for (let i = 0; i < table.length; i++) {
        const x = lin(lo + i * step)
        table[i] = -dbOf(saturate(x) / x)
    }
    const [y1, y2, y3, y4] = RELEASE_ZONES.map((z) => z * rate * c.release) as [number, number, number, number]
    // the 4th order polynomial through (0, y1), (1, y2), (2, y3), (3, y4), the browser's own coefficients
    const poly: Poly = [
        0.9999999999999998 * y1 + 1.8432219684323923e-16 * y2 - 1.9373394351676423e-16 * y3 + 8.824516011816245e-18 * y4,
        -1.5788320352845888 * y1 + 2.3305837032074286 * y2 - 0.9141194204840429 * y3 + 0.1623677525612032 * y4,
        0.5334142869106424 * y1 - 1.272736789213631 * y2 + 0.9258856042207512 * y3 - 0.18656310191776226 * y4,
        0.08783463138207234 * y1 - 0.1694162967925622 * y2 + 0.08588057951595272 * y3 - 0.00429891410546283 * y4,
        -0.042416883008123074 * y1 + 0.1115693827987602 * y2 - 0.09764676325265872 * y3 + 0.028494263462021576 * y4,
    ]
    compressRun(l, r, { delay: Math.round(0.006 * rate), attack: Math.max(0.001, c.attack) * rate, detectorRelease: 0.0025 * rate, poly, table, lo, step, makeup })
}

type Poly = [number, number, number, number, number]

interface Kernel {
    /** frames of lookahead */
    delay: number
    /** frames */
    attack: number
    detectorRelease: number
    poly: Poly
    /** attenuation in dB by input dB, from `lo` a `step` apart */
    table: Float32Array
    lo: number
    step: number
    makeup: number
}

function compressRun(l: Float32Array, r: Float32Array, k: Kernel): void {
    const n = l.length
    const dl = new Float32Array(k.delay)
    const dr = new Float32Array(k.delay)
    const { table, lo, step } = k
    const last = table.length - 1
    const [ka, kb, kc, kd, ke] = k.poly
    let detector = 0
    let gain = 1
    let maxAttackDb = -1
    for (let d0 = 0; d0 < n; d0 += DIVISION) {
        // pre warped so the sine warp below lands on the detector's gain
        const desired = Math.asin(Math.min(1, detector)) / (Math.PI / 2)
        let envRate: number
        if (desired > gain) {
            maxAttackDb = -1
            let diff = dbOf(gain / desired)
            if (!Number.isFinite(diff)) diff = -1
            const x = 0.25 * (Math.min(0, Math.max(-12, diff)) + 12)
            const frames = ka + kb * x + kc * x * x + kd * x * x * x + ke * x * x * x * x
            envRate = lin(5 / frames)
        } else {
            let diff = desired > 0 ? dbOf(gain / desired) : 1
            if (!Number.isFinite(diff)) diff = 1
            if (maxAttackDb === -1 || maxAttackDb < diff) maxAttackDb = diff
            envRate = 1 - (0.25 / Math.max(0.5, maxAttackDb)) ** (1 / k.attack)
        }
        const end = Math.min(n, d0 + DIVISION)
        for (let i = d0; i < end; i++) {
            const x = Math.max(Math.abs(l[i]!), Math.abs(r[i]!))
            let att = 1
            let attDb = 0
            if (x > 1e-4) {
                const p = (20 * Math.log10(x) - lo) / step
                const j = Math.min(last - 1, Math.max(0, p | 0))
                const f = Math.min(1, Math.max(0, p - j))
                attDb = table[j]! + (table[j + 1]! - table[j]!) * f
                att = lin(-attDb)
            }
            const release = lin(Math.max(2, attDb) / k.detectorRelease) - 1
            detector = Math.min(1, detector + (att - detector) * (att > detector ? release : 1))
            if (envRate < 1) gain += (desired - gain) * envRate
            else gain = Math.min(1, gain * envRate)
            const g = k.makeup * Math.sin((Math.PI / 2) * gain)
            const at = i % k.delay
            const yl = dl[at]!
            const yr = dr[at]!
            dl[at] = l[i]!
            dr[at] = r[i]!
            l[i] = yl * g
            r[i] = yr * g
        }
    }
}

/** an in place radix 2 FFT; `inverse` scales by 1/n */
export function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const n = re.length
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1
        for (; j & bit; bit >>= 1) j ^= bit
        j ^= bit
        if (i < j) {
            const tr = re[i]!
            re[i] = re[j]!
            re[j] = tr
            const ti = im[i]!
            im[i] = im[j]!
            im[j] = ti
        }
    }
    const sign = inverse ? 1 : -1
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (sign * 2 * Math.PI) / len
        const wr = Math.cos(ang)
        const wi = Math.sin(ang)
        const half = len >> 1
        for (let i = 0; i < n; i += len) {
            let cr = 1
            let ci = 0
            for (let k = 0; k < half; k++) {
                const a = i + k
                const b = a + half
                const xr = re[b]! * cr - im[b]! * ci
                const xi = re[b]! * ci + im[b]! * cr
                re[b] = re[a]! - xr
                im[b] = im[a]! - xi
                re[a] = re[a]! + xr
                im[a] = im[a]! + xi
                const nr = cr * wr - ci * wi
                ci = cr * wi + ci * wr
                cr = nr
            }
        }
    }
    if (inverse) for (let i = 0; i < n; i++) {
        re[i] = re[i]! / n
        im[i] = im[i]! / n
    }
}

/** adds `gain` times (inL, inR) convolved with the stereo impulse (irL, irR) to (outL, outR): overlap add, both
 *  channels in one complex transform a block */
export function convolveInto(inL: Float32Array, inR: Float32Array, irL: Float32Array, irR: Float32Array, outL: Float32Array, outR: Float32Array, gain: number): void {
    const m = irL.length
    let size = 1
    while (size < 4 * m) size <<= 1
    const block = size - m + 1
    // the two impulses' spectra from one transform of irL + i irR, split by conjugate symmetry
    const hr = new Float64Array(size)
    const hi = new Float64Array(size)
    hr.set(irL)
    hi.set(irR)
    fft(hr, hi, false)
    const lr = new Float64Array(size)
    const li = new Float64Array(size)
    const rr = new Float64Array(size)
    const ri = new Float64Array(size)
    for (let k = 0; k < size; k++) {
        const j = (size - k) % size
        lr[k] = (hr[k]! + hr[j]!) / 2
        li[k] = (hi[k]! - hi[j]!) / 2
        rr[k] = (hi[k]! + hi[j]!) / 2
        ri[k] = (hr[j]! - hr[k]!) / 2
    }
    const xr = new Float64Array(size)
    const xi = new Float64Array(size)
    const yr = new Float64Array(size)
    const yi = new Float64Array(size)
    const n = outL.length
    for (let at = 0; at < inL.length; at += block) {
        const len = Math.min(block, inL.length - at)
        xr.fill(0)
        xi.fill(0)
        let loud = false
        for (let i = 0; i < len; i++) {
            xr[i] = inL[at + i]!
            xi[i] = inR[at + i]!
            if (xr[i] !== 0 || xi[i] !== 0) loud = true
        }
        if (!loud) continue
        fft(xr, xi, false)
        spectrumTimes(xr, xi, lr, li, yr, yi)
        fft(yr, yi, true)
        for (let i = 0; i < size && at + i < n; i++) outL[at + i] = outL[at + i]! + gain * yr[i]!
        spectrumTimes(xr, xi, rr, ri, yr, yi)
        fft(yr, yi, true)
        for (let i = 0; i < size && at + i < n; i++) outR[at + i] = outR[at + i]! + gain * yi[i]!
    }
}

function spectrumTimes(ar: Float64Array, ai: Float64Array, br: Float64Array, bi: Float64Array, or: Float64Array, oi: Float64Array): void {
    for (let k = 0; k < ar.length; k++) {
        or[k] = ar[k]! * br[k]! - ai[k]! * bi[k]!
        oi[k] = ar[k]! * bi[k]! + ai[k]! * br[k]!
    }
}
