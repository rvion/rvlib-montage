---
name: verify
description: Prove a change in THIS project actually works — drive the real flow end to end, never trust green checks or self-reports. Use when a change can lose data or a fix is subtle.
---

# verify — how to PROVE a change works here


## The rules (house-wide)
- Tests: when the house tests page says so (a throwaway `*.temp.test.ts` otherwise). Green checks ≠ verification.
- Logic → fast headless bun tests, run through `sk ci --only test` (tiny ~10-line test files reusing fixtures). While you fix one bug, `bun run test:raw <test file>` is the narrow way in, and one test by name is `bun run test:raw -- -t "<name>"`.
- Look & feel → your own screenshot is a check before you report, never the verdict; the repo owner playtests it.
- Verify as the end user would: drive the real flow, observe the real signal.

## This project
- Full gate: `sk ci` — THE command, never the linter, the typechecker
  and the tests one at a time.
- TODO, fill these in once the stack exists: the dev server command and its
  port (check it is not already running: `curl -s localhost:PORT >/dev/null
  && echo up`), and the live URL after deploy (curl 200 + drive the flow).

## Browser verification (only when a browser is truly needed)
Playwright with explicit `executablePath`, `deviceScaleFactor: 2`, localStorage
reset between runs, `page.evaluate` probes for state, collect `pageerror`
("none" is evidence). Screenshots are for LOOKS, never for "does it fit".

## Gotchas discovered in this repo
<!-- append as found — this list is the reason this file exists -->
- (none yet)
