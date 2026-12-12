// where a video's start image goes: beside it, its name and `-thumbnail.jpg`, the file a venue takes as an upload
import { basename, dirname, join } from 'node:path'

export const thumbnailOfVideo = (video: string): string => join(dirname(video), `${basename(video).replace(/\.[^.]+$/, '')}-thumbnail.jpg`)
