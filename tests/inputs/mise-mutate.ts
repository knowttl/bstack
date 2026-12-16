import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'

const target = process.env.BSTACK_TEST_MUTATE!
const nativeReadFile = fs.readFile
const nativeAppendFile = fs.appendFile
let mutated = false

fs.readFile = (async (...args: Parameters<typeof nativeReadFile>) => {
  const bytes = await nativeReadFile(...args)
  if (!mutated && String(args[0]).endsWith(target)) {
    mutated = true
    await nativeAppendFile(args[0] as string, '\n')
  }
  return bytes
}) as typeof nativeReadFile
syncBuiltinESMExports()
