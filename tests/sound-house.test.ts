import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseTrailer } from '../src/grammar.ts'
import { chords } from '../src/score/compose.ts'
import { gm } from '../src/score/gm.ts'
import { scoreMidi } from '../src/score/midi.ts'
import { parsePattern } from '../src/score/pattern.ts'
import { compileScore } from '../src/score/score.ts'
import { trimOf } from '../src/sound/audio.ts'
import { maskOf, presetOf, standinPreset, TAKE_LEVEL, tweakOf } from '../src/sound/presets.ts'
import { runSpec } from '../src/sound/run.ts'
import { repoTakes } from '../src/sound/index.ts'
import { dropTake, setTakeEdit, takeKey, takeOf, writeTake } from '../src/sound/takes.ts'

const dir = mkdtempSync(join(tmpdir(), 'sk-sound-'))
// a soundfont of the suite: the words name it by path, size and time, never the machine's own
writeFileSync(join(dir, 'gm.sf2'), 'a soundfont of the suite')
process.env.SK_SOUNDFONT = join(dir, 'gm.sf2')

const SCORE = `trailer x
score tempo 120
track pno gm:acoustic-grand
track str strings
track beat gm:kick
drums k=gm:kick h=gm:closed-hat
code
  export const instruments = { ...INST, strings: gm('strings', { vol: 0.6 }) }

section a 1bar
  play pno "D4+F4+A4/8 -/8"
  play str chords('Dm', 55)
  play beat "k - h - k - h - k - h - k - h -"
shot s 2s
  film card
`

describe('the score through General MIDI', () => {
    const p = parseTrailer(SCORE)
    const c = compileScore(p.trailer.score!, p.trailer.sections, dir)

    test('a chord token starts and holds its notes together; chords() voices a chart from a floor', () => {
        expect(parsePattern('D4+F4+A4 . -')[0]!.row).toEqual({ kind: 'note', midi: 62, chord: [65, 69] })
        expect(chords('Dm | Bb', 55, 2)).toBe('D4+F4+A4 . A#3+D4+F4 .')
        expect(c.errors).toEqual([])
        const pno = c.score!.notes.filter((n) => n.track === 'pno')
        expect(pno.map((n) => [n.midi, n.time, +n.dur.toFixed(3)])).toEqual([62, 65, 69].map((m) => [m, pno[0]!.time, 1]))
    })

    test('gm:<name> on a track or a drum letter and gm() in the code are General MIDI instruments; an unknown name fails at its line', () => {
        const inst = c.score!.instruments
        expect([inst['gm:acoustic-grand']!.gm, inst.strings!.gm, inst['gm:closed-hat']!.gm]).toEqual([{ program: 0 }, { program: 48 }, { program: 0, drum: 42 }])
        expect(gm('kick', { kit: 'brush' }).gm).toEqual({ program: 40, drum: 36 })
        expect(() => gm('kazoo')).toThrow('no General MIDI program or drum')
        const bad = parseTrailer(SCORE.replace('track pno gm:acoustic-grand', 'track pno gm:kazoo'))
        expect(compileScore(bad.trailer.score!, bad.trailer.sections, dir).errors[0]).toMatchObject({ line: 3, message: expect.stringContaining('no instrument gm:kazoo') })
    })

    test('the score as a .mid: format 1, a conductor and a track a score track, its tempo, drums on channel 10', () => {
        const mid = Buffer.from(scoreMidi(c.score!))
        expect(mid.toString('latin1', 0, 4)).toBe('MThd')
        expect([mid.readUInt16BE(8), mid.readUInt16BE(10), mid.readUInt16BE(12)]).toEqual([1, 4, 480])
        // the tempo: 500000 µs a beat at 120 bpm
        expect(mid.includes(Buffer.from([0xff, 0x51, 0x03, 0x07, 0xa1, 0x20]))).toBe(true)
        expect(mid.includes(Buffer.from([0x99, 36]))).toBe(true)
    })
})

describe('the house generators as presets of the one sound run', () => {
    const brand = { comfy: 'house', voice: { clone: 'brand/v.flac' }, voices: { paid: { eleven: 'abc' } } }

    test('every input is in the words: the seed, the length, the comfy folder; a paid voice carries no comfy folder', () => {
        const sfx = presetOf({ kind: 'sfx', text: "a clash, it's loud", hit: true, seed: 2 }, brand)
        expect(sfx.cmd).toBe("rvlib-montage sound sfx 'a clash, it'\\''s loud' --seconds 2 --seed 2 --hit --comfy 'house' --out {out}")
        expect(presetOf({ kind: 'voice', text: 'Hi.' }, brand)).toEqual({ cmd: "rvlib-montage sound voice 'Hi.' --clone 'brand/v.flac' --comfy 'house' --seed 1 --out {out}", reads: ['brand/v.flac', 'brand/v.txt'], remote: true })
        expect(presetOf({ kind: 'voice', text: 'Hi.', by: 'paid' }, brand).cmd).toBe("rvlib-montage sound voice 'Hi.' --eleven 'abc' --model 'eleven_v3' --seed 1 --out {out}")
        // a cue's length rounded up to 30 s: a small edit of the cut makes nothing again
        expect(presetOf({ kind: 'music', text: 'a bed', seconds: 41 }, brand).cmd).toContain('--seconds 60 ')
        const mid = presetOf({ kind: 'music', text: 'trailer/a/theme.mid' }, brand, undefined, () => 'FluidSynth 2.4 GeneralUser-GS.sf2 1 2')
        expect(mid.reads).toEqual(['trailer/a/theme.mid'])
        // the soundfont and fluidsynth ride in the words as a comment
        expect(mid.cmd).toMatch(/^rvlib-montage sound midi 'trailer\/a\/theme\.mid' --out \{out\} # fluid [0-9a-f]{12}$/)
        // ElevenLabs and the comfy box do the work elsewhere: only FluidSynth waits on this machine's load
        expect([sfx.remote, presetOf({ kind: 'voice', text: 'Hi.', by: 'paid' }, brand).remote, presetOf({ kind: 'music', text: 'a bed' }, brand).remote, mid.remote]).toEqual([true, true, true, undefined])
        expect(() => presetOf({ kind: 'voice', text: 'Hi.', by: 'nobody' }, brand)).toThrow('no voice nobody in the brand: its voices are paid')
    })

    test('the key: the words, and the content of each file read', () => {
        writeFileSync(join(dir, 'song.txt'), 'one')
        const at = { root: dir, dir }
        const a = runSpec({ cmd: 'make {out}', reads: ['song.txt'] }, at)
        expect(runSpec({ cmd: 'make {out}', reads: ['song.txt'] }, at).key).toBe(a.key)
        expect(runSpec({ cmd: 'make {out} ', reads: ['song.txt'] }, at).key).not.toBe(a.key)
        writeFileSync(join(dir, 'song.txt'), 'two')
        expect(runSpec({ cmd: 'make {out}', reads: ['song.txt'] }, at).key).not.toBe(a.key)
        expect(() => runSpec({ cmd: 'make' }, at)).toThrow('writes {out}')
    })

    test('a recorded voice: his take of the words when kept, its standin until then, one take a text', () => {
        const root = mkdtempSync(join(tmpdir(), 'sk-takes-'))
        const b = { ...brand, voices: { ...brand.voices, me: { record: 'Ada', standin: 'paid' } } }
        const ask = { kind: 'voice' as const, text: '[excited] Nothing  to convert.', by: 'me' }
        // no take: the standin reads it, as its own line would
        expect(presetOf(ask, b, repoTakes(root)).cmd).toBe("rvlib-montage sound voice '[excited] Nothing  to convert.' --eleven 'abc' --model 'eleven_v3' --seed 1 --out {out}")
        // the same words, tags, spaces and case aside, are one take
        expect(takeKey('nothing to convert.')).toBe(takeKey(ask.text))
        expect(takeKey('Nothing to convert!')).not.toBe(takeKey(ask.text))
        writeTake(root, 'me', 'Nothing to convert.', new Uint8Array(2000), 'webm')
        const r = presetOf(ask, b, repoTakes(root))
        expect(r).toEqual({ cmd: `rvlib-montage sound voice '[excited] Nothing  to convert.' --take '.montage/voice/takes/me/${takeKey(ask.text)}.webm' --out {out} # ${TAKE_LEVEL}`, reads: [`.montage/voice/takes/me/${takeKey(ask.text)}.webm`], light: true })
        // takes off: the standin reads it again, the very command it had, so its paid line plays from the cache; the take stays
        const off = { ...b, voices: { ...b.voices, me: { record: 'Ada', standin: 'paid', takes: false } } }
        const standin = "rvlib-montage sound voice '[excited] Nothing  to convert.' --eleven 'abc' --model 'eleven_v3' --seed 1 --out {out}"
        expect(presetOf(ask, off, repoTakes(root)).cmd).toBe(standin)
        expect(takeOf(root, 'me', ask.text)).not.toBeNull()
        // the standin's run, whether it plays or not: what the hub plays beside his take
        expect(standinPreset(ask, b)?.cmd).toBe(standin)
        expect(standinPreset({ kind: 'voice', text: 'Hi.', by: 'paid' }, b)).toBeNull()
        // his drag and his mask ride in the words, so an edit makes the line again; the mask kept ordered and merged
        expect(setTakeEdit(root, 'me', ask.text, { offset: -0.2504, mask: [[1.5, 1.6], [0.12, 0.01], [0.1, 0.2]] })).toEqual({ offset: -0.25, mask: [[0.01, 0.2], [1.5, 1.6]] })
        expect(presetOf(ask, b, repoTakes(root)).cmd).toContain("--take '.montage/voice/takes/me/")
        expect(presetOf(ask, b, repoTakes(root)).cmd).toEndWith(` --offset=-0.25 --mask 0.01-0.2,1.5-1.6 --out {out} # ${TAKE_LEVEL}`)
        expect(maskOf('0.01-0.2,1.5-1.6')).toEqual([[0.01, 0.2], [1.5, 1.6]])
        // the voice's tweak rides in the words too, so a new tweak makes every take again; a tweak of 0 is none
        const tweaked = { ...b, voices: { ...b.voices, me: { record: 'Ada', standin: 'paid', tweak: { pitch: -1.5 } } } }
        expect(presetOf(ask, tweaked, repoTakes(root)).cmd).toEndWith(` --mask 0.01-0.2,1.5-1.6 --tweak pitch=-1.5,formant=0 --out {out} # ${TAKE_LEVEL}`)
        const zero = { ...b, voices: { ...b.voices, me: { record: 'Ada', standin: 'paid', tweak: { pitch: 0, formant: 0 } } } }
        expect(presetOf(ask, zero, repoTakes(root)).cmd).toBe(presetOf(ask, b, repoTakes(root)).cmd)
        expect(tweakOf('pitch=-1.5,formant=0.5')).toEqual({ pitch: -1.5, formant: 0.5 })
        expect(() => tweakOf('pitch=-20')).toThrow('at most 12')
        // a take recorded again replaces the one before, whatever its type, and starts with no edit
        writeTake(root, 'me', 'nothing to convert.', new Uint8Array(3000), 'm4a')
        expect(takeOf(root, 'me', ask.text)?.path).toEndWith('.m4a')
        expect(takeOf(root, 'me', ask.text)?.offset).toBeNull()
        expect(dropTake(root, 'me', ask.text)).toBe(true)
        expect(takeOf(root, 'me', ask.text)).toBeNull()
        // a standin recorded too speaks for nobody
        expect(() => presetOf(ask, { voices: { me: { record: 'Ada', standin: 'you' }, you: { record: 'X' } } }, repoTakes(root))).toThrow('recorded too')
        expect(() => writeTake(root, 'me', 'x', new Uint8Array(10), 'webm')).toThrow('no recording')
    })
})

describe('a made sound trimmed', () => {
    // 10 ms windows: silence, a hit that decays, a second hit at 0.6 s, its decay into silence
    const env = [...Array(5).fill(-90), ...Array.from({ length: 50 }, (_, i) => -6 - i * 0.8), -90, -90, -90, -90, -90, ...Array.from({ length: 30 }, (_, i) => -8 - i * 1.5), ...Array(20).fill(-90)]

    test('the silence before cut; the tail cut under its level; a hit ends with its own decay, before the next onset', () => {
        const all = trimOf(env, { tailDb: 45 })
        expect([all.start, all.end]).toEqual([0.04, 0.89])
        const hit = trimOf(env, { tailDb: 45, hit: true })
        // the silence between the two hits is tail: the hit ends with its own decay, at 0.55 s
        expect([hit.start, +hit.end.toFixed(2)]).toEqual([0.04, 0.55])
    })
})
