// sharp, loaded at the first picture made, never with a module that only names its types. A host that routes the
// package to its own copy hands its module namespace: its default is the function
import type Sharp from 'sharp'

const sharpLib = (): typeof Sharp => {
    const m = require('sharp') as typeof Sharp | { default: typeof Sharp }
    return typeof m === 'function' ? m : m.default
}

export const sharp = ((...a: Parameters<typeof Sharp>) => sharpLib()(...a)) as typeof Sharp
