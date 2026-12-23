#!/usr/bin/env node
import { spawn } from "node:child_process"
import { accessSync, constants, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path"

const defaults = {
  walkthrough: { tool: "session-browser", requirement: "required" },
  exploration: { tool: "e2e", requirement: "optional" },
  regression: { tool: "playwright", requirement: "optional", root: "e2e", heavyRuns: "ci" },
  races: { tool: "tear", requirement: "optional", heavyRuns: "ci" },
}
const coverageDefaults = { config: "coverage.config.json", requirement: "optional" }
const heavyRunPlaces = ["ci", "local"]
const toolsByMode = {
  walkthrough: ["session-browser", "e2e"],
  exploration: ["e2e"],
  regression: ["playwright", "e2e"],
  races: ["tear"],
}
const e2ePackages = ["e2e", "@e2e-dev/web", "ai", "@ai-sdk/openai-compatible"]
const packagesByTool = { playwright: ["@playwright/test"], e2e: e2ePackages, tear: ["@anomaly/tear", "@anomaly/tear-browser"] }
const tearBrowserHint = "; then install the headless Chromium for the playwright-core version that @anomaly/tear-browser pins in its package.json: npx playwright-core@<that version> install chromium-headless-shell (without the version, it installs the project's own Playwright build)"
const levels = ["required", "optional", "disabled"]
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
const isDirectory = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory()
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile()

function projectPath(value) {
  return typeof value === "string" && value.trim() !== "" && !value.includes("\0") &&
    !isAbsolute(value) && !value.split(/[\\/]/).includes("..")
}

function loadSettings(root) {
  const path = join(root, "skills.config.json")
  const config = isFile(path) ? JSON.parse(readFileSync(path, "utf8")) : { version: 1 }
  if (!isRecord(config)) throw new Error("skills.config.json must contain an object")
  const errors = []
  if (config.version !== 1) errors.push("skills.config.json.version must be 1")
  const ux = config.ux === undefined ? {} : config.ux
  if (!isRecord(ux)) throw new Error("skills.config.json.ux must contain an object")
  const settings = { catalogRoot: ux.catalogRoot, requirements: ux.requirements ?? [] }
  if (ux.catalogRoot !== undefined && !projectPath(ux.catalogRoot))
    errors.push("ux.catalogRoot must be a non-empty project-relative path")

  for (const [mode, preset] of Object.entries(defaults)) {
    const declared = ux[mode] === undefined ? {} : ux[mode]
    if (!isRecord(declared)) {
      errors.push("ux." + mode + " must contain an object")
      continue
    }
    const setting = { ...preset, ...declared }
    if (!toolsByMode[mode].includes(setting.tool)) errors.push("unsupported tool in ux." + mode)
    if (!levels.includes(setting.requirement)) errors.push("ux." + mode + ".requirement must be required, optional, or disabled")
    if (mode === "regression" && !projectPath(setting.root)) errors.push("ux.regression.root must be a non-empty project-relative path")
    if ("heavyRuns" in declared && !("heavyRuns" in preset)) errors.push("ux." + mode + ".heavyRuns is only valid for regression and races")
    else if ("heavyRuns" in preset && !heavyRunPlaces.includes(setting.heavyRuns)) errors.push("ux." + mode + ".heavyRuns must be ci or local")
    if ("heavyRuns" in preset) setting.heavyRunsDeclared = "heavyRuns" in declared
    settings[mode] = setting
  }

  const coverage = ux.coverage === undefined ? {} : ux.coverage
  if (!isRecord(coverage)) errors.push("ux.coverage must contain an object")
  else {
    settings.coverage = { ...coverageDefaults, ...coverage }
    if (!projectPath(settings.coverage.config)) errors.push("ux.coverage.config must be a non-empty project-relative path")
    if (!levels.includes(settings.coverage.requirement)) errors.push("ux.coverage.requirement must be required, optional, or disabled")
  }

  if (!Array.isArray(settings.requirements) || ux.requirements === null) {
    errors.push("ux.requirements must be an array")
  } else {
    for (const [index, item] of settings.requirements.entries()) {
      const label = "ux.requirements[" + index + "]"
      if (!isRecord(item)) { errors.push(label + " must contain an object"); continue }
      if (("command" in item) === ("file" in item)) errors.push(label + " needs exactly one command or file")
      if ("command" in item && (typeof item.command !== "string" || !/^[a-zA-Z0-9_+][\w.+-]*$/.test(item.command)))
        errors.push(label + ".command must be a bare executable name")
      if ("file" in item && !projectPath(item.file)) errors.push(label + ".file must be a non-empty project-relative path")
      if (!["required", "optional"].includes(item.requirement)) errors.push(label + ".requirement must be required or optional")
      if ("hint" in item && typeof item.hint !== "string") errors.push(label + ".hint must be a string")
    }
  }
  if (errors.length) throw new Error(errors.join("\n"))
  return settings
}

function flowFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return flowFiles(path)
    return entry.isFile() && entry.name.endsWith(".md") ? [path] : []
  })
}

function report(level, message) {
  console.log(level.padEnd(7) + " " + message)
  if (level === "ERROR") process.exitCode = 1
}

function inspectCatalog(root, catalogRoot) {
  const conventions = ["docs/ux/flows", "docs/e2e/flows", "e2e/flows"]
  const candidates = catalogRoot ? [join(catalogRoot, "flows")] : conventions.filter((p) => isDirectory(join(root, p)))
  if (candidates.length > 1) {
    report("ERROR", "catalog is ambiguous (" + candidates.join(", ") + "), set ux.catalogRoot in skills.config.json")
    return
  }
  if (!candidates.length) {
    report("INFO", "catalog: no existing convention found; new projects use docs/ux/flows")
    return
  }
  const dir = resolve(root, candidates[0])
  if (!isDirectory(dir)) {
    report("WARN", "catalog: " + candidates[0] + " does not exist; confirm the configured path or use /ux-flows discover")
    return
  }
  const ids = new Map()
  const files = flowFiles(dir).sort()
  for (const path of files) {
    const header = readFileSync(path, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] ?? ""
    const id = header.match(/^id:[ \t]*(["']?)([a-z0-9]+(?:-[a-z0-9]+)*)\1[ \t]*(?:#.*)?\r?$/m)?.[2]
    if (!id) report("ERROR", "missing or invalid frontmatter id: " + relative(root, path))
    else {
      if (!ids.has(id)) ids.set(id, [])
      ids.get(id).push(relative(root, path))
    }
  }
  for (const [id, paths] of ids) {
    if (paths.length > 1) report("ERROR", "duplicate flow id " + id + ": " + paths.join(", "))
  }
  report("INFO", "catalog: " + candidates[0] + " (" + files.length + " flows)")
}

function findExecutable(name, roots) {
  const dirs = [...roots.map((p) => join(p, "node_modules", ".bin")), ...(process.env.PATH ?? "").split(delimiter)]
  return dirs.filter(Boolean).map((dir) => join(dir, name)).find((path) => {
    try {
      accessSync(path, constants.X_OK)
      return isFile(path)
    } catch { return false }
  })
}

const executable = (name, roots) => findExecutable(name, roots) !== undefined

function packageInfo(dir) {
  const path = join(dir, "package.json")
  return isFile(path) ? JSON.parse(readFileSync(path, "utf8")) : {}
}

function setupHint(root, dir, packages, declared) {
  const manifest = packageInfo(dir)
  const locks = { pnpm: ["pnpm-lock.yaml"], yarn: ["yarn.lock"], bun: ["bun.lock", "bun.lockb"], npm: ["package-lock.json"] }
  const manager = manifest.packageManager?.split("@")[0] ??
    Object.keys(locks).find((key) => locks[key].some((file) => isFile(join(dir, file)) || isFile(join(root, file)))) ?? "npm"
  const install = declared ? manager + " install" :
    ({ npm: "npm install --save-dev", pnpm: "pnpm add -D", yarn: "yarn add --dev", bun: "bun add -d" }[manager] ?? "npm install --save-dev") + " " + packages.join(" ")
  return (declared ? "declared in package.json; " : "") + "in " + (relative(root, dir) || ".") + " run " + install
}

function inspectDependency(label, tool, requirement, available, hint) {
  if (requirement === "disabled") return report("SKIP", label + ": disabled by configuration")
  if (available) return report("OK", label + ": " + tool + " is available")
  report(requirement === "required" ? "ERROR" : "WARN", label + ": " + tool + " is missing (" + requirement + "); " + hint)
}

// ---- the tools a project uses: agent skill, Node version, MCP server ----

/** Looks where the skills CLI writes: the project, then the user. */
function findSkill(name, roots) {
  const places = [...roots.map((dir) => ["project", dir]), ["user", homedir()]]
  return places.find(([, dir]) => [".agents", ".claude", ".codex"].some((agent) => isFile(join(dir, agent, "skills", name, "SKILL.md"))))?.[0]
}

function inspectSkill(tool, roots, source) {
  const place = findSkill(tool, roots)
  if (place) report("OK", tool + " skill: installed (" + place + ")")
  else report("WARN", tool + " skill: not installed in the project or for the user; run npx skills add " + source + " -s " + tool + " (add -g for the user)")
}

const numbers = (version) => version.split(".").map(Number)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/** Whether a version is in an npm range; null when the range has a form this does not read. */
function inRange(version, range) {
  const mine = numbers(version.replace(/^v/, "").replace(/-.*$/, ""))
  let readable = true
  const accepted = range.split("||").map((part) => part.trim().replace(/(>=|<=|>|<|\^|~|=)\s+/g, "$1").split(/\s+/).every((rule) => {
    if (rule === "" || rule === "*") return true
    const m = rule.match(/^(>=|<=|>|<|\^|~|=)?v?(\d+)(?:\.(\d+|x))?(?:\.(\d+|x))?$/)
    if (!m) { readable = false; return false }
    const fixed = [m[2], m[3], m[4]].filter((n) => n !== undefined && n !== "x").map(Number)
    const base = [...fixed, 0, 0].slice(0, 3)
    const order = compare(mine, base)
    if (m[1] === ">=") return order >= 0
    if (m[1] === "<") return order < 0
    // Without all its parts, a version stands for every one that starts with it.
    const next = fixed.length === 3 ? null : fixed.length === 2 ? [base[0], base[1] + 1, 0] : [base[0] + 1, 0, 0]
    if (m[1] === ">") return next ? compare(mine, next) >= 0 : order > 0
    if (m[1] === "<=") return next ? compare(mine, next) < 0 : order <= 0
    if (m[1] === "^" && base[0] > 0) return order >= 0 && mine[0] === base[0]
    if (m[1] === "^" || m[1] === "~") return order >= 0 && mine[0] === base[0] && (fixed.length === 1 || mine[1] === base[1])
    return next ? order >= 0 && compare(mine, next) < 0 : order === 0
  }))
  return readable ? accepted.some(Boolean) : null
}

/** The Node range the installed package declares, or undefined. */
function nodeRange(name, roots) {
  const dirs = roots.map((dir) => join(dir, "node_modules", name))
  const command = findExecutable(name, roots)
  if (command) for (let dir = dirname(realpathSync(command)); dir !== dirname(dir); dir = dirname(dir)) dirs.push(dir)
  for (const dir of dirs) {
    const manifest = packageInfo(dir)
    if (manifest.name === name || (manifest.engines && dir.endsWith(name))) return manifest.engines?.node
  }
}

function inspectNode(tool, range, level) {
  const accepted = inRange(process.version, range)
  if (accepted === null) report("INFO", "node: " + tool + " asks for Node " + range + "; compare it with " + process.version)
  else if (accepted) report("OK", "node: " + process.version + " is accepted by " + tool + " (" + range + ")")
  else report(level, "node: " + process.version + " is refused by " + tool + ", which asks for " + range + "; run nvm install --lts or mise use node@lts, then this check again")
}

function readJson(path) {
  if (!isFile(path)) return undefined
  try {
    return JSON.parse(readFileSync(path, "utf8"))
  } catch {
    report("INFO", "e2e mcp: " + path.replace(homedir(), "~") + " is not plain JSON and was not read")
  }
}

/** The e2e table of a Codex file: only command, args, env and enabled. */
function readCodex(path) {
  if (!isFile(path)) return undefined
  const tables = readFileSync(path, "utf8").split(/^(?=[ \t]*\[)/m)
  const table = (name) => tables.find((text) => text.replace(/["']/g, "").trimStart().startsWith("[" + name + "]"))
  const text = table("mcp_servers.e2e")
  if (!text) return undefined
  const strings = (source) => [...source.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g)].map((m) => (m[1] === undefined ? m[2] : JSON.parse('"' + m[1] + '"')))
  const pairs = (source) => Object.fromEntries([...source.matchAll(/["']?([\w-]+)["']?\s*=\s*("(?:\\.|[^"\\])*"|'[^']*')/g)].map((m) => [m[1], strings(m[2])[0]]))
  const args = text.match(/^[ \t]*args\s*=\s*\[((?:"(?:\\.|[^"\\])*"|'[^']*'|[^\]"'])*)\]/m)?.[1] ?? ""
  return {
    command: pairs(text.match(/^[ \t]*command\s*=.*$/m)?.[0] ?? "").command,
    args: strings(args),
    env: { ...pairs(text.match(/^[ \t]*env\s*=\s*\{(.*)\}/m)?.[1] ?? ""), ...pairs((table("mcp_servers.e2e.env") ?? "").replace(/^.*\n/, "")) },
    enabled: !/^[ \t]*enabled\s*=\s*false/m.test(text),
  }
}

/** Every place where a harness registers the e2e server, with what it starts. */
function registrations(root) {
  const home = homedir()
  const claude = readJson(join(home, ".claude.json"))
  const openCode = (path) => {
    const entry = readJson(path)?.mcp?.e2e
    return isRecord(entry) && Array.isArray(entry.command) ? { command: entry.command[0], args: entry.command.slice(1), env: entry.environment, enabled: entry.enabled } : entry
  }
  return [
    [".mcp.json", readJson(join(root, ".mcp.json"))?.mcpServers?.e2e],
    ["opencode.json", openCode(join(root, "opencode.json"))],
    [".codex/config.toml", readCodex(join(root, ".codex/config.toml"))],
    ["~/.claude.json", claude?.mcpServers?.e2e ?? claude?.projects?.[root]?.mcpServers?.e2e],
    ["~/.codex/config.toml", readCodex(join(home, ".codex/config.toml"))],
    ["~/.config/opencode/opencode.json", openCode(join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"), "opencode/opencode.json"))],
    ["~/.pi/agent/mcp.json", readJson(join(home, ".pi/agent/mcp.json"))?.mcpServers?.e2e],
  ].filter(([, entry]) => isRecord(entry) && entry.enabled !== false && entry.disabled !== true)
    .map(([place, entry]) => ({ place, command: entry.command, args: entry.args ?? [], env: isRecord(entry.env) ? entry.env : {} }))
}

const launchers = ["npx", "npm", "pnpm", "pnpx", "yarn", "bun", "bunx", "node", "e2e", "mise", "asdf", "fnm", "volta"]

/** Only the e2e server is started: a project file may name any other program. */
function isE2EServer({ command, args }) {
  if (typeof command !== "string" || !Array.isArray(args) || !args.every((arg) => typeof arg === "string")) return false
  const isE2E = (word) => /(?:^|\/)e2e(?:@[\w.^~-]+)?$/.test(word) || /(?:^|\/)node_modules\/e2e\//.test(word)
  return launchers.includes(basename(command)) && args.at(-1) === "mcp" && [command, ...args].some(isE2E)
}

/** Starts the server and asks for its name; resolves to null when it answers, else to the reason. */
function askServer({ command, args, env }, cwd) {
  const seconds = Number(process.env.UX_FLOWS_MCP_TIMEOUT) || 30
  return new Promise((done) => {
    // Without a yes in its arguments, npx installs nothing here.
    const child = spawn(command, args, { cwd, env: { ...process.env, npm_config_yes: "false", ...env }, stdio: "pipe", detached: process.platform !== "win32" })
    let out = ""
    let err = ""
    let finished = false
    // A launcher leaves the server as its child: end the group this call made.
    const stop = (signal) => {
      try { if (process.platform === "win32") child.kill(signal); else process.kill(-child.pid, signal) } catch { /* it already ended */ }
    }
    const finish = (reason) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      for (const stream of [child.stdin, child.stdout, child.stderr]) stream?.destroy()
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return done(reason)
      const force = setTimeout(() => stop("SIGKILL"), 2000)
      child.once("exit", () => { clearTimeout(force); done(reason) })
      stop("SIGTERM")
    }
    const timer = setTimeout(() => finish("did not answer in " + seconds + " s"), seconds * 1000)
    child.on("error", (error) => finish("did not start: " + error.message))
    child.on("close", (code) => finish("ended with exit " + code + " before it answered" + (err.trim() ? ": " + err.trim().split("\n")[0].slice(0, 200) : "")))
    child.stdin.on("error", () => {})
    child.stderr.on("data", (data) => { err += data })
    child.stdout.on("data", (data) => {
      out += data
      const lines = out.split("\n")
      out = lines.pop()
      for (const line of lines) {
        let answer
        try { answer = JSON.parse(line) } catch { continue }
        if (answer?.id === 1) return finish(isRecord(answer.result?.serverInfo) ? null : "answered with an error: " + String(answer.error?.message ?? "no serverInfo").slice(0, 200))
      }
    })
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ux-flows-doctor", version: "1" } } }) + "\n")
  })
}

async function inspectServer(root, level) {
  const found = registrations(root)
  if (!found.length) {
    report(level, "e2e mcp: not registered in the project or for the user; run npx e2e init, or claude mcp add -s user e2e -- npx -y e2e mcp (other harnesses: references/e2e-exploration.md)")
    return
  }
  const answers = new Map()
  for (const entry of found) {
    const where = "e2e mcp (" + entry.place + "): "
    if (!isE2EServer(entry)) {
      report(level, where + "its command is not one this check starts; expected npx e2e mcp; run npx e2e init to register it again")
      continue
    }
    const key = JSON.stringify([entry.command, entry.args, entry.env])
    if (!answers.has(key)) answers.set(key, await askServer(entry, root))
    const problem = answers.get(key)
    if (problem === null) report("OK", where + "registered, and it answers")
    else report(level, where + "registered, but it " + problem + "; run " + [entry.command, ...entry.args].join(" ") + " in the project to see why, then npx e2e init")
  }
}

async function inspectCoverage(root, { config, requirement }) {
  if (requirement === "disabled") return report("SKIP", "coverage: disabled by configuration")
  const path = resolve(root, config)
  if (!isFile(path)) {
    const text = "coverage: " + config + " does not exist"
    if (requirement === "required") report("ERROR", text + " (required); run /ux-flows coverage to adopt it")
    else report("INFO", text + "; /ux-flows coverage adopts it")
    return
  }
  inspectNode("the coverage scripts", ">=22", requirement === "required" ? "ERROR" : "WARN")
  const { DataError, loadConfig } = await import("./coverage/config.mjs")
  try {
    const { sources } = loadConfig(path)
    report("OK", "coverage: " + config + " is valid (" + sources.size + " sources)")
  } catch (error) {
    if (!(error instanceof DataError)) throw error
    for (const { field, message, fix } of error.problems) report("ERROR", "coverage: " + config + ": " + field + ": " + message + "; " + fix)
  }
}

async function doctor(root) {
  if (!isDirectory(root)) throw new Error("project root is not a directory: " + root)
  const settings = loadSettings(root)
  inspectCatalog(root, settings.catalogRoot)
  const runnerRoot = resolve(root, settings.regression.root)
  const roots = [...new Set([runnerRoot, root])]
  const manifestDir = roots.find((dir) => isFile(join(dir, "package.json"))) ?? root
  const hasE2E = executable("e2e", roots)
  const inUse = new Map() // tool -> the strongest requirement of the enabled modes that use it

  for (const mode of Object.keys(defaults)) {
    const { tool, requirement } = settings[mode]
    if (requirement === "disabled") { report("SKIP", mode + ": disabled by configuration"); continue }
    if (tool === "session-browser") {
      report("INFO", mode + ": session-browser selected; verify the live browser in the agent session; a journey without a screen needs only the terminal")
      continue
    }
    const packages = packagesByTool[tool]
    const packageName = packages[0]
    const installed = (name) => roots.some((dir) => isFile(join(dir, "node_modules", name, "package.json")))
    const available = tool === "e2e" ? hasE2E : tool === "tear" ? packages.every(installed) : installed(packageName)
    const declaringDir = roots.find((dir) => {
      const manifest = packageInfo(dir)
      return manifest.dependencies?.[packageName] || manifest.devDependencies?.[packageName]
    })
    const configDir = roots.find((dir) => ["ts", "js", "mts", "mjs", "cts", "cjs"].some((ext) => isFile(join(dir, tool + ".config." + ext))))
    const configHint = configDir ? "configuration exists under " + (relative(root, configDir) || ".") + "; " : ""
    const extraHint = tool === "tear" ? tearBrowserHint : ""
    inspectDependency(mode, tool, requirement, available, configHint + setupHint(root, declaringDir ?? manifestDir, packages, Boolean(declaringDir)) + extraHint)
    const present = available || packages.some(installed)
    if ((tool === "e2e" || tool === "tear") && (present || declaringDir || configDir || requirement === "required"))
      inUse.set(tool, inUse.get(tool) === "required" ? "required" : requirement)
    const { heavyRuns, heavyRunsDeclared } = settings[mode]
    if (heavyRuns === "local") report("INFO", mode + ": heavy runs stay local (ux." + mode + ".heavyRuns); keep the fast gate per change")
    else if (heavyRuns === "ci") report("INFO", mode + ": heavy runs go to CI" + (heavyRunsDeclared ? " (ux." + mode + ".heavyRuns)" : " by default; set ux." + mode + ".heavyRuns to local if the developer prefers to run them locally"))
  }
  for (const [tool, requirement] of inUse) {
    inspectSkill(tool, roots, tool === "e2e" ? "e2e-inc/e2e" : "anomalyco/tear")
    const range = nodeRange(tool === "e2e" ? "e2e" : "@anomaly/tear", roots)
    if (range) inspectNode(tool, range, requirement === "required" ? "ERROR" : "WARN")
    if (tool === "tear") report("INFO", "tear mcp: the Tear CLI has no MCP server; there is none to register")
    else {
      const { walkthrough } = settings
      await inspectServer(root, walkthrough.tool === "e2e" && walkthrough.requirement === "required" ? "ERROR" : "WARN")
    }
  }
  await inspectCoverage(root, settings.coverage)
  for (const [index, item] of settings.requirements.entries()) {
    const name = item.command ?? item.file
    const available = item.command ? executable(name, roots) : isFile(resolve(root, name))
    const hint = item.hint ?? (item.command ? "install " + name + " or expose it on PATH" : "provide " + name)
    inspectDependency("requirement[" + index + "]", name, item.requirement, available, hint)
  }
  report("INFO", "Check the app, test data and browser in the session. For exploration, also verify the model with e2e doctor --check-model.")
}

try {
  if (process.argv.length > 3) throw new Error("Usage: node doctor.mjs [project-root]")
  await doctor(resolve(process.argv[2] ?? process.cwd()))
} catch (error) {
  report("ERROR", error.message)
}
