# Changelog

Newest first. Each entry narrates WHAT changed and WHY, for the next
session that arrives with no context.

## 2026-12-12

- L938: the language made short from the house's own files. Why: the owner
  asked whether the files are as good as they can be; 72 house cuts
  (13 043 lines) repeat the same cut on most shots (584 lines in 37
  files), the same title words (424 in 35), the same film row words
  (1 116 in 40), evenly spaced sfx runs (208 in 6), sfx paths on every
  pop of a stage (188 in the farewell cut alone) and times measured to
  the millisecond by hand (661 in 36, most of them on a spoken word).
  Hence `defaults <line>`, `sfx … every … times`, a shot's length from
  its section, beats on spoken words (Scribe word times, kept by the
  sound's bytes, placed before anything reads them), built-in sound
  effects (src/sound/library.ts, seeded, no file), `sounds` in the
  config, and `cutout … lift` through a GPU module.
- L937: `film cast`, `wrap`, a default page filmer. Why: the owner asked
  for built-in terminal shots and browser, desktop and phone envelopes; a
  terminal film was a page and a python recorder copied into one project.
  src/browser.ts drives Chrome over DevTools with no dependency; the
  recorder runs on Bun.Terminal, python3 only to make the pty the
  command's terminal. Story in the L937 commits.

- L928: `film stage`, `layer`, `voice … clean`. Why: a 5 minute cut out film was
  drawn by a python script beside the engine (PIL frames, ffmpeg by hand), because
  the language had no way to draw a shot itself. Its 46 shots now come from one
  `.trailer` (a private cut, outside this repo). Story in the L928 commits.

- Repo scaffolded: package.json, tsconfig, vscode tasks, agent/ wiki,
  shipkit wiring, first commit.
