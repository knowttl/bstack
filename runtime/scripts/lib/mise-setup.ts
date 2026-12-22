import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { CommandError } from './result.ts'
import type { Problem } from './result.ts'

type Files = ReadonlyMap<string, string | Uint8Array>
type Table = Record<string, any>

export const bootstrapFile = 'bin/mise'
const inScripts = (name: string) => posix.join('scripts', name)
export const setupFile = inScripts('setup.sh')
export const wrapperFile = inScripts('with-tools.sh')
export const setupFiles = ['mise.toml', 'mise.lock', bootstrapFile, setupFile, wrapperFile]
export const minimumMise = '2026.11.6'

export type ToolSetup = { prerequisites: string[]; libraries: string[]; quickCheck: string }

const text = (value: string | Uint8Array) => typeof value === 'string' ? value : new TextDecoder().decode(value)

export function isBootstrap(contents: string | Uint8Array) {
  const script = text(contents)
  return /^#!.*\b(?:ba)?sh\b/.test(script) && script.includes('__mise_bootstrap()') && /^exec .*"\$MISE_INSTALL_PATH" "\$@"$/m.test(script)
}

const toolFiles: Record<string, string[]> = {
  node: ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', '.nvmrc', '.node-version'],
  pnpm: ['pnpm-lock.yaml', 'pnpm-workspace.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
  deno: ['deno.json', 'deno.jsonc', 'deno.lock'],
  python: ['.python-version', 'uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile', 'Pipfile.lock', 'requirements.txt', 'requirements.lock', 'setup.py'],
  uv: ['uv.lock', 'uv.toml'],
  poetry: ['poetry.lock'],
  pdm: ['pdm.lock'],
  pipenv: ['Pipfile', 'Pipfile.lock'],
  go: ['go.mod', 'go.work', 'go.sum', '.go-version'],
  rust: ['Cargo.toml', 'Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml'],
  ruby: ['Gemfile', 'Gemfile.lock', '.ruby-version']
}
export const usageFiles = [...new Set(Object.values(toolFiles).flat())]

export function usedTools(files: Files, manifest: Table | null, python: Table | null, canonical: (name: string) => string) {
  const used = new Map<string, string>()
  const use = (tool: string, path: string) => { if (tool !== 'npm' && !used.has(tool)) used.set(tool, path) }
  for (const [tool, paths] of Object.entries(toolFiles)) {
    const path = paths.find(item => files.has(item))
    if (path) use(tool, path)
  }
  if (manifest) {
    const engine = manifest.devEngines?.packageManager
    const managers = [typeof manifest.packageManager === 'string' ? manifest.packageManager.split('@')[0] : undefined,
      ...(Array.isArray(engine) ? engine : [engine]).map(item => item?.name)].filter(name => ['pnpm', 'yarn', 'bun'].includes(name))
    for (const name of managers) use(name, 'package.json')
    if (!used.has('bun') || manifest.engines?.node) use('node', 'package.json')
  }
  if (python) {
    if (['project', 'build-system', 'dependency-groups'].some(key => Object.hasOwn(python, key)) || python.tool?.poetry) use('python', 'pyproject.toml')
    for (const tool of ['uv', 'poetry', 'pdm']) if (python.tool?.[tool]) use(tool, 'pyproject.toml')
  }
  if (files.has('.tool-versions')) {
    for (const line of text(files.get('.tool-versions')!).split(/\r?\n/)) {
      const [name, version] = line.replace(/#.*/, '').trim().split(/\s+/)
      if (name && version) use(canonical(name), '.tool-versions')
    }
  }
  return used
}

const checksummed = /^(?:core:(?!rust$)|aqua:|github:|gitlab:|forgejo:|http:|s3:)/

export function lockChecksums(entry: Table) {
  const platforms: [string, Table][] = [
    ...Object.entries(entry).filter(([key]) => key.startsWith('platforms.')).map(([key, value]) => [key.slice('platforms.'.length), value] as [string, Table]),
    ...Object.entries(entry.platforms ?? {}) as [string, Table][]
  ]
  const missing = platforms.filter(([, value]) => !/^[a-z0-9]+:[0-9a-f]{32,}$/i.test(value?.checksum ?? '')).map(([name]) => name).sort()
  if (platforms.length && !missing.length) return { status: 'complete' as const, missing }
  return { status: typeof entry.backend !== 'string' || checksummed.test(entry.backend) ? 'missing' as const : 'unavailable' as const, missing }
}

const libraryLocks: { lock: string; install: (files: Files, directory: string) => string }[] = [
  { lock: 'package-lock.json', install: () => 'npm ci --no-audit --no-fund' },
  { lock: 'npm-shrinkwrap.json', install: () => 'npm ci --no-audit --no-fund' },
  { lock: 'pnpm-lock.yaml', install: () => 'pnpm install --frozen-lockfile' },
  { lock: 'yarn.lock', install: (files, directory) => /^# yarn lockfile v1$/m.test(text(files.get(posix.join(directory, 'yarn.lock'))!)) ? 'yarn install --frozen-lockfile' : 'yarn install --immutable' },
  { lock: 'bun.lock', install: () => 'bun install --frozen-lockfile' },
  { lock: 'uv.lock', install: () => 'uv sync --locked' },
  { lock: 'poetry.lock', install: () => 'poetry sync --no-interaction' },
  { lock: 'go.sum', install: () => 'go mod download' },
  { lock: 'Cargo.lock', install: () => 'cargo fetch --locked' },
  { lock: 'Gemfile.lock', install: () => 'env BUNDLE_FROZEN=true bundle install' }
]
export const libraryFiles = [...libraryLocks.map(item => item.lock), 'package.json', 'pyproject.toml']

export const lockDirectories = (paths: Iterable<string>) =>
  [...new Set([...paths].filter(path => libraryLocks.some(item => item.lock === posix.basename(path))).map(path => posix.dirname(path)))].sort()

function installs(files: Files, setup: ToolSetup) {
  const problems: Problem[] = []
  const commands: { directory: string; command: string }[] = []
  for (const directory of setup.libraries) {
    const found = libraryLocks.filter(item => files.has(posix.join(directory, item.lock)))
    if (!found.length) problems.push({ code: 'library-lock-missing', path: directory, message: `${directory} has no library lock that setup can install from.`, fix: `Generate and add the library lock in ${directory}, or remove it from the setup libraries.` })
    for (const item of found) commands.push({ directory, command: item.install(files, directory) })
  }
  for (const directory of lockDirectories(files.keys())) {
    if (!setup.libraries.includes(directory)) problems.push({ code: 'library-not-installed', path: directory, message: `${directory} has a library lock that setup does not install.`, fix: `Add "${directory}" to the setup libraries.` })
  }
  let manifest: Table = {}
  try { manifest = JSON.parse(text(files.get('package.json') ?? '{}')) } catch { manifest = {} }
  const nodeLocks = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock']
  if (['dependencies', 'devDependencies', 'optionalDependencies'].some(key => Object.keys(manifest?.[key] ?? {}).length) && !nodeLocks.some(path => files.has(path))) {
    problems.push({ code: 'library-lock-missing', path: 'package.json', message: 'package.json declares libraries but the project has no lock for them.', fix: 'Generate the lock with the project package manager and add it.' })
  }
  if (problems.length) throw new CommandError('failed', problems)
  return commands
}

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`
const plain = /^[\w@%+=:,./-]+(?: [\w@%+=:,./-]+)*$/
const plainWord = /^[\w@%+=:,./-]+$/
const command = (value: string) => plain.test(value) && !/^\w+=/.test(value) ? value : `bash -c ${quote(value)}`

export const readWrapper = () => readFileSync(new URL('../../assets/mise/with-tools.sh', import.meta.url), 'utf8')

export function renderSetup(files: Files, setup: ToolSetup) {
  const libraries = installs(files, setup).map(item => item.directory === '.'
    ? `${wrapperFile} ${item.command}`
    : `(cd ${plainWord.test(item.directory) ? item.directory : quote(item.directory)} && "$root/${wrapperFile}" ${item.command})`)
  const template = readFileSync(new URL('../../assets/mise/setup.sh', import.meta.url), 'utf8')
  const slots: Record<string, string> = {
    '@PREREQUISITES@': ['bash', ...setup.prerequisites].join(' '),
    '@LIBRARIES@': libraries.length ? libraries.join('\n') : "echo 'setup: this project has no library lock'",
    '@QUICK_CHECK@': `${wrapperFile} ${command(setup.quickCheck)}`
  }
  return template.replaceAll(/@[A-Z_]+@/g, slot => slots[slot])
}

export function renderReadme(setup: ToolSetup) {
  const [setupCommand, wrapperCommand] = [setupFile, wrapperFile].map(path => ['.', path].join('/'))
  const standard = ['bash', 'git', 'tar', 'gzip']
  const extra = setup.prerequisites.filter(name => !standard.includes(name)).map(name => `\`${name}\``)
  return `## Set up a fresh clone

Install these first: \`bash\`, \`git\`, \`tar\`, \`gzip\`, \`curl\` or \`wget\`, and \`sha256sum\` or \`shasum\`${extra.length ? `, plus ${extra.join(', ')}` : ''}.
Then run this from the repo root:

\`\`\`sh
${setupCommand}
\`\`\`

It installs the tools declared in \`mise.toml\`, checked against \`mise.lock\`, installs the locked libraries, prints the versions and runs a quick check.
It needs internet access and does not need mise beforehand.
Setup ends with \`setup: ready\`.

Run it on a fresh clone, or when a host command fails because a tool or library is missing.

To check the tool versions again:

\`\`\`sh
${wrapperCommand} --check
\`\`\`

Put \`${wrapperCommand}\` in front of a command to run it with the declared versions:

\`\`\`sh
${wrapperCommand} ${command(setup.quickCheck)}
\`\`\`
`
}

export function setupProblems(files: Files, setup: ToolSetup) {
  const problems: Problem[] = []
  const add = (code: string, path: string, message: string, fix: string) => problems.push({ code, path, message, fix })
  for (const path of [setupFile, wrapperFile]) {
    if (!files.has(path)) add('setup-file-missing', path, `The tool setup has no ${path}.`, `Add the ${path} that mise scaffold returns for this plan.`)
    else if (text(files.get(path)!) !== (path === setupFile ? renderSetup(files, setup) : readWrapper())) {
      add('setup-file-changed', path, `${path} differs from the script this plan renders.`, `Run mise scaffold with the same setup and use the ${path} it returns.`)
    }
  }
  const bootstrap = files.get(bootstrapFile)
  if (bootstrap && isBootstrap(bootstrap)) {
    const version = /MISE_VERSION:-v?(\d+\.\d+\.\d+)\}/.exec(text(bootstrap))?.[1]
    const older = (left: string, right: string) => {
      const [a, b] = [left, right].map(value => value.split('.').map(Number))
      const index = a.findIndex((value, at) => value !== b[at])
      return index !== -1 && a[index] < b[index]
    }
    if (!version || older(version, minimumMise)) add('bootstrap-outdated', bootstrapFile, `${bootstrapFile} installs mise ${version ?? 'of an unknown version'}, but ${minimumMise} or newer is required.`, `Run MISE_SAFE=1 mise generate install-script --version ${minimumMise} --write ${bootstrapFile}.`)
  }
  if (files.has('mise.lock') && !/^# @generated .*`mise lock`/.test(text(files.get('mise.lock')!))) add('lock-not-generated', 'mise.lock', 'mise.lock was not written by mise lock.', 'Run MISE_SAFE=1 bin/mise lock and use the file it writes.')
  const readme = text(files.get('README.md') ?? '')
  const missing = [setupFile, `${wrapperFile} --check`, ...setup.prerequisites].filter(item => !readme.includes(item))
  if (missing.length) add('readme-setup-missing', 'README.md', `README.md does not mention ${missing.join(', ')}.`, 'Add the setup section that mise scaffold returns as data.setup.readme.')
  return problems
}
