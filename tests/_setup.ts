// the test preload: shipkit's test kit routes the builtins in place first, then the memory disk a file opts into with
// memoryDisk() and the guards that keep a test off the live house and the home folder
await (await import('rvlib-shipkit/src/suite/builtin-hooks.ts')).hookBuiltins()
const { installTestKit } = await import('rvlib-shipkit/testing')
await installTestKit()
