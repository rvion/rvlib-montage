import { describe, expect, test } from 'bun:test'
import { creditsLine, elevenAccount, type ElevenFetch } from '../src/sound/eleven.ts'

const KEY = 'sk_secret_key_that_never_prints_c23e'

/** a fetch that answers one status and body, and keeps what it was asked */
function fake(status: number, body: unknown): ElevenFetch & { asked: { url: string; key: string | null }[] } {
    const asked: { url: string; key: string | null }[] = []
    const f = async (url: string, init: RequestInit): Promise<Response> => {
        asked.push({ url, key: new Headers(init.headers).get('xi-api-key') })
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
    }
    return Object.assign(f, { asked })
}

describe('rvlib-montage sound credits', () => {
    test('a key with User: Access reads the characters left and the reset day', async () => {
        const f = fake(200, { character_count: 1_200, character_limit: 100_000, next_character_count_reset_unix: 1_798_761_600 })
        const a = await elevenAccount(KEY, f)
        expect(f.asked).toEqual([{ url: 'https://api.elevenlabs.io/v1/user/subscription', key: KEY }])
        expect(creditsLine(a)).toBe('ElevenLabs: 98,800 of 100,000 characters left this period, resets 2027-01-01')
    })

    test('a key without the permission: the refusal names it', async () => {
        const f = fake(401, { detail: { status: 'missing_permissions', message: 'The API key you used is missing the permission user_read to execute this operation.' } })
        const a = await elevenAccount(KEY, f)
        expect(a.ok).toBe(false)
        expect(creditsLine(a)).toBe('ElevenLabs refused (401 missing_permissions): The API key you used is missing the permission user_read to execute this operation.')
    })

    test('a bad key: the API says so, and the key never shows', async () => {
        const f = fake(401, { detail: { status: 'invalid_api_key', message: `Invalid API key: ${KEY}` } })
        const line = creditsLine(await elevenAccount(KEY, f))
        expect(line).toBe('ElevenLabs refused (401 invalid_api_key): Invalid API key: ••••')
        expect(line).not.toContain(KEY)
    })

    test('a refusal that is not json keeps its text', async () => {
        expect(creditsLine(await elevenAccount(KEY, fake(503, 'upstream down')))).toBe('ElevenLabs refused (503): upstream down')
    })
})
