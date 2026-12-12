// the day of a moment, `YYYY-MM-DD`, each name saying which day it means. Pure, so the hub imports it too.
//
// The one constraint a reader breaks first: `toISOString().slice(0, 10)` is the UTC day, which in Paris is still
// yesterday from midnight to 01:00 (02:00 in summer). A day a person reads, or a file or key is named by, is local:
// `dayStamp`. A day shared with machines in other zones, or counted from the epoch, is UTC on purpose: `utcDay`.
// RV043 fails the bare slice in this repo.

const pad = (n: number): string => String(n).padStart(2, '0')

/** the local day of `at`, now by default */
export const dayStamp = (at: Date | number = new Date()): string => {
    const d = new Date(at)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** the UTC day of `at`, on purpose: the same day on every machine whatever its zone */
export const utcDay = (at: Date | number): string => new Date(at).toISOString().slice(0, 10)

/** the calendar day `n` days after `day` (before, when negative): arithmetic on dates, the same in every zone */
export const addDays = (day: string, n: number): string => utcDay(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000)
