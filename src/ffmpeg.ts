// the one way shipkit spawns ffmpeg and ffprobe: a run that fails loud with ffmpeg's own words, a probe, the nine
// frame sheet. The binaries resolve once, with the homebrew path for processes started without it. Every spawn goes
// through `tools` (MediaTools), so a suite stands in a fake with useMediaTools and starts no process
import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const FFMPEG = Bun.which('ffmpeg') ?? '/opt/homebrew/bin/ffmpeg'
const FFPROBE = Bun.which('ffprobe') ?? '/opt/homebrew/bin/ffprobe'

export type MediaTool = 'ffmpeg' | 'ffprobe'
/** one run of a media tool: its exit code, its stdout, its stderr */
export type MediaRun = { code: number | null; stdout: Buffer; stderr: string }
/** the media tools, args as the tool takes them: spawned, or a suite's fake */
export type MediaTools = {
    run(tool: MediaTool, args: readonly string[], o?: { nice?: number }): Promise<MediaRun>
    runSync(tool: MediaTool, args: readonly string[]): MediaRun
    /** what to install when a tool is missing, null when both are there */
    missing(): string | null
}

const niced = (cmd: string[], nice?: number): string[] => (nice ? ['nice', '-n', String(nice), ...cmd] : cmd)
const binOf = (tool: MediaTool): string => (tool === 'ffmpeg' ? FFMPEG : FFPROBE)

const spawned: MediaTools = {
    run: (tool, args, o = {}) =>
        new Promise((ok, fail) => {
            const cmd = niced([binOf(tool), ...args], o.nice)
            const p = spawn(cmd[0]!, cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] })
            const out: Buffer[] = []
            let err = ''
            p.stdout.on('data', (d: Buffer) => out.push(d))
            p.stderr.on('data', (d: Buffer) => (err += d.toString()))
            p.on('error', (e) => fail(new Error(`${binOf(tool)}: ${e.message}; brew install ffmpeg`)))
            p.on('close', (code) => ok({ code, stdout: Buffer.concat(out), stderr: err }))
        }),
    runSync: (tool, args) => {
        const r = Bun.spawnSync([binOf(tool), ...args], { stdout: 'pipe', stderr: 'pipe' })
        return { code: r.exitCode, stdout: Buffer.from(r.stdout), stderr: r.stderr.toString() }
    },
    missing: () => {
        for (const [name, bin] of [['ffmpeg', FFMPEG], ['ffprobe', FFPROBE]] as const) if (!Bun.which(bin)) return `${name} not found: brew install ffmpeg`
        return null
    },
}

let tools: MediaTools = spawned

/** the media tools every call here runs: a fake for a suite, undefined puts the spawned ones back */
export function useMediaTools(t: MediaTools | undefined): void {
    tools = t ?? spawned
}

/** the media tools in use, for a caller that runs a tool with its own flags */
export const mediaTools = (): MediaTools => tools

/** ffmpeg and ffprobe on this machine, or what to install */
export function ffmpegMissing(): string | null {
    return tools.missing()
}

const failure = (args: readonly string[], err: string, code: number | null): Error =>
    new Error(`ffmpeg → ${basename(args.at(-1) ?? '')}: ${err.trim().split('\n').slice(-6).join('\n') || `exit ${code}`}`)

const QUIET = ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error']

/** ffmpeg with `args` after `-hide_banner -nostdin -y -loglevel error`; resolves to its stderr, rejects with it */
export async function ffmpeg(args: readonly string[], o: { nice?: number } = {}): Promise<string> {
    const r = await tools.run('ffmpeg', [...QUIET, ...args], o)
    if (r.code !== 0) throw failure(args, r.stderr, r.code)
    return r.stderr
}

/** ffmpeg writing to its stdout (`-` its output), sync: the bytes it wrote; throws with its own words */
export function ffmpegBytes(args: readonly string[]): Buffer {
    const r = tools.runSync('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args])
    if (r.code !== 0) throw failure(args, r.stderr, r.code)
    return r.stdout
}

/** one ffprobe of a media file: its length in seconds; throws when ffprobe cannot read it or finds no length */
export function duration(file: string): number {
    const r = tools.runSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
    const d = Number(r.stdout.toString().trim())
    if (r.code !== 0 || !(d > 0)) throw new Error(`ffprobe ${file}: ${r.stderr.trim() || 'no length'}`)
    return d
}

/** one ffprobe of a media file: its length and its video stream's size, null when it has none */
export function probeMedia(file: string): { duration: number; video: { width: number; height: number } | null } {
    const r = tools.runSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file])
    if (r.code !== 0) throw new Error(`ffprobe ${file}: ${r.stderr.trim() || `exit ${r.code}`}`)
    const j = JSON.parse(r.stdout.toString()) as { streams?: { codec_type?: string; width?: number; height?: number }[]; format?: { duration?: string } }
    const d = Number(j.format?.duration)
    if (!(d > 0)) throw new Error(`ffprobe ${file}: no length`)
    const v = j.streams?.find((s) => s.codec_type === 'video')
    return { duration: d, video: v?.width && v.height ? { width: v.width, height: v.height } : null }
}

/** an image's size in pixels, by one ffprobe; throws when it holds no picture */
export function imageSize(file: string): { width: number; height: number } {
    // a png says its size in its first 24 bytes: no ffprobe (85 to 134 ms under load)
    const png = pngSize(file)
    if (png) return png
    const r = tools.runSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file])
    const m = /^(\d+)x(\d+)/.exec(r.stdout.toString().trim())
    if (r.code !== 0 || !m) throw new Error(`ffprobe ${file}: ${r.stderr.trim() || 'no picture'}`)
    return { width: Number(m[1]), height: Number(m[2]) }
}

/** a png's size from its IHDR chunk, null for any other file */
export function pngSize(file: string): { width: number; height: number } | null {
    let fd: number | null = null
    try {
        fd = openSync(file, 'r')
        const b = Buffer.alloc(24)
        if (readSync(fd, b, 0, 24, 0) < 24) return null
        if (b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a || b.toString('latin1', 12, 16) !== 'IHDR') return null
        return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    } catch {
        return null
    } finally {
        if (fd !== null) closeSync(fd)
    }
}

const probed = new Map<string, Promise<number>>()

/** a media file's length like `duration`, probed once per file and state in this process, the probes side by side: a
 *  cut that plays one sfx on many lines asks once */
export function durationOf(file: string): Promise<number> {
    const st = statSync(file)
    const k = `${file}\0${st.size}\0${st.mtimeMs}`
    const had = probed.get(k)
    if (had) return had
    const p = (async () => {
        const r = await tools.run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
        const d = Number(r.stdout.toString().trim())
        if (r.code !== 0 || !(d > 0)) throw new Error(`ffprobe ${file}: ${r.stderr.trim() || 'no length'}`)
        return d
    })()
    probed.set(k, p)
    return p
}

/** the media file carries a sound stream */
export function hasAudio(file: string): boolean {
    const r = tools.runSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file])
    if (r.code !== 0) throw new Error(`ffprobe ${file}: ${r.stderr.trim() || `exit ${r.code}`}`)
    return r.stdout.toString().trim() !== ''
}

/** a sound's integrated loudness (LUFS) and true peak (dBTP), as ffmpeg's ebur128 measures them */
export async function loudness(file: string): Promise<{ lufs: number; truePeak: number }> {
    const log = await ffmpeg(['-nostats', '-loglevel', 'info', '-i', file, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'])
    const summary = log.split('Summary:').at(-1) ?? ''
    // silence measures -inf: floored, so the value stays a number in json
    const num = (v: string | undefined): number => (v === '-inf' ? -120 : Number(v ?? Number.NaN))
    const lufs = num(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1])
    const truePeak = num(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1])
    if (Number.isNaN(lufs) || Number.isNaN(truePeak)) throw new Error(`ebur128 ${basename(file)}: no loudness summary in ffmpeg's log`)
    return { lufs, truePeak }
}

/** each channel's RMS level in dB, in channel order; a silent channel -120 */
export async function channelLevels(file: string): Promise<number[]> {
    const log = await ffmpeg(['-nostats', '-loglevel', 'info', '-i', file, '-map', '0:a', '-af', 'astats=measure_overall=none:measure_perchannel=RMS_level', '-f', 'null', '-'])
    return [...log.matchAll(/RMS level dB: (\S+)/g)].map((m) => (m[1] === '-inf' ? -120 : Math.max(-120, Number(m[1]))))
}

/** loudness() of a file that never changes under its name (a cached render), kept beside it */
export async function loudnessKept(file: string): Promise<{ lufs: number; truePeak: number }> {
    const json = `${file}.loudness.json`
    if (existsSync(json)) return JSON.parse(readFileSync(json, 'utf8')) as { lufs: number; truePeak: number }
    const m = await loudness(file)
    writeFileSync(json, JSON.stringify(m))
    return m
}

/** nine frames of a clip evenly spaced, three by three on one png: how a shot is judged */
export async function sheetOf(clip: string, seconds: number, png: string): Promise<void> {
    await ffmpeg(['-i', clip, '-vf', `fps=${(9 / seconds).toFixed(4)},scale=480:-2,tile=3x3`, '-frames:v', '1', png])
}
