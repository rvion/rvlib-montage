// the names of a cut's kept versions (wiki tools/trailer/index.md, Versions): main.trailer keeps `v<n>`, any other cut of the
// folder `<stem>-v<n>`, so two cuts of one picture keep in one versions/ and never take each other's numbers
const MAIN = 'main'
const STEM_RE = /^[a-z0-9][a-z0-9-]*$/

/** the stem of a cut's file: `main` for main.trailer */
export const cutStem = (file: string): string => (file.split(/[\\/]/).at(-1) ?? '').replace(/\.trailer$/, '')

/** the version a cut keeps or reads for what was typed: `v<n>`, or a non main cut's own `<stem>-v<n>`; never a bare
 *  `v<n>` for a non main cut, never another cut's name */
export function versionName(stem: string, typed: string): string {
    if (!STEM_RE.test(stem)) throw new Error(`a cut keeps versions when its file is named in lowercase letters, digits and dashes, not ${stem}.trailer`)
    if (/^v\d+$/.test(typed)) return stem === MAIN ? typed : `${stem}-${typed}`
    if (stem !== MAIN && typed.startsWith(`${stem}-`) && /^v\d+$/.test(typed.slice(stem.length + 1))) return typed
    throw new Error(`a version of ${stem}.trailer is v<n>${stem === MAIN ? '' : `, kept as ${stem}-v<n>`}, not ${typed}`)
}

/** a kept version's name read back: the stem of its cut and its number; null for a name no keep writes */
export function versionOf(name: string): { cut: string; n: number } | null {
    const m = /^(?:([a-z0-9][a-z0-9-]*)-)?v(\d+)$/.exec(name)
    return m ? { cut: m[1] ?? MAIN, n: Number(m[2]) } : null
}
