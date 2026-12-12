// the words of a size and of an age, as the engine prints them

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

const amount = (v: number): string => {
    const tenth = Math.round(v * 10) / 10
    return Math.abs(tenth) < 10 ? String(tenth) : String(Math.round(v))
}

/** a size in words, in 1024s: « 512 B », « 5.5 MB », « 1.3 GB » */
export function bytesWords(bytes: number): string {
    let i = 0
    while (i < UNITS.length - 1 && Math.abs(bytes) >= 1000 * 1024 ** i) i++
    if (i === 0) return `${Math.round(bytes)} B`
    return `${amount(bytes / 1024 ** i)} ${UNITS[i]}`
}

/** how long ago, in its one biggest unit: « 40s ago », « 3h ago »; a stamp ahead of the clock reads as now */
export function ageWords(at: number, now: number, o: { short?: boolean } = {}): string {
    const s = Math.max(0, Math.round((now - at) / 1000))
    const words = s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`
    return o.short === true ? words : `${words} ago`
}
