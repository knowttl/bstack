import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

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
      await cp(cached, join(repo, 'node_modules'), { recursive: true, verbatimSymlinks: true })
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
        await cp(cached, join(repo, 'node_modules'), { recursive: true, verbatimSymlinks: true })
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
