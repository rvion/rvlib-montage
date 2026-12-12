# rvlib-montage

The `.trailer` language and the engine that turns a cut into an mp4: parse, plan, film the takes (a command, a file, a page through the host), draw the titles, compose the score, mix, stitch. Bun and TypeScript, ffmpeg underneath. It runs alone (`rvlib-montage`), and shipkit embeds it as `sk trailer` with its own host (brand, guard, recorder, shot service, plan, secrets).

## Quick start

- `sk ci` → THE gate: run it to check your work, never the parts
- `bun src/cli.ts check examples/hello` → the README's example cut, in about 0.1 s; `bun src/cli.ts examples/hello` builds it

This folder is the project's internal wiki and its SPEC. Update the page BEFORE the change it describes.

## The lines that bind

- **Montage never imports shipkit** (the split of 2026-12-12). What the engine needs from a program that embeds it is a hook of `src/host.ts`, with a default that works alone. A hook a host needs is added there, never an import of the host's code. `rvlib-shipkit` is a dev dependency for the gate and the test kit only.
- **A cache key never moves by accident.** A sound's key holds its command (`host().soundCommand`), a take's key its film line and world, a title's its request. A change there makes every repo film or pay again: change one only on purpose, and say so in the changelog.
- **Public tree.** No name, no path of a machine, no private repo, no secret, no adult example or fixture: the house's leak audit runs before each release.
- **Messages name the command a person typed**: `host().command` and `host().soundCommand`, never a host's own name. Env names are `MONTAGE_*`; the older `SK_TRAILER_SIZE`, `SK_TRAILER_FPS`, `SK_TRAILER_DRAFT`, `SK_SOUNDFONT` and `SK_SOUND_NOW` stay read (and the first three set) for the film rows written against them.

| read when… | page |
|---|---|
| a session starts: work offloaded at the last close, read FIRST | `.shipkit/handoff.md` |
| recent changes and why | → agent/changelog.md |
| the language, every word | README.md, The language |
| a cut's start and end images: the recipes, the card and poster drawing | `src/thumbnail/` (recipe.ts, make.ts, card.ts, poster.ts, verb.ts), README.md, Thumbnails |
| a project's brand, voices, film kinds, commands | `src/config.ts` (`montage.config.ts`, read by the default host; a host merges it with `brandWithConfig`), README.md, Project config |
