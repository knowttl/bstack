import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const LEVEL_NAMES = { 1: 'basic', 2: 'selective', 3: 'incremental' }
const ALL_CHECKS = ['static', 'unit', 'integration']
const RUNNER_ID = 'bstack-verification-v2-reference-runner@2.0.0'

const DEFAULT_CONFIG = {
  workloads: ['default'],
  mandatoryChecks: ['static'],
  noImpactPaths: ['README.md', 'docs'],
  protectedPaths: ['package.json', 'verification-v2.config.json', 'validation.config.json'],
  staticFiles: ['src/math.mjs', 'src/api.mjs'],
  suites: {
    unit: 'tests/unit',
    integration: 'tests/integration'
  },
  routes: [
    { prefix: 'src/math.mjs', check: 'unit' },
    { prefix: 'tests/unit', check: 'unit' },
    { prefix: 'src/api.mjs', check: 'integration' },
    { prefix: 'tests/integration', check: 'integration' }
  ]
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(input) {
  return createHash('sha256').update(input).digest('hex')
}

function parseCli(argv) {
  const args = {
    repo: process.cwd(),
    request: '',
    level: 3,
    cache: '',
    policyChanged: false,
    seedInvalid: ''
  }
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]
    if (token === '--repo') args.repo = resolve(argv[++index] ?? '')
    else if (token === '--request') args.request = resolve(argv[++index] ?? '')
    else if (token === '--level') args.level = Number(argv[++index])
    else if (token === '--cache') args.cache = resolve(argv[++index] ?? '')
    else if (token === '--policy-changed') args.policyChanged = true
    else if (token === '--seed-invalid') args.seedInvalid = argv[++index] ?? ''
    else throw new Error(`Unknown argument: ${token}`)
  }
  if (!args.request) throw new Error('Missing required --request <json-file> argument.')
  if (![1, 2, 3].includes(args.level)) throw new Error(`Invalid --level: ${args.level}. Expected 1, 2, or 3.`)
  return args
}

function loadConfig(repoDir) {
  const configPath = join(repoDir, 'verification-v2.config.json')
  if (!existsSync(configPath)) return DEFAULT_CONFIG
  const loaded = JSON.parse(readFileSync(configPath, 'utf8'))
  return { ...DEFAULT_CONFIG, ...loaded }
}

function walkFiles(rootDir, currentDir, skipDirs) {
  const entries = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const results = []
  for (const entry of entries) {
    const full = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '.git' || entry.name === 'node_modules' || skipDirs.has(full)) continue
      results.push(...walkFiles(rootDir, full, skipDirs))
    } else if (entry.isFile()) {
      const rel = relative(rootDir, full).replace(/\\/g, '/')
      results.push({ path: rel, hash: sha256(readFileSync(full)) })
    }
  }
  return results
}

function computeInputsFingerprint(repoDir, cacheDir) {
  const skipDirs = new Set(cacheDir ? [resolve(cacheDir)] : [])
  const files = walkFiles(repoDir, repoDir, skipDirs)
  return sha256(canonical(files))
}

function buildBindings() {
  const os = process.platform
  const arch = process.arch
  const runtime = `node-${process.version}`
  return {
    environment: {
      os,
      arch,
      environment_fingerprint: sha256(canonical({ os, arch }))
    },
    toolchain: {
      runtime,
      runner: RUNNER_ID,
      toolchain_fingerprint: sha256(canonical({ runtime, runner: RUNNER_ID }))
    }
  }
}

function matchesPrefix(filePath, prefix) {
  return filePath === prefix || filePath.startsWith(`${prefix}/`)
}

function selectChecks(operation, level, config, request, policyChanged) {
  const mandatory = new Set([...config.mandatoryChecks, ...(request.policy?.mandatory_checks ?? [])])
  const protectedPaths = new Set([...config.protectedPaths, ...(request.policy?.protected_paths ?? [])])
  const reasons = []

  if (operation === 'full') {
    reasons.push({ code: 'full_operation', message: 'Full operation executes all checks without omission.' })
    return { mode: 'full', fullFallback: false, selected: [...ALL_CHECKS], omitted: [], reasons }
  }

  if (level === 1) {
    reasons.push({ code: 'level_1_basic_full', message: 'Level 1 runner executes all checks.' })
    return { mode: 'full', fullFallback: false, selected: [...ALL_CHECKS], omitted: [], reasons }
  }

  if (policyChanged) {
    reasons.push({ code: 'policy_changed_full_fallback', message: 'Policy changed; falling back to full verification.' })
    return { mode: 'full', fullFallback: true, selected: [...ALL_CHECKS], omitted: [], reasons }
  }

  const changedPaths = request.changed_paths ?? []
  if (!changedPaths.length) {
    reasons.push({ code: 'missing_changed_paths_full_fallback', message: 'No changed_paths supplied; falling back to full verification.' })
    return { mode: 'full', fullFallback: true, selected: [...ALL_CHECKS], omitted: [], reasons }
  }

  for (const changed of changedPaths) {
    for (const protectedPath of protectedPaths) {
      if (matchesPrefix(changed, protectedPath)) {
        reasons.push({ code: 'protected_path_full_fallback', message: `Protected path ${changed} touched; falling back to full verification.`, scope: changed })
        return { mode: 'full', fullFallback: true, selected: [...ALL_CHECKS], omitted: [], reasons }
      }
    }
  }

  const selectedSet = new Set(mandatory)
  for (const changed of changedPaths) {
    if (config.noImpactPaths.some(prefix => matchesPrefix(changed, prefix))) continue
    let matched = false
    for (const route of config.routes) {
      if (matchesPrefix(changed, route.prefix)) {
        selectedSet.add(route.check)
        matched = true
      }
    }
    if (!matched) {
      reasons.push({ code: 'unmapped_path_full_fallback', message: `Unmapped path ${changed} touched; falling back to full verification.`, scope: changed })
      return { mode: 'full', fullFallback: true, selected: [...ALL_CHECKS], omitted: [], reasons }
    }
  }

  const selected = ALL_CHECKS.filter(check => selectedSet.has(check))
  const omitted = ALL_CHECKS.filter(check => !selectedSet.has(check)).map(check => ({ check, reason: 'unaffected' }))
  reasons.push({ code: 'selective_route_selection', message: `Selected ${selected.join(', ')} from changed_paths.` })
  return { mode: 'selective', fullFallback: false, selected, omitted, reasons }
}

function listTestFiles(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return null
  }
  const files = []
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = listTestFiles(full)
      if (nested) files.push(...nested)
    } else if (/\.test\.[cm]?js$/.test(entry.name)) {
      files.push(full)
    }
  }
  return files
}

function parseTap(output, syntheticNames) {
  const lines = output.split(/\r?\n/)
  let executed = 0
  let failed = 0
  let skipped = 0
  let todo = 0
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*(ok|not ok) \d+ - (.+)$/.exec(lines[index])
    if (!match) continue
    const status = match[1]
    const rawName = match[2]
    const isSkip = /\s+#\s+SKIP\b/i.test(rawName)
    const isTodo = /\s+#\s+TODO\b/i.test(rawName)
    const cleanName = rawName.replace(/\s+#\s+(?:SKIP|TODO)\b.*$/i, '')
    let isSuite = false
    if (lines[index + 1]?.trim() === '---') {
      for (let cursor = index + 2; cursor < lines.length && lines[cursor].trim() !== '...'; cursor++) {
        if (/^\s*type:\s*['"]?suite['"]?\s*$/.test(lines[cursor])) isSuite = true
      }
    }
    if (isSuite || syntheticNames.has(cleanName)) continue
    if (isSkip) skipped++
    else if (isTodo) todo++
    else if (status === 'not ok') {
      executed++
      failed++
    } else {
      executed++
    }
  }
  return { executed, failed, skipped, todo }
}

function executeCheck(repoDir, config, check) {
  const started = Date.now()
  if (check === 'static') {
    const files = config.staticFiles.filter(file => existsSync(join(repoDir, file)))
    if (!files.length) {
      return { check, result: 'failed', duration_ms: Date.now() - started, reason: 'no_static_files' }
    }
    const result = spawnSync(process.execPath, ['--check', ...files], {
      cwd: repoDir,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: undefined }
    })
    const duration_ms = Math.max(0, Date.now() - started)
    if (result.error || result.status !== 0) {
      return { check, result: 'failed', duration_ms, reason: 'static_check_failed' }
    }
    return { check, result: 'passed', duration_ms }
  }

  const suiteDir = config.suites[check]
  const targetDir = resolve(repoDir, suiteDir)
  const files = listTestFiles(targetDir)
  if (files === null) {
    return { check, result: 'failed', duration_ms: Math.max(0, Date.now() - started), tests_executed: 0, reason: 'missing_suite' }
  }
  if (!files.length) {
    return { check, result: 'failed', duration_ms: Math.max(0, Date.now() - started), tests_executed: 0, reason: 'empty_suite' }
  }
  const relativeFiles = files.map(file => relative(repoDir, file))
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...relativeFiles], {
    cwd: repoDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_TEST_CONTEXT: undefined }
  })
  const duration_ms = Math.max(0, Date.now() - started)
  if (result.error) {
    return { check, result: 'blocked', duration_ms, tests_executed: 0, reason: 'infrastructure_failure' }
  }
  const counts = parseTap(result.stdout, new Set([...files, ...relativeFiles]))
  if (result.status !== 0 || counts.failed > 0) {
    return { check, result: 'failed', duration_ms, tests_executed: counts.executed, reason: 'test_failed' }
  }
  if (counts.skipped > 0 || counts.todo > 0) {
    return { check, result: 'failed', duration_ms, tests_executed: counts.executed, reason: 'unexpected_skip' }
  }
  if (counts.executed === 0) {
    return { check, result: 'failed', duration_ms, tests_executed: 0, reason: 'empty_suite' }
  }
  return { check, result: 'passed', duration_ms, tests_executed: counts.executed }
}

function cacheEntryPath(cacheDir, check, keyData) {
  const key = sha256(canonical({ check, ...keyData }))
  return join(cacheDir, `${check}-${key}.json`)
}

function readCacheHit(cacheDir, check, keyData) {
  if (!cacheDir) return null
  const filePath = cacheEntryPath(cacheDir, check, keyData)
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return null
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    if (
      parsed.inputs_fingerprint === keyData.inputs_fingerprint &&
      parsed.policy_fingerprint === keyData.policy_fingerprint &&
      parsed.environment_fingerprint === keyData.environment_fingerprint &&
      parsed.toolchain_fingerprint === keyData.toolchain_fingerprint
    ) {
      return parsed
    }
  } catch {}
  return null
}

function writeCacheEntry(cacheDir, check, keyData, provenance) {
  if (!cacheDir) return
  mkdirSync(cacheDir, { recursive: true })
  const filePath = cacheEntryPath(cacheDir, check, keyData)
  writeFileSync(filePath, `${JSON.stringify(provenance, null, 2)}\n`)
}

function buildPolicyReceipt(requestPolicy, policyChanged) {
  const receipt = {
    policy_source: requestPolicy.policy_source,
    policy_fingerprint: requestPolicy.policy_fingerprint,
    policy_changed: policyChanged,
    requires_broader_verification: policyChanged,
    mandatory_checks: [...requestPolicy.mandatory_checks]
  }
  if (requestPolicy.protected_paths) receipt.protected_paths = [...requestPolicy.protected_paths]
  return receipt
}

function applySeedInvalid(response, kind) {
  if (!kind) return response
  if (kind === 'untrusted-pass') {
    response.result = 'passed'
    response.trust = {
      status: 'untrusted',
      authority: 'project_runner',
      policy_verified: false,
      reasons: [{ code: 'seeded_untrusted_pass', message: 'Seeded invalid untrusted pass.' }]
    }
    return response
  }
  if (kind === 'fresh-with-reuse') {
    response.fresh = true
    response.result = 'passed'
    const targetCheck = response.coverage.selected[0] ?? 'static'
    response.coverage.executed = response.coverage.executed.filter(item => item.check !== targetCheck)
    response.coverage.reused = [{
      check: targetCheck,
      reason: 'matching_input_and_policy_fingerprints',
      provenance: {
        receipt_fingerprint: response.fingerprints.receipt_fingerprint,
        base_sha: response.revision.base_sha,
        head_sha: response.revision.head_sha,
        integrated_tree_sha: response.revision.integrated_tree_sha,
        inputs_fingerprint: response.fingerprints.inputs_fingerprint,
        policy_fingerprint: response.fingerprints.policy_fingerprint,
        environment_fingerprint: response.fingerprints.environment_fingerprint,
        toolchain_fingerprint: response.fingerprints.toolchain_fingerprint,
        recorded_at: new Date().toISOString()
      }
    }]
    return response
  }
  if (kind === 'stale-provenance') {
    response.fresh = false
    response.level = 3
    response.result = 'passed'
    const targetCheck = response.coverage.selected[0] ?? 'static'
    response.coverage.executed = response.coverage.executed.filter(item => item.check !== targetCheck)
    response.coverage.mode = 'incremental'
    response.coverage.reused = [{
      check: targetCheck,
      reason: 'matching_input_and_policy_fingerprints',
      provenance: {
        receipt_fingerprint: response.fingerprints.receipt_fingerprint,
        base_sha: response.revision.base_sha,
        head_sha: response.revision.head_sha,
        integrated_tree_sha: response.revision.integrated_tree_sha,
        inputs_fingerprint: response.fingerprints.inputs_fingerprint,
        policy_fingerprint: sha256('stale-policy-fingerprint'),
        environment_fingerprint: response.fingerprints.environment_fingerprint,
        toolchain_fingerprint: response.fingerprints.toolchain_fingerprint,
        recorded_at: new Date().toISOString()
      }
    }]
    return response
  }
  if (kind === 'omitted-mandatory') {
    response.result = 'passed'
    const mandatory = response.policy.mandatory_checks[0] ?? 'static'
    response.coverage.selected = response.coverage.selected.filter(item => item !== mandatory)
    if (!response.coverage.selected.length) response.coverage.selected = ['unit']
    response.coverage.executed = response.coverage.executed.filter(item => item.check !== mandatory)
    response.coverage.omitted = [...response.coverage.omitted, { check: mandatory, reason: 'seeded_omitted_mandatory' }]
    return response
  }
  if (kind === 'full-with-omission') {
    response.operation = 'full'
    response.result = 'passed'
    response.coverage.mode = 'full'
    response.coverage.full_fallback = false
    response.coverage.selected = response.coverage.selected.filter(item => item !== 'integration')
    response.coverage.executed = response.coverage.executed.filter(item => item.check !== 'integration')
    response.coverage.omitted = [{ check: 'integration', reason: 'unaffected' }]
    return response
  }
  if (kind === 'plan-claims-pass') {
    response.result = 'passed'
    return response
  }
  throw new Error(`Unknown --seed-invalid kind: ${kind}`)
}

function main() {
  const started = Date.now()
  const cli = parseCli(process.argv.slice(2))
  const config = loadConfig(cli.repo)
  const request = JSON.parse(readFileSync(cli.request, 'utf8'))
  const { environment, toolchain } = buildBindings()

  if (request.operation === 'capabilities') {
    const policyFingerprint = sha256(canonical({
      mandatoryChecks: config.mandatoryChecks,
      protectedPaths: config.protectedPaths,
      routes: config.routes
    }))
    const response = {
      schema_version: 2,
      message_type: 'response',
      operation: 'capabilities',
      result: 'ok',
      level: cli.level,
      level_name: LEVEL_NAMES[cli.level],
      supported_operations: ['capabilities', 'plan', 'verify', 'full'],
      supports_fresh: true,
      supports_reuse: cli.level === 3,
      workloads: config.workloads,
      policy_fingerprint: policyFingerprint,
      environment,
      toolchain,
      duration_ms: Math.max(0, Date.now() - started),
      reasons: [{ code: 'capabilities_ready', message: `Reference runner ready at level ${cli.level} (${LEVEL_NAMES[cli.level]}).` }]
    }
    process.stdout.write(`${JSON.stringify(response, null, 2)}\n`)
    return
  }

  const inputsFingerprint = computeInputsFingerprint(cli.repo, cli.cache)
  const policyReceipt = buildPolicyReceipt(request.policy, cli.policyChanged)
  const keyData = {
    inputs_fingerprint: inputsFingerprint,
    policy_fingerprint: policyReceipt.policy_fingerprint,
    environment_fingerprint: environment.environment_fingerprint,
    toolchain_fingerprint: toolchain.toolchain_fingerprint
  }

  if (request.operation === 'plan') {
    const selection = selectChecks('plan', cli.level, config, request, cli.policyChanged)
    const predictedReuse = []
    if (cli.level === 3 && cli.cache && !cli.policyChanged && !selection.fullFallback) {
      for (const check of selection.selected) {
        if (readCacheHit(cli.cache, check, keyData)) predictedReuse.push(check)
      }
    }
    const mode = selection.fullFallback ? 'full' : predictedReuse.length > 0 ? 'incremental' : selection.mode
    let response = {
      schema_version: 2,
      message_type: 'response',
      operation: 'plan',
      result: 'planned',
      level: cli.level,
      workload: request.workload,
      revision: request.revision,
      policy: policyReceipt,
      environment,
      toolchain,
      selection: {
        mode,
        full_fallback: selection.fullFallback,
        selected: selection.selected,
        predicted_reuse: predictedReuse,
        omitted: selection.omitted
      },
      duration_ms: Math.max(0, Date.now() - started),
      reasons: selection.reasons
    }
    response = applySeedInvalid(response, cli.seedInvalid)
    process.stdout.write(`${JSON.stringify(response, null, 2)}\n`)
    return
  }

  if (request.operation !== 'verify' && request.operation !== 'full') {
    throw new Error(`Unsupported operation: ${request.operation}`)
  }

  const fresh = Boolean(request.fresh)
  const selection = selectChecks(request.operation, cli.level, config, request, cli.policyChanged)
  const allowReuse = request.operation === 'verify' && cli.level === 3 && !fresh && !cli.policyChanged && !selection.fullFallback && Boolean(cli.cache)
  const executed = []
  const reused = []
  const failed = []

  for (const check of selection.selected) {
    if (allowReuse) {
      const hit = readCacheHit(cli.cache, check, keyData)
      if (hit) {
        reused.push({
          check,
          reason: 'matching_input_and_policy_fingerprints',
          provenance: hit
        })
        continue
      }
    }
    const outcome = executeCheck(cli.repo, config, check)
    executed.push(outcome)
    if (outcome.result !== 'passed') failed.push(check)
  }

  const result = failed.length > 0 ? 'failed' : 'passed'
  const coverageMode = selection.fullFallback
    ? 'full'
    : request.operation === 'full'
      ? 'full'
      : reused.length > 0
        ? 'incremental'
        : selection.mode

  const coverage = {
    mode: coverageMode,
    full_fallback: selection.fullFallback,
    selected: selection.selected,
    executed,
    reused,
    omitted: selection.omitted,
    failed
  }

  const reasons = [...selection.reasons]
  if (fresh) reasons.push({ code: 'fresh_requested', message: 'Fresh execution requested; reuse bypassed.' })
  if (reused.length > 0) reasons.push({ code: 'incremental_reuse', message: `Reused ${reused.length} check(s) with matching fingerprints.` })
  if (failed.length > 0) reasons.push({ code: 'checks_failed', message: `Failed checks: ${failed.join(', ')}.` })

  const trust = {
    status: 'trusted',
    authority: reused.length > 0 && executed.length === 0 ? 'reused_receipt' : 'project_runner',
    policy_verified: true
  }

  const receiptBody = {
    schema_version: 2,
    operation: request.operation,
    fresh,
    level: cli.level,
    workload: request.workload,
    revision: request.revision,
    policy: policyReceipt,
    environment,
    toolchain,
    coverage,
    result
  }
  const receiptFingerprint = sha256(canonical(receiptBody))
  const fingerprints = {
    ...keyData,
    receipt_fingerprint: receiptFingerprint
  }

  if (result === 'passed' && cli.cache && cli.level === 3 && !cli.seedInvalid) {
    const recordedAt = new Date().toISOString()
    for (const item of executed) {
      if (item.result === 'passed') {
        writeCacheEntry(cli.cache, item.check, keyData, {
          receipt_fingerprint: receiptFingerprint,
          base_sha: request.revision.base_sha,
          head_sha: request.revision.head_sha,
          integrated_tree_sha: request.revision.integrated_tree_sha,
          inputs_fingerprint: keyData.inputs_fingerprint,
          policy_fingerprint: keyData.policy_fingerprint,
          environment_fingerprint: keyData.environment_fingerprint,
          toolchain_fingerprint: keyData.toolchain_fingerprint,
          recorded_at: recordedAt
        })
      }
    }
  }

  let response = {
    schema_version: 2,
    message_type: 'response',
    operation: request.operation,
    fresh,
    level: cli.level,
    workload: request.workload,
    revision: request.revision,
    policy: policyReceipt,
    environment,
    toolchain,
    fingerprints,
    trust,
    coverage,
    duration_ms: Math.max(0, Date.now() - started),
    result,
    reasons
  }
  response = applySeedInvalid(response, cli.seedInvalid)
  process.stdout.write(`${JSON.stringify(response, null, 2)}\n`)
  if (response.result !== 'passed') process.exit(1)
}

main()
