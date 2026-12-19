import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))

const LEVEL_NAMES = {
  1: 'basic',
  2: 'selective',
  3: 'incremental'
}

const DEPENDENCY_MAP = {
  'src/feature_alpha.mjs': ['alpha'],
  'src/feature_beta.mjs': ['beta'],
  'src/shared.mjs': ['core', 'alpha', 'beta', 'integration'],
  'fixtures/pricing.json': ['beta', 'integration'],
  'docs/changelog.md': []
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function parseArgs(argv) {
  const operation = argv[0]
  const options = { fresh: false, level: null, base: null, head: null, cache: null, trustedPolicy: null, policy: null }
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--fresh') options.fresh = true
    else if (arg === '--level') options.level = Number(argv[++i])
    else if (arg === '--base') options.base = argv[++i]
    else if (arg === '--head') options.head = argv[++i]
    else if (arg === '--cache') options.cache = argv[++i]
    else if (arg === '--trusted-policy') options.trustedPolicy = argv[++i]
    else if (arg === '--policy') options.policy = argv[++i]
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return { operation, options }
}

function git(args) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr.trim()}`)
  }
  return res.stdout.trim()
}

function loadPolicy(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

function mergeTrustedPolicy(proposed, trusted) {
  if (!trusted) return proposed
  const mandatory = [...new Set([...(trusted.mandatory ?? []), ...(proposed.mandatory ?? [])])]
  const protectedPaths = [...new Set([...(trusted.protected_paths ?? []), ...(proposed.protected_paths ?? [])])]
  const allChecks = [...new Set([...(trusted.all_checks ?? []), ...(proposed.all_checks ?? [])])]
  const envKeys = [...new Set([...(trusted.environment_keys ?? []), ...(proposed.environment_keys ?? [])])]
  return {
    ...proposed,
    mandatory,
    protected_paths: protectedPaths,
    all_checks: allChecks,
    environment_keys: envKeys
  }
}

function isProtectedPath(path, protectedPaths) {
  for (const pattern of protectedPaths) {
    if (pattern.endsWith('/**')) {
      const prefix = pattern.slice(0, -3)
      if (path === prefix || path.startsWith(`${prefix}/`)) return true
    } else if (path === pattern) {
      return true
    }
  }
  return false
}

function collectInputs(base, head) {
  const resolvedHead = head || git(['rev-parse', 'HEAD'])
  const resolvedBase = base || resolvedHead
  const statusOut = git(['status', '--porcelain', '--untracked-files=all'])
  const workingTreeClean = statusOut.length === 0
  let changedPaths = []
  if (resolvedBase !== resolvedHead) {
    const diffOut = git(['diff', '--name-only', '--no-renames', resolvedBase, resolvedHead])
    changedPaths = diffOut ? diffOut.split('\n').filter(Boolean).sort() : []
  }
  if (!workingTreeClean) {
    const dirtyOut = git(['diff', '--name-only', '--no-renames', 'HEAD'])
    const stagedOut = git(['diff', '--cached', '--name-only', '--no-renames', 'HEAD'])
    const untrackedOut = git(['ls-files', '--others', '--exclude-standard'])
    changedPaths = [...new Set([
      ...changedPaths,
      ...(dirtyOut ? dirtyOut.split('\n').filter(Boolean) : []),
      ...(stagedOut ? stagedOut.split('\n').filter(Boolean) : []),
      ...(untrackedOut ? untrackedOut.split('\n').filter(Boolean) : [])
    ])].sort()
  }
  return {
    base_sha: resolvedBase,
    head_sha: resolvedHead,
    changed_paths: changedPaths,
    working_tree_clean: workingTreeClean
  }
}

function collectEnvironment(envKeys) {
  const vars = {}
  for (const key of [...envKeys].sort()) {
    vars[key] = process.env[key] ?? 'default'
  }
  const payload = {
    node_version: process.version,
    platform: process.platform,
    vars
  }
  return {
    digest: sha256(JSON.stringify(payload)),
    ...payload
  }
}

function selectChecks(operation, level, inputs, policy, policyChanged) {
  const reasons = []
  if (operation === 'full' || level === 1) {
    reasons.push({
      code: operation === 'full' ? 'explicit_full' : 'basic_level_full',
      check: null,
      detail: operation === 'full' ? 'Full operation runs all checks.' : 'Level 1 basic always runs full suite.'
    })
    return { mode: 'full', selected: [...policy.all_checks], full_fallback: false, reasons }
  }

  if (policyChanged) {
    reasons.push({
      code: 'policy_changed_fallback',
      check: null,
      detail: 'Policy changed; escalating to trusted broader full checks.'
    })
    return { mode: 'full', selected: [...policy.all_checks], full_fallback: true, reasons }
  }

  if (!inputs.working_tree_clean) {
    reasons.push({
      code: 'dirty_tree_fallback',
      check: null,
      detail: 'Working tree is not clean; escalating to full suite.'
    })
    return { mode: 'full', selected: [...policy.all_checks], full_fallback: true, reasons }
  }

  for (const changed of inputs.changed_paths) {
    if (isProtectedPath(changed, policy.protected_paths)) {
      reasons.push({
        code: 'protected_path_fallback',
        check: null,
        detail: `Protected path changed: ${changed}`
      })
      return { mode: 'full', selected: [...policy.all_checks], full_fallback: true, reasons }
    }
    if (!Object.hasOwn(DEPENDENCY_MAP, changed)) {
      reasons.push({
        code: 'unmapped_path_fallback',
        check: null,
        detail: `Unmapped path changed: ${changed}`
      })
      return { mode: 'full', selected: [...policy.all_checks], full_fallback: true, reasons }
    }
  }

  const chosen = new Set(policy.mandatory)
  for (const check of policy.mandatory) {
    reasons.push({ code: 'mandatory_check', check, detail: `Mandatory check: ${check}` })
  }
  for (const changed of inputs.changed_paths) {
    for (const check of DEPENDENCY_MAP[changed]) {
      if (!chosen.has(check)) {
        chosen.add(check)
        reasons.push({ code: 'affected_by_change', check, detail: `Affected by ${changed}` })
      }
    }
  }
  const ordered = policy.all_checks.filter(name => chosen.has(name))
  return { mode: 'selective', selected: ordered, full_fallback: false, reasons }
}

function cacheFilePath(cacheDir, key) {
  return join(resolve(cacheDir), `${key}.json`)
}

function isNonEmptyStringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0)
}

function readReusableReceipt(cacheDir, key, expected) {
  if (!cacheDir) return null
  const file = cacheFilePath(cacheDir, key)
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const executed = isNonEmptyStringArray(parsed?.coverage?.executed) ? parsed.coverage.executed : null
    const reused = isNonEmptyStringArray(parsed?.coverage?.reused) ? parsed.coverage.reused : null
    const failed = isNonEmptyStringArray(parsed?.coverage?.failed) ? parsed.coverage.failed : null
    if (!executed || !reused || !failed || failed.length > 0) return null
    const covered = new Set([...executed, ...reused])
    const coversAll = Array.isArray(expected.selected) && expected.selected.every(name => covered.has(name))
    if (
      parsed?.schema_version === 2 &&
      parsed?.result === 'passed' &&
      parsed?.provenance?.completed === true &&
      parsed?.inputs?.working_tree_clean === true &&
      parsed?.inputs?.base_sha === expected.base_sha &&
      parsed?.inputs?.head_sha === expected.head_sha &&
      parsed?.policy?.digest === expected.policy_digest &&
      parsed?.environment?.digest === expected.environment_digest &&
      coversAll
    ) {
      return parsed
    }
  } catch {
    return null
  }
  return null
}

function writeReceiptAtomic(cacheDir, key, receipt) {
  if (!cacheDir) return
  const dir = resolve(cacheDir)
  mkdirSync(dir, { recursive: true })
  const temp = join(dir, `.${key}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`)
  writeFileSync(temp, JSON.stringify(receipt, null, 2) + '\n', 'utf8')
  renameSync(temp, cacheFilePath(dir, key))
}

function main() {
  const started = performance.now()
  const { operation, options } = parseArgs(process.argv.slice(2))
  const policyPath = options.policy ? resolve(options.policy) : join(root, 'verification.policy.json')
  const proposedPolicy = loadPolicy(policyPath)
  const trustedPolicy = options.trustedPolicy ? loadPolicy(resolve(options.trustedPolicy)) : null
  const effectivePolicy = mergeTrustedPolicy(proposedPolicy, trustedPolicy)
  const level = options.level ?? effectivePolicy.level ?? 3
  if (![1, 2, 3].includes(level)) {
    throw new Error(`Unsupported level: ${level}`)
  }

  if (operation === 'capabilities') {
    const payload = {
      schema_version: 2,
      operation: 'capabilities',
      level,
      level_name: LEVEL_NAMES[level],
      supported_operations: level === 1 ? ['capabilities', 'full'] : ['capabilities', 'plan', 'verify', 'full'],
      supports_fresh: true,
      supports_reuse: level === 3,
      all_checks: effectivePolicy.all_checks,
      mandatory_checks: effectivePolicy.mandatory
    }
    console.log(JSON.stringify(payload))
    return
  }

  if (!['plan', 'verify', 'full'].includes(operation)) {
    throw new Error(`Unsupported operation: ${operation}`)
  }

  const inputs = collectInputs(options.base, options.head)
  const policyDigest = sha256(JSON.stringify({
    mandatory: effectivePolicy.mandatory,
    protected_paths: effectivePolicy.protected_paths,
    all_checks: effectivePolicy.all_checks,
    environment_keys: effectivePolicy.environment_keys
  }))
  const policyChanged = Boolean(
    trustedPolicy &&
    sha256(JSON.stringify(proposedPolicy)) !== sha256(JSON.stringify(trustedPolicy))
  ) || inputs.changed_paths.includes('verification.policy.json')

  const environment = collectEnvironment(effectivePolicy.environment_keys ?? [])
  const selection = selectChecks(operation, level, inputs, effectivePolicy, policyChanged)
  const cacheKey = sha256(JSON.stringify({
    operation: operation === 'plan' ? 'verify' : operation,
    level,
    base_sha: inputs.base_sha,
    head_sha: inputs.head_sha,
    policy_digest: policyDigest,
    environment_digest: environment.digest,
    selected: selection.selected
  }))

  const policyBinding = {
    digest: policyDigest,
    mandatory: effectivePolicy.mandatory,
    protected_paths: effectivePolicy.protected_paths
  }

  if (operation === 'plan') {
    const prior = level === 3 && inputs.working_tree_clean
      ? readReusableReceipt(options.cache, cacheKey, {
          base_sha: inputs.base_sha,
          head_sha: inputs.head_sha,
          policy_digest: policyDigest,
          environment_digest: environment.digest,
          selected: selection.selected
        })
      : null
    const payload = {
      schema_version: 2,
      operation: 'plan',
      level,
      inputs,
      policy: policyBinding,
      environment,
      prediction: {
        mode: selection.mode,
        selected: selection.selected,
        full_fallback: selection.full_fallback,
        reusable_candidates: prior ? [...selection.selected] : []
      },
      reasons: selection.reasons
    }
    console.log(JSON.stringify(payload))
    return
  }

  const canReuse = level === 3 && !options.fresh && inputs.working_tree_clean && operation === 'verify'
  const prior = canReuse
    ? readReusableReceipt(options.cache, cacheKey, {
        base_sha: inputs.base_sha,
        head_sha: inputs.head_sha,
        policy_digest: policyDigest,
        environment_digest: environment.digest,
        selected: selection.selected
      })
    : null

  const executed = []
  const reused = []
  const failed = []
  const reasons = [...selection.reasons]
  let reusedFrom = null

  if (prior) {
    reusedFrom = prior.provenance.receipt_id
    for (const name of selection.selected) {
      reused.push(name)
      reasons.push({ code: 'reused_verified_check', check: name, detail: `Reused from receipt ${reusedFrom}` })
    }
  } else {
    if (options.fresh) {
      reasons.push({ code: 'fresh_override', check: null, detail: 'Fresh override bypassed reuse.' })
    }
    for (const name of selection.selected) {
      const res = spawnSync(process.execPath, [join(root, 'tests', `${name}.mjs`)], {
        cwd: root,
        encoding: 'utf8',
        env: process.env
      })
      executed.push(name)
      if (res.status !== 0) {
        failed.push(name)
        reasons.push({
          code: 'check_failed',
          check: name,
          detail: (res.stderr || res.stdout || `exit ${res.status}`).trim()
        })
      }
    }
  }

  const result = failed.length === 0 ? 'passed' : 'failed'
  const receiptId = sha256(`${cacheKey}:${process.pid}:${Date.now()}:${randomBytes(4).toString('hex')}`).slice(0, 16)
  const receipt = {
    schema_version: 2,
    operation,
    level,
    result,
    inputs,
    policy: policyBinding,
    environment,
    coverage: {
      mode: selection.mode,
      selected: selection.selected,
      executed,
      reused,
      skipped: [],
      failed,
      mandatory: effectivePolicy.mandatory,
      full_fallback: selection.full_fallback
    },
    reasons,
    provenance: {
      receipt_id: receiptId,
      producer: 'reference-verify-cli',
      command: `node verify-cli.mjs ${process.argv.slice(2).join(' ')}`.trim(),
      fresh: options.fresh,
      reused_from: reusedFrom,
      completed: true,
      duration_ms: Math.round(performance.now() - started)
    }
  }

  if (level === 3 && result === 'passed' && inputs.working_tree_clean && operation === 'verify') {
    writeReceiptAtomic(options.cache, cacheKey, receipt)
  }

  console.log(JSON.stringify(receipt))
  process.exitCode = result === 'passed' ? 0 : 1
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
