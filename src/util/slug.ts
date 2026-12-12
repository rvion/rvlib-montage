// THE slug of a title: the part of an id or a file name a person reads (an ask, a thread, a talk, a changelog entry,
// a reflection). Pure, a leaf.
//
// The one constraint a reader breaks first: a slug is often a key of stored data, minted once. A change of this rule
// never renames what exists, so a caller that looks a key up again by its title compares slugs made by this one rule.

export type SlugOpts = {
    /** at most this many characters, cut on a word: a hard cut only when the first word alone is longer */
    max?: number
    /** at most this many words */
    words?: number
}

/** the lowercase ascii words of a text: accents dropped (« Réglages » → reglages), anything else a separator */
export const slugWords = (text: string): string[] =>
    text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w !== '')

/** the words joined by `-`; '' when the text has no letter or digit, so each caller names its own fallback */
export function slugOf(text: string, o: SlugOpts = {}): string {
    const max = o.max ?? Infinity
    let s = ''
    for (const w of slugWords(text).slice(0, o.words ?? Infinity)) {
        if (s === '') s = w.slice(0, max)
        else if (s.length + 1 + w.length <= max) s = `${s}-${w}`
        else break
    }
    return s
}
