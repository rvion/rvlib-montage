# Changelog

## Unreleased

- `montage.config.ts` at the repo root, typed with `defineMontage`: the brand and look, title styles, shared presets, voices (an ElevenLabs id, a designed or cloned comfy-ts voice with its own module folder), the project's own film kinds (a command or a function) and commands, the unit's hooks and the guard. The default host reads it, so a project needs no program to reach them; a host merges it over its own brand with `brandWithConfig`.
- `rvlib-montage thumbnail [recipe]`: the start image or the end image from a frame of a shot preview, by a recipe (`plain`, `card`, `poster`, `logo`, `upright`, `endcard`, or the project's own under `thumbnails` in the config). The card and poster drawing moved here from shipkit, so a build needs nothing else to make its images. The README says why every video opens on its thumbnail.
- `rvlib-montage init [name]`: a first film, its config and its start and end images, built offline in seconds by the next command.
- The hints of a missing start or end image name `<command> thumbnail`, and every message names the command a person typed. A film row gets `MONTAGE_SIZE`, `MONTAGE_FPS` and `MONTAGE_DRAFT` beside the older `SK_TRAILER_*`; `MONTAGE_SOUNDFONT` and `MONTAGE_SOUND_NOW` are read before `SK_SOUNDFONT` and `SK_SOUND_NOW`.
- The ElevenLabs key falls back to the host's secret store when neither `ELEVENLABS_API_KEY` nor `elevenKey` gives one.

## 0.1.0

- The `.trailer` language and its engine as a package of their own: parse, plan, film, titles, score, sound, mix, stitch, vertical shorts, kept versions, the cache and its prune.
- `rvlib-montage`, the command: build, check, shot, section, score, levels, clip, keep, footage, watch, prune, and the sound makers.
- A host interface (`setHost`) for a program that embeds the engine: its cache, brand, guard, recorder, page filming, plan and secrets, each with a default that works alone.
