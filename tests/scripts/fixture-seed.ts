import { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const seeds = new Map<string, Promise<string>>()
const syncSeeds = new Map<string, string>()
const inputHashes = new Map<string, Promise<string>>()
const seedDirectories: string[] = []
const sleepBuffer = new Int32Array(new SharedArrayBuffer(4))
after(() => Promise.all(seedDirectories.map(directory => rm(directory, { recursive: true, force: true }))))

function sleepSync(ms: number) {
  Atomics.wait(sleepBuffer, 0, 0, ms)
}

function sleepAsync(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function cloneRepository(source: string, destination: string, env = process.env) {
  for (const args of [
    ['clone', '--quiet', '--local', '--no-hardlinks', source, destination],
    ['-C', destination, 'remote', 'remove', 'origin']
  ]) {
    const result = spawnSync('git', args, { encoding: 'utf8', env })
    assert.equal(result.status, 0, result.stderr)
  }
}

async function hashInputs(inputs: readonly string[]) {
  const hash = createHash('sha256')
  async function collect(path: string, name: string) {
    const info = await lstat(path)
    hash.update(JSON.stringify(name))
    if (info.isSymbolicLink()) hash.update(JSON.stringify(['link', await readlink(path)]))
    else if (info.isDirectory()) {
      for (const entry of (await readdir(path)).sort()) {
        if (entry !== 'node_modules') await collect(join(path, entry), join(name, entry))
      }
    } else hash.update(JSON.stringify(['file', info.mode, (await readFile(path)).toString('base64')]))
  }
  for (const path of inputs) await collect(path, path)
  return hash.digest('hex')
}

async function sharedSeed(key: string, prepare: (seed: string) => Promise<void>) {
  const sharedRoot = process.env.BSTACK_SEED_DIR
  if (!sharedRoot) {
    const seed = await mkdtemp(join(tmpdir(), 'bstack seed '))
    seedDirectories.push(seed)
    await prepare(seed)
    return seed
  }
  const target = join(sharedRoot, `seed-${key.slice(0, 24)}`)
  const lock = `${target}.lock`
  for (;;) {
    if (existsSync(target)) return target
    try {
      await mkdir(lock)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        await sleepAsync(25)
        continue
      }
      throw error
    }
    try {
      if (existsSync(target)) return target
      const staging = await mkdtemp(join(sharedRoot, 'staging-'))
      try {
        await prepare(staging)
        await rename(staging, target)
        return target
      } catch (error) {
        await rm(staging, { recursive: true, force: true })
        throw error
      }
    } finally {
      await rm(lock, { recursive: true, force: true })
    }
  }
}

export function sharedSeedSync(key: string, prepare: (seed: string) => void) {
  const cached = syncSeeds.get(key)
  if (cached && existsSync(cached)) return cached
  const sharedRoot = process.env.BSTACK_SEED_DIR
  if (!sharedRoot) {
    const seed = mkdtempSync(join(tmpdir(), 'bstack seed '))
    seedDirectories.push(seed)
    prepare(seed)
    syncSeeds.set(key, seed)
    return seed
  }
  mkdirSync(sharedRoot, { recursive: true })
  const target = join(sharedRoot, `sync-${key}`)
  const lock = `${target}.lock`
  for (;;) {
    if (existsSync(target)) {
      syncSeeds.set(key, target)
      return target
    }
    try {
      mkdirSync(lock)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        sleepSync(25)
        continue
      }
      throw error
    }
    try {
      if (existsSync(target)) {
        syncSeeds.set(key, target)
        return target
      }
      const staging = mkdtempSync(join(sharedRoot, 'staging-'))
      try {
        prepare(staging)
        renameSync(staging, target)
        syncSeeds.set(key, target)
        return target
      } catch (error) {
        rmSync(staging, { recursive: true, force: true })
        throw error
      }
    } finally {
      rmSync(lock, { recursive: true, force: true })
    }
  }
}

export async function cloneSeed(t: import('node:test').TestContext, inputs: readonly string[], variant: unknown, prepare: (seed: string) => Promise<void>, clone: (seed: string, directory: string) => Promise<void>) {
  const inputKey = JSON.stringify(inputs)
  if (!inputHashes.has(inputKey)) inputHashes.set(inputKey, hashInputs(inputs))
  const key = createHash('sha256').update((await inputHashes.get(inputKey))!).update(JSON.stringify(variant)).digest('hex')
  if (!seeds.has(key)) seeds.set(key, sharedSeed(key, prepare))
  const seed = (await seeds.get(key))!
  const directory = await mkdtemp(join(tmpdir(), 'bstack fixture ü & '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await clone(seed, directory)
  return directory
}
