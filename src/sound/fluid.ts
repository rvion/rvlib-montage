// FluidSynth through a General MIDI soundfont: a .mid to a float wav, and that wav read back as samples. The machine's
// fluidsynth and the house soundfont, MONTAGE_SOUNDFONT names another. Used by the score's GM tracks (score/gm-render.ts)
// and by `sk sound midi`
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const FLUID = ['/opt/homebrew/bin/fluidsynth', '/usr/local/bin/fluidsynth', '/usr/bin/fluidsynth']

/** the fluidsynth binary, or a loud error naming the install */
export function fluidsynth(): string {
    const found = FLUID.find((f) => existsSync(f)) ?? Bun.which('fluidsynth')
    if (!found) throw new Error('no fluidsynth on this machine: brew install fluid-synth')
    return found
}

/** the soundfont: MONTAGE_SOUNDFONT (or the older SK_SOUNDFONT), else GeneralUser GS in ~/.local/share/soundfonts */
export function soundfont(): string {
    const f = process.env.MONTAGE_SOUNDFONT ?? process.env.SK_SOUNDFONT ?? join(homedir(), '.local/share/soundfonts/GeneralUser-GS.sf2')
    if (!existsSync(f)) throw new Error(`no soundfont ${f}: put GeneralUser-GS.sf2 there, or name one in MONTAGE_SOUNDFONT`)
    return f
}

let version: string | null = null
/** what a GM render is keyed on beside its notes: the soundfont by path, size and time, and fluidsynth's version */
export function fluidIdentity(): string {
    version ??= Bun.spawnSync([fluidsynth(), '--version'], { stdout: 'pipe' }).stdout.toString().split('\n')[0] ?? ''
    const sf = soundfont()
    const st = statSync(sf)
    return `${version} ${sf} ${st.size} ${st.mtimeMs}`
}

/** a .mid to a 32 bit float stereo wav at `rate`; `room`: fluidsynth's own reverb and chorus on (a song alone), off for
 *  a stem the score's room takes */
export function fluidRender(mid: string, out: string, o: { rate: number; room: boolean; gain?: number }): void {
    // prettier-ignore
    const args = [fluidsynth(), '-ni', '-q', '-g', String(o.gain ?? 1), '-r', String(o.rate), '-R', o.room ? '1' : '0', '-C', o.room ? '1' : '0', '-O', 'float', '-T', 'wav', '-F', out, soundfont(), mid]
    const r = Bun.spawnSync(args, { stdout: 'pipe', stderr: 'pipe' })
    if (r.exitCode !== 0 || !existsSync(out)) throw new Error(`fluidsynth ${mid}: exit ${r.exitCode}: ${r.stderr.toString().trim().split('\n').slice(-3).join(' ')}`)
}

/** a float or 16 bit pcm wav's two channels (a mono one doubled) */
export function readWav(file: string): { rate: number; left: Float32Array; right: Float32Array } {
    const b = readFileSync(file)
    if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`${file}: not a wav`)
    let at = 12
    let fmt: { format: number; channels: number; rate: number; bits: number } | null = null
    while (at + 8 <= b.length) {
        const id = b.toString('latin1', at, at + 4)
        const size = b.readUInt32LE(at + 4)
        const body = at + 8
        if (id === 'fmt ') fmt = { format: b.readUInt16LE(body), channels: b.readUInt16LE(body + 2), rate: b.readUInt32LE(body + 4), bits: b.readUInt16LE(body + 14) }
        if (id === 'data') {
            if (!fmt) throw new Error(`${file}: data before fmt`)
            const float = fmt.format === 3 || (fmt.format === 0xfffe && fmt.bits === 32)
            const width = fmt.bits / 8
            const n = Math.floor(Math.min(size, b.length - body) / (width * fmt.channels))
            const left = new Float32Array(n)
            const right = new Float32Array(n)
            for (let i = 0; i < n; i++) {
                const p = body + i * width * fmt.channels
                const read = (q: number): number => (float ? b.readFloatLE(q) : fmt!.bits === 16 ? b.readInt16LE(q) / 32768 : b.readInt32LE(q) / 2147483648)
                left[i] = read(p)
                right[i] = fmt.channels > 1 ? read(p + width) : left[i]!
            }
            return { rate: fmt.rate, left, right }
        }
        at = body + size + (size % 2)
    }
    throw new Error(`${file}: no data chunk`)
}
