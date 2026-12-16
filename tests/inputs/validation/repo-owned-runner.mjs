import { spawnSync } from 'node:child_process'
import { accessSync, appendFileSync, constants, readdirSync, readFileSync, statSync } from 'node:fs'
import { delimiter, join, relative, resolve } from 'node:path'

const root = process.cwd()
const configPath = join(root, 'validation.config.json')
const mode = process.argv[2]

function fail(code, message) {
  process.stderr.write(`${code}: ${message}\n`)
  process.exit(1)
}

function recordTrace(entry) {
  if (process.env.VALIDATION_TRACE_FILE) appendFileSync(process.env.VALIDATION_TRACE_FILE, `${entry}\n`)
}

function hasExecutable(name) {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of dirs) {
    const candidate = join(dir, name)
    try {
      accessSync(candidate, constants.X_OK)
      if (statSync(candidate).isFile()) return true
    } catch {}
  }
  return false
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
    if (isSuite) continue
    if (syntheticNames.has(cleanName)) continue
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

function checkPrerequisites(prerequisites) {
  for (const prereq of prerequisites ?? []) {
    if (prereq.executable && !hasExecutable(prereq.executable)) {
      fail('missing-prerequisite', `Required executable ${prereq.executable} is not on PATH.`)
    }
    if (prereq.env && !process.env[prereq.env]) {
      fail('missing-prerequisite', `Required environment variable ${prereq.env} is unset.`)
    }
    if (prereq.file) {
      try {
        if (!statSync(resolve(root, prereq.file)).isFile()) fail('missing-prerequisite', `Required file ${prereq.file} is missing.`)
      } catch {
        fail('missing-prerequisite', `Required file ${prereq.file} is missing.`)
      }
    }
  }
}

function runStatic(staticChecks) {
  for (const check of staticChecks ?? []) {
    recordTrace(`static:${check.name}`)
    const result = spawnSync(check.command[0], check.command.slice(1), {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: undefined }
    })
    if (result.error || result.status !== 0) {
      fail('static-failed', `Static check ${check.name} failed (${result.status ?? result.error?.message}).`)
    }
  }
}

function runSuite(suite) {
  const targetDir = resolve(root, suite.dir)
  const files = listTestFiles(targetDir)
  if (files === null) fail('missing-suite', `Required suite ${suite.name} directory ${suite.dir} is missing.`)
  if (!files.length) fail('empty-suite', `Required suite ${suite.name} has no test files in ${suite.dir}.`)
  recordTrace(`suite:${suite.name}`)
  const relativeFiles = files.map(file => relative(root, file))
  const extra = process.env.VALIDATION_TEST_PATTERN ? [`--test-name-pattern=${process.env.VALIDATION_TEST_PATTERN}`] : []
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...extra, ...relativeFiles], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NODE_TEST_CONTEXT: undefined }
  })
  if (result.error) fail('infrastructure-failure', `Suite ${suite.name} could not start: ${result.error.message}`)
  const counts = parseTap(result.stdout, new Set([...files, ...relativeFiles]))
  if (result.status !== 0 || counts.failed > 0) {
    fail('test-failed', `Suite ${suite.name} failed (exit ${result.status}, failed ${counts.failed}).`)
  }
  if (counts.skipped > 0 || counts.todo > 0) {
    fail('unexpected-skip', `Suite ${suite.name} had unexpected skips (skipped ${counts.skipped}, todo ${counts.todo}).`)
  }
  if (counts.executed === 0) {
    fail('empty-suite', `Required suite ${suite.name} executed 0 tests.`)
  }
  return counts
}

function runFull(config) {
  checkPrerequisites(config.prerequisites)
  runStatic(config.staticChecks)
  const suites = config.suites ?? []
  if (!suites.length) fail('missing-suite', 'No required test suites declared.')
  const summary = {}
  for (const suite of suites) summary[suite.name] = runSuite(suite)
  process.stdout.write(`${JSON.stringify({ mode: 'full', suites: summary })}\n`)
}

function runSelective(config) {
  checkPrerequisites(config.prerequisites)
  const rawChanged = (process.env.CHANGED_FILES ?? '').split(',').map(item => item.trim()).filter(Boolean)
  const noImpact = config.selective?.noImpactPaths ?? []
  const routes = config.selective?.routes ?? []
  const isNoImpact = path => noImpact.some(entry => path === entry || path.startsWith(`${entry}/`))
  if (!rawChanged.length) {
    runFull(config)
    return
  }
  if (rawChanged.every(isNoImpact)) {
    runStatic(config.staticChecks)
    process.stdout.write(`${JSON.stringify({ mode: 'selective', pruned: true, suites: {} })}\n`)
    return
  }
  const selectedNames = new Set()
  for (const changed of rawChanged) {
    if (isNoImpact(changed)) continue
    let matched = false
    for (const route of routes) {
      if (changed === route.prefix || changed.startsWith(`${route.prefix}/`)) {
        selectedNames.add(route.suite)
        matched = true
      }
    }
    if (!matched) {
      runFull(config)
      return
    }
  }
  runStatic(config.staticChecks)
  const summary = {}
  for (const suite of config.suites ?? []) {
    if (selectedNames.has(suite.name)) summary[suite.name] = runSuite(suite)
  }
  process.stdout.write(`${JSON.stringify({ mode: 'selective', pruned: false, suites: summary })}\n`)
}

const config = JSON.parse(readFileSync(configPath, 'utf8'))
if (mode === 'static') {
  runStatic(config.staticChecks)
} else if (mode === 'full') {
  runFull(config)
} else if (mode === 'selective') {
  runSelective(config)
} else {
  fail('usage-error', `Unsupported mode: ${mode ?? '(none)'}`)
}
