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
        leakAllow: [{ reason: 'comfy-ts is a public npm package the sound makers run, named in their flags, messages and the ignore lines of its folder', paths: ['src/sound/', 'src/cli.ts', 'src/config.ts', 'src/language.ts', 'README.md', 'CHANGELOG.md', 'tests/heard.test.ts', '.gitignore', 'repo.config.ts'], patterns: ['fp:d1cae170aa3a'] },
            // the README's « Made with montage » shows a public game, its studio and its page, on the owner's ask
            { reason: 'Made with montage: the game', paths: ['README.md'], patterns: ['fp:4e4348d2d608'], count: 6 },
            { reason: 'Made with montage: its studio', paths: ['README.md'], patterns: ['fp:64c08042f117'], count: 1 },
            { reason: 'Made with montage: its site', paths: ['README.md'], patterns: ['fp:ed892529aa05'], count: 2 },
            { reason: 'Made with montage: its site handle', paths: ['README.md'], patterns: ['fp:804eed25676a'], count: 2 },
        ],
    },
    // the package publishes to npm on the owner's click; the token is read at publish time, never written
    // released from its own clean checkout: lanes edit the main one while a release ships HEAD
    release: { npm: true, worktree: true, npmTokenCommand: ['sk', 'secret', 'get', 'rv/npm/token'] },
})
