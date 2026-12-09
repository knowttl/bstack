import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const skills = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'skills')
const npm = process.env.npm_execpath
if (!npm) {
  console.error('prepare-skill-runtimes: run through npm, for example npm run prepare-skills, so npm_execpath is set.')
  process.exit(1)
}

for (const entry of readdirSync(skills, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  const folder = join(skills, entry.name)
  if (!entry.isDirectory() || !existsSync(join(folder, 'package.json'))) continue
  execFileSync(process.execPath, [npm, 'ci', '--omit=dev', '--prefix', folder], { stdio: 'inherit' })
}
