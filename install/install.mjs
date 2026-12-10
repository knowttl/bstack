import { spawn } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { hashBytes, canonicalJSON } from '../runtime/scripts/lib/fingerprint.ts'
import { isInside, resolvePath } from '../runtime/scripts/lib/paths.ts'
import { selectCommand } from '../runtime/scripts/lib/run.ts'
import { saveRecovery } from '../runtime/scripts/lib/protected-write.ts'
import { CommandError, emitResult } from '../runtime/scripts/lib/result.ts'
import { installLinks } from './links.mjs'
import { planLifecycle, applyLifecycle, finishLifecycle, verifyCleanup, resumeCopy, inspectInstallation, inspectCompletion, previewRecovery, verifyDestination, runtimeIdentity, ownsRuntime, legacyRuntimeDecision, matchesReplacement, matchesRuntimeAdoption, approveRecoveryReplacements } from './lifecycle.mjs'

const defaultCheckout = fileURLToPath(new URL('../', import.meta.url))
const verifiedToolPaths = new Set()
const verifiedPureRuntimes = new Set()
const unauthoredDirectories = new Set(['node_modules', '.git', '.cache', 'scratch'])
const help = 'Usage: node install/install.mjs --scope user|project [--project <path>] --host claude|agents|all [--skill <name>]... [--link] [--dry-run] [--uninstall] [--replace <host>:<path>:<actual-hash|absent>] [--adopt-runtime <host>:<displayed-hash>] [--json]\nInstalls require Node 24+, Git, npm and root development dependencies (npm ci).\nEvery skill folder beside this installer installs on its own; repeat --skill to select some instead of all.\nUser scope uses the current home. Project scope requires an existing --project directory.\nRepeat --replace for specific conflicts after reviewing their diff. Use the displayed --adopt-runtime decision to confirm legacy runtime ownership. Interrupted runs resume automatically.\n--link prepares the pinned runtime in the source checkout before linking. Updates require --link; removal preserves the target.\nExamples:\n  node install/install.mjs --scope user --host agents --dry-run\n  node install/install.mjs --scope project --project ./example --host all --uninstall --json'

function reject(status, code, message, fix) {
  throw new CommandError(status, [{ code, message, fix }])
}

function options(args) {
  const values = {}
  for (let index = 0; index < args.length; index++) {
    const key = args[index].replace(/^--/, '')
    if (!args[index].startsWith('--') || !['scope', 'project', 'host', 'skill', 'dry-run', 'json', 'link', 'uninstall', 'replace', 'adopt-runtime'].includes(key) || (!['skill', 'replace', 'adopt-runtime'].includes(key) && Object.hasOwn(values, key))) {
      reject('usage-error', 'invalid-arguments', `Unknown or repeated argument: ${args[index]}`, help)
    }
    if (['scope', 'project', 'host', 'skill', 'replace', 'adopt-runtime'].includes(key)) {
      const value = args[++index]
      if (!value || value.startsWith('--')) reject('usage-error', 'missing-value', `--${key} requires a value.`, help)
      if (key === 'skill') {
        values.skill ??= []
        if (!values.skill.includes(value)) values.skill.push(value)
      } else if (['replace', 'adopt-runtime'].includes(key)) {
        if (!(key === 'replace' ? /^(claude|agents):.+:(?:[a-f0-9]{64}|absent)$/ : /^(claude|agents):[a-f0-9]{64}$/).test(value)) reject('usage-error', 'invalid-replacement', 'Decision must match the displayed host and hash.', help)
        values[key] ??= []
        values[key].push(value)
      } else values[key] = value
    } else values[key] = true
  }
  if (!['user', 'project'].includes(values.scope) || !['claude', 'agents', 'all'].includes(values.host) ||
      (values.scope === 'project') !== Boolean(values.project)) reject('usage-error', 'invalid-target', 'Select --scope and --host, with --project only for project scope.', help)
  return values
}

async function exists(path) {
  try { return await lstat(path) } catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function authored(directory, prefix = '') {
  const files = []
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (unauthoredDirectories.has(entry.name)) continue
    const path = join(directory, entry.name)
    const name = prefix + entry.name
    if (entry.isDirectory()) files.push(...await authored(path, name + '/'))
    else if (entry.isFile()) {
      const bytes = await readFile(path)
      files.push({ path: name, bytes, hash: hashBytes(bytes), mode: (await lstat(path)).mode })
    } else reject('blocked', 'unsupported-source-entry', `Authored source must contain regular files and directories: ${name}`, 'Restore the complete source package before installing.')
  }
  return files
}

async function child(root, executable, args) {
  const env = executable === 'git' ? { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_DIR: undefined, GIT_WORK_TREE: undefined,
    GIT_COMMON_DIR: undefined, GIT_INDEX_FILE: undefined } : process.env
  const cwd = await resolvePath(root, '.')
  const selected = await selectCommand(executable, args, { env })
  const started = performance.now()
  const limit = 65536
  let stdout = Buffer.alloc(0)
  let stderr = Buffer.alloc(0)
  let timedOut = false
  let error = null
  let outputTruncated = false
  const proc = spawn(selected.executable, selected.args, { cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
  proc.stdout.on('data', chunk => { outputTruncated ||= stdout.length + chunk.length > limit; stdout = Buffer.concat([stdout, chunk]).subarray(-limit) })
  proc.stderr.on('data', chunk => { outputTruncated ||= stderr.length + chunk.length > limit; stderr = Buffer.concat([stderr, chunk]).subarray(-limit) })
  proc.on('error', failure => { error = failure.message })
  const [exitCode, signal] = await new Promise(done => {
    const timer = setTimeout(() => {
      timedOut = true
      if (proc.pid) {
        try { process.kill(process.platform === 'win32' ? proc.pid : -proc.pid, 'SIGKILL') } catch {}
      }
    }, 120000)
    proc.on('close', (code, exitSignal) => { clearTimeout(timer); done([code, exitSignal]) })
  })
  return { status: error ? 'blocked' : exitCode === 0 && !timedOut ? 'passed' : 'failed',
    stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8'), durationMs: performance.now() - started,
    exitCode, signal, timedOut, cancelled: false, outputTruncated, error }
}

async function runtimeVersion(directory, expected) {
  if (expected === null) return true
  try {
    const manifest = JSON.parse(await readFile(join(directory, 'node_modules/lavish-axi/package.json'), 'utf8'))
    if (manifest.version !== expected) return false
    const cliPath = join(directory, 'node_modules/lavish-axi/dist/cli.mjs')
    const cliBytes = await readFile(cliPath)
    const cliSource = cliBytes.toString('utf8')
    const pure = !/\b(?:import|require|process|fs|eval|Function|globalThis)\b/.test(cliSource)
    const cacheKey = pure ? `${expected}\0${hashBytes(cliBytes)}` : null
    if (cacheKey && verifiedPureRuntimes.has(cacheKey)) return true
    const result = await child(directory, 'node', [cliPath, '--version'])
    const passed = result.status === 'passed' && result.stdout.trim() === expected
    if (passed && cacheKey) verifiedPureRuntimes.add(cacheKey)
    return passed
  } catch { return false }
}

async function pinnedRuntime(source) {
  if (!await exists(join(source, 'package.json'))) return null
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
  const lock = JSON.parse(await readFile(join(source, 'package-lock.json'), 'utf8'))
  const runtime = manifest.dependencies?.['lavish-axi']
  if (!/^\d+\.\d+\.\d+$/.test(runtime ?? '') || lock.lockfileVersion !== 3 ||
      canonicalJSON(manifest.dependencies) !== canonicalJSON(lock.packages?.['']?.dependencies ?? {}) ||
      lock.packages?.['node_modules/lavish-axi']?.version !== runtime) reject('failed', 'runtime-lock', 'Runtime manifest and lock must agree on the exact pinned lavish-axi version.', 'Restore the pinned runtime manifest and lockfile.')
  return runtime
}

function recordNames(skill) {
  const stem = skill === 'repo-audit' ? '.bstack-install' : `.bstack-install-${skill}`
  return { ownership: `${stem}.json`, journal: `${stem}-journal.json` }
}

async function installSkill(selected, skill, skills, decisions, shared = {}) {
  const checkout = shared.checkout ?? defaultCheckout
  if (Number(process.versions.node.split('.')[0]) < 24) reject('blocked', 'node-version', 'Node 24 or later is required.', 'Install a supported Node release.')
  const root = shared.root ?? await realpath(selected.scope === 'user' ? homedir() : resolve(selected.project))
  if (!(await lstat(root)).isDirectory()) reject('blocked', 'invalid-directory', 'Installation root must be an existing directory.', 'Select an existing home or project directory.')
  const source = join(checkout, 'skills', skill)
  const records = recordNames(skill)
  const hosts = selected.host === 'all' ? ['claude', 'agents'] : [selected.host]
  let destinations = []
  for (const host of hosts) {
    const parent = await resolvePath(root, `.${host}/skills`)
    const destination = join(parent, skill)
    if (destinations.some(entry => entry.destination === destination)) continue
    destinations.push({ host, parent, destination, ownership: join(parent, records.ownership), journal: join(parent, records.journal) })
  }
  const linked = []
  const linkDestinations = []
  const cleanupPath = join(root, '.bstack-install-cleanup.json')
  const savedCleanup = await exists(cleanupPath) ? JSON.parse(await readFile(cleanupPath, 'utf8')) : null
  const pendingCleanup = savedCleanup?.entries?.every(entry => basename(entry.destination) === skill) ? savedCleanup : null
  const linkStages = [...(pendingCleanup?.runtimeStages ?? [])]
  for (const entry of destinations) {
    const modes = []
    for (const path of [entry.ownership, entry.journal]) {
      if (await exists(path)) {
        const saved = JSON.parse(await readFile(path, 'utf8'))
        linked.push(saved.mode ?? saved.record?.mode)
        modes.push(saved.mode ?? saved.record?.mode)
        if ((saved.mode ?? saved.record?.mode) === 'link') linkStages.push(...(saved.runtimeStages ?? saved.record?.runtimeStages ?? []))
      }
    }
    if (modes.includes('link') || selected.uninstall && pendingCleanup?.linkDestinations?.includes(entry.destination)) linkDestinations.push(entry)
  }
  let linkRemoval
  let linkPreview
  const requestedReplace = selected.replace
  if (decisions && (!selected.uninstall && selected.link || linked.includes('link') && !linked.includes('copy'))) selected = { ...selected, replace: [], 'adopt-runtime': [] }
  if (selected.uninstall && linkDestinations.length) {
    if (!linked.includes('copy') && !pendingCleanup) return installLinks({ root, source, destinations, selected, version: 'not-requested', pendingCleanup })
    destinations = destinations.filter(entry => !linkDestinations.includes(entry))
    const linkSelected = { ...selected,
      replace: selected.replace?.filter(value => linkDestinations.some(entry => value.startsWith(entry.host + ':'))),
      'adopt-runtime': selected['adopt-runtime']?.filter(value => linkDestinations.some(entry => value.startsWith(entry.host + ':'))) }
    linkRemoval = { root, source, destinations: linkDestinations, selected: linkSelected, version: 'not-requested', copyRemoval: true }
    linkPreview = await installLinks({ ...linkRemoval, selected: { ...linkSelected, ...(decisions ? { replace: [], 'adopt-runtime': [] } : {}), 'dry-run': true } })
  } else if (selected.uninstall && selected.link && !linked.includes('copy') && !pendingCleanup) {
    return installLinks({ root, source, destinations, selected, version: 'not-requested', pendingCleanup })
  }
  let checkPackage = shared.checkPackage
  if (!checkPackage) {
    try { ({ checkPackage } = await import('../scripts/check-package.mjs')) } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
      reject('blocked', 'missing-checker-prerequisite', 'Package validation dependencies are unavailable in the source checkout.', 'Run npm ci in the source checkout, then retry installation.')
    }
    shared.checkPackage = checkPackage
  }
  shared.sources ??= new Map()
  let sourceState = shared.sources.get(skill)
  if (!sourceState) {
    const problems = await checkPackage(source, { sourcePreflight: true })
    if (problems.length) throw new CommandError('failed', problems)
    const files = await authored(source)
    const runtime = await pinnedRuntime(source)
    sourceState = { files, runtime, hashes: Object.fromEntries(files.map(file => [file.path, file.hash])) }
    shared.sources.set(skill, sourceState)
  }
  const { files, runtime, hashes } = sourceState
  if (!shared.toolsChecked) {
    const pathEnv = process.env.PATH ?? ''
    const missingTools = ['git', 'npm'].filter(tool => !pathEnv || !verifiedToolPaths.has(`${tool}\0${pathEnv}`))
    if (missingTools.length) {
      const toolResults = await Promise.all(missingTools.map(async tool => [tool, await child(checkout, tool, ['--version'])]))
      for (const [tool, result] of toolResults) {
        if (result.status !== 'passed') reject('blocked', 'missing-prerequisite', `${tool} is unavailable.`, `Install ${tool} and make it available on PATH.`)
        if (pathEnv) verifiedToolPaths.add(`${tool}\0${pathEnv}`)
      }
    }
    shared.toolsChecked = true
  }
  if (!shared.gitBase) {
    const [revision, tag, dirty] = await Promise.all([
      child(checkout, 'git', ['rev-parse', '--verify', 'HEAD']),
      child(checkout, 'git', ['describe', '--tags', '--exact-match', 'HEAD']),
      child(checkout, 'git', ['status', '--porcelain', '--untracked-files=no'])
    ])
    shared.gitBase = { revision, tag, dirty }
  }
  const { revision, tag, dirty } = shared.gitBase
  for (const entry of destinations) entry.sourceFiles = files
  const generatedPaths = [cleanupPath, ...[...destinations, ...linkDestinations].flatMap(entry => [entry.destination, entry.ownership])]
  generatedPaths.push(...linkStages.filter(path => dirname(path) === dirname(source) && /^\.bstack-stage-/.test(path.split(/[\\/]/).at(-1))))
  const generatedParents = [...destinations, ...linkDestinations].map(entry => entry.parent)
  for (const host of ['claude', 'agents'].filter(host => !hosts.includes(host))) {
    let parent
    try { parent = await realpath(join(root, `.${host}/skills`)) } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue
      throw error
    }
    generatedPaths.push(join(parent, skill), join(parent, records.ownership))
    generatedParents.push(parent)
    for (const path of [join(parent, records.ownership), join(parent, records.journal)]) {
      if (!await exists(path)) continue
      const saved = JSON.parse(await readFile(path, 'utf8'))
      if ((saved.mode ?? saved.record?.mode) === 'link') generatedPaths.push(...(saved.runtimeStages ?? saved.record?.runtimeStages ?? [])
        .filter(path => dirname(path) === dirname(source) && /^\.bstack-stage-/.test(path.split(/[\\/]/).at(-1))))
    }
  }
  for (const parent of new Set([root, ...generatedParents].filter(path => isInside(checkout, path)))) {
    let names
    try { names = await readdir(parent) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    for (const name of names) {
      const match = /^\.bstack-recovery-(.+\.json)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/.exec(name)
      if (match && [records.ownership, records.journal, '.bstack-install-cleanup.json'].includes(match[1]) &&
          (match[1] === '.bstack-install-cleanup.json' ? parent === root : generatedParents.includes(parent)) &&
          (await lstat(join(parent, name))).isFile()) generatedPaths.push(join(parent, name))
    }
    for (const name of names.filter(name => /^\.bstack-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/.test(name))) {
      const path = join(parent, name)
      if (!(await lstat(path)).isFile()) continue
      let value
      try { value = JSON.parse(await readFile(path, 'utf8')) } catch { continue }
      if (value?.schemaVersion !== 1) continue
      const destination = join(parent, skill)
      const ownership = join(parent, records.ownership)
      const record = value.record ?? value
      const hostWrite = generatedParents.includes(parent) && record.mode === 'copy' && record.destination === destination &&
        record.files && record.sourceVersion && (!value.record || value.ownership === ownership &&
          ['staging', 'prepared', 'activated', 'completed', 'applying'].includes(value.state))
      const cleanupWrite = parent === root && /^[0-9a-f]{64}$/.test(value.binding ?? '') && Array.isArray(value.entries) &&
        value.entries.length > 0 && value.entries.every(saved => generatedParents.some(parent => join(parent, skill) === saved.destination))
      if (hostWrite || cleanupWrite) generatedPaths.push(path)
    }
  }
  const insideGeneratedPaths = generatedPaths.filter(path => isInside(checkout, path))
  const insideGeneratedParents = generatedParents.filter(path => isInside(checkout, path))
  const cacheableUntracked = !insideGeneratedPaths.length && !insideGeneratedParents.length
  let untracked = cacheableUntracked ? shared.untracked : undefined
  if (!untracked) {
    untracked = await child(checkout, 'git', ['ls-files', '--others', '--exclude-standard', '--', '.',
      ...['claude', 'agents'].flatMap(host => [
        ...skills.flatMap(name => [`:(glob,exclude)**/.${host}/skills/${name}/**`,
          ...Object.values(recordNames(name)).map(file => `:(glob,exclude)**/.${host}/skills/${file}`)]),
        `:(glob,exclude)**/.${host}/skills/.bstack-stage-*/**`,
        `:(glob,exclude)**/.${host}/skills/.bstack-backup-*/**`]),
      ...insideGeneratedPaths
        .map(path => `:(literal,exclude)${relative(checkout, path).replaceAll('\\', '/')}`),
      ...insideGeneratedParents.flatMap(path => {
        const parent = relative(checkout, path).replaceAll('\\', '/').replace(/[*?\[\]]/g, '\\$&')
        return ['.bstack-stage-*', '.bstack-stage-*/**', '.bstack-backup-*/**', ...skills.map(name => recordNames(name).journal)]
          .map(pattern => `:(glob,exclude)${parent ? parent + '/' : ''}${pattern}`)
      })])
    if (cacheableUntracked) shared.untracked = untracked
  }
  const sourceDirty = Boolean(dirty.stdout.trim() || untracked.stdout.trim())
  const version = tag.status === 'passed' && /^v\d+\.\d+\.\d+$/.test(tag.stdout.trim()) && dirty.status === 'passed' && untracked.status === 'passed' && !sourceDirty ?
    tag.stdout.trim() : `development:${revision.status === 'passed' ? revision.stdout.trim() : 'unversioned'}${sourceDirty ? ':dirty' : ''}`
  if (!selected.uninstall && (selected.link || linked.includes('link'))) {
    if (!selected.link) reject('blocked', 'link-mode-required', 'Updating a linked checkout requires --link.', 'Review the source checkout and rerun with --link.')
    return installLinks({ root, source, files, hashes, version, runtime, destinations, selected: { ...selected, replace: requestedReplace }, decisions, child, runtimeVersion, checkPackage, authored, pendingCleanup })
  }
  const cleanupBinding = hashBytes(Buffer.from(canonicalJSON({ destinations: destinations.map(entry => entry.destination), uninstall: Boolean(selected.uninstall), version, hashes, runtime })))
  let cleanup
  if (pendingCleanup) {
    if (await resolvePath(root, '.bstack-install-cleanup.json') !== cleanupPath) reject('blocked', 'changed-destination', 'Cleanup record canonical path changed.', help)
    cleanup = JSON.parse(await readFile(cleanupPath, 'utf8'))
    if (cleanup.schemaVersion !== 1 || cleanup.binding !== cleanupBinding) reject('blocked', 'pending-recovery', 'Resume the original command before changing cleanup inputs or hosts.', help)
  }
  for (const entry of destinations) {
    const { destination, ownership, journal } = entry
    entry.adoptionBinding = hashBytes(Buffer.from(canonicalJSON({ destination, uninstall: Boolean(selected.uninstall), version, hashes, runtime })))
    await verifyDestination(entry)
    if (cleanup) {
      const saved = cleanup.entries.find(saved => saved.destination === destination)
      if (!saved) reject('blocked', 'journal-mismatch', 'Cleanup record does not match selected hosts.', help)
      entry.cleanup = saved
      entry.recovery = await exists(journal) ? JSON.parse(await readFile(journal, 'utf8')) : structuredClone(saved.recovery)
      entry.previous = saved.previous
      entry.action = 'cleanup'
      continue
    }
    if (await exists(journal)) {
      entry.recovery = JSON.parse(await readFile(journal, 'utf8'))
      if (Boolean(entry.recovery.plan?.uninstall) !== Boolean(selected.uninstall)) reject('blocked', 'pending-recovery', 'Resume the original operation before changing lifecycle mode.', help)
      const plan = entry.recovery.plan ?? entry.recovery.update?.plan
      const target = plan ?? { version: entry.recovery.record.sourceVersion, desired: entry.recovery.record.files, runtime: entry.recovery.record.runtime?.version ?? null }
      if (target.version !== version || canonicalJSON(target.desired) !== canonicalJSON(selected.uninstall ? {} : hashes) || target.runtime !== runtime) {
        reject('blocked', 'journal-source-changed', 'Resume requires the original source package and pinned runtime.', 'Restore the source version, authored files and pinned runtime recorded by the interrupted operation before retrying.')
      }
      entry.action = 'resume'
      continue
    }
    let previous
    if (await exists(ownership)) previous = JSON.parse(await readFile(ownership, 'utf8'))
    let action = selected.uninstall ? 'no-op' : 'copy'
    if (await exists(destination)) {
      if (!previous || previous.destination !== destination || previous.mode !== 'copy' || previous.schemaVersion !== 1) reject('blocked', 'unowned-collision', `Occupied unowned destination: ${destination}`, 'Preserve the existing folder and select an empty installation destination.')
      if ((await lstat(destination)).isSymbolicLink()) reject('blocked', 'unsupported-lifecycle', `Destination is a link: ${destination}`, 'Link lifecycle support is pending C25c.')
      entry.runtimeDecision = await legacyRuntimeDecision(entry, previous, runtimeVersion)
      if (entry.runtimeDecision && selected['adopt-runtime']?.includes(entry.runtimeDecision.value)) {
        entry.adoptRuntime = entry.runtimeDecision.value
        previous.runtime = entry.runtimeDecision.runtime
      }
      entry.previous = previous
      let unchanged = !selected.uninstall && previous.sourceVersion === version && canonicalJSON(previous.files) === canonicalJSON(hashes) &&
        (previous.runtime?.version ?? null) === runtime
      if (unchanged) {
        for (const [path, hash] of Object.entries(previous.files)) {
          const installedPath = join(destination, path)
          if (!(await exists(installedPath))?.isFile() || hashBytes(await readFile(await resolvePath(destination, path))) !== hash) {
            unchanged = false
            break
          }
        }
      }
      if (!unchanged || runtime !== null && (
          previous.runtime?.path !== join(destination, 'node_modules') || !previous.runtime.created ||
          !await ownsRuntime(join(destination, 'node_modules'), previous.runtime) ||
          !await runtimeVersion(destination, runtime))) {
        entry.previous = previous
        entry.plan = await planLifecycle(entry, files, version, runtime, selected)
        action = selected.uninstall ? 'uninstall' : 'update'
      } else action = 'no-op'
    } else if (previous) {
      entry.previous = previous
      entry.plan = await planLifecycle(entry, files, version, runtime, selected)
      action = selected.uninstall ? 'uninstall' : 'update'
    }
    entry.action = action
  }
  const data = { sourceVersion: version, mode: 'copy', preview: Boolean(selected['dry-run']), destinations, changes: [], installations: [] }
  const report = () => ({ ...data, mode: linkRemoval ? 'mixed' : data.mode,
    destinations: [...destinations.map(({ host, parent, destination, ownership, journal, action, plan }) =>
      ({ host, parent, destination, ownership, journal, action, ...(plan ? { conflicts: plan.conflicts } : {}) })), ...(linkPreview?.destinations ?? [])],
    changes: [...data.changes, ...(linkPreview?.changes ?? [])],
    installations: [...data.installations, ...(linkPreview?.installations ?? [])] })
  try {
    data.changes = (await Promise.all(destinations.map(async entry => entry.action === 'cleanup' || entry.action === 'no-op' ? [] : entry.action === 'resume' && entry.recovery.plan ? await previewRecovery(entry, runtimeVersion) : entry.plan ? [
      ...entry.plan.operations.map(operation => ({ action: operation.proposedHash === null ? 'remove' : 'replace', path: join(entry.destination, operation.path), hash: operation.proposedHash })),
      ...entry.plan.conflicts.map(conflict => ({ action: 'preserve', path: join(entry.destination, conflict.path) })),
      ...(entry.plan.runtimeAllowed ? [{ action: selected.uninstall || runtime === null ? 'runtime-remove' : 'runtime-install', path: join(entry.destination, 'node_modules'), version: runtime }] : [])
    ] : [
      ...files.map(file => ({ action: 'copy', path: join(entry.destination, file.path), hash: file.hash })),
      ...(runtime === null ? [] : [{ action: 'runtime-install', path: join(entry.destination, 'node_modules'), version: runtime }]),
      { action: 'ownership', path: entry.ownership }, { action: 'journal', path: entry.journal }]))).flat()
    for (const decision of selected.replace ?? []) {
      const matches = (await Promise.all(destinations.map(entry => matchesReplacement(entry, decision, runtimeVersion)))).some(Boolean)
      if (decisions) { if (matches) decisions.replace.push(decision) }
      else if (!matches) reject('usage-error', 'stale-replacement', 'Replacement does not match a current conflict hash.', 'Review the current conflict and use its exact --replace value.')
    }
    for (const decision of selected['adopt-runtime'] ?? []) {
      const matches = (await Promise.all(destinations.map(entry => matchesRuntimeAdoption(entry, decision, runtimeVersion)))).some(Boolean)
      if (decisions) { if (matches) decisions['adopt-runtime'].push(decision) }
      else if (!matches) reject('usage-error', 'stale-runtime-decision', 'Runtime decision does not match current verified legacy ownership.', 'Review the current runtime and use its displayed decision.')
    }
    if (decisions) {
      for (const entry of destinations) data.installations.push(await inspectInstallation(entry, runtimeVersion))
      return report()
    }
    for (const entry of destinations) await approveRecoveryReplacements(entry, selected, runtimeVersion)
    for (const entry of destinations.filter(entry => entry.adoptRuntime)) data.changes.push({ action: 'runtime-adopt', path: entry.previous.runtime.path }, { action: 'ownership', path: entry.ownership })
    if (selected['dry-run']) {
      for (const entry of destinations.filter(entry => entry.cleanup)) await verifyCleanup(entry, runtimeVersion)
      for (const entry of destinations.filter(entry => entry.action === 'resume' && !entry.recovery.plan)) data.installations.push(await resumeCopy(entry, files, runtime, checkPackage, runtimeVersion, selected, child))
      return report()
    }
    for (const entry of destinations) {
      if (entry.cleanup) {
        if (canonicalJSON(entry.recovery) !== canonicalJSON(entry.cleanup.recovery)) {
          const installation = await applyLifecycle(entry, entry.recovery.plan, entry.recovery.stage, runtimeVersion)
          entry.cleanup.recovery = structuredClone(entry.recovery)
          entry.cleanup.record = JSON.parse(await readFile(entry.ownership, 'utf8'))
          entry.cleanup.report = installation
          await saveRecovery(cleanupPath, cleanup)
        }
        await verifyCleanup(entry, runtimeVersion)
        data.installations.push(structuredClone(entry.cleanup.report))
        continue
      }
      if (entry.adoptRuntime) {
        const previous = JSON.parse(await readFile(entry.ownership, 'utf8'))
        const actual = await legacyRuntimeDecision(entry, previous, runtimeVersion)
        if (actual?.value !== entry.adoptRuntime) reject('usage-error', 'stale-runtime-decision', 'Runtime changed before legacy ownership could be saved.', 'Review the current runtime and use its displayed decision.')
        entry.previous = { ...previous, runtime: actual.runtime, acceptedAdoption: { value: entry.adoptRuntime, binding: entry.adoptionBinding } }
        await saveRecovery(entry.ownership, entry.previous)
      }
      if (entry.action === 'no-op') {
        if (!selected.uninstall) {
          const installation = await inspectCompletion(entry, files, runtime, runtimeVersion)
          if (installation.conflicts.length) {
            const record = JSON.parse(await readFile(entry.ownership, 'utf8'))
            await saveRecovery(entry.ownership, { ...record, fileVersions: installation.fileVersions, sourceVersion: 'mixed' })
          }
          data.installations.push(installation)
        }
        continue
      }
      if (entry.action === 'resume') {
        if (entry.recovery.plan) {
          data.installations.push(await applyLifecycle(entry, entry.recovery.plan, entry.recovery.stage, runtimeVersion))
        } else data.installations.push(await resumeCopy(entry, files, runtime, checkPackage, runtimeVersion, selected, child))
        continue
      }
      if (entry.action === 'uninstall') {
        data.installations.push(await applyLifecycle(entry, entry.plan, null, runtimeVersion))
        continue
      }
      await mkdir(entry.parent, { recursive: true })
      const stage = await mkdtemp(join(entry.parent, '.bstack-stage-'))
      const record = { schemaVersion: 1, mode: 'copy', sourceVersion: version, destination: entry.destination, files: hashes,
        fileVersions: Object.fromEntries(Object.keys(hashes).map(path => [path, version])),
        runtime: runtime === null ? null : { path: join(entry.destination, 'node_modules'), created: true, version: runtime } }
      const journal = { schemaVersion: 1, state: 'staging', stage, ownership: entry.ownership, record,
        ...(entry.plan ? { update: { previous: entry.previous, plan: entry.plan } } : {}) }
      const limitations = await saveRecovery(entry.journal, journal)
      try {
        for (const file of files) {
          const path = join(stage, file.path)
          await mkdir(dirname(path), { recursive: true })
          await writeFile(path, file.bytes, { flag: 'wx', mode: file.mode })
        }
        if (runtime !== null) {
          const result = await child(stage, 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'])
          if (result.status !== 'passed') {
            journal.runtimeResult = result
            reject(result.status, 'runtime-install-failed', `Pinned runtime installation failed. Recovery: ${entry.journal}`, 'Inspect the staged package and journal. The destination has not been activated.')
          }
        }
        const stagedProblems = await checkPackage(stage)
        if (stagedProblems.length) throw new CommandError('failed', stagedProblems)
        if (canonicalJSON(Object.fromEntries((await authored(stage)).map(file => [file.path, file.hash]))) !== canonicalJSON(hashes) || !await runtimeVersion(stage, runtime)) {
          reject('failed', 'staged-package-changed', 'Staged authored files or pinned runtime do not match the validated source.', 'Inspect the preserved stage and runtime installation output.')
        }
        journal.state = 'prepared'
        if (record.runtime) record.runtime.identity = await runtimeIdentity(join(stage, 'node_modules'))
        await saveRecovery(entry.journal, journal)
        if (entry.action === 'update') {
          entry.recovery = null
          data.installations.push(await applyLifecycle(entry, entry.plan, stage, runtimeVersion, record.runtime && { ...record.runtime, path: join(stage, 'node_modules') }))
          continue
        }
        // Check the empty destination again after dependency scripts have finished.
        if (await exists(entry.destination) || await exists(entry.ownership) || await resolvePath(root, `.${entry.host}/skills`) !== entry.parent) reject('blocked', 'changed-destination', 'Installation destination changed during staging.', 'Preserve the new content and inspect the journal.')
        await rename(stage, entry.destination)
        journal.state = 'activated'
        await saveRecovery(entry.journal, journal)
        await saveRecovery(entry.ownership, record)
        journal.state = 'completed'
        await saveRecovery(entry.journal, journal)
        const installation = await inspectCompletion(entry, files, runtime, runtimeVersion)
        if (installation.conflicts.length) await saveRecovery(entry.ownership, { ...record, fileVersions: installation.fileVersions, sourceVersion: 'mixed' })
        entry.recovery = journal
        data.installations.push(installation)
      } catch (error) {
        if (entry.action !== 'update' || journal.state !== 'prepared') {
          journal.error = error.message
          await saveRecovery(entry.journal, journal)
        }
        throw error
      }
      data.limitations = limitations
    }
    if (!cleanup && destinations.some(entry => entry.recovery || entry.previous?.acceptedAdoption)) {
      cleanup = { schemaVersion: 1, binding: cleanupBinding, entries: [],
        ...(linkRemoval ? { linkDestinations: linkDestinations.map(entry => entry.destination), runtimeStages: linkStages } : {}) }
      for (const entry of destinations) {
        const saved = { destination: entry.destination, recovery: entry.recovery, previous: entry.previous,
          record: await exists(entry.ownership) ? JSON.parse(await readFile(entry.ownership, 'utf8')) : null,
          report: data.installations.find(installation => installation.destination === entry.destination) ?? { destination: entry.destination, files: {}, runtime: null, sourceVersion: 'not-installed' } }
        entry.cleanup = saved
        cleanup.entries.push(saved)
      }
      await saveRecovery(cleanupPath, cleanup)
    }
    for (const entry of destinations.filter(entry => entry.cleanup)) {
      entry.saveCleanup = () => saveRecovery(cleanupPath, cleanup)
      await finishLifecycle(entry, data.installations.find(installation => installation.destination === entry.destination), runtimeVersion)
    }
    if (linkRemoval) linkPreview = await installLinks(linkRemoval)
    if (cleanup) await unlink(cleanupPath)
  } catch (error) {
    for (const entry of destinations) {
      const index = data.installations.findIndex(installation => installation.destination === entry.destination)
      const actual = await inspectInstallation(entry, runtimeVersion, index === -1 ? entry.cleanup?.report : data.installations[index])
      const refreshed = { ...(index === -1 ? entry.cleanup?.report : data.installations[index]), ...actual }
      if (index === -1) data.installations.push(refreshed)
      else data.installations[index] = refreshed
    }
    error.data = report()
    throw error
  }
  data.blocked = data.installations.some(installation => installation.conflicts?.length)
  return report()
}

function listen(path) {
  const server = createServer()
  return new Promise((resolve, fail) => {
    server.once('error', fail)
    server.listen(path, () => resolve(server))
  })
}

function answers(path) {
  return new Promise(resolve => {
    const socket = createConnection(path, () => { socket.destroy(); resolve(true) })
    socket.once('error', () => resolve(false))
  })
}

async function lockScope(root) {
  const name = `bstack-install-${hashBytes(Buffer.from(root)).slice(0, 32)}`
  const socketFile = !['linux', 'win32'].includes(process.platform)
  const path = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : socketFile ? join(tmpdir(), `${name}.sock`) : `\0${name}`
  const locked = error => {
    if (error.code === 'EADDRINUSE') reject('blocked', 'install-locked', `Another installer run holds the lock for scope ${root}.`, 'Wait for the other installer run to finish, then retry.')
    throw error
  }
  const server = await listen(path).catch(async error => {
    if (error.code !== 'EADDRINUSE' || !socketFile || await answers(path)) locked(error)
    await unlink(path)
    return listen(path).catch(locked)
  })
  server.unref()
  return server
}

async function install(selected, checkout = defaultCheckout) {
  const skills = []
  for (const entry of await readdir(join(checkout, 'skills'), { withFileTypes: true })) {
    if (entry.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(entry.name) && await exists(join(checkout, 'skills', entry.name, 'SKILL.md'))) skills.push(entry.name)
  }
  skills.sort()
  const unknown = (selected.skill ?? []).filter(name => !skills.includes(name))
  if (unknown.length) reject('usage-error', 'unknown-skill', `Unknown skill: ${unknown.join(', ')}`, `Select from: ${skills.join(', ')}.`)
  const selection = [...(selected.skill ?? skills)]
  const root = await realpath(selected.scope === 'user' ? homedir() : resolve(selected.project))
  const lockServer = await lockScope(root)
  try {
    const cleanupPath = join(root, '.bstack-install-cleanup.json')
    if (await exists(cleanupPath)) {
      const cleanup = JSON.parse(await readFile(cleanupPath, 'utf8'))
      const owner = cleanup.entries?.length ? basename(cleanup.entries[0].destination) : null
      if (!selection.includes(owner) || !cleanup.entries.every(entry => basename(entry.destination) === owner)) reject('blocked', 'pending-recovery', 'Resume the original command before changing cleanup inputs or skills.', help)
      selection.splice(selection.indexOf(owner), 1)
      selection.unshift(owner)
    }
    let total = { destinations: [], changes: [], installations: [], blocked: false }
    const merge = part => ({ ...total, ...part, destinations: [...total.destinations, ...(part.destinations ?? [])],
      changes: [...total.changes, ...(part.changes ?? [])], installations: [...total.installations, ...(part.installations ?? [])],
      mode: total.mode && part.mode && total.mode !== part.mode ? 'mixed' : part.mode ?? total.mode,
      blocked: total.blocked || Boolean(part.blocked) })
    const decisions = new Map()
    const collisions = []
    const collided = (error, preview) => {
      if (!preview || !(error instanceof CommandError) || !error.problems.every(problem => problem.code === 'unowned-collision')) return false
      collisions.push(...error.problems)
      total = merge(error.data ?? {})
      return true
    }
    const refuseCollisions = () => {
      if (collisions.length) throw new CommandError('blocked', collisions, total)
    }
    const shared = { root, checkout }
    if (selected.replace?.length || selected['adopt-runtime']?.length) {
      for (const skill of selection) {
        const matches = { replace: [], 'adopt-runtime': [] }
        try { total = merge(await installSkill({ ...selected, 'dry-run': true }, skill, skills, matches, shared)) } catch (error) {
          if (!collided(error, true)) {
            error.data = merge(error.data ?? {})
            throw error
          }
        }
        decisions.set(skill, matches)
      }
      try {
        refuseCollisions()
        for (const key of ['replace', 'adopt-runtime']) {
          if ((selected[key] ?? []).some(value => ![...decisions.values()].some(matches => matches[key].includes(value)))) reject('usage-error', key === 'replace' ? 'stale-replacement' : 'stale-runtime-decision', 'Decision does not match any selected skill.', 'Review the current conflicts and use their exact displayed decisions.')
        }
      } catch (error) {
        error.data = total
        throw error
      }
      total = { destinations: [], changes: [], installations: [], blocked: false }
    }
    for (const skill of selection) {
      try { total = merge(await installSkill({ ...selected, ...decisions.get(skill) }, skill, skills, undefined, shared)) } catch (error) {
        if (collided(error, selected['dry-run'])) continue
        if (error.data || total.installations.length) error.data = merge(error.data ?? {})
        throw error
      }
    }
    refuseCollisions()
    return total
  } finally {
    await new Promise(done => lockServer.close(() => done()))
  }
}

function printInstallations(data) {
  for (const installation of data?.installations ?? []) {
    console.log(`installation: ${installation.destination}\ninstalled state: ${installation.sourceVersion}`)
    for (const [path, hash] of Object.entries(installation.files ?? {})) console.log(`file: ${path} ${hash ?? 'absent'}`)
    if (installation.runtime) console.log(`runtime: ${installation.runtime.version ?? 'unknown'} verified=${installation.runtime.verified}`)
    for (const conflict of installation.conflicts ?? []) console.log(`${conflict.diff}\nDecision: ${conflict.decision}`)
    if (installation.retained?.length) console.log(`retained: ${installation.retained.join(', ')}`)
    if (installation.backup) console.log(`backup: ${installation.backup}`)
    if (installation.retainedTarget) console.log(`retained target: ${installation.retainedTarget}`)
  }
}

export async function main(args = process.argv.slice(2), sourceCheckout = defaultCheckout) {
  try {
    if (!args.length || (args.length === 1 && args[0] === '--help')) console.log(help)
    else {
      const selected = options(args)
      const data = await install(selected, sourceCheckout)
      if (!selected.json) console.log([`mode: ${data.mode}`, `source: ${data.sourceVersion}`, ...data.destinations.map(entry => `${entry.action}: ${entry.destination}`),
        ...data.changes.map(change => `${change.action}: ${change.path}`)].join('\n'))
      if (!selected.json) printInstallations(data)
      emitResult({ command: 'install', status: data.blocked ? 'blocked' : 'passed', data }, selected.json)
    }
  } catch (error) {
    if (!args.includes('--json')) {
      for (const change of error.data?.changes ?? []) console.log(`${change.action}: ${change.path}`)
      printInstallations(error.data)
    }
    emitResult({ command: 'install', status: error instanceof CommandError ? error.status : 'blocked',
      data: error.data,
      problems: error instanceof CommandError ? error.problems : [{ code: 'install-io-failure', message: error.message, fix: 'Check source and destination access. Preserve any journal and stage for inspection.' }] }, args.includes('--json'))
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
