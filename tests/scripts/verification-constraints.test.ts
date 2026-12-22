import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { appendFile, cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { build, git, runVerification } from './discovery-fixture.ts'
import { sharedSeedSync } from './fixture-seed.ts'

const checkNpmBinDir = process.platform === 'win32' ? null : sharedSeedSync('constraints-fake-npm', directory => {
  const realNpm = spawnSync('which', ['npm'], { encoding: 'utf8' }).stdout.trim()
  const version = spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout.trim()
  const bin = join(directory, 'bin')
  mkdirSync(bin, { recursive: true })
  const shim = join(bin, 'npm')
  const script = `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' ${JSON.stringify(version)}
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "check" ] && [ -f package.json ]; then
  if grep -q '"check": "oxlint -c lint.json -f agent"' package.json && [ -x ./node_modules/.bin/oxlint ]; then
    exec ./node_modules/.bin/oxlint -c lint.json -f agent
  fi
  if grep -q '"check": "node check.ts"' package.json && [ -f check.ts ]; then
    exec ${JSON.stringify(process.execPath)} check.ts
  fi
fi
exec ${JSON.stringify(realNpm)} "$@"
`
  writeFileSync(shim, script, 'utf8')
  chmodSync(shim, 0o755)
})

async function scratch(t: import('node:test').TestContext, realNpm = false) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack verification constraints '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const pathEnv = !realNpm && checkNpmBinDir
    ? `${join(checkNpmBinDir, 'bin')}${delimiter}${process.env.PATH ?? ''}`
    : process.env.PATH
  const env = { ...process.env, PATH: pathEnv, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  return { directory, env }
}

async function install(f: Awaited<ReturnType<typeof scratch>>, repo: string, language: string) {
  const generated = runVerification('comment-check generate', repo, f.env, ['--language', language])
  assert.equal(generated.exit, 0, JSON.stringify(generated))
  await mkdir(join(repo, generated.data.suggestedPath, '..'), { recursive: true })
  await writeFile(join(repo, generated.data.suggestedPath), await readFile(generated.data.path))
  git(repo, 'add', generated.data.suggestedPath)
  return [...generated.data.run.split(' '), generated.data.suggestedPath]
}

function execute(repo: string, command: string, args: readonly string[]) {
  const result = spawnSync(command, args, { cwd: repo, encoding: 'utf8' })
  return { exit: result.status, output: result.stdout + result.stderr }
}

async function repository(t: import('node:test').TestContext, files: Record<string, string>) {
  const { directory } = await scratch(t)
  const repo = join(directory, 'target')
  await mkdir(repo)
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.name', 'Fixture Author')
  git(repo, 'config', 'user.email', 'fixture@example.invalid')
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(repo, path, '..'), { recursive: true })
    await writeFile(join(repo, path), content)
  }
  git(repo, 'add', '-A')
  return repo
}

const license = 'SPDX-License-Identifier: MIT'
const languages: Record<string, { file: string; clean: string; prose: string; shebangImpostor: string; extra?: Record<string, string> }> = {
  python: {
    file: 'app.py',
    clean: `#!/usr/bin/env python3\n# ${license}\n# Copyright 2026 Example\nimport os\n\nvalue = os.getcwd()  # type: ignore[assignment]\nother = 1  # noqa: E501\n`,
    prose: 'x = 1  # explain why\n',
    shebangImpostor: 'x = 1\n#!/not/a/shebang\n'
  },
  go: {
    file: 'main.go',
    clean: `// ${license}\n\n//go:build linux\n\npackage main\n\n//go:generate echo ok\nfunc main() {} //nolint:unused\n`,
    prose: 'package main\n\n// explain why\nfunc main() {}\n',
    shebangImpostor: 'package main\n\n/* block prose */\nfunc main() {}\n',
    extra: { 'go.mod': 'module example.test\n\ngo 1.22\n' }
  }
}

for (const [language, spec] of Object.entries(languages)) {
  test(`${language} comment ban passes exempt directives and a license header and fails prose with its diagnostic`, async t => {
    const f = await scratch(t)
    const repo = await repository(t, { [spec.file]: spec.clean, ...(spec as {extra?: Record<string, string>}).extra })
    const [runCommand, ...runArgs] = await install(f, repo, language)
    const source = runArgs.pop()!
    const clean = execute(repo, runCommand, runArgs)
    assert.equal(clean.exit, 0, clean.output)
    const { command, args } = language === 'go' ? await installCompiledGo(f, repo) : { command: runCommand, args: runArgs }
    assert.equal(execute(repo, command, [...args, source]).exit, 0, 'the generated checker is itself comment-free')
    for (const prose of [spec.prose, spec.shebangImpostor]) {
      await writeFile(join(repo, spec.file), prose)
      const failed = execute(repo, command, args)
      assert.equal(failed.exit, 1, failed.output)
      assert.match(failed.output, new RegExp(`${spec.file}:\\d+: no-prose-comments: prose comment: .+\\. Use a name, type or test that expresses it\\.`))
    }
  })

  test(`${language} comment ban keeps a recorded baseline entry until its comment is fixed`, async t => {
    const f = await scratch(t)
    const repo = await repository(t, { [spec.file]: spec.prose, ...spec.extra })
    const { command, args } = language === 'go'
      ? await installCompiledGo(f, repo)
      : await (async () => { const [cmd, ...rest] = await install(f, repo, language); rest.pop(); return { command: cmd, args: rest } })()
    const listed = execute(repo, command, [...args, '--list'])
    const [entry] = JSON.parse(listed.output)
    assert.equal(entry.rule, 'no-prose-comments')
    const baseline = join(f.directory, 'baseline.json')
    await writeFile(baseline, JSON.stringify({ schemaVersion: 1, entries: [{ ...entry, reason: 'Legacy comment.', removalCondition: 'Remove the comment.' }] }))
    assert.equal(execute(repo, command, [...args, '--baseline', baseline]).exit, 0)
    await appendFile(join(repo, spec.file), language === 'go' ? '// second prose\n' : 'y = 2  # second prose\n')
    assert.match(execute(repo, command, [...args, '--baseline', baseline]).output, /prose comment: .*second prose/)
    await writeFile(join(repo, spec.file), spec.clean)
    assert.match(execute(repo, command, [...args, '--baseline', baseline]).output, /baseline\.json:1: no-prose-comments: baseline entry .* no longer matches a comment\. Use the baseline without this entry\./)
  })

  test(`${language} comment ban scans untracked files once and excludes ignored files`, async t => {
    const f = await scratch(t)
    const repo = await repository(t, { [spec.file]: spec.clean, ...spec.extra })
    const { command, args } = language === 'go'
      ? await installCompiledGo(f, repo)
      : await (async () => { const [cmd, ...rest] = await install(f, repo, language); rest.pop(); return { command: cmd, args: rest } })()
    const untracked = `new-${spec.file}`
    await writeFile(join(repo, untracked), spec.prose)
    await writeFile(join(repo, `ignored-${spec.file}`), spec.prose)
    await writeFile(join(repo, '.gitignore'), `ignored-${spec.file}\n`)
    const failed = execute(repo, command, args)
    assert.equal(failed.exit, 1, failed.output)
    const listed = execute(repo, command, [...args, '--list'])
    assert.equal(listed.exit, 0, listed.output)
    assert.deepEqual(JSON.parse(listed.output).map((item: ReturnType<typeof JSON.parse>) => item.path), [untracked])
    const explicit = execute(repo, command, [...args, '--list', untracked, untracked])
    assert.equal(explicit.exit, 0, explicit.output)
    assert.deepEqual(JSON.parse(explicit.output).map((item: ReturnType<typeof JSON.parse>) => item.path), [untracked])
  })

  test(`${language} comment ban handles unstaged deletions and moves without hiding explicit errors or stale debt`, async t => {
    const f = await scratch(t)
    const repo = await repository(t, { [spec.file]: spec.prose, ...spec.extra })
    const { command, args } = language === 'go'
      ? await installCompiledGo(f, repo)
      : await (async () => { const [cmd, ...rest] = await install(f, repo, language); rest.pop(); return { command: cmd, args: rest } })()
    const listed = execute(repo, command, [...args, '--list'])
    assert.equal(listed.exit, 0, listed.output)
    const baseline = join(f.directory, 'baseline.json')
    await writeFile(baseline, JSON.stringify({ schemaVersion: 1, entries: JSON.parse(listed.output).map((entry: ReturnType<typeof JSON.parse>) => ({ ...entry, reason: 'Legacy comment.', removalCondition: 'Remove the comment.' })) }))
    const moved = `moved-${spec.file}`
    await rename(join(repo, spec.file), join(repo, moved))
    const failed = execute(repo, command, args)
    assert.equal(failed.exit, 1, failed.output)
    assert.match(failed.output, new RegExp(`${moved}:\\d+: no-prose-comments`))
    await rm(join(repo, moved))
    const clean = execute(repo, command, args)
    assert.equal(clean.exit, 0, clean.output)
    assert.notEqual(execute(repo, command, [...args, spec.file]).exit, 0)
    const stale = execute(repo, command, [...args, '--baseline', baseline])
    assert.equal(stale.exit, 1, stale.output)
    assert.match(stale.output, /no longer matches a comment\. Use the baseline without this entry\./)
  })
}

async function installCompiledGo(f: Awaited<ReturnType<typeof scratch>>, repo: string) {
  const [command, ...args] = await install(f, repo, 'go')
  const source = args.pop()!
  const seed = sharedSeedSync('compiled-go-comment-checker', directory => {
    const binary = join(directory, process.platform === 'win32' ? 'check-comments.exe' : 'check-comments')
    const built = execute(repo, command, ['build', '-o', binary, args[1]])
    assert.equal(built.exit, 0, built.output)
  })
  const binary = join(seed, process.platform === 'win32' ? 'check-comments.exe' : 'check-comments')
  return { command: binary, args: [] as string[], source }
}

const goKeepListCases = [
  ['exported function', '// Run returns the result.\nfunc Run() {}\n', 0],
  ['local function', '// Run describes a local helper.\nfunc run() {}\n', 1],
  ['function body', 'func Run() {\n// Run narrates its body.\n}\n', 1],
  ['detached comment', '// Run is detached.\n\nfunc Run() {}\n', 1],
  ['exported type and field', '// Item is public.\ntype Item struct {\n// Name is public.\nName string\n}\n', 0],
  ['private field', 'type Item struct {\n// Name describes a private field.\nname string\n}\n', 1],
  ['nested public field', 'type Config struct {\nNested struct {\n// Limit bounds work.\nLimit int\n}\n}\n', 0],
  ['nested private field', 'type Config struct {\nNested struct {\n// limit bounds work.\nlimit int\n}\n}\n', 1],
  ['nested type behind private field', 'type Config struct {\nnested struct {\n// Limit bounds work.\nLimit int\n}\n}\n', 1],
  ['nested container field', 'type Config struct {\nNested map[string][]*struct {\n// Limit bounds work.\nLimit int\n}\n}\n', 0],
  ['nested interface method', 'type Config interface {\nRun() interface {\n// Limit bounds work.\nLimit() int\n}\n}\n', 0],
  ['public function result type', 'func Run() struct {\n// Limit bounds work.\nLimit int\n} { return struct { Limit int }{} }\n', 0],
  ['public variable type', 'var Config struct {\n// Limit bounds work.\nLimit int\n}\n', 0],
  ['local nested type', 'func Run() {\nvar config struct {\n// Limit bounds work.\nLimit int\n}\n_ = config\n}\n', 1],
  ['exported embedded field', 'type Detail struct {}\ntype Item struct {\n// Detail embeds the public contract.\n*Detail\n}\n', 0],
  ['exported method', 'type Item struct {}\n// Run executes.\nfunc (item *Item) Run() {}\n', 0],
  ['method on private receiver', 'type item struct {}\n// Run executes.\nfunc (value *item) Run() {}\n', 1],
  ['generic receiver', 'type Item[T any] struct {}\n// Run executes.\nfunc (item *Item[T]) Run() {}\n', 0],
  ['exported grouped declaration', 'const (\n// Limit bounds work.\nLimit = 1\n)\n', 0],
  ['local capitalised variable', 'func Run() {\n// Limit is local.\nvar Limit = 1\n_ = Limit\n}\n', 1],
  ['linked constraint', '// Vendor limit: https://example.invalid/limits\nfunc run() {}\n', 0],
  ['unlinked constraint', '// Vendor requires a limit.\nfunc run() {}\n', 1],
  ['blanket suppression on export', '//nolint:all\nfunc Run() {}\n', 1],
  ['linked blanket suppression', '//nolint:all https://example.invalid/reason\nfunc Run() {}\n', 1]
] satisfies [string, string, number][]

test('go comment keep-list', async t => {
  const f = await scratch(t)
  const repo = await repository(t, { 'main.go': 'package main\n', 'go.mod': languages.go.extra!['go.mod'] })
  const { command, args } = await installCompiledGo(f, repo)
  const cleanFiles: string[] = []
  const violationFiles: string[] = []
  const allFiles: [string, string, number][] = []
  for (const [index, [name, source, expected]] of goKeepListCases.entries()) {
    const file = `case_${index}.go`
    await writeFile(join(repo, file), `package main\n${source}`)
    allFiles.push([name, file, expected])
    if (expected) violationFiles.push(file)
    else cleanFiles.push(file)
  }
  const cleanResult = execute(repo, command, [...args, ...cleanFiles])
  assert.equal(cleanResult.exit, 0, cleanResult.output)
  const violationResult = execute(repo, command, [...args, ...violationFiles])
  assert.equal(violationResult.exit, 1, violationResult.output)
  const listed = execute(repo, command, [...args, '--list', ...allFiles.map(([, file]) => file)])
  assert.equal(listed.exit, 0, listed.output)
  const entries = JSON.parse(listed.output) as { path: string }[]
  for (const [name, file, expected] of allFiles) {
    assert.equal(entries.filter(item => item.path === file).length, expected, `go keep-list: ${name}`)
  }
})

const tsKeepListCases = [
  ['exported function', '/** Runs the operation. */\nexport function run() {}\n', 0],
  ['local function', '/** export function run is private. */\nfunction run() {}\n', 1],
  ['function body', 'export function run() {\n/** Explains a local operation. */\nconst value = 1\n}\n', 1],
  ['ordinary comment on export', '// Runs the operation.\nexport function run() {}\n', 1],
  ['default export', '/** Public contract. */\nexport default class Item {}\n', 0],
  ['separate named export', '/** Public contract. */\nfunction run() {}\nexport { run as execute }\n', 0],
  ['separate default export', '/** Public contract. */\nfunction run() {}\nexport default run\n', 0],
  ['public expression arrow signature', 'export const run = (config: {\n/** Public limit. */\nlimit: number\n}) => config.limit\n', 0],
  ['public expression function signature', 'export const run = function(config: {\n/** Public limit. */\nlimit: number\n}) { return config.limit }\n', 0],
  ['public expression object members', 'export const api = {\n/** Public operation. */\nrun(config: {\n/** Public limit. */\nlimit: number\n}) { return config.limit },\nnested: {\n/** Public value. */\nvalue: 1\n}\n}\n', 0],
  ['public expression property arrow', 'export class API {\nrun = (config: {\n/** Public limit. */\nlimit: number\n}) => config.limit\n}\n', 0],
  ['public expression property object', 'export class API {\nconfig = {\n/** Public limit. */\nlimit: 1\n}\n}\n', 0],
  ['public expression class members', 'export const API = class {\n/** Public operation. */\nrun() {}\n}\n', 0],
  ['public expression nested class', 'export const api = { Item: class {\n/** Public value. */\nvalue = 1\n} }\n', 0],
  ['public expression default arrow', 'export default (config: {\n/** Public limit. */\nlimit: number\n}) => config.limit\n', 0],
  ['public expression default object', 'export default {\n/** Public operation. */\nrun() {}\n}\n', 0],
  ['public expression default class', 'export default (class {\n/** Public operation. */\nrun() {}\n})\n', 0],
  ['public expression export assignment', 'export = {\n/** Public operation. */\nrun() {}\n}\n', 0],
  ['public expression named export', 'const api = {\n/** Public operation. */\nrun() {}\n}\nexport { api }\n', 0],
  ['public expression separate default export', 'const api = {\n/** Public operation. */\nrun() {}\n}\nexport default api\n', 0],
  ['public expression wrappers', 'export const api = (({\n/** Public operation. */\nrun() {}\n} as const) satisfies Contract)!\n', 0],
  ['public expression assertion', 'export const api = <{\n/** Public value. */\nvalue: number\n}>({ value: 1 })\n', 0],
  ['public expression array and spread members', 'export const api = [{ ...{\n/** Public operation. */\nrun() {}\n} }, ...[{\n/** Public value. */\nvalue: 1\n}]]\n', 0],
  ['private expression arrow body', 'export const run = () => {\n/** Local value. */\nconst value = 1\nreturn value\n}\n', 1],
  ['private expression arrow result', 'export const run = () => ({\n/** Body value. */\nvalue: 1\n})\n', 1],
  ['private expression function body', 'export const run = function() {\n/** Local value. */\nconst value = 1\nreturn value\n}\n', 1],
  ['private expression object method body', 'export const api = { run() {\n/** Local value. */\nconst value = 1\n} }\n', 1],
  ['private expression class member', 'export const API = class {\n/** Private operation. */\nprivate run() {}\n}\n', 1],
  ['private expression property initializer', 'export class API {\nprivate config = {\n/** Private limit. */\nlimit: 1\n}\n}\n', 1],
  ['private expression protected initializer', 'export class API {\nprotected config = {\n/** Protected limit. */\nlimit: 1\n}\n}\n', 1],
  ['private expression private identifier initializer', 'export class API {\n#config = {\n/** Private limit. */\nlimit: 1\n}\n}\n', 1],
  ['private expression call argument', 'export const api = create({\n/** Internal option. */\nvalue: 1\n})\n', 1],
  ['mixed declaration private type', 'const api = 1, internal: {\n/** Private detail. */\ndetail: number\n} = { detail: 1 }\nexport { api }\n', 1],
  ['mixed declaration private initializer', 'const api = 1, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport { api }\n', 1],
  ['mixed declaration private first sibling', 'const internal = {\n/** Private detail. */\ndetail: 1\n}, api = 1\nexport { api }\n', 1],
  ['mixed declaration public sibling', 'const internal = 1, api = {\n/** Public detail. */\ndetail: 1\n}\nexport { api }\n', 0],
  ['mixed declaration direct exports', 'export const api = 1, other = {\n/** Public detail. */\ndetail: 1\n}\n', 0],
  ['mixed declaration default export', 'const api = 1, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport default api\n', 1],
  ['mixed declaration object binding export', 'const { api } = source, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport { api }\n', 1],
  ['mixed declaration array binding export', 'const [api] = source, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport { api }\n', 1],
  ['mixed declaration private namespace sibling', 'export namespace API {\nconst api = 1, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport { api }\n}\n', 1],
  ['mixed declaration namespace object binding', 'export namespace API {\nconst { api } = source, internal: {\n/** Private detail. */\ndetail: number\n} = value\nexport { api }\n}\n', 1],
  ['mixed declaration namespace array binding', 'export namespace API {\nconst [api] = source, internal = {\n/** Private detail. */\ndetail: 1\n}\nexport { api }\n}\n', 1],
  ['exported object binding', '/** Public operation. */\nconst { run } = operations\nexport { run }\n', 0],
  ['exported nested aliased object binding', '/** Public operation. */\nconst { api: { execute: run = fallback } } = operations\nexport { run as execute }\n', 0],
  ['exported array binding', '/** Public operation. */\nconst [, [run = fallback]] = operations\nexport { run }\n', 0],
  ['exported object rest binding', '/** Public operations. */\nconst { internal, ...operations } = api\nexport { operations }\n', 0],
  ['exported array rest binding', '/** Public operations. */\nconst [internal, ...operations] = api\nexport { operations }\n', 0],
  ['unexported object binding', '/** Private operation. */\nconst { run } = operations\nexport { operations }\n', 1],
  ['unexported object property name', '/** Private operation. */\nconst { run: internal } = operations\nexport { run } from "./other"\n', 1],
  ['re-export does not expose local', '/** Private contract. */\nfunction run() {}\nexport { run } from "./other"\n', 1],
  ['namespace private function shadows root export', 'function helper() {}\nexport { helper }\nexport namespace API {\n/** Internal helper. */\nfunction helper() {}\nexport function run() { helper() }\n}\n', 1],
  ['namespace private variable shadows root export', 'const value = 1\nexport { value }\nexport namespace API {\n/** Internal value. */\nconst value = 2\nexport function run() { return value }\n}\n', 1],
  ['namespace private function shadows root default export', 'function helper() {}\nexport default helper\nexport namespace API {\n/** Internal helper. */\nfunction helper() {}\n}\n', 1],
  ['nested namespace private function shadows parent export', 'export namespace API {\nexport function helper() {}\nexport namespace Nested {\n/** Internal helper. */\nfunction helper() {}\n}\n}\n', 1],
  ['exported namespace members', 'export namespace API {\n/** Public helper. */\nexport function helper() {}\n/** Public value. */\nexport const value = 1\n}\n', 0],
  ['dotted namespace members', 'export namespace API.Inner {\n/** Public helper. */\nexport function helper() {}\n}\n', 0],
  ['dotted namespace private member', 'export namespace API.Inner {\n/** Internal helper. */\nfunction helper() {}\n}\n', 1],
  ['ambient namespace in source file', 'export declare namespace API {\n/** Public helper. */\nfunction helper(): void\n}\n', 0],
  ['nested ambient namespace in source file', 'export declare namespace API.Inner {\nnamespace Nested {\n/** Public helper. */\nfunction helper(): void\n}\n}\n', 0],
  ['global augmentation', 'export {}\ndeclare global {\n/** Public contract. */\ninterface App {\n/** Public value. */\nvalue: number\n}\n}\n', 0],
  ['global augmentation declaration file', 'export {}\ndeclare global {\n/** Public contract. */\ninterface App {}\n}\n', 0, 'contract.d.ts'],
  ['external module augmentation', 'export {}\ndeclare module "external" {\n/** Public contract. */\ninterface App {}\n}\n', 0],
  ['namespace binding shadows root export', 'const run = () => {}\nexport { run }\nexport namespace API {\n/** Private operation. */\nconst { run } = operations\n}\n', 1],
  ['private namespace members', 'namespace API {\n/** Internal helper. */\nexport function helper() {}\n}\n', 1],
  ['ambient namespace public members', 'declare namespace API {\n/** Public helper. */\nfunction helper(): void\n/** Public value. */\nconst value: number\n}\n', 0, 'contract.d.ts'],
  ['external declaration file private root', 'export {}\n/** Internal helper. */\ndeclare function helper(): void\n', 1, 'contract.d.ts'],
  ['public class members', '/** Item contract. */\nexport class Item {\n/** Public method. */\nrun() {}\n}\n', 0],
  ['private class member', 'export class Item {\n/** Private method. */\nprivate run() {}\n}\n', 1],
  ['protected class member', 'export class Item {\n/** Protected method. */\nprotected run() {}\n}\n', 1],
  ['private identifier', 'export class Item {\n/** Private field. */\n#value = 1\n}\n', 1],
  ['private class public member', 'class Item {\n/** Local method. */\nrun() {}\n}\n', 1],
  ['interface member', 'export interface Item {\n/** Public method. */\nrun(): void\n}\n', 0],
  ['enum member', 'export enum Item {\n/** Public value. */\nFirst\n}\n', 0],
  ['type literal member', 'export type Item = {\n/** Public value. */\nvalue: string\n}\n', 0],
  ['nested interface type member', 'export interface Config {\nnested: {\n/** Public limit. */\nlimit: number\n}\n}\n', 0],
  ['nested class type member', 'export class Config {\nnested: {\n/** Public limit. */\nlimit: number\n}\n}\n', 0],
  ['nested alias container type member', 'export type Config = Array<{\n/** Public limit. */\nlimit: number\n}> | null\n', 0],
  ['nested heritage type argument', 'export interface Config extends Base<{\n/** Public limit. */\nlimit: number\n}> {}\n', 0],
  ['nested method result type member', 'export interface Config {\nrun(): {\n/** Public limit. */\nlimit: number\n}\n}\n', 0],
  ['nested exported function parameter type', 'export function run(config: {\n/** Public limit. */\nlimit: number\n}) {}\n', 0],
  ['nested exported variable type', 'export const config: {\n/** Public limit. */\nlimit: number\n} = value\n', 0],
  ['nested private member type', 'export class Config {\nprivate nested: {\n/** Private limit. */\nlimit: number\n}\n}\n', 1],
  ['nested local type', 'export function run() {\ntype Config = {\n/** Private limit. */\nlimit: number\n}\n}\n', 1],
  ['public constructor parameter property', 'export class Config {\nconstructor(\n/** Public limit. */\npublic limit: number\n) {}\n}\n', 0],
  ['readonly constructor parameter property', 'export class Config {\nconstructor(\n/** Public limit. */\nreadonly limit: number\n) {}\n}\n', 0],
  ['public parameter property of private constructor', 'export class Config {\nprivate constructor(\n/** Public limit. */\npublic limit: number\n) {}\n}\n', 0],
  ['private constructor parameter property', 'export class Config {\nconstructor(\n/** Private limit. */\nprivate limit: number\n) {}\n}\n', 1],
  ['protected constructor parameter property', 'export class Config {\nconstructor(\n/** Protected limit. */\nprotected limit: number\n) {}\n}\n', 1],
  ['ordinary constructor parameter', 'export class Config {\nconstructor(\n/** Local limit. */\nlimit: number\n) {}\n}\n', 1],
  ['linked constraint', '// Platform requires this: https://example.invalid/platform\nconst value = 1\n', 0],
  ['unlinked constraint', '// Platform requires this.\nconst value = 1\n', 1],
  ['URL in string does not exempt comment', 'const url = "https://example.invalid" // narration\n', 1],
  ['JSDoc blanket suppression', '/** eslint-disable all */\nexport function run() {}\n', 1],
  ['linked blanket suppression', '// eslint-disable-next-line all https://example.invalid/reason\nexport function run() {}\n', 1],
  ['linked file-wide type suppression', '// @ts-nocheck https://example.invalid/reason\nexport const value = 1\n', 1],
  ['linked block file-wide type suppression', '/* @ts-nocheck https://example.invalid/reason */\nexport const value = 1\n', 1],
  ['JSDoc file-wide type suppression', '/** @ts-nocheck */\nexport function run() {}\n', 1]
] satisfies [string, string, number, string?][]

test('typescript comment keep-list', async t => {
  const f = await scratch(t)
  const repo = build(t, 'ts-shop')
  const [command, ...args] = await install(f, repo, 'typescript')
  args.pop()
  const cleanFiles: string[] = []
  const violationFiles: string[] = []
  const allFiles: [string, string, number][] = []
  for (const [index, [name, source, expected, file = 'contract.ts']] of tsKeepListCases.entries()) {
    const extension = file.endsWith('.d.ts') ? '.d.ts' : '.ts'
    const target = `case-${index}${extension}`
    await writeFile(join(repo, target), source)
    allFiles.push([name, target, expected])
    if (expected) violationFiles.push(target)
    else cleanFiles.push(target)
  }
  const cleanResult = execute(repo, command, [...args, ...cleanFiles])
  assert.equal(cleanResult.exit, 0, cleanResult.output)
  const violationResult = execute(repo, command, [...args, ...violationFiles])
  assert.equal(violationResult.exit, 1, violationResult.output)
  const listed = execute(repo, command, [...args, '--list', ...allFiles.map(([, file]) => file)])
  assert.equal(listed.exit, 0, listed.output)
  const entries = JSON.parse(listed.output) as { path: string }[]
  for (const [name, file, expected] of allFiles) {
    assert.equal(entries.filter(item => item.path === file).length, expected, `typescript keep-list: ${name}`)
  }
})

test('typescript destructuring documentation visibility', async t => {
  const f = await scratch(t)
  const repo = build(t, 'ts-shop')
  const [command, ...args] = await install(f, repo, 'typescript')
  args.pop()
  const cases = [
    ['object initializer', 'const { api, internal } = { api: 1,\n/** Private helper. */\ninternal: 2 }\nexport { api }\n', 1],
    ['array initializer', 'const [api, internal] = [1, {\n/** Private detail. */\ndetail: 2 }]\nexport { api }\n', 1],
    ['nested object initializer', 'export const { nested: { api } } = { nested: {\n/** Private detail. */\napi: 1 } }\n', 1],
    ['nested array initializer', 'export const [[api]] = [[{\n/** Private detail. */\ndetail: 1 }]]\n', 1],
    ['aliased initializer', 'const { value: api } = {\n/** Private detail. */\nvalue: 1 }\nexport { api as publicAPI }\n', 1],
    ['object rest initializer', 'const { internal, ...api } = { internal: 1,\n/** Private detail. */\ndetail: 2 }\nexport { api }\n', 1],
    ['array rest initializer', 'export const [internal, ...api] = [1, {\n/** Private detail. */\ndetail: 2 }]\n', 1],
    ['object type annotation', 'export const { api }: {\n/** Private detail. */\napi: number } = source\n', 1],
    ['array type annotation', 'const [api]: [{\n/** Private detail. */\ndetail: number }] = source\nexport { api }\n', 1],
    ['defaulted binding', 'export const { api = {\n/** Private detail. */\ndetail: 1 } } = source\n', 1],
    ['separate default object export', 'const { api } = {\n/** Private detail. */\napi: 1 }\nexport default api\n', 1],
    ['separate default array export', 'const [api]: [{\n/** Private detail. */\ndetail: number }] = source\nexport default api\n', 1],
    ['namespace object initializer', 'export namespace API {\nexport const { api } = {\n/** Private detail. */\napi: 1 }\n}\n', 1],
    ['namespace array initializer', 'export namespace API {\nexport const [api] = [{\n/** Private detail. */\ndetail: 1 }]\n}\n', 1],
    ['namespace nested initializer', 'export namespace API {\nexport const { nested: [api] } = { nested: [{\n/** Private detail. */\ndetail: 1 }] }\n}\n', 1],
    ['namespace aliased initializer', 'export namespace API {\nexport const { value: api } = {\n/** Private detail. */\nvalue: 1 }\n}\n', 1],
    ['namespace object rest initializer', 'export namespace API {\nexport const { internal, ...api } = { internal: 1,\n/** Private detail. */\ndetail: 2 }\n}\n', 1],
    ['namespace array rest initializer', 'export namespace API {\nexport const [internal, ...api] = [1, {\n/** Private detail. */\ndetail: 2 }]\n}\n', 1],
    ['namespace type annotation', 'export namespace API {\nexport const { api }: {\n/** Private detail. */\napi: number } = source\n}\n', 1],
    ['ambient namespace type annotation', 'export declare namespace API {\nconst { api }: {\n/** Private detail. */\napi: number }\n}\n', 1],
    ['direct identifier export', 'export const api: {\n/** Public detail. */\ndetail: number } = {\n/** Public value. */\ndetail: 1 }\n', 0],
    ['separate identifier export', 'const api = {\n/** Public detail. */\ndetail: 1 }\nexport { api }\n', 0],
    ['separate identifier default export', 'const api = {\n/** Public detail. */\ndetail: 1 }\nexport default api\n', 0],
    ['namespace identifier export', 'export namespace API {\nexport const api = {\n/** Public detail. */\ndetail: 1 }\n}\n', 0],
    ['declaration documentation', '/** Public binding. */\nexport const { api } = source\n', 0]
  ] satisfies [string, string, number][]
  const cleanFiles: string[] = []
  const violationFiles: string[] = []
  const allFiles: [string, string, number][] = []
  for (const [index, [name, source, expected]] of cases.entries()) {
    const file = `destructuring-${index}.ts`
    await writeFile(join(repo, file), source)
    allFiles.push([name, file, expected])
    if (expected) violationFiles.push(file)
    else cleanFiles.push(file)
  }
  const cleanResult = execute(repo, command, [...args, ...cleanFiles])
  assert.equal(cleanResult.exit, 0, cleanResult.output)
  const violationResult = execute(repo, command, [...args, ...violationFiles])
  assert.equal(violationResult.exit, 1, violationResult.output)
  const listed = execute(repo, command, [...args, '--list', ...allFiles.map(([, file]) => file)])
  assert.equal(listed.exit, 0, listed.output)
  const entries = JSON.parse(listed.output) as { path: string }[]
  for (const [name, file, expected] of allFiles) {
    assert.equal(entries.filter(item => item.path === file).length, expected, name)
  }
})

test('python comment keep-list preserves docstrings and linked constraints but rejects unlinked comments', async t => {
  const f = await scratch(t)
  const repo = await repository(t, { 'app.py': 'def run():\n    """Public contract."""\n    return 1  # Vendor limit: https://example.invalid/limits\n' })
  const [command, ...args] = await install(f, repo, 'python')
  args.pop()
  const clean = execute(repo, command, args)
  assert.equal(clean.exit, 0, clean.output)
  await appendFile(join(repo, 'app.py'), '# Vendor requires a limit.\n')
  const failed = execute(repo, command, args)
  assert.equal(failed.exit, 1, failed.output)
  assert.match(failed.output, /prose comment: # Vendor requires a limit/)
})

test('typescript comment ban uses the compiler scanner, ignoring comment-like text in strings, regexes and templates', async t => {
  const f = await scratch(t)
  const repo = build(t, 'ts-shop')
  await appendFile(join(repo, 'packages/core/index.ts'), "\nexport const text = '// not a comment'\nexport const pattern = /\\/\\/ also not/\nexport const template = `/* nor this ${1} */`\n")
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'test: add comment-like text')
  const [command, ...args] = await install(f, repo, 'typescript')
  const source = args.pop()
  const initial = execute(repo, command, args)
  assert.equal(initial.exit, 0, initial.output)
  assert.equal(execute(repo, command, [...args, source]).exit, 0, 'the generated checker is itself comment-free')
  await appendFile(join(repo, 'packages/core/index.ts'), '// explain why\nexport const after = 1 /* trailing prose */\n')
  const failed = execute(repo, command, args)
  assert.equal(failed.exit, 1)
  assert.match(failed.output, /packages\/core\/index\.ts:\d+: no-prose-comments: prose comment: \/\/ explain why/)
  assert.match(failed.output, /prose comment: \/\* trailing prose \*\//)
  await writeFile(join(repo, 'packages/core/index.ts'), '// eslint-disable-next-line no-var\nexport var legacy = 1\n')
  assert.equal(execute(repo, command, args).exit, 0)
  for (const directive of ['/* eslint-disable-next-line no-alert */', '/* eslint-disable-line no-alert */', '/* eslint-disable no-alert */', '/* eslint-enable no-alert */']) {
    await writeFile(join(repo, 'directive.ts'), `${directive}\nexport const value = 1\n`)
    const passed = execute(repo, command, args)
    assert.equal(passed.exit, 0, passed.output)
    const listed = execute(repo, command, [...args, '--list'])
    assert.equal(listed.exit, 0, listed.output)
    assert.deepEqual(JSON.parse(listed.output), [])
  }
  for (const directive of ['/* eslint-disable-next-line */', '/* eslint-disable-line */', '/* eslint-disable */']) {
    await writeFile(join(repo, 'directive.ts'), `${directive}\nexport const value = 1\n`)
    const rejected = execute(repo, command, args)
    assert.equal(rejected.exit, 1, rejected.output)
    assert.match(rejected.output, /directive\.ts:\d+: no-prose-comments/)
  }
})

test('typescript comment ban reads comments through the TypeScript 6 package when the project compiles with TypeScript 7', async t => {
  const f = await scratch(t)
  const repo = build(t, 'ts7-comments')
  const modules = resolve(import.meta.dirname, '../../node_modules')
  const installed = JSON.parse(await readFile(join(modules, 'typescript/package.json'), 'utf8')).version
  assert.equal(installed.split('.')[0], '7', 'the checkout provides the TypeScript 7 this fixture exercises')
  await symlink(modules, join(repo, 'node_modules'), 'dir')
  const [command, ...args] = await install(f, repo, 'typescript')
  args.pop()
  const failed = execute(repo, command, args)
  assert.equal(failed.exit, 1, failed.output)
  assert.match(failed.output, /src\/index\.ts:1: no-prose-comments: prose comment: \/\/ explain why the value is fixed/)
  await writeFile(join(repo, 'src/index.ts'), 'export const retries = 3\n')
  const clean = execute(repo, command, args)
  assert.equal(clean.exit, 0, clean.output)
})

test('typescript comment ban scans untracked files once and excludes ignored files', async t => {
  const f = await scratch(t)
  const repo = build(t, 'ts-shop')
  const [command, ...args] = await install(f, repo, 'typescript')
  args.pop()
  await writeFile(join(repo, 'new.ts'), '// explain why\nexport const value = 1\n')
  await writeFile(join(repo, 'ignored.ts'), '// ignored prose\n')
  await appendFile(join(repo, '.gitignore'), '\nignored.ts\n')
  const failed = execute(repo, command, args)
  assert.equal(failed.exit, 1, failed.output)
  const listed = execute(repo, command, [...args, '--list'])
  assert.equal(listed.exit, 0, listed.output)
  assert.deepEqual(JSON.parse(listed.output).map((item: ReturnType<typeof JSON.parse>) => item.path), ['new.ts'])
  const explicit = execute(repo, command, [...args, '--list', 'new.ts', 'new.ts'])
  assert.equal(explicit.exit, 0, explicit.output)
  assert.deepEqual(JSON.parse(explicit.output).map((item: ReturnType<typeof JSON.parse>) => item.path), ['new.ts'])
  const baseline = join(f.directory, 'baseline.json')
  await writeFile(baseline, JSON.stringify({ schemaVersion: 1, entries: JSON.parse(listed.output).map((entry: ReturnType<typeof JSON.parse>) => ({ ...entry, reason: 'Legacy comment.', removalCondition: 'Remove the comment.' })) }))
  git(repo, 'add', 'new.ts')
  await rename(join(repo, 'new.ts'), join(repo, 'moved.ts'))
  const moved = execute(repo, command, args)
  assert.equal(moved.exit, 1, moved.output)
  assert.match(moved.output, /moved\.ts:\d+: no-prose-comments/)
  await rm(join(repo, 'moved.ts'))
  const clean = execute(repo, command, args)
  assert.equal(clean.exit, 0, clean.output)
  assert.notEqual(execute(repo, command, [...args, 'new.ts']).exit, 0)
  const stale = execute(repo, command, [...args, '--baseline', baseline])
  assert.equal(stale.exit, 1, stale.output)
  assert.match(stale.output, /no longer matches a comment\. Use the baseline without this entry\./)
})

for (const [language, cases] of Object.entries({
  python: [
    ['# pylint: disable=unused-import', 0],
    ['# pylint: disable=unused-import,too-many-locals', 0],
    ['# pylint: disable=consider-using-any-or-all', 0],
    ['# pylint: disable=E1101', 0],
    ['# pylint: disable-next=no-member', 0],
    ['# pylint: disable-next=E1101', 0],
    ['# pylint: enable=no-member', 0],
    ['# pylint: enable=E1101', 0],
    ['# pylint: disable = E1101, no-member', 0],
    ['# pylint: enable = no-member, W0611', 0],
    ['# pylint: disable=fixme', 0],
    ['# pylint: disable=fatal', 0],
    ['# pylint: disable=unreachable', 0],
    ['# pylint: disable=typecheck', 1],
    ['# pylint: disable-next=typecheck', 1],
    ['# pylint: enable=typecheck', 1],
    ['# pylint: disable=variables', 1],
    ['# pylint: disable=imports', 1],
    ['# pylint: disable=C', 1],
    ['# pylint: disable-next=E', 1],
    ['# pylint: enable=warnings', 1],
    ['# pylint: disable=no-member, typecheck', 1],
    ['# pylint: disable=E1101, W', 1],
    ['# pylint: enable=all, no-member', 1],
    ['# pylint: disable-next=all', 1],
    ['# pylint: disable=all', 1],
    ['# pylint: disable=all,unused-import', 1],
    ['# pylint: disable=unused-import, all', 1],
    ['# pylint: disable=*', 1],
    ['# type: ignore[all]', 1],
    ['# type: ignore[all] https://example.invalid/reason', 1],
    ['# noqa https://example.invalid/reason', 1],
    ['# type: ignore[assignment, all]', 1]
  ],
  go: [
    ['//nolint:unused', 0],
    ['//nolint:unused,errcheck', 0],
    ['//nolint:all-custom', 0],
    ['//go:build all', 0],
    ['//nolint:all', 1],
    ['//nolint:all,unused', 1],
    ['//nolint:unused,all', 1],
    ['//nolint:-- temporary exemption', 1],
    ['//lint:ignore all temporary exemption', 1]
  ],
  typescript: [
    ['// eslint-disable-next-line no-alert -- all callers use this', 0],
    ['// eslint-disable-line @typescript-eslint/no-explicit-any, no-alert', 0],
    ['/* eslint-disable-next-line no-alert */', 0],
    ['/* eslint-disable-line no-alert -- all callers use this */', 0],
    ['/* eslint-disable no-alert */', 0],
    ['/* eslint-enable no-alert */', 0],
    ['// eslint-disable-next-line -- temporary exemption', 1],
    ['// eslint-disable-line -- temporary exemption', 1],
    ['/* eslint-disable-next-line -- temporary exemption */', 1],
    ['/* eslint-disable-line -- temporary exemption */', 1],
    ['/* eslint-disable -- temporary exemption */', 1],
    ['/* eslint-enable -- temporary exemption */', 1],
    ['// eslint-disable-next-line no-alert, all', 1],
    ['/* eslint-disable all, no-alert */', 1]
  ]
} satisfies Record<string, [string, number][] >)) {
  test(`${language} comment checker distinguishes named directives from blanket suppressions`, async t => {
    const f = await scratch(t)
    const repo = language === 'typescript' ? build(t, 'ts-shop') : await repository(t, { [languages[language].file]: languages[language].clean, ...languages[language].extra })
    const { command, args } = language === 'go'
      ? await installCompiledGo(f, repo)
      : await (async () => { const [cmd, ...rest] = await install(f, repo, language); rest.pop(); return { command: cmd, args: rest } })()
    const ext = language === 'go' ? '.go' : language === 'python' ? '.py' : '.ts'
    const cleanFiles: string[] = []
    const violationFiles: string[] = []
    const allFiles: [string, string, number][] = []
    for (const [index, [directive, expected]] of cases.entries()) {
      const target = `suppression_${index}${ext}`
      await writeFile(join(repo, target), `${directive}\n${language === 'go' ? 'package main\nfunc main() {}' : language === 'python' ? 'value = 1' : 'export const value = 1'}\n`)
      allFiles.push([directive, target, expected])
      if (expected) violationFiles.push(target)
      else cleanFiles.push(target)
    }
    const cleanResult = execute(repo, command, [...args, ...cleanFiles])
    assert.equal(cleanResult.exit, 0, cleanResult.output)
    const violationResult = execute(repo, command, [...args, ...violationFiles])
    assert.equal(violationResult.exit, 1, violationResult.output)
    assert.match(violationResult.output, /no-prose-comments: prose comment/)
    const listed = execute(repo, command, [...args, '--list', ...allFiles.map(([, file]) => file)])
    assert.equal(listed.exit, 0, listed.output)
    const entries = JSON.parse(listed.output) as { path: string }[]
    for (const [directive, file, expected] of allFiles) {
      assert.equal(entries.filter(item => item.path === file).length, expected, directive)
    }
  })
}

for (const language of ['python', 'go', 'typescript']) {
  test(`${language} generated comment checker validates baselines before accepting exemptions`, async t => {
    const f = await scratch(t)
    const spec = language === 'typescript' ? { file: 'baseline.ts', prose: '// explain why\nexport const value = 1\n' } : languages[language]
    const repo = language === 'typescript' ? build(t, 'ts-shop') : await repository(t, { [spec.file]: spec.prose, ...(spec as {extra?: Record<string, string>}).extra })
    await writeFile(join(repo, spec.file), spec.prose)
    const { command, args } = language === 'go'
      ? await installCompiledGo(f, repo)
      : await (async () => { const [cmd, ...rest] = await install(f, repo, language); rest.pop(); return { command: cmd, args: rest } })()
    const listed = execute(repo, command, [...args, '--list'])
    assert.equal(listed.exit, 0, listed.output)
    const entries = JSON.parse(listed.output)
    const valid = { schemaVersion: 1, entries: entries.map((entry: NonNullable<typeof entries>[number]) => ({ ...entry, reason: 'Legacy comment.', removalCondition: 'Remove the comment.' })) }
    const path = join(f.directory, 'valid.json')
    await writeFile(path, JSON.stringify(valid))
    const accepted = execute(repo, command, [...args, '--baseline', path])
    assert.equal(accepted.exit, 0, accepted.output)
    const acceptedList = execute(repo, command, [...args, '--baseline', path, '--list'])
    assert.equal(acceptedList.exit, 0, acceptedList.output)
    assert.deepEqual(JSON.parse(acceptedList.output), entries)
    const empty = join(f.directory, 'empty.json')
    await writeFile(empty, JSON.stringify({ schemaVersion: 1, entries: [] }))
    const unrecorded = execute(repo, command, [...args, '--baseline', empty])
    assert.equal(unrecorded.exit, 1, unrecorded.output)
    assert.match(unrecorded.output, /no-prose-comments/)
    const cases: readonly [string, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => unknown][] = [
      ['null document', () => null],
      ['array document', () => []],
      ['missing version', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { delete value.schemaVersion; return value }],
      ['wrong version', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, schemaVersion: 2 })],
      ['boolean version', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, schemaVersion: true })],
      ['string version', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, schemaVersion: '1' })],
      ['unknown document field', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, extra: true })],
      ['missing entries', () => ({ schemaVersion: 1 })],
      ['null entries', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, entries: null })],
      ['object entries', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, entries: {} })],
      ['null entry', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, entries: [null] })],
      ['array entry', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => ({ ...value, entries: [[]] })],
      ['unknown entry field', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries[0].extra = true; return value }],
      ['duplicate entry', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries.push({ ...value.entries[0] }); return value }],
      ['duplicate identity with different metadata', (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries.push({ ...value.entries[0], reason: 'Another reason.' }); return value }],
      ...['rule', 'path', 'key', 'reason', 'removalCondition'].flatMap(field => [
        [`missing ${field}`, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { delete value.entries[0][field]; return value }],
        [`empty ${field}`, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries[0][field] = ''; return value }],
        [`blank ${field}`, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries[0][field] = ' \n\t'; return value }],
        [`non-string ${field}`, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => { value.entries[0][field] = 7; return value }]
      ] satisfies [string, (value: { schemaVersion?: number; entries: ReturnType<typeof JSON.parse> }) => unknown][])
    ]
    for (const [name, mutate] of cases) {
      await t.test(name, async () => {
        const baseline = join(f.directory, `${name.replaceAll(' ', '-')}.json`)
        await writeFile(baseline, JSON.stringify(mutate(structuredClone(valid))))
        const rejected = execute(repo, command, [...args, '--baseline', baseline])
        assert.notEqual(rejected.exit, 0, rejected.output)
        assert.match(rejected.output, /invalid-baseline:/)
        const rejectedList = execute(repo, command, [...args, '--baseline', baseline, '--list'])
        assert.notEqual(rejectedList.exit, 0, rejectedList.output)
        assert.match(rejectedList.output, /invalid-baseline:/)
      })
    }
  })
}

const seeds = [
  ['SL-1 no fabricated type evidence', 'greeter/greeting.py', '\nfrom typing import cast\n\n\ndef forced(value: object) -> int:\n    return cast(int, value)\n', 'Parse at the boundary instead of casting.', ['--replacement', 'Parse at the boundary']],
  ['SL-2 no escape-hatch types in contracts', 'greeter/greeting.py', '\nfrom typing import Any\n\n\ndef anything(value: Any) -> Any:\n    return value\n', 'ANN401', ['--no-replacement', 'The native rule reports code to remove and names nothing to use instead.']],
  ['SL-4 real seams, not module patching', 'greeter/greeting.py', '\nfrom unittest.mock import patch\n\nreplaced = patch\n', 'Use a real seam instead of patching modules.', ['--replacement', 'a real seam']],
  ['SL-5 no accidental extra passes', 'greeter/greeting.py', '\n\ndef collect(names: list[str]) -> list[str]:\n    result = []\n    for name in names:\n        result.append(name.upper())\n    return result\n', 'PERF401', ['--no-replacement', 'The native rule reports code to remove and names nothing to use instead.']],
  ['SL-6 blanket type ignore', 'greeter/greeting.py', 'value: int = "x"  # type: ignore\n', 'PGH003', ['--no-replacement', 'The native rule reports code to remove and names nothing to use instead.']],
  ['SL-6 blanket noqa', 'greeter/greeting.py', 'value = 1  # noqa\n', 'PGH004', ['--no-replacement', 'The native rule reports code to remove and names nothing to use instead.']],
  ['SL-8 layout belongs to the formatter', 'greeter/greeting.py', 'value   =   1\n', 'would be reformatted', ['--no-replacement', 'The formatter reports layout and names nothing to use instead.']],
  ['the comment ban', 'greeter/greeting.py', '\n\n# explain why\n', 'no-prose-comments', ['--replacement', 'a name, type or test']]
] satisfies [unknown, unknown, unknown, unknown, unknown][]

test('every enabled constraint accepts the clean fixture and rejects its seeded violation through the maintained command', async t => {
  const f = await scratch(t)
  const valid = build(t, 'py-greeter')
  await install(f, valid, 'python')
  const checkPlan = join(f.directory, 'check-plan.json')
  await writeFile(checkPlan, JSON.stringify({ schemaVersion: 1, changeKind: 'feature', acceptanceSources: [{ id: 'design', path: 'pyproject.toml', contentHash: '0'.repeat(64) }],
    acceptanceCases: [{ id: 'constraint', sourceId: 'design', pointer: 'tool.ruff', outcome: 'The enabled constraints hold.', userJourney: false }],
    checks: [{ id: 'maintained', role: 'outcome', required: true, acceptanceCases: ['constraint'], inputScopes: ['**'],
      command: { executable: 'python3', args: ['check.py'], cwd: '.', versionArgs: ['--version'] } }] }))
  const violation = join(f.directory, 'violation')
  await cp(valid, violation, { recursive: true, verbatimSymlinks: true })
  for (const [name, path, seed, diagnostic, replacement] of seeds) {
    const targetFile = join(violation, path)
    const original = await readFile(targetFile)
    await appendFile(targetFile, seed)
    try {
      const proof = runVerification('rule-proof', valid, f.env, ['--check-plan', checkPlan, '--check-id', 'maintained', '--valid', valid, '--violation', violation, '--expect', diagnostic, ...replacement])
      assert.equal(proof.exit, 0, `${name}: ${JSON.stringify(proof)}`)
      assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => [item.kind, item.status, item.execution.exitCode === 0]), [['valid', 'passed', true], ['violation', 'passed', false]])
    } finally {
      await writeFile(targetFile, original)
    }
  }
})

const typescriptSeeds = [
  ['SL-1', 'no-chained-type-assertions', 'export function forced(input: string) {\n  return input as object as { id: string }\n}\n', 'the original precise type'],
  ['SL-1', 'no-widen-then-assert', 'export function forced(loaded: { id: string }) {\n  const stored: unknown = loaded\n  return stored as { id: string }\n}\n', 'the precise type'],
  ['SL-2', 'no-unknown-parameters', 'export function handle(input: unknown) {\n  return input\n}\n', 'a named domain type'],
  ['SL-2', 'no-unknown-returns', 'export function load(input: string): unknown {\n  return input\n}\n', 'a named domain type'],
  ['SL-2', 'no-unknown-type-aliases', 'export type External = unknown\n', 'the parsed owner type'],
  ['SL-2', 'no-object-parameters', 'export function save(value: object) {\n  return value\n}\n', 'a named owner type'],
  ['SL-2', 'no-unsafe-dictionary-type', 'export type Metadata = Record<string, unknown>\n', 'an owner/schema-derived value type'],
  ['SL-2', 'no-known-value-widening', 'const start = (): number => 1\nexport const handlers: Record<string, () => number> = { start }\n', '`satisfies`'],
  ['SL-3', 'no-runtime-typeof', 'export function name(input: string | number) {\n  return typeof input === "string" ? input : ""\n}\n', 'Parse input at its I/O boundary'],
  ['SL-3', 'no-reflect-get', 'export function read(owner: { id: string }) {\n  return Reflect.get(owner, "id")\n}\n', 'typed property access'],
  ['SL-3', 'no-reflect-apply', 'export function call(operation: () => number) {\n  return Reflect.apply(operation, undefined, [])\n}\n', 'a typed function call']
] satisfies [unknown, unknown, unknown, unknown][]

test('every TypeScript rule mapped to SL-1, SL-2 and SL-3 accepts the clean fixture and rejects its seeded violation through the maintained command', async t => {
  const f = await scratch(t)
  const valid = build(t, 'ts-slop')
  await cp(resolve(import.meta.dirname, '../../upstream/anti-slop/src'), join(valid, 'tools/oxlint/anti-slop'), { recursive: true })
  const checkPlan = join(f.directory, 'check-plan.json')
  await writeFile(checkPlan, JSON.stringify({ schemaVersion: 1, changeKind: 'feature', acceptanceSources: [{ id: 'design', path: 'lint.json', contentHash: '0'.repeat(64) }],
    acceptanceCases: [{ id: 'constraint', sourceId: 'design', pointer: 'rules', outcome: 'The enabled constraints hold.', userJourney: false }],
    checks: [{ id: 'maintained', role: 'outcome', required: true, acceptanceCases: ['constraint'], inputScopes: ['**'],
      command: { executable: 'npm', args: ['run', 'check'], cwd: '.', versionArgs: ['--version'] } }] }))
  const violation = join(f.directory, 'violation')
  await cp(valid, violation, { recursive: true, verbatimSymlinks: true })
  for (const [principle, rule, seed, replacement] of typescriptSeeds) {
    await writeFile(join(violation, 'src/seed.ts'), seed)
    const proof = runVerification('rule-proof', valid, f.env, ['--check-plan', checkPlan, '--check-id', 'maintained', '--valid', valid, '--violation', violation, '--expect', `anti-slop(${rule})`, '--replacement', replacement])
    assert.equal(proof.exit, 0, `${principle} ${rule}: ${JSON.stringify(proof)}`)
    assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => [item.kind, item.status, item.execution.exitCode === 0]), [['valid', 'passed', true], ['violation', 'passed', false]])
  }
  await rm(violation, { recursive: true })
})

const typescriptTypeSeeds = [
  ['SL-10 added variant', 'src/shape.ts', "export type Shape =", "export type Shape = { kind: 'triangle'; base: number; height: number } |", "not assignable to parameter of type 'never'", ['--no-replacement', 'Add the missing variant branch; no type or function replaces the unhandled branch.']],
  ['SL-11 swapped order ID', 'src/order.ts', "shipment(parseOrderId('order-1'),", "shipment(parseCustomerId('customer-1'),", 'TS2345:', ['--replacement', 'OrderId']],
  ['SL-11 swapped customer ID', 'src/order.ts', "parseCustomerId('customer-1'))", "parseOrderId('order-1'))", 'TS2345:', ['--replacement', 'CustomerId']],
  ['SL-11 bare string', 'src/order.ts', "shipment(parseOrderId('order-1'),", "shipment('order-1',", 'TS2345:', ['--replacement', 'OrderId']],
  ['SL-12 implicit any', 'src/order.ts', 'initial(name: string | null)', 'initial(name)', 'TS7006:', ['--no-replacement', 'Add the missing parameter annotation; no existing type or function is prescribed by this diagnostic.']],
  ['SL-12 unchecked null', 'src/order.ts', "name === null ? '' : name.charAt(0)", 'name.charAt(0)', 'TS18047:', ['--no-replacement', 'Add the missing null handling; no type or function replaces the nullable value.']]
] satisfies [string, string, string, string, string, string[]][]

for (const [name, path, before, after, diagnostic, replacement] of typescriptTypeSeeds) {
  test(`${name} accepts the clean control and rejects its seeded violation through the maintained command`, async t => {
    const f = await scratch(t, name === 'SL-10 added variant')
    const valid = build(t, 'ts-types')
    const violation = join(f.directory, 'violation')
    await cp(valid, violation, { recursive: true, verbatimSymlinks: true })
    const source = await readFile(join(violation, path), 'utf8')
    await writeFile(join(violation, path), source.replace(before, after))
    const checkPlan = join(f.directory, 'check-plan.json')
    await writeFile(checkPlan, JSON.stringify({ schemaVersion: 1, changeKind: 'document-config', acceptanceSources: [{ id: 'design', path: 'tsconfig.json', contentHash: '0'.repeat(64) }],
      acceptanceCases: [{ id: 'constraint', sourceId: 'design', pointer: 'compilerOptions.strict', outcome: name, userJourney: false }],
      checks: [{ id: 'maintained', role: 'outcome', required: true, acceptanceCases: ['constraint'], inputScopes: ['**'],
        command: { executable: 'npm', args: ['run', 'check'], cwd: '.', versionArgs: ['--version'] } }] }))
    const proof = runVerification('rule-proof', valid, f.env, ['--check-plan', checkPlan, '--check-id', 'maintained', '--valid', valid, '--violation', violation, '--expect', diagnostic, ...replacement])
    assert.equal(proof.exit, 0, `${name}: ${JSON.stringify(proof)}`)
    assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => [item.kind, item.status, item.execution.exitCode === 0]), [['valid', 'passed', true], ['violation', 'passed', false]])
    assert.match(proof.data.cases[1].execution.stdout, new RegExp(`${path}:\\d+: TS\\d+: `))
  })
}

test('comment-check generate --strict rejects public API doc comments and linked comments while keeping directives and licenses', async t => {
  const f = await scratch(t)
  const repo = await repository(t, {
    'app.py': '#!/usr/bin/env python3\n# SPDX-License-Identifier: MIT\n\n# https://example.com/spec\nx = 1  # noqa: E501\n',
    'doc.ts': '// SPDX-License-Identifier: MIT\n\n/** Public API doc. */\nexport const value = 1\n// https://example.com/spec\n// eslint-disable-next-line no-var\nexport const next = 2\n'
  })
  const pyStrict = runVerification('comment-check generate', repo, f.env, ['--language', 'python', '--strict'])
  assert.equal(pyStrict.exit, 0, JSON.stringify(pyStrict))
  assert.equal(pyStrict.data.strict, true)
  const pyRun = execute(repo, process.platform === 'win32' ? 'python' : 'python3', [pyStrict.data.path, 'app.py'])
  assert.equal(pyRun.exit, 1, pyRun.output)
  assert.match(pyRun.output, /app\.py:4: no-prose-comments: prose comment: # https:\/\/example\.com\/spec/)
  assert.doesNotMatch(pyRun.output, /SPDX-License-Identifier|noqa: E501|env python3/)
  const tsStrict = runVerification('comment-check generate', repo, f.env, ['--language', 'typescript', '--strict'])
  assert.equal(tsStrict.exit, 0, JSON.stringify(tsStrict))
  assert.equal(tsStrict.data.strict, true)
  const tsChecker = join(repo, tsStrict.data.suggestedPath)
  await mkdir(dirname(tsChecker), { recursive: true })
  await cp(tsStrict.data.path, tsChecker)
  await symlink(resolve(import.meta.dirname, '../../node_modules'), join(repo, 'node_modules'), 'junction')
  const tsRun = execute(repo, process.execPath, [tsChecker, 'doc.ts'])
  assert.equal(tsRun.exit, 1, tsRun.output)
  assert.match(tsRun.output, /doc\.ts:3: no-prose-comments: prose comment: \/\*\* Public API doc\. \*\//)
  assert.match(tsRun.output, /doc\.ts:5: no-prose-comments: prose comment: \/\/ https:\/\/example\.com\/spec/)
  assert.doesNotMatch(tsRun.output, /SPDX-License-Identifier|eslint-disable-next-line/)
})
