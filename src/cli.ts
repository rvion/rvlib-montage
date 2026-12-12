#!/usr/bin/env bun
// rvlib-montage: a `.trailer` text file → an mp4. One verb a call, every module loaded inside it
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const HELP = `rvlib-montage: a video from a text file

usage
  rvlib-montage [file|folder] [--refilm [a,b]] [--final] [--variant <v>] [--draft [--strip]] [--mock] [--profile]
  rvlib-montage check [file|folder] [--variant <v>]   parse, check, print the timeline (about 0.1 s)
  rvlib-montage shot <name> [file|folder] [--refilm [a,b]]   one shot alone with its titles, and its nine frames
  rvlib-montage section <name> [file|folder] [--final]   one section with its window of the sound
  rvlib-montage score [file|folder]                   the score alone: wav, waveform png, General MIDI
  rvlib-montage levels [file|folder]                  each section's mean and peak in the built mp4
  rvlib-montage clip <from> [<to>] [file|folder] [--version v<n>] [--pad <s>]   a passage with its sound
  rvlib-montage keep v<n> [file|folder]               keep the built cut as a version
  rvlib-montage footage <shot,…> [file|folder]        the take file of each shot
  rvlib-montage watch [file|folder] [--final]         build again after each save
  rvlib-montage prune [--dry]                         trim the cache to what the cuts use
  rvlib-montage sound voice "<line>" --out <file> [--eleven <id> | --clone <clip> | --design "<words>" | --take <file>]
  rvlib-montage sound sfx "<prompt>" --out <file> [--seconds 2] [--hit]     a sound effect (comfy-ts)
  rvlib-montage sound music "<prompt>" --out <file> [--engine stable-audio|ace-step] [--seconds 30]
  rvlib-montage sound midi <file.mid> --out <file>    a MIDI file through FluidSynth
  rvlib-montage sound measure <file>                  length, peak, loudness, onsets, a waveform png
  rvlib-montage sound gm                              the General MIDI names a score takes
  rvlib-montage sound credits                         the ElevenLabs characters left
  rvlib-montage thumbnail [recipe] [file|folder] [--shot <name>] [--at <s>] [--crop x,y,w,h] [--title --line --chip --badge]
                [--layout card|poster] [--place left|right|center] [--wordmark <png>|logo] [--tag <words>]… [--figure <png>]…
                [--studio <png>] [--video <mp4> | --frame <still>] [--plain] [--out <file>]
                                                      the start image (or end image) from a frame of a shot preview
  rvlib-montage init [name]                           a first film that renders at once, and its config
  rvlib-montage cast <script.json> [--out <file.cast>]   record a terminal session for film cast, kept as a file
  rvlib-montage cutout <photo> [--subject "<name>"] [--out <png>]   a photo's subject lifted from its background (GPU box)

No file: the one .trailer under trailer/<name>/. A folder: its main.trailer. Outputs land in trailer/<name>/out/.
A project's brand, voices, film kinds and commands: montage.config.ts at its root (the README, Project config).
The language: https://github.com/rvion/rvlib-montage#the-language
`

const VERBS = new Set(['check', 'shot', 'section', 'score', 'levels', 'clip', 'keep', 'footage', 'watch', 'prune', 'sound', 'thumbnail', 'init', 'cast', 'cutout'])
const VALUED = new Set(['--variant', '--version', '--pad', '--root', '--by', '--eleven', '--model', '--stability', '--similarity', '--speed', '--clone', '--transcript', '--design', '--design-line', '--design-seed', '--engine', '--language', '--comfy', '--seed', '--take', '--offset', '--mask', '--tweak', '--out', '--seconds', '--shot', '--at', '--video', '--frame', '--crop', '--title', '--line', '--chip', '--badge', '--layout', '--place', '--wordmark', '--studio', '--tag', '--figure', '--subject'])

/** the words and the flags of argv; `--refilm` takes a value only when the next word is no flag and names shots */
export function parseArgs(argv: readonly string[]): { words: string[]; flags: Record<string, string | true> } {
    const words: string[] = []
    const flags: Record<string, string | true> = {}
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]!
        if (!a.startsWith('--')) {
            words.push(a)
            continue
        }
        const eq = a.indexOf('=')
        if (eq > 0) flags[a.slice(0, eq)] = a.slice(eq + 1)
        else if (VALUED.has(a)) flags[a] = argv[++i] ?? ''
        else if (a === '--refilm' && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith('--') && !argv[i + 1]!.endsWith('.trailer') && !existsSync(argv[i + 1]!)) flags[a] = argv[++i]!
        else flags[a] = true
    }
    return { words, flags }
}

/** the repo a cut lives in: the nearest folder up with a .git or a package.json */
const rootOf = (cwd: string): string => {
    for (let d = resolve(cwd); ; d = dirname(d)) {
        if (existsSync(join(d, '.git')) || existsSync(join(d, 'package.json'))) return d
        if (dirname(d) === d) return resolve(cwd)
    }
}

/** the help's lines of the project's own commands and film kinds, from its montage.config.ts */
async function projectHelp(root: string): Promise<string> {
    const { configFile, loadConfig } = await import('./config.ts')
    if (!configFile(root)) return ''
    const c = loadConfig(root)
    const rows = [
        ...Object.entries(c?.commands ?? {}).map(([k, v]) => `  rvlib-montage ${k.padEnd(38)}${v.description}`),
        ...Object.entries(c?.films ?? {}).map(([k, v]) => `  film ${k.padEnd(46)}a ${v.film}${v.description ? `: ${v.description}` : ''}`),
    ]
    return rows.length ? `\nthis project (montage.config.ts)\n${rows.join('\n')}\n` : ''
}

async function main(argv: readonly string[]): Promise<number> {
    const say = (l: string): void => void process.stdout.write(`${l}\n`)
    // a film row of the config, called by a build with the row's raw words: never read as flags
    if (argv[0] === 'row') return (await import('./config.ts')).runRow(resolve(argv[1] ?? '.'), argv.slice(2), say)
    const { words, flags } = parseArgs(argv)
    const cwd = process.cwd()
    const w = { root: typeof flags['--root'] === 'string' ? resolve(flags['--root']) : rootOf(cwd), cwd, say }
    if (flags['--help'] || words[0] === 'help') {
        process.stdout.write(HELP + (await projectHelp(w.root)))
        return 0
    }
    // a command of the project's config, when the first word names one and no file
    if (words[0] !== undefined && !VERBS.has(words[0]) && !existsSync(words[0])) {
        const ran = await (await import('./config.ts')).runCommand(w.root, words[0], argv.slice(argv.indexOf(words[0]) + 1), say)
        if (ran !== null) return ran
    }
    const v = await import('./verbs.ts')
    const { Refused } = await import('./build.ts')
    const str = (k: string): string | undefined => (typeof flags[k] === 'string' ? (flags[k] as string) : undefined)
    const verb = words[0] !== undefined && VERBS.has(words[0]) ? words.shift()! : 'build'
    const need = (what: string): string => words.shift() ?? (() => { throw new Refused(`${verb}: give the ${what}`) })()
    try {
        switch (verb) {
            case 'check': return await v.checkVerb(w, { file: words[0], variant: str('--variant') })
            case 'shot': return await v.shotVerb(w, { name: need('shot name'), file: words[0], refilm: flags['--refilm'] })
            case 'section': return await v.sectionVerb(w, { name: need('section name'), file: words[0], final: flags['--final'] === true })
            case 'score': return await v.scoreVerb(w, { file: words[0] })
            case 'levels': return await v.levelsVerb(w, { file: words[0] })
            case 'clip': return await v.clipVerb(w, { from: need('moment to start from'), rest: words, version: str('--version'), pad: str('--pad') })
            case 'keep': return await v.keepVerb(w, { version: need('version (v<n>)'), file: words[0] })
            case 'footage': return await v.footageVerb(w, { names: need('shot names (a,b)'), file: words[0] })
            case 'watch': return await v.watchVerb(w, { file: words[0], final: flags['--final'] === true })
            case 'prune': return await v.pruneVerb(w, { dry: flags['--dry'] === true })
            case 'init':
                return await (await import('./init.ts')).initVerb(w, { name: words[0] })
            case 'cast': {
                const script = resolve(need('script (.json)'))
                const out = resolve(str('--out') ?? script.replace(/\.json$/i, '') + '.cast')
                w.say(await (await import('./cast/record.ts')).recordCast(JSON.parse(await Bun.file(script).text()), dirname(script), out))
                w.say(`ok: ${out}; film cast ${out.split('/').pop()} replays it`)
                return 0
            }
            case 'cutout': {
                const photo = resolve(need('photo'))
                const { liftPhoto } = await import('./cutout.ts')
                const { trailerCache } = await import('./host.ts')
                const comfy = str('--comfy') ?? (await (await import('./sound/index.ts')).brandSound(w.root))?.comfy
                const kept = await liftPhoto({ photo, subject: str('--subject') ?? null, comfy, dir: join(trailerCache(w.root, 'footage'), 'lifted'), say })
                const out = str('--out')
                if (out) (await import('node:fs')).copyFileSync(kept, resolve(out))
                say(`ok: ${out ? resolve(out) : kept}`)
                return 0
            }
            case 'thumbnail': {
                const { thumbnailVerb, recipeLines } = await import('./thumbnail/verb.ts')
                const { BUILT_IN } = await import('./thumbnail/recipe.ts')
                const own = Object.keys((await import('./config.ts')).loadConfig(w.root)?.thumbnails ?? {})
                const isRecipe = (x: string | undefined): boolean => x !== undefined && (x in BUILT_IN || own.includes(x))
                if (words[0] === 'list') {
                    for (const l of recipeLines(w.root)) w.say(l)
                    return 0
                }
                const recipe = isRecipe(words[0]) ? words.shift() : undefined
                // a repeated flag keeps each of its values: the labels and the figures of a poster
                const many = (k: string): string[] => argv.flatMap((a, i) => (a === k && argv[i + 1] !== undefined ? [argv[i + 1]!] : []))
                return await thumbnailVerb(w, { ...(recipe ? { recipe } : {}), file: words[0], shot: str('--shot'), at: str('--at'), video: str('--video'), frame: str('--frame'), crop: str('--crop'), title: str('--title'), line: str('--line'), chip: str('--chip'), badge: str('--badge'), layout: str('--layout'), place: str('--place'), wordmark: str('--wordmark'), studio: str('--studio'), tag: many('--tag'), figure: many('--figure'), out: str('--out'), plain: flags['--plain'] === true, refilm: flags['--refilm'] === true })
            }
            case 'sound': {
                const s = await import('./sound/verbs.ts')
                const kind = need('sound verb (voice, sfx, music, midi, measure, gm, credits)')
                const f = (k: string): string | undefined => str(`--${k}`)
                if (kind === 'voice') await s.soundVoice(w, { text: need('line'), by: f('by'), eleven: f('eleven'), model: f('model'), stability: f('stability'), similarity: f('similarity'), speed: f('speed'), clone: f('clone'), transcript: f('transcript'), design: f('design'), designLine: f('design-line'), designSeed: f('design-seed'), engine: f('engine'), language: f('language'), comfy: f('comfy'), seed: f('seed'), take: f('take'), offset: f('offset'), mask: f('mask'), tweak: f('tweak'), out: f('out') })
                else if (kind === 'sfx') await s.soundSfx(w, { prompt: need('prompt'), seconds: f('seconds'), seed: f('seed'), hit: flags['--hit'] === true, comfy: f('comfy'), out: f('out') })
                else if (kind === 'music') await s.soundMusic(w, { prompt: need('prompt'), engine: f('engine'), seconds: f('seconds'), seed: f('seed'), comfy: f('comfy'), out: f('out') })
                else if (kind === 'midi') await s.soundMidi(w, { file: need('.mid file'), out: f('out') })
                else if (kind === 'measure') await s.soundMeasure(w, { file: need('file') })
                else if (kind === 'gm') await s.soundGm(w)
                else if (kind === 'credits') await s.soundCredits(w)
                else throw new Refused(`sound ${kind}: one of voice, sfx, music, midi, measure, gm, credits`)
                return 0
            }
            default:
                return await v.buildVerb(w, { file: words[0], refilm: flags['--refilm'], final: flags['--final'] === true, variant: str('--variant'), draft: flags['--draft'] === true, strip: flags['--strip'] === true, mock: flags['--mock'] === true, profile: flags['--profile'] === true })
        }
    } catch (e) {
        process.stderr.write(`FAIL: ${e instanceof Refused ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`)
        return 1
    }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
