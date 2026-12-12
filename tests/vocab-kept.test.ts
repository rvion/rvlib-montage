// the project CLI's film rows kept on the content of the files its answer names: asked once, kept while they hold,
// asked again the moment one changes, and every run when the answer names none
import { afterAll, describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetVocab, readVocab, type AskCli } from '../src/vocab.ts'
import { memoryDisk } from 'rvlib-shipkit/testing'

memoryDisk()

const root = mkdtempSync(join(tmpdir(), 'trailer-vocab-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

// the cli, answered in this process: it counts its calls and says the rows of rows.txt, naming itself and rows.txt as
// its sources unless a file `bare` stands beside it
writeFileSync(join(root, 'cli.ts'), '// the project cli of the fixture\n')
const cli = ['bun', 'cli.ts']
const ask: AskCli = (argv, cwd) => {
    expect(argv).toEqual([...cli, 'commands', '--json'])
    appendFileSync(join(cwd, 'calls'), 'x')
    const commands = readFileSync(join(cwd, 'rows.txt'), 'utf8').trim().split(' ').map((p) => ({ path: [p], film: 'clip' }))
    return { code: 0, out: `${JSON.stringify(existsSync(join(cwd, 'bare')) ? commands : { commands, sources: ['cli.ts', 'rows.txt'] })}\n`, err: '' }
}
const calls = (): number => (existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8').length : 0)
// a source written in the millisecond the cli is asked is never kept: each read waits that millisecond out
const read = (): string[] => {
    Bun.sleepSync(3)
    forgetVocab()
    return (readVocab(root, cli, ask) ?? []).map((r) => r.path.join(' '))
}

describe('the film rows kept on their sources', () => {
    test('asked once, kept while the sources hold, asked again the moment one changes', () => {
        writeFileSync(join(root, 'calls'), '')
        writeFileSync(join(root, 'rows.txt'), 'still play')
        expect(read()).toEqual(['still', 'play'])
        expect(read()).toEqual(['still', 'play'])
        expect(calls()).toBe(1)
        writeFileSync(join(root, 'rows.txt'), 'still play face')
        expect(read()).toEqual(['still', 'play', 'face'])
        expect(calls()).toBe(2)
    })
    test('an answer that names no sources is asked every run', () => {
        writeFileSync(join(root, 'calls'), '')
        writeFileSync(join(root, 'bare'), '')
        rmSync(join(root, '.montage'), { recursive: true, force: true })
        read()
        read()
        expect(calls()).toBe(2)
    })
})
