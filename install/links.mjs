import { lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rename, rmdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { basename, dirname, join } from 'node:path'
import { canonicalJSON, hashBytes } from '../runtime/scripts/lib/fingerprint.ts'
import { isInside, resolvePath } from '../runtime/scripts/lib/paths.ts'
import { saveRecovery } from '../runtime/scripts/lib/protected-write.ts'
import { CommandError } from '../runtime/scripts/lib/result.ts'
import { runtimeIdentity, ownsRuntime, removeEmpty } from './lifecycle.mjs'

function blocked(code, message, fix = 'Preserve the source, link and journal. Restore the recorded paths before retrying.') {
  throw new CommandError('blocked', [{ code, message, fix }])
}

async function stat(path) {
  try { return await lstat(path, { bigint: true }) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function record(path) {
  return await stat(path) ? JSON.parse(await readFile(path, 'utf8')) : null
}

async function linkIdentity(path) {
  const info = await stat(path)
  if (!info?.isSymbolicLink()) blocked('changed-link', 'Owned link is missing or replaced by another entry.')
  return { dev: String(info.dev), ino: String(info.ino), birthtimeNs: String(info.birthtimeNs), target: await readlink(path) }
}

async function verifyLink(path, saved) {
  if (canonicalJSON(await linkIdentity(path)) !== canonicalJSON(saved.link)) blocked('changed-link', 'Owned link identity or target changed.')
}

async function tree(directory, prefix = '') {
  const entries = {}
  for (const name of (await readdir(directory)).sort()) {
    const path = join(directory, name)
    const info = await lstat(path)
    if (info.isDirectory()) Object.assign(entries, { [prefix + name + '/']: 'directory' }, await tree(path, prefix + name + '/'))
    else entries[prefix + name] = info.isSymbolicLink() ? `link:${await readlink(path)}` : info.isFile() ? hashBytes(await readFile(path)) : 'special'
  }
  return entries
}

async function treeHash(directory) {
  return hashBytes(Buffer.from(canonicalJSON(await tree(directory))))
}

async function planMigration(entry, legacy, selected) {
  const occupied = await stat(entry.destination)
  if (!occupied.isDirectory()) {
    return { problem: { code: 'unowned-collision', path: entry.destination,
      message: `Occupied destination is a ${occupied.isSymbolicLink() ? 'link' : 'file'} this installer does not own: ${entry.destination}`,
      fix: `Move ${entry.destination} aside yourself, then retry. The installer never replaces a link or file it does not own.` } }
  }
  const entries = await tree(entry.destination)
  const hash = hashBytes(Buffer.from(canonicalJSON(entries)))
  if (legacy?.schemaVersion === 1 && legacy.destination === entry.destination &&
      Object.entries(legacy.files).every(([path, recorded]) => entries[path] === recorded)) return { tree: hash }
  const decision = `${entry.host}:${entry.destination}:${hash}`
  if (selected.replace?.includes(decision)) return { tree: hash, decision }
  return { problem: { code: 'unowned-collision', path: entry.destination,
    message: legacy ? `Copy at ${entry.destination} no longer matches its ownership record ${entry.ownership}.` : `Occupied destination is not owned by this installer: ${entry.destination}`,
    fix: `Review ${entry.destination}, then rerun with --replace '${decision.replaceAll("'", "'\\''")}' to move it into a .bstack-backup-* folder beside it and link this source.` } }
}

const exchangeScript = `import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if len(sys.argv) == 1: sys.exit(0 if hasattr(libc, 'renameat2') else 1)
if libc.renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2) != 0: sys.exit(os.strerror(ctypes.get_errno()))`
const exchangeFix = 'Migration swaps the copy and the link in one atomic step with Linux renameat2(RENAME_EXCHANGE) through python3. Run it on Linux with python3 on PATH, or move the copy aside yourself and rerun with --link.'

function exchangeUnavailable(detail) {
  return { code: 'non-atomic-unavailable', message: `Atomic exchange is unavailable, so no copy was moved: ${detail}`, fix: exchangeFix }
}

function runExchange(...paths) {
  if (process.platform !== 'linux') return `platform ${process.platform} has no renameat2 exchange`
  const result = spawnSync('python3', ['-I', '-c', exchangeScript, ...paths], { encoding: 'utf8' })
  if (result.error) return `python3 could not run (${result.error.code ?? result.error.message})`
  if (result.status !== 0) return paths.length ? `renameat2 failed (${result.stderr.trim()})` : 'renameat2 is not available to python3'
  return null
}

async function exchange(entry, journal) {
  if (await treeHash(entry.destination) !== journal.migration.tree) blocked('changed-destination', `Destination changed after the migration was planned: ${entry.destination}`, 'Review the destination and rerun the dry run for a current decision.')
  const failure = runExchange(journal.linkStage, entry.destination)
  if (failure) throw new CommandError('blocked', [exchangeUnavailable(`${failure} for ${entry.destination}`)])
}

async function moveAside(entry, journal) {
  if (!(await stat(journal.linkStage)).isDirectory() || await treeHash(journal.linkStage) !== journal.migration.tree) blocked('changed-destination', `Exchanged copy changed before it moved into its backup: ${journal.linkStage}`, 'Review the stage and restore it before retrying.')
  if (!journal.migration.backup) {
    journal.migration.backup = await mkdtemp(join(entry.parent, '.bstack-backup-'))
    await saveRecovery(entry.journal, journal)
  }
  await rename(journal.linkStage, join(journal.migration.backup, basename(entry.destination)))
}

function runtimeReport(runtime) {
  return runtime === null ? {} : { runtime: { version: runtime, verified: true } }
}

export async function installLinks(context) {
  const { root, source, files, hashes, version, runtime, destinations, selected, child, runtimeVersion, checkPackage, authored, decisions } = context
  const data = { mode: 'link', sourceVersion: version, preview: Boolean(selected['dry-run']), destinations: [], changes: [], installations: [] }
  const sourceIdentity = selected.uninstall ? null : await runtimeIdentity(source)
  const verifySource = async () => {
    if (canonicalJSON(await runtimeIdentity(source)) !== canonicalJSON(sourceIdentity) ||
        canonicalJSON(Object.fromEntries((await authored(source)).map(file => [file.path, file.hash]))) !== canonicalJSON(hashes)) blocked('journal-source-changed', 'Source identity or authored bytes changed during link installation.')
  }
  if (selected.uninstall && selected.replace?.length || selected['adopt-runtime']?.length) blocked('link-decision', 'Copy replacement and runtime adoption decisions do not apply to links.')
  if (!context.copyRemoval && context.pendingCleanup) blocked('pending-recovery', 'Complete pending copy cleanup before selecting link mode.')
  const parentUnchanged = async entry => {
    if (await resolvePath(root, `.${entry.host}/skills`) !== entry.parent) blocked('changed-destination', 'Link parent changed.')
    for (const path of [entry.ownership, entry.journal]) {
      if (await resolvePath(entry.parent, basename(path)) !== path) blocked('changed-destination', 'Ownership or journal path changed.')
    }
  }
  const collisions = []
  const matched = []
  for (const entry of destinations) {
    if (isInside(source, entry.destination)) blocked('invalid-target', 'A link destination cannot be inside its source skill folder.')
    await parentUnchanged(entry)
    entry.previous = await record(entry.ownership)
    entry.recovery = await record(entry.journal)
    const legacy = !selected.uninstall && entry.previous?.mode === 'copy' ? entry.previous : null
    if (legacy) entry.previous = null
    const saved = entry.recovery?.record ?? entry.previous
    if (saved && (saved.schemaVersion !== 1 || saved.mode !== 'link' || saved.destination !== entry.destination || saved.source !== source)) {
      blocked('unowned-collision', `Ownership record ${entry.ownership} does not identify this source and link destination ${entry.destination}.`,
        `Uninstall ${entry.destination} with the installer of the recorded source, then retry.`)
    }
    if (saved && !selected.uninstall && canonicalJSON(saved.sourceIdentity) !== canonicalJSON(sourceIdentity)) blocked('changed-link', 'Source directory identity changed.')
    if (entry.recovery && (entry.recovery.schemaVersion !== 1 || entry.recovery.ownership !== entry.ownership ||
        entry.recovery.uninstall !== Boolean(selected.uninstall))) blocked('pending-recovery', 'Resume the original link operation before changing lifecycle mode.')
    for (const [path, parent] of [[entry.recovery?.runtimeStage, dirname(source)], [entry.recovery?.linkStage, entry.parent]]) {
      if (path && (dirname(path) !== parent || !basename(path).startsWith('.bstack-stage-'))) blocked('journal-mismatch', 'Recorded stage does not match its preparation parent.')
    }
    if (entry.recovery?.runtimeStage && await stat(entry.recovery.runtimeStage) && canonicalJSON(await runtimeIdentity(entry.recovery.runtimeStage)) !== canonicalJSON(entry.recovery.stageIdentity)) blocked('runtime-conflict', 'Runtime preparation stage was replaced.')
    if (entry.recovery && !selected.uninstall && (saved.sourceVersion !== version || canonicalJSON(saved.files) !== canonicalJSON(hashes) || (saved.runtime?.version ?? null) !== runtime)) blocked('journal-source-changed', 'Interrupted link installation requires its original source bytes and runtime.')
    const occupied = await stat(entry.destination)
    const migration = entry.recovery?.migration
    if (migration?.decision) matched.push(migration.decision)
    if (occupied && migration && !occupied.isSymbolicLink()) {
      if (await treeHash(entry.destination) !== migration.tree) blocked('changed-destination', `Destination changed after the migration was planned: ${entry.destination}`, 'Review the destination and restore it before retrying.')
    } else if (occupied && (saved?.link || selected.uninstall)) {
      if (!saved?.link) blocked('unowned-collision', `Occupied destination is not the recorded owned link: ${entry.destination}`)
      await verifyLink(entry.destination, saved)
      if (!selected.uninstall && await realpath(entry.destination) !== source) blocked('changed-link', 'Link no longer resolves to the source folder.')
    } else if (occupied) {
      const planned = await planMigration(entry, legacy, selected)
      if (planned.problem) {
        collisions.push(planned.problem)
        entry.collision = true
      } else entry.migration = planned
      if (planned.decision) matched.push(planned.decision)
    } else if (entry.previous && !entry.recovery?.uninstall) blocked('changed-link', 'Recorded link disappeared.')
    entry.action = entry.collision ? 'collision' : selected.uninstall ? saved ? 'unlink' : 'no-op' : entry.recovery ? 'resume-link' : entry.migration ? entry.migration.decision ? 'replace-directory' : 'migrate-copy' : entry.previous ?
      entry.previous.sourceVersion === version && canonicalJSON(entry.previous.files) === canonicalJSON(hashes) ? 'no-op' : 'linked-checkout-update' : 'link'
    data.destinations.push({ host: entry.host, destination: entry.destination, ownership: entry.ownership, journal: entry.journal, action: entry.action })
    if (!['no-op', 'collision'].includes(entry.action)) data.changes.push({ action: selected.uninstall ? 'unlink' : entry.action, path: entry.destination, target: source,
      ...(entry.migration ? { backup: join(entry.parent, '.bstack-backup-*', basename(entry.destination)) } : {}) })
  }
  for (const value of selected.uninstall ? [] : selected.replace ?? []) {
    if (decisions) { if (matched.includes(value)) decisions.replace.push(value) }
    else if (!matched.includes(value)) throw new CommandError('usage-error', [{ code: 'stale-replacement', message: 'Replacement does not match a current link destination collision.', fix: 'Rerun the dry run and use its exact --replace value.' }])
  }
  const ready = selected.uninstall || await runtimeVersion(source, runtime)
  if (!ready) {
    const pending = destinations.find(entry => entry.recovery?.runtime)?.recovery.runtime
    if (await stat(join(source, 'node_modules')) && !await ownsRuntime(join(source, 'node_modules'), pending)) blocked('runtime-conflict', 'Existing source runtime differs from the pin. Prepare it explicitly in the developer checkout.')
    data.changes.unshift({ action: 'source-runtime-install', path: join(source, 'node_modules'), version: runtime })
    for (const entry of destinations.filter(entry => entry.action === 'no-op')) {
      entry.action = 'linked-checkout-update'
      data.destinations.find(destination => destination.destination === entry.destination).action = entry.action
    }
  }
  for (const entry of destinations.filter(entry => !['no-op', 'collision'].includes(entry.action))) {
    data.changes.push({ action: selected.uninstall ? 'ownership-remove' : 'ownership', path: entry.ownership },
      { action: 'journal', path: entry.journal })
  }
  const migrating = destinations.find(entry => entry.migration || entry.recovery?.migration && entry.action !== 'collision')
  const unavailable = migrating && runExchange()
  if (unavailable) collisions.push({ ...exchangeUnavailable(unavailable), path: migrating.destination })
  if (collisions.length) throw new CommandError('blocked', collisions, data)
  if (selected['dry-run']) return data
  try {
    for (const entry of destinations) {
      if (entry.action === 'no-op') {
        if (!selected.uninstall) {
          await verifyLink(entry.destination, entry.previous)
          await verifySource()
          data.installations.push({ destination: entry.destination, mode: 'link', sourceVersion: version, target: source, ...runtimeReport(runtime) })
        }
        continue
      }
      await parentUnchanged(entry)
      await mkdir(entry.parent, { recursive: true })
      const journal = entry.recovery ?? { schemaVersion: 1, state: 'staging', ownership: entry.ownership, uninstall: Boolean(selected.uninstall),
        ...(entry.migration ? { migration: { tree: entry.migration.tree, ...(entry.migration.decision ? { decision: entry.migration.decision } : {}) } } : {}),
        record: selected.uninstall ? entry.previous : { ...entry.previous, schemaVersion: 1, mode: 'link', destination: entry.destination, source, sourceIdentity, sourceVersion: version, files: hashes, runtime: runtime === null ? null : { version: runtime } } }
      entry.recovery = journal
      data.limitations = await saveRecovery(entry.journal, journal)
      if (selected.uninstall) {
        if (await stat(entry.destination)) {
          await verifyLink(entry.destination, journal.record)
          await unlink(entry.destination)
        }
        if (await stat(entry.ownership)) await unlink(entry.ownership)
        await unlink(entry.journal)
        data.installations.push({ destination: entry.destination, mode: 'link', sourceVersion: 'uninstalled', retainedTarget: source })
        continue
      }
      if (!await runtimeVersion(source, runtime)) {
        if (!journal.runtime) {
          if (await stat(join(source, 'node_modules'))) blocked('runtime-conflict', 'Source runtime appeared before preparation.')
          const stage = await mkdtemp(join(dirname(source), '.bstack-stage-'))
          journal.runtimeStage = stage
          journal.runtimeStages = [...(journal.runtimeStages ?? entry.previous?.runtimeStages ?? []), stage]
          journal.stageIdentity = await runtimeIdentity(stage)
          await saveRecovery(entry.journal, journal)
          for (const file of files) {
            await mkdir(dirname(join(stage, file.path)), { recursive: true })
            await writeFile(join(stage, file.path), file.bytes, { flag: 'wx', mode: file.mode })
          }
          const result = await child(stage, 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'])
          if (result.status !== 'passed') {
            journal.runtimeResult = result
            await saveRecovery(entry.journal, journal)
            blocked('runtime-install-failed', 'Pinned runtime failed; source and destination have not been activated. Failed stage is retained.')
          }
          if (!await runtimeVersion(stage, runtime) || canonicalJSON(Object.fromEntries((await authored(stage)).map(file => [file.path, file.hash]))) !== canonicalJSON(hashes)) blocked('staged-package-changed', 'Runtime preparation changed the authored package or did not produce the pin.')
          journal.runtime = { path: join(source, 'node_modules'), version: runtime, created: true, identity: await runtimeIdentity(join(stage, 'node_modules')) }
          await saveRecovery(entry.journal, journal)
        }
        if (!await ownsRuntime(join(source, 'node_modules'), journal.runtime)) {
          if (await stat(join(source, 'node_modules'))) blocked('runtime-conflict', 'Source runtime changed before activation.')
          const stageRuntime = join(journal.runtimeStage, 'node_modules')
          if (!await ownsRuntime(stageRuntime, { ...journal.runtime, path: stageRuntime })) blocked('runtime-conflict', 'Prepared runtime identity changed.')
          if (!await runtimeVersion(journal.runtimeStage, runtime)) blocked('runtime-conflict', 'Prepared runtime version changed.')
          await verifySource()
          await rename(stageRuntime, join(source, 'node_modules'))
        }
      }
      await verifySource()
      if (!await runtimeVersion(source, runtime)) blocked('runtime-conflict', 'Source runtime is not the requested pin.')
      const problems = await checkPackage(source)
      if (problems.length) throw new CommandError('blocked', problems)
      await verifySource()
      await parentUnchanged(entry)
      const current = await stat(entry.destination)
      if (!current || journal.migration && !current.isSymbolicLink()) {
        if (!journal.linkStage) {
          journal.linkStage = await mkdtemp(join(entry.parent, '.bstack-stage-'))
          await rmdir(journal.linkStage)
          await symlink(source, journal.linkStage, process.platform === 'win32' ? 'junction' : 'dir')
          journal.record.link = await linkIdentity(journal.linkStage)
          await saveRecovery(entry.journal, journal)
        }
        await verifyLink(journal.linkStage, journal.record)
        if (current) await exchange(entry, journal)
        else await rename(journal.linkStage, entry.destination)
      }
      if (journal.migration && await stat(journal.linkStage)) await moveAside(entry, journal)
      await verifyLink(entry.destination, journal.record)
      journal.record = { ...journal.record, sourceVersion: version, files: hashes,
        ...(journal.runtimeStages ? { runtimeStages: journal.runtimeStages } : {}),
        runtime: runtime === null ? null : { version: runtime, path: join(source, 'node_modules'), created: false } }
      await saveRecovery(entry.ownership, journal.record)
      if (journal.runtimeStage) {
        if (await stat(journal.runtimeStage) && canonicalJSON(await runtimeIdentity(journal.runtimeStage)) !== canonicalJSON(journal.stageIdentity)) blocked('runtime-conflict', 'Runtime stage changed before cleanup.')
        for (const file of files) {
          const path = join(journal.runtimeStage, file.path)
          if ((await stat(path))?.isFile() && await resolvePath(journal.runtimeStage, file.path) === path && hashBytes(await readFile(path)) === file.hash) await unlink(path)
        }
        await removeEmpty(journal.runtimeStage, files.map(file => file.path))
      }
      await unlink(entry.journal)
      data.installations.push({ destination: entry.destination, mode: 'link', sourceVersion: version, target: source, ...runtimeReport(runtime),
        ...(journal.migration?.backup ? { backup: journal.migration.backup } : {}),
        ...(journal.runtimeStage && await stat(journal.runtimeStage) ? { retainedStage: journal.runtimeStage } : {}) })
    }
    return data
  } catch (error) {
    error.data = data
    throw error
  }
}
