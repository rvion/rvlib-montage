// a cast script read before it runs a command for real, its typing rhythm the same each time (so a refilm types
// alike), and a live page's frames each the newest shot at its time
import { describe, expect, test } from 'bun:test'
import { keyDelays, scriptProblems } from '../src/cast/record.ts'
import { framesAt } from '../src/page-film.ts'

describe('film cast', () => {
    test('a script that would not run says why, before anything runs', () => {
        expect(scriptProblems({ cols: 80, rows: 24, cmd: ['bash'], steps: [{ wait: '\\$ $', type: 'ls\r', cps: 20 }] })).toEqual([])
        expect(scriptProblems({ cols: 80, rows: 24, cmd: 'bash', steps: [] })[0]).toContain('cmd is the command as a list')
        expect(scriptProblems({ cols: 80, rows: 24, cmd: ['bash'], steps: [{ wiat: 'x' }] })[0]).toContain('steps[0].wiat: unknown')
        expect(scriptProblems({ cols: 80, rows: 24, cmd: ['bash'], steps: [{ wait: '(' }] })[0]).toContain('steps[0].wait')
    })
    test('the human rhythm is the same each time, near its keys a second, slower after a word', () => {
        const a = keyDelays('npm run build', 20)
        expect(keyDelays('npm run build', 20)).toEqual(a)
        const mean = a.reduce((s, x) => s + x, 0) / a.length
        expect(mean).toBeGreaterThan(0.04)
        expect(mean).toBeLessThan(0.1)
        expect(keyDelays('abc', 10, true)).toEqual([0.1, 0.1, 0.1])
    })
    test("a live page's frame is the newest shot at its time", () => {
        expect(framesAt([0, 0.05, 0.12], [0, 1 / 30, 2 / 30, 3 / 30, 4 / 30])).toEqual([0, 0, 1, 1, 2])
    })
})
