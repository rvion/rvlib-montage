// the prune after a build runs only when what it reads moved: a cut's text, a file name in the cache, or a file it
// spared for its age coming of age
import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pruneIfMoved, RENDER_GRACE_MS } from '../src/prune.ts'
import { memoryDisk } from 'rvlib-shipkit/testing'

memoryDisk()

const root = mkdtempSync(join(tmpdir(), 'trailer-prune-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const footage = join(root, '.montage/cache/trailer/footage')
mkdirSync(footage, { recursive: true })
mkdirSync(join(root, 'trailer/demo'), { recursive: true })
writeFileSync(join(root, 'trailer/demo/main.trailer'), 'trailer main\nshot a 2s\n  film card\n')

const now = Date.now()
/** an unused take, `age` ms old */
const take = (name: string, age: number): string => {
    const f = join(footage, name)
    writeFileSync(f, 'x')
    utimesSync(f, (now - age) / 1000, (now - age) / 1000)
    return f
}

describe('the prune after a build', () => {
    test('runs once, then skips while nothing moved; a new file name, an edited cut or a spared file of age runs it again', async () => {
        const old = take('old.mp4', 2 * RENDER_GRACE_MS)
        const young = take('young.mp4', 1000)
        expect(await pruneIfMoved(root, now)).not.toBeNull()
        expect([existsSync(old), existsSync(young)]).toEqual([false, true])
        expect(await pruneIfMoved(root, now)).toBeNull()
        const other = take('other.mp4', 2 * RENDER_GRACE_MS)
        expect(await pruneIfMoved(root, now)).not.toBeNull()
        expect(existsSync(other)).toBe(false)
        writeFileSync(join(root, 'trailer/demo/main.trailer'), 'trailer main\nshot a 3s\n  film card\n')
        expect(await pruneIfMoved(root, now)).not.toBeNull()
        expect(await pruneIfMoved(root, now + RENDER_GRACE_MS - 2000)).toBeNull()
        expect(await pruneIfMoved(root, now + RENDER_GRACE_MS)).not.toBeNull()
        expect(existsSync(young)).toBe(false)
    })
})
