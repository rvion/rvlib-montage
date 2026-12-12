// a built cut's start and end images: the mix starts as much later and runs silent under the tail, and an upright
// cut's finish lays its wear after the head
import { describe, expect, test } from 'bun:test'
import { parseTrailer } from '../src/grammar.ts'
import { coverLead, coverTail, mixArgs } from '../src/graph.ts'
import { finishArgs } from '../src/vertical.ts'

const t = parseTrailer('trailer x\nsize 160x90\nthumbnail thumb.jpg\nendcard end.png\nshot a 1s\n  film image card.png\n', {}).trailer

describe('the cover piece', () => {
    test('the mix waits as long, in samples, and runs on as long silent; a cut with neither image has no lead or tail', () => {
        expect(coverLead(t)).toBeCloseTo(0.1)
        expect(coverTail(t)).toBeCloseTo(0.1)
        const a = mixArgs({ t, music: [], sfx: [[]], voices: [[]] }, 'mix.m4a')
        expect(a[a.indexOf('-filter_complex') + 1]).toContain('adelay=4800S:all=1,apad=pad_len=4800[aout]')
        expect(a[a.indexOf('-t', a.indexOf('[aout]')) + 1]).toBe('1.2')
        const none = { ...t, thumbnail: null, endcard: { line: 4, file: null } }
        expect([coverLead(none), coverTail(none)]).toEqual([0, 0])
        expect(mixArgs({ t: none, music: [], sfx: [[]], voices: [[]] }, 'mix.m4a').join(' ')).not.toMatch(/adelay=\d+S|apad=/)
    })

    test("an upright cut's finish lays its wear from the end of the thumbnail's frames", () => {
        const base = { cut: '/c.mp4', seconds: 2.1, size: [1080, 1920] as const, fps: 30, wear: { pattern: '/w-%02d.png', frames: 14 }, mark: null, outro: null, end: null, encoder: 'final' as const }
        expect(finishArgs({ ...base, lead: 0.1 }, '/o.mp4').join(' ')).toContain('-itsoffset 0.1 -framerate 30 -i /w-%02d.png')
        expect(finishArgs(base, '/o.mp4').join(' ')).not.toContain('-itsoffset')
    })
})
