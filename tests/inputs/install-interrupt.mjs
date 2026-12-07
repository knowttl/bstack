import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'

const rename = fs.rename
const unlink = fs.unlink
const copyFile = fs.copyFile
const rmdir = fs.rmdir
const writeFile = fs.writeFile
const open = fs.open
const boundary = process.env.BSTACK_TEST_INTERRUPT_BOUNDARY ?? ''
const interruptDir = process.env.BSTACK_TEST_INTERRUPT_DIR ?? ''
let edited = false

fs.open = async (path, ...args) => {
  const handle = await open(path, ...args)
  const name = String(path)
  const kind = boundary.split(':')[1]
  if (boundary.startsWith('partial-writer:') && name.includes('.bstack-recovery-.bstack-install' + (kind === 'ownership' ? '' : '-' + kind) + '.json-')) {
    const write = handle.writeFile.bind(handle)
    handle.writeFile = async bytes => {
      if (kind === 'cleanup') {
        try { await fs.access(join(dirname(path), '.bstack-install-cleanup.json')) } catch { return write(bytes) }
      }
      await write(bytes.subarray(0, boundary.endsWith(':empty') ? 0 : Math.floor(bytes.length / 2)))
      process.exit(86)
    }
  }
  return handle
}

fs.writeFile = async (path, bytes, options) => {
  if (boundary === 'partial-backup' && String(path).replaceAll('\\', '/').includes('/.bstack-backup-')) {
    await writeFile(path, bytes.subarray(0, Math.floor(bytes.length / 2)), options)
    process.exit(86)
  }
  return writeFile(path, bytes, options)
}

fs.copyFile = async (from, to) => {
  if (boundary === 'partial-temp' && String(to).replaceAll('\\', '/').includes('/repo-audit/.bstack-install-') && String(to).endsWith('.tmp')) {
    const bytes = await fs.readFile(from)
    await fs.writeFile(to, bytes.subarray(0, Math.floor(bytes.length / 2)))
    process.exit(86)
  }
  return copyFile(from, to)
}

fs.rename = async (from, to) => {
  if (boundary === 'different-filesystems' && String(to).replaceAll('\\', '/').endsWith('/skills/repo-audit/node_modules') && !String(from).startsWith(join(dirname(dirname(to)), '.bstack-stage-'))) {
    throw Object.assign(new Error('cross-device runtime activation'), { code: 'EXDEV' })
  }
  if (boundary === 'link-prepared' && String(from).endsWith('.tmp') && String(to).endsWith('.bstack-install-journal.json')) {
    const value = JSON.parse(await fs.readFile(from, 'utf8'))
    if (value.linkStage) process.exit(86)
  }
  if (boundary === 'link-runtime' && String(to).replaceAll('\\', '/').endsWith('/skills/repo-audit/node_modules')) {
    await rename(from, to)
    process.exit(86)
  }
  if (boundary === 'migrate-exchange' && String(from).replaceAll('\\', '/').includes('/.bstack-stage-') && String(to).replaceAll('\\', '/').includes('/.bstack-backup-')) process.exit(86)
  if (boundary === 'migrate-aside' && String(to).replaceAll('\\', '/').includes('/.bstack-backup-')) {
    await rename(from, to)
    process.exit(86)
  }
  if (boundary === 'migrate-pause' && String(from).endsWith('.tmp') && String(to).endsWith('.bstack-install-journal.json') && JSON.parse(await fs.readFile(from, 'utf8')).linkStage) {
    await writeFile(join(interruptDir, 'paused'), '')
    while (!await fs.access(join(interruptDir, 'release')).then(() => true, () => false)) await new Promise(resolve => setTimeout(resolve, 50))
  }
  if (boundary === 'link-activate' && String(to).replaceAll('\\', '/').endsWith('/skills/repo-audit') && (await fs.lstat(from)).isSymbolicLink()) {
    await rename(from, to)
    process.exit(86)
  }
  if (boundary.startsWith('writer-') && String(from).endsWith('.tmp')) {
    const value = JSON.parse(await fs.readFile(from, 'utf8'))
    if (boundary === 'writer-' + value.state || boundary === 'writer-cleanup' && value.entries || boundary === 'writer-ownership' && value.mode === 'copy') process.exit(86)
  }
  const result = await rename(from, to)
  const path = String(to).replaceAll('\\', '/')
  if (boundary === 'cleanup-saved' && path.endsWith('/.bstack-install-cleanup.json')) process.exit(86)
  if (path.endsWith('/.bstack-install.json') && boundary.startsWith('cleanup-receipt-') && path.includes('/.' + boundary.slice('cleanup-receipt-'.length) + '/')) {
    try {
      await fs.access(join(dirname(to), '../../.bstack-install-cleanup.json'))
      if (!JSON.parse(await fs.readFile(to, 'utf8')).acceptedAdoption) process.exit(86)
    } catch {}
  }
  if (path.endsWith('/.bstack-install-journal.json')) {
    const journal = JSON.parse(await fs.readFile(to, 'utf8'))
    if (boundary === journal.state) process.exit(86)
    if (boundary === 'agents-' + journal.state && path.includes('/.agents/')) process.exit(86)
    if (boundary === 'agents-stage-failure' && journal.state === 'staging' && path.includes('/.agents/')) throw Object.assign(new Error('Fixture staging failure'), { code: 'EACCES' })
    if (boundary === 'earlier-host-edit' && journal.state === 'prepared' && path.includes('/.agents/')) await fs.writeFile(join(dirname(to), '../../.claude/skills/repo-audit/SKILL.md'), 'Later host edit\n')
  }
  if (boundary === 'ownership-adopt' && path.endsWith('/.bstack-install.json') && JSON.parse(await fs.readFile(to, 'utf8')).acceptedAdoption) process.exit(86)
  if (boundary === 'agents-ownership-adopt' && path.includes('/.agents/') && path.endsWith('/.bstack-install.json') && JSON.parse(await fs.readFile(to, 'utf8')).acceptedAdoption) process.exit(86)
  if (boundary === 'moved-cleanup-edit' && path.endsWith('/.bstack-install.json') && JSON.parse(await fs.readFile(to, 'utf8')).runtime?.version === '0.1.79') {
    const journal = JSON.parse(await fs.readFile(join(dirname(to), '.bstack-install-journal.json'), 'utf8'))
    await fs.writeFile(join(journal.stage, 'previous-runtime/keep.txt'), 'Cleanup runtime edit\n')
  }
  if (boundary === 'approved-file-rename' && path.endsWith('/repo-audit/SKILL.md')) process.exit(86)
  if (boundary === 'approved-addition-rename' && path.endsWith('/repo-audit/added.md')) process.exit(86)
  if (boundary === 'copy-rename' && path.endsWith('/skills/repo-audit')) process.exit(86)
  if (boundary === 'copy-edit' && path.endsWith('/skills/repo-audit')) await fs.writeFile(join(to, 'SKILL.md'), 'Late user edit\n')
  if (boundary === 'ownership-edit' && !edited && path.endsWith('/.bstack-install.json')) {
    edited = true
    await fs.writeFile(join(dirname(to), 'repo-audit/current.md'), 'Late user edit\n')
  }
  if (boundary === 'file-rename' && path.endsWith('/repo-audit/current.md')) process.exit(86)
  if (boundary === 'runtime-backup' && path.endsWith('/previous-runtime')) process.exit(86)
  if (boundary === 'runtime-rename' && path.endsWith('/repo-audit/node_modules')) process.exit(86)
  return result
}

fs.unlink = async path => {
  if (boundary === 'link-unlink' && String(path).replaceAll('\\', '/').endsWith('/skills/repo-audit') && (await fs.lstat(path)).isSymbolicLink()) {
    await unlink(path)
    process.exit(86)
  }
  const normalized = String(path).replaceAll('\\', '/')
  if (boundary === 'cleanup-failure-agents' && normalized.includes('/.agents/') && normalized.includes('/.bstack-stage-') && normalized.endsWith('/SKILL.md')) throw Object.assign(new Error('Fixture cleanup failure'), { code: 'EACCES' })
  const result = await unlink(path)
  if (boundary === 'partial-runtime-uninstall' && normalized.includes('/repo-audit/node_modules/')) process.exit(86)
  if (boundary === 'partial-runtime-cleanup' && normalized.includes('/previous-runtime/')) process.exit(86)
  for (const host of ['claude', 'agents']) {
    if (normalized.includes('/.' + host + '/')) {
      if (boundary === 'cleanup-file-' + host && normalized.includes('/.bstack-stage-') && normalized.endsWith('/SKILL.md')) process.exit(86)
      if (boundary === 'cleanup-journal-' + host && normalized.endsWith('/.bstack-install-journal.json')) process.exit(86)
      if (boundary === 'cleanup-ownership-' + host && normalized.endsWith('/.bstack-install.json')) process.exit(86)
    }
  }
  if (boundary === 'file-remove' && String(path).replaceAll('\\', '/').endsWith('/repo-audit/current.md')) process.exit(86)
  return result
}

fs.rmdir = async path => {
  const result = await rmdir(path)
  const normalized = String(path).replaceAll('\\', '/')
  for (const host of ['claude', 'agents']) {
    if (normalized.includes('/.' + host + '/') && normalized.includes('/.bstack-stage-')) {
      try {
        await fs.access(normalized.slice(0, normalized.indexOf('/.' + host + '/')) + '/.bstack-install-cleanup.json')
        if (boundary === 'cleanup-runtime-' + host && normalized.endsWith('/previous-runtime')) process.exit(86)
        if (boundary === 'cleanup-staged-runtime-' + host && normalized.endsWith('/node_modules')) process.exit(86)
      } catch {}
    }
  }
  if (boundary === 'runtime-remove' && String(path).replaceAll('\\', '/').endsWith('/repo-audit/node_modules')) process.exit(86)
  return result
}

syncBuiltinESMExports()
