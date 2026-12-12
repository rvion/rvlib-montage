// a photo's subject lifted from its background (`layer cutout <photo> lift`, `rvlib-montage cutout <photo>`): the
// module `cutout` of the project's GPU module folder (`comfy` in montage.config.ts) writes an rgba png, kept by the
// photo's bytes and the subject's name, so a photo is sent to the box once. The one constraint a reader breaks
// first: the kept file's name carries that key, so a stage that reads it films again when the photo changes
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { comfyModule, comfyRun } from './sound/comfy.ts'

/** the module a lift runs, in the project's module folder */
export const CUTOUT_MODULE = 'cutout'

/** where a photo's lifted png is kept, made or not */
export function liftedFile(photo: string, subject: string | null, dir: string): string {
    const key = createHash('sha1').update(readFileSync(photo)).update(JSON.stringify([1, subject])).digest('hex').slice(0, 16)
    return join(dir, `lifted-${key}.png`)
}

/** the photo's subject on a clear ground, made on the GPU box when it is not kept yet */
export async function liftPhoto(o: { photo: string; subject: string | null; comfy: string | undefined; dir: string; say: (line: string) => void }): Promise<string> {
    if (!existsSync(o.photo)) throw new Error(`cutout lift: no photo ${o.photo}`)
    const out = liftedFile(o.photo, o.subject, o.dir)
    if (existsSync(out)) return out
    mkdirSync(o.dir, { recursive: true })
    const part = `${out}.${process.pid}.part.png`
    o.say(`  lifting ${o.photo}${o.subject ? ` (${o.subject})` : ''} from its background on the GPU box`)
    try {
        await comfyRun(comfyModule(o.comfy, CUTOUT_MODULE), { image: o.photo, subject: o.subject ?? '' }, part)
        if (!existsSync(part)) throw new Error(`cutout lift: the module wrote no picture for ${o.photo}`)
        renameSync(part, out)
        return out
    } finally {
        rmSync(part, { force: true })
    }
}
