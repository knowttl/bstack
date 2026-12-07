import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, cp, link, mkdir, mkdtemp, readdir, readFile, readlink, rename, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'

async function linkTree(source: string, destination: string) {
  await mkdir(destination, { recursive: true })
  const entries = await readdir(source, { withFileTypes: true })
  await Promise.all(entries.map(async entry => {
    const from = join(source, entry.name)
    const to = join(destination, entry.name)
    if (entry.isDirectory()) return linkTree(from, to)
    if (entry.isSymbolicLink()) return symlink(await readlink(from), to)
    try {
      await link(from, to)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EXDEV') return copyFile(from, to)
      throw error
    }
  }))
}

export async function prepareCachedNodeModules(repo: string, install: () => Promise<void> | void) {
  const seedRoot = process.env.BSTACK_SEED_DIR
  if (!seedRoot || !process.env.PATH) {
    await install()
    return false
  }
  const manifestBytes = await readFile(join(repo, 'package.json'))
  const lockBytes = await readFile(join(repo, 'package-lock.json'))
  const key = createHash('sha256').update(manifestBytes).update(lockBytes).digest('hex').slice(0, 24)
  const cached = join(seedRoot, `fixture-nm-${key}`)
  const lock = `${cached}.lock`
  for (;;) {
    if (existsSync(cached)) {
      await linkTree(cached, join(repo, 'node_modules'))
      return true
    }
    try {
      await mkdir(lock)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        await new Promise(resolve => setTimeout(resolve, 25))
        continue
      }
      throw error
    }
    try {
      if (existsSync(cached)) {
        await linkTree(cached, join(repo, 'node_modules'))
        return true
      }
      await install()
      const staging = await mkdtemp(join(seedRoot, 'fixture-nm-stage-'))
      try {
        await cp(join(repo, 'node_modules'), staging, { recursive: true, verbatimSymlinks: true })
        await rename(staging, cached)
      } catch (error) {
        await rm(staging, { recursive: true, force: true })
        throw error
      }
      return false
    } finally {
      await rm(lock, { recursive: true, force: true })
    }
  }
}
