import fs, { createWriteStream } from 'node:fs'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

type Request = {
  script: string
  args: string[]
  cwd: string
  env: Record<string, string>
  platform?: string
  extra?: unknown[]
}

type SkillModule = {
  main: (argv: string[], ...extra: unknown[]) => Promise<void>
}

const modules = new Map<string, SkillModule>()
const reply = createWriteStream('', { fd: 3 })
const originalPlatform = process.platform
const originalCwd = process.cwd()
const originalStdoutWrite = process.stdout.write.bind(process.stdout)
const originalStderrWrite = process.stderr.write.bind(process.stderr)
const originalStatfs = fs.promises.statfs
const originalReadFile = fs.promises.readFile
const originalFreemem = os.freemem

function writeReply(payload: string) {
  return new Promise<void>((resolve, reject) => {
    reply.write(payload + '\n', error => (error ? reject(error) : resolve()))
  })
}

function captureStream(chunks: Buffer[]) {
  return function write(chunk: string | Uint8Array, encoding?: BufferEncoding | ((error?: Error | null) => void), callback?: (error?: Error | null) => void) {
    const enc = typeof encoding === 'string' ? encoding : 'utf8'
    const done = typeof encoding === 'function' ? encoding : callback
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, enc) : Buffer.from(chunk))
    if (done) done(null)
    return true
  } as typeof process.stdout.write
}

async function handle(request: Request) {
  let mod = modules.get(request.script)
  if (!mod) {
    mod = await import(pathToFileURL(request.script).href) as SkillModule
    modules.set(request.script, mod)
  }
  const savedEnv = { ...process.env }
  const outChunks: Buffer[] = []
  const errChunks: Buffer[] = []
  const capacityState = request.env.TEST_DOCKER_STATE
  process.stdout.write = captureStream(outChunks)
  process.stderr.write = captureStream(errChunks)
  process.exitCode = 0
  try {
    process.chdir(request.cwd)
    for (const key of Object.keys(process.env)) {
      if (!Object.hasOwn(request.env, key)) delete process.env[key]
    }
    Object.assign(process.env, request.env)
    if (request.platform) {
      Object.defineProperty(process, 'platform', { value: request.platform, configurable: true })
    }
    if (capacityState) {
      const path = join(capacityState, 'capacity.json')
      const capacity = fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, 'utf8')) : { disk: 20_000_000_000, memory: 24 * 1024 ** 3 }
      fs.promises.statfs = (async () => ({ bavail: capacity.disk, bsize: 1 })) as unknown as typeof fs.promises.statfs
      fs.promises.readFile = (async (...args: Parameters<typeof originalReadFile>) => args[0] === '/proc/meminfo'
        ? `MemAvailable: ${capacity.memory / 1024} kB\n` : originalReadFile(...args)) as typeof originalReadFile
      os.freemem = () => capacity.memory
      syncBuiltinESMExports()
    }
    await mod.main(request.args, ...(request.extra ?? []))
    return {
      exitCode: Number(process.exitCode ?? 0),
      stdout: Buffer.concat(outChunks).toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8')
    }
  } catch (error) {
    errChunks.push(Buffer.from((error as Error).stack ?? String(error)))
    return {
      exitCode: 1,
      stdout: Buffer.concat(outChunks).toString('utf8'),
      stderr: Buffer.concat(errChunks).toString('utf8')
    }
  } finally {
    if (capacityState) {
      fs.promises.statfs = originalStatfs
      fs.promises.readFile = originalReadFile
      os.freemem = originalFreemem
      syncBuiltinESMExports()
    }
    process.stdout.write = originalStdoutWrite
    process.stderr.write = originalStderrWrite
    process.exitCode = 0
    if (request.platform) {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
    }
    for (const key of Object.keys(process.env)) {
      if (!Object.hasOwn(savedEnv, key)) delete process.env[key]
    }
    Object.assign(process.env, savedEnv)
    try { process.chdir(originalCwd) } catch {}
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
for await (const line of input) {
  if (!line) continue
  const result = await handle(JSON.parse(line) as Request)
  await writeReply(JSON.stringify(result))
}
reply.end()
