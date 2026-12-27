// Shared by the qa-workflow-coverage tests; it has no test of its own. Every
// project here is a real Git repository in a temporary folder, with the
// scripts copied into it as a consumer does, and every check goes through the
// command line of the copy.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const SKILL = join(dirname(fileURLToPath(import.meta.url)), "..", "skills/qa-workflow")
const COVERAGE = "tools/coverage/coverage.mjs"
const roots = []

export function cleanUp() {
  while (roots.length > 0) rmSync(roots.pop(), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

/** A process of the consumer: not a child of this test run, and with a home of its own. */
function envOf(root, extra = {}) {
  const env = { ...process.env, HOME: join(tmpdir(), "qa-workflow-coverage-no-home"), GIT_CONFIG_NOSYSTEM: "1", ...extra }
  for (const name of ["NODE_TEST_CONTEXT", "NODE_V8_COVERAGE", "NODE_OPTIONS", "COVERAGE_DIR", "XDG_CONFIG_HOME"]) if (extra[name] === undefined) delete env[name]
  return env
}

export function git(root, ...args) {
  const result = spawnSync("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0", ...args], { encoding: "utf8", env: envOf(root) })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

export function write(root, path, contents) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof contents === "string" ? contents : JSON.stringify(contents))
}

export function commit(root) {
  git(root, "add", "-A")
  git(root, "commit", "-qm", "change", "--allow-empty")
}

/** A project with the given files. The folder has a space and an accent on purpose. */
export function project(files, { example, within } = {}) {
  const base = mkdtempSync(join(tmpdir(), "qa-workflow-coverage-"))
  roots.push(base)
  // `within` puts the project in a folder of a larger repository.
  const root = join(base, "café one", within ?? ".")
  mkdirSync(root, { recursive: true })
  if (example) cpSync(join(SKILL, "templates/coverage/examples", example), root, { recursive: true })
  cpSync(join(SKILL, "scripts/coverage"), join(root, "tools/coverage"), { recursive: true })
  for (const name of readdirSync(join(SKILL, "templates/coverage"))) if (name.endsWith(".mjs")) cpSync(join(SKILL, "templates/coverage", name), join(root, "tools/coverage", name))
  for (const [path, contents] of Object.entries(files)) write(root, path, contents)
  git(join(base, "café one"), "init", "-q")
  commit(root)
  return root
}

/** The same, without waiting: two commands can run together. */
export function start(root, args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [COVERAGE, ...args], { cwd: root, env: envOf(root) })
    let all = ""
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { all += data })
    child.on("close", (status) => done({ status, all }))
  })
}

export function coverage(root, args, { env } = {}) {
  const result = spawnSync(process.execPath, [COVERAGE, ...args], { cwd: root, encoding: "utf8", env: envOf(root, env), timeout: 90_000, killSignal: "SIGTERM" })
  assert.equal(result.error, undefined)
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, all: result.stdout + result.stderr }
}

/** The report as a program reads it. */
export function report(root, ...args) {
  const result = coverage(root, ["report", "--json", ...args])
  return { ...JSON.parse(result.stdout), status: result.status }
}

/** Collects data already on disk, as a CI job does with the artifact of another one. */
export function collect(root, source, files, ...args) {
  const from = mkdtempSync(join(roots.at(-1), "data-"))
  for (const [path, contents] of Object.entries(files)) write(from, path, contents)
  const result = coverage(root, ["run", "--only", source, "--from", from, "--json", ...args])
  return { ...JSON.parse(result.stdout).sources[0], status: result.status }
}

export const readJson = (root, path) => JSON.parse(readFileSync(join(root, path), "utf8"))
