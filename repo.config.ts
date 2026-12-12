import { defineRepo } from 'rvlib-shipkit/src/repo-config.ts'

export default defineRepo({
    identity: { colorLight: '#0f8f8c', colorDark: '#3fd3cd' },
    name: 'rvlib-montage',
    speaksAs: 'rvion',
    visibility: 'public',
    venues: [],
    // README.md and docs/: the language reference's test holds them to src/language.ts
    defaults: { test: { inputs: ['tests', 'src', 'package.json', 'bunfig.toml', 'README.md', 'docs'] } },
    // staged paths that may never enter git: local state, big derived output
    hooks: {
        blockedPaths: ['.comfy-ts/hosts/', '.comfy-ts/cache/', '.comfy-ts/outputs/', '.montage/'],
        leakAllow: [{ reason: 'comfy-ts is a public npm package the sound makers run, named in their flags, messages and the ignore lines of its folder', paths: ['src/sound/', 'src/cli.ts', 'src/config.ts', 'src/language.ts', 'README.md', 'CHANGELOG.md', 'tests/heard.test.ts', '.gitignore', 'repo.config.ts'], patterns: ['fp:d1cae170aa3a'] }],
    },
    // the package publishes to npm on the owner's click; the token is read at publish time, never written
    // released from its own clean checkout: lanes edit the main one while a release ships HEAD
    release: { npm: true, worktree: true, npmTokenCommand: ['sk', 'secret', 'get', 'rv/npm/token'] },
})
