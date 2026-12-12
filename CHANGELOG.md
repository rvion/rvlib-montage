# Changelog

## Unreleased

- Shorter cuts, from the repetitions of real ones. `defaults <line> <words>` (cut, title, voice, sfx, film, shot) in the header or under a section: a word written on every line of a kind is written once, a line's own word wins. `sfx pop at 0.25s every 0.12s times 9`: a run of plays in one line. A shot line with no length takes the section it opens, or `defaults shot`. `film card #ffffff`: a flat card of one colour.
- Beats on spoken words: `at "the coin"+0.2s` on a title, an sfx, a shake, a flash, a voice, a layer's `at` and `until`, and `said("the coin")` in a stage expression, land where a voice of the shot says those words. Each voice is heard once with ElevenLabs Scribe, its word times kept by its sound's bytes; no second measured by hand.
- Sound effects by name: `sfx pop`, `sfx whoosh`… twelve built-in sounds drawn by the engine with no file and no network (pop, click, tick, ding, boing, whoosh, swoosh, sparkle, stamp, kaching, applause, alarm), and `sounds` in `montage.config.ts` names a project's own: a file, a prompt made on the GPU box, or a built-in sound moved in pitch.
- `layer cutout <photo> lift [subject "<name>"]` and `rvlib-montage cutout <photo>`: a photo's subject lifted from its background on the GPU box (the `cutout` module of the config's `comfy` folder), kept by the photo's bytes.
- `film cast <file.cast | script.json>`: a terminal session drawn by xterm.js, an asciicast replayed, or a script recorded for real in a pty each time the take films, its keys typed with a human rhythm. `wrap browser|window|phone` shows any shot in a Chrome like window, a desktop window or a phone over the brand's ground; a page or a cast wrapped films at its box's shape. `film url` and `film page` film an http url with no host: montage drives the machine's Chrome itself. Example: `examples/envelopes`.
- `film stage` and `layer` lines: a shot the engine draws itself, a paper or a picture for a ground, then labels on torn paper, ink stamps, bubbles, name badges, notes, rays, confetti, pictures and paper cut outs of a photo with its alpha, each with its place, its motion, `each` copies and `{TypeScript}` values over the time. A long animated film of cut outs is now one `.trailer` with no outside drawing program. Example: `examples/stage`.
- `voice file <take> clean [from] [to]`: a recorded take made clean (a highpass, its silences trimmed or a part kept, its level matched to the made lines).

- `montage.config.ts` at the repo root, typed with `defineMontage`: the brand and look, title styles, shared presets, voices (an ElevenLabs id, a designed or cloned comfy-ts voice with its own module folder), the project's own film kinds (a command or a function) and commands, the unit's hooks and the guard. The default host reads it, so a project needs no program to reach them; a host merges it over its own brand with `brandWithConfig`.
- `rvlib-montage thumbnail [recipe]`: the start image or the end image from a frame of a shot preview, by a recipe (`plain`, `card`, `poster`, `logo`, `upright`, `endcard`, or the project's own under `thumbnails` in the config). The card and poster drawing moved here from shipkit, so a build needs nothing else to make its images. The README says why every video opens on its thumbnail.
- `rvlib-montage init [name]`: a first film, its config and its start and end images, built offline in seconds by the next command.
- The hints of a missing start or end image name `<command> thumbnail`, and every message names the command a person typed. A film row gets `MONTAGE_SIZE`, `MONTAGE_FPS` and `MONTAGE_DRAFT` beside the older `SK_TRAILER_*`; `MONTAGE_SOUNDFONT` and `MONTAGE_SOUND_NOW` are read before `SK_SOUNDFONT` and `SK_SOUND_NOW`.
- The ElevenLabs key falls back to the host's secret store when neither `ELEVENLABS_API_KEY` nor `elevenKey` gives one.

## 0.1.0

- The `.trailer` language and its engine as a package of their own: parse, plan, film, titles, score, sound, mix, stitch, vertical shorts, kept versions, the cache and its prune.
- `rvlib-montage`, the command: build, check, shot, section, score, levels, clip, keep, footage, watch, prune, and the sound makers.
- A host interface (`setHost`) for a program that embeds the engine: its cache, brand, guard, recorder, page filming, plan and secrets, each with a default that works alone.
