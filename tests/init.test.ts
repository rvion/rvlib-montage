// the first film init writes still reads as the language changes: a stranger's first command never meets an error
import { expect, test } from 'bun:test'
import { parseTrailer } from '../src/grammar.ts'
import { configProblems } from '../src/config.ts'
import { firstConfig, firstCut } from '../src/init.ts'

test('the first cut parses with no error, and its config holds no unknown key', () => {
    expect(parseTrailer(firstCut('my-film', 'My Film'), { verbs: null }).errors).toEqual([])
    const keys = [...firstConfig('My Film').matchAll(/^ {4}(\w+):/gm)].map((m) => m[1])
    expect(configProblems(Object.fromEntries(keys.map((k) => [k, {}])))).toEqual([])
})
