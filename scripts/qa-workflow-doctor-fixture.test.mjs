// Projects and a home folder of their own for the tests of /qa-workflow doctor.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const SKILL = join(dirname(fileURLToPath(import.meta.url)), "..", "skills/qa-workflow")
export const DOCTOR = join(SKILL, "scripts/doctor.mjs")
export const TOKEN = "sk-secret-of-the-user"
const roots = []
export function cleanUp() {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
}

/** `home/` and `bin/` are beside the project; a file that starts with #! can be run. */
export function fixture(files) {
  const base = mkdtempSync(join(tmpdir(), "qa-workflow-tools-"))
  roots.push(base)
  const root = join(base, "project")
  mkdirSync(root)
  mkdirSync(join(base, "home"))
  // Launchers that say when somebody runs them.
  const launchers = Object.fromEntries(["npx", "pnpm", "yarn", "bunx"].map((name) => [`bin/${name}`, `#!/bin/sh\ntouch "${base}/launched"\n`]))
  for (const [path, contents] of Object.entries({ ...launchers, ...files })) {
    const full = /^(home|bin)\//.test(path) ? join(base, path) : join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, typeof contents === "string" ? contents : JSON.stringify(contents))
    if (typeof contents === "string" && contents.startsWith("#!")) chmodSync(full, 0o755)
  }
  return root
}

/** The variables of the user: a token among them, and none of who runs the tests. */
export function envOf(root, extra = {}) {
  const env = { ...process.env, HOME: join(root, "../home"), PATH: `${join(root, "../bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, UX_FLOWS_MCP_TIMEOUT: "20", USER_TOKEN: TOKEN }
  for (const name of ["XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "PI_CODING_AGENT_DIR"]) delete env[name]
  return { ...env, ...extra }
}

export function doctor(root, { start = false, env = {} } = {}) {
  const result = spawnSync(process.execPath, [DOCTOR, root, ...(start ? ["--start-mcp"] : [])], { encoding: "utf8", env: envOf(root, env), timeout: 60_000 })
  assert.equal(result.stderr, "")
  return { status: result.status, text: result.stdout, about: (what) => result.stdout.split("\n").filter((line) => line.replace(/^\w+\s+/, "").startsWith(what)) }
}

export const e2e = (engine = ">=20") => ({ "node_modules/e2e/package.json": { name: "e2e", version: "1.2.3", bin: { e2e: "cli.mjs" }, engines: { node: engine } }, "package.json": { devDependencies: { e2e: "1.2.3" } } })
export const settings = (ux) => ({ "skills.config.json": { version: 1, ux } })
export const skill = (name, place = "") => ({ [`${place}.agents/skills/${name}/SKILL.md`]: "---\n---\n" })
export const isAlive = (pid) => {
  try { process.kill(pid, 0); return true } catch { return false }
}
