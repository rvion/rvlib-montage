// a `film cast` take: a terminal session drawn by xterm.js in montage's own browser, frame by frame. The line names an
// asciicast (.cast), replayed as it is, or a script (.json, record.ts), recorded for real each time the take films and
// kept beside it as `<take>.cast`. The terminal fills the take's frame (the shot's, or its envelope's box), its cells
// as big as its columns and rows allow
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { googleFont } from '../fonts.ts'
import { filmPage } from '../page-film.ts'
import { type CastScript, recordCast } from './record.ts'

/** a terminal's colours: its ground, its ink, its dim grey */
export const CAST_THEMES = {
    dark: { bg: '#0d1626', fg: '#c9d6ee', dim: '#5b6b88' },
    light: { bg: '#fbfbf8', fg: '#1d2433', dim: '#8a93a6' },
} as const
export type CastTheme = keyof typeof CAST_THEMES

/** the face a terminal is drawn with when the line names none */
export const CAST_FONT = 'JetBrains Mono'

export interface CastLook {
    /** cast time the take starts at, seconds */
    from?: number
    /** cast seconds a second of the take */
    speed?: number
    /** a pause longer than this is cut to it, seconds */
    idle?: number
    /** a burst of output spread at this many lines a second */
    trickle?: number
    theme?: CastTheme
    font?: string
}

const asset = (name: string): string => {
    const dir = dirname(Bun.resolveSync(`@xterm/${name === 'addon-image.js' ? 'addon-image' : 'xterm'}/package.json`, import.meta.dir))
    return { 'xterm.js': join(dir, 'lib/xterm.js'), 'xterm.css': join(dir, 'css/xterm.css'), 'addon-image.js': join(dir, 'lib/addon-image.js') }[name]!
}

const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css' }

/** film the cast at `file` into `out`, `seconds` long at the frame `size`, a script's recording kept at `recordTo`; the
 *  line that says what it filmed */
export async function filmCast(file: string, look: CastLook, o: { out: string; seconds: number; size: readonly [number, number]; fps: number; recordTo?: string; say?: (l: string) => void }): Promise<string> {
    if (!existsSync(file)) throw new Error(`film cast: no file ${file}`)
    let cast = file
    let recorded = ''
    if (/\.json$/i.test(file)) {
        // a script records for real each time the take films, so a refilm shows what the command prints now
        cast = o.recordTo ?? `${o.out}.cast`
        recorded = `${await recordCast(JSON.parse(readFileSync(file, 'utf8')) as CastScript, dirname(file), cast)}; `
    }
    const theme = CAST_THEMES[look.theme ?? 'dark']
    const family = look.font ?? CAST_FONT
    const [regular, bold] = await Promise.all([googleFont(family, 400), googleFont(family, 700).catch(() => null)])
    const here = import.meta.dir
    const routes: Record<string, string> = {
        '/': join(here, 'replay.html'),
        '/replay.js': join(here, 'replay.js'),
        '/xterm.js': asset('xterm.js'),
        '/xterm.css': asset('xterm.css'),
        '/addon-image.js': asset('addon-image.js'),
        '/cast': cast,
        '/font': regular,
        '/font-bold': bold ?? regular,
    }
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            const path = new URL(req.url).pathname
            const f = routes[path]
            if (!f) return new Response('not found', { status: 404 })
            return new Response(Bun.file(f), { headers: { 'content-type': TYPES[f.split('.').pop() ?? ''] ?? 'application/octet-stream' } })
        },
    })
    try {
        const q = new URLSearchParams({ from: String(look.from ?? 0), speed: String(look.speed ?? 1), bg: theme.bg, fg: theme.fg, dim: theme.dim, ...(look.idle !== undefined ? { idle: String(look.idle) } : {}), ...(look.trickle ? { trickle: String(look.trickle) } : {}) })
        const said = await filmPage({ url: `http://127.0.0.1:${server.port}/?${q}`, viewport: o.size, out: o.out, seconds: o.seconds, fps: o.fps, step: '__trailerStep', ...(o.say ? { say: o.say } : {}) })
        return `${recorded}${said.replace(/ of http:\/\/\S+/, ` of ${file.split('/').pop()}`)}`
    } finally {
        server.stop(true)
    }
}
