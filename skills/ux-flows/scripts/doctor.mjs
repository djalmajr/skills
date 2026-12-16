#!/usr/bin/env node
import { accessSync, constants, readFileSync, readdirSync, statSync } from "node:fs"
import { delimiter, isAbsolute, join, relative, resolve } from "node:path"

const defaults = {
  walkthrough: { tool: "session-browser", requirement: "required" },
  exploration: { tool: "e2e", requirement: "optional" },
  regression: { tool: "playwright", requirement: "optional", root: "e2e", heavyRuns: "ci" },
  races: { tool: "tear", requirement: "optional", heavyRuns: "ci" },
}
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

function executable(name, roots) {
  const dirs = [...roots.map((p) => join(p, "node_modules", ".bin")), ...(process.env.PATH ?? "").split(delimiter)]
  return dirs.filter(Boolean).some((dir) => {
    try {
      const path = join(dir, name)
      accessSync(path, constants.X_OK)
      return isFile(path)
    } catch { return false }
  })
}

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

function doctor(root) {
  if (!isDirectory(root)) throw new Error("project root is not a directory: " + root)
  const settings = loadSettings(root)
  inspectCatalog(root, settings.catalogRoot)
  const runnerRoot = resolve(root, settings.regression.root)
  const roots = [...new Set([runnerRoot, root])]
  const manifestDir = roots.find((dir) => isFile(join(dir, "package.json"))) ?? root
  const hasE2E = executable("e2e", roots)

  for (const mode of Object.keys(defaults)) {
    const { tool, requirement } = settings[mode]
    if (requirement === "disabled") { report("SKIP", mode + ": disabled by configuration"); continue }
    if (tool === "session-browser") {
      report("INFO", mode + ": session-browser selected; verify the live browser in the agent session")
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
    const { heavyRuns, heavyRunsDeclared } = settings[mode]
    if (heavyRuns === "local") report("INFO", mode + ": heavy runs stay local (ux." + mode + ".heavyRuns); keep the fast gate per change")
    else if (heavyRuns === "ci") report("INFO", mode + ": heavy runs go to CI" + (heavyRunsDeclared ? " (ux." + mode + ".heavyRuns)" : " by default; set ux." + mode + ".heavyRuns to local if the developer prefers to run them locally"))
  }
  for (const [index, item] of settings.requirements.entries()) {
    const name = item.command ?? item.file
    const available = item.command ? executable(name, roots) : isFile(resolve(root, name))
    const hint = item.hint ?? (item.command ? "install " + name + " or expose it on PATH" : "provide " + name)
    inspectDependency("requirement[" + index + "]", name, item.requirement, available, hint)
  }
  report("INFO", "Check the app, test data and browser in the session. For e2e MCP or exploration, also verify the selected MCP tools or model.")
}

try {
  if (process.argv.length > 3) throw new Error("Usage: node doctor.mjs [project-root]")
  doctor(resolve(process.argv[2] ?? process.cwd()))
} catch (error) {
  report("ERROR", error.message)
}
