#!/usr/bin/env node
import { accessSync, constants, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { askServer, documentedForm, installedE2E, launcherProblem, registrations, upwards, userPlaces } from "./doctor-mcp.mjs"
import { declarations, inspect, printable } from "./destinations.mjs"
import { ageOf, compareVersions, isVersion, maxAge, today, versionRead } from "./destinations/facts.mjs"
import { installedIn } from "./destinations/news.mjs"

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
const packagesByTool = { playwright: ["@playwright/test"], e2e: e2ePackages, tear: ["@anomaly/tear"] }
const webPackages = ["@e2e-dev/web"]
const tearBrowser = "@anomaly/tear-browser"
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
  let config = { version: 1 }
  // The error of the parser shows a piece of the text, which may be a secret.
  if (isFile(path)) try { config = JSON.parse(readFileSync(path, "utf8")) } catch { throw new Error("skills.config.json: broken JSON") }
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
  const { errors: wrong, declared } = declarations(ux.destinations, root)
  errors.push(...wrong)
  settings.destinations = declared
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

/** One line. The names and the texts of a project go through `printable`: they can carry anything. */
function report(level, message) {
  console.log(level.padEnd(7) + " " + printable(message))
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
    report("WARN", "catalog: " + candidates[0] + " does not exist; confirm the configured path or use /qa-workflow discover")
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

/** A folder and the ones above it, up to the root of the project. */
function between(dir, root) {
  const out = [dir]
  while (out.at(-1) !== root && dirname(out.at(-1)) !== out.at(-1)) out.push(dirname(out.at(-1)))
  return out.at(-1) === root ? out : [dir, root]
}

function setupHint(root, dir, packages, declared) {
  const manifest = otherPackage(dir)
  const locks = { pnpm: ["pnpm-lock.yaml"], yarn: ["yarn.lock"], bun: ["bun.lock", "bun.lockb"], npm: ["package-lock.json"] }
  const manager = (typeof manifest.packageManager === "string" ? manifest.packageManager.split("@")[0] : undefined) ??
    between(dir, root).map((folder) => Object.keys(locks).find((key) => locks[key].some((file) => isFile(join(folder, file))))).find(Boolean) ?? "npm"
  const install = declared ? manager + " install" :
    ({ npm: "npm install --save-dev", pnpm: "pnpm add -D", yarn: "yarn add --dev", bun: "bun add -d" }[manager] ?? "npm install --save-dev") + " " + packages.join(" ")
  return (declared ? "declared in package.json; " : "") + "in " + (relative(root, dir) || ".") + " run " + install
}

/** `absent` is what is not there: the package, when the tool has another name. */
function inspectDependency(label, tool, requirement, available, hint, absent = tool) {
  if (requirement === "disabled") return report("SKIP", label + ": disabled by configuration")
  if (available) return report("OK", label + ": " + tool + " is available")
  report(requirement === "required" ? "ERROR" : "WARN", label + ": " + absent + " is missing (" + requirement + "); " + hint)
}

// ---- the tools a project uses: agent skill, Node version, MCP server ----

/** Looks where the skills CLI writes and the harnesses read: the project, then the user. */
function findSkill(tool, folders) {
  const has = (dir) => isFile(join(dir, "skills", tool, "SKILL.md"))
  if (folders.some((dir) => [".agents", ".claude", ".codex", ".cursor", ".opencode", ".pi"].some((agent) => has(join(dir, agent))))) return "project"
  const user = userPlaces()
  const places = [...[".agents", ".claude", ".codex"].map((agent) => join(homedir(), agent)), ...[user.claude, user.codex, user.cursor, ...user.openCode, user.pi].map(({ dir }) => dir)]
  if (places.some(has)) return "user"
}

function inspectSkill(tool, folders, source) {
  const place = findSkill(tool, folders)
  if (place) report("OK", tool + " skill: installed (" + place + ")")
  else report("WARN", tool + " skill: not installed in the project or for the user; run npx skills add " + source + " -s " + tool + " (add -g for the user); a plugin that brings it is not checked")
}

const numbers = (version) => version.split(".").map(Number)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/** Whether a version is in an npm range; null when the range has a form this does not read. */
function inRange(version, range) {
  const mine = numbers(version.replace(/^v/, "").replace(/-.*$/, ""))
  let readable = true
  const accepted = range.split("||").map((part) => part.trim().replace(/^(\S+)\s+-\s+(\S+)$/, ">=$1 <=$2").replace(/(>=|<=|>|<|\^|~|=)\s+/g, "$1").split(/\s+/).every((rule) => {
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

/** The same for a package.json that is not the one of the project: a broken one says nothing. */
function otherPackage(dir) {
  try {
    const manifest = packageInfo(dir)
    return isRecord(manifest) ? manifest : {}
  } catch { return {} }
}

/** The folder of an installed package: from each folder, up to the top of its repository. */
function packageDir(name, dirs) {
  for (const dir of dirs) {
    const place = upwards(dir).map((folder) => join(folder, "node_modules", name)).find((path) => isFile(join(path, "package.json")))
    if (place && (name !== "e2e" || otherPackage(place).name === name)) return place
  }
}

/** The e2e package behind a program of that name on the PATH, or undefined: the name alone proves nothing. */
function packageOnPath(name, roots) {
  const command = findExecutable(name, roots)
  if (command) for (let dir = dirname(realpathSync(command)); dir !== dirname(dir); dir = dirname(dir)) if (otherPackage(dir).name === name) return dir
}

/** The folders of the project with a package.json, down to three levels: an app of a monorepo. */
function packageFolders(dir, depth = 3) {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  return entries.filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")).flatMap(({ name }) => {
    const path = join(dir, name)
    return [...(isFile(join(path, "package.json")) ? [path] : []), ...(depth > 1 ? packageFolders(path, depth - 1) : [])]
  })
}

function inspectNode(tool, range, level) {
  const accepted = inRange(process.version, range)
  if (accepted === null) report("INFO", "node: " + tool + " asks for Node " + range + "; compare it with " + process.version)
  else if (accepted) report("OK", "node: " + process.version + " is accepted by " + tool + " (" + range + ")")
  else report(level, "node: " + process.version + " is refused by " + tool + ", which asks for " + range + "; run nvm install --lts or mise use node@lts, then this check again")
}

const notKnown = (level) => (level === "ERROR" ? "WARN" : "INFO")

/** Reads the registrations; starts the server only when the user asked for it in this call. */
async function inspectServer(root, dirs, level, start) {
  const folders = [...new Set(dirs.flatMap(upwards))]
  const top = upwards(root).at(-1)
  const { found, unread } = registrations(root, folders)
  for (const place of unread) report(notKnown(level), "e2e mcp (" + place + "): not checked: this file cannot be read")
  if (!found.length && !unread.length)
    report(level, "e2e mcp: not registered in the project or for the user; run npx e2e init, or claude mcp add -s user e2e -- npx -y e2e mcp (other harnesses: references/e2e-exploration.md); a plugin that brings the server is not checked")
  const answers = new Map()
  for (const entry of found) {
    const say = (as, text) => report(as, "e2e mcp (" + entry.place + "): " + text)
    if (entry.off) { say(notKnown(level), "registered, and turned off in " + entry.off + "; not checked"); continue }
    const form = documentedForm(entry)
    if (!form) { say(notKnown(level), "registered with a command this check does not know; not checked"); continue }
    if (!start) { say("INFO", "registered; not started: " + form.text + ". To start it, when you trust this project (its own packages run), add --start-mcp to this check"); continue }
    const problem = launcherProblem(form.launcher, top)
    if (problem) { say(problem.isKnown ? level : notKnown(level), problem.text); continue }
    // The harness starts it in the folder of its file, or where the agent is.
    const cwd = entry.dir ?? dirs.find(installedE2E)
    const e2e = cwd && installedE2E(cwd)
    if (!e2e) { say(notKnown(level), "registered; not started: the e2e package is not installed for that folder, and this check downloads nothing"); continue }
    if (form.version && form.version !== e2e.version) { say(notKnown(level), "registered; not started: it asks for another version than the installed one, and this check downloads nothing"); continue }
    const key = JSON.stringify([e2e.program, form.options, cwd])
    if (!answers.has(key)) answers.set(key, await askServer({ program: e2e.program, options: form.options }, cwd, top))
    const { reason, left } = answers.get(key)
    if (left) say("WARN", "something it started did not end: process group " + left)
    if (reason === null) say("OK", "registered, and the installed e2e server answers")
    else if (entry.hasEnv) say(notKnown(level), "registered; not checked: the server " + reason + ", but this check does not pass the variables of the registration")
    else say(level, "registered, but the installed e2e server " + reason + "; its text is not shown here: run " + form.text + " in " + (relative(root, cwd) || ".") + " to see it")
  }
}

async function inspectCoverage(root, { config, requirement }) {
  if (requirement === "disabled") return report("SKIP", "coverage: disabled by configuration")
  const path = resolve(root, config)
  if (!isFile(path)) {
    const text = "coverage: " + config + " does not exist"
    if (requirement === "required") report("ERROR", text + " (required); run /qa-workflow coverage to adopt it")
    else report("INFO", text + "; /qa-workflow coverage adopts it")
    return
  }
  inspectNode("the coverage scripts", ">=22", requirement === "required" ? "ERROR" : "WARN")
  const { DataError, loadConfig } = await import("./coverage/config.mjs")
  try {
    const { sources, criteria, measures } = loadConfig(path)
    const map = criteria && "criteria with the map in " + printable(criteria.map) + " and " + criteria.layers.size + " layer(s); the command criteria of coverage.mjs compares them"
    if (measures) report("OK", "coverage: " + config + " is valid (" + sources.size + " sources" + (map ? ", and " + map : "") + ")")
    else report("OK", "coverage: " + config + " is valid; it measures nothing and has only " + map)
  } catch (error) {
    if (!(error instanceof DataError)) throw error
    for (const { field, message, fix } of error.problems) report("ERROR", "coverage: " + config + ": " + field + ": " + message + "; " + fix)
  }
}

/** Whether an installed package is older than the first version that works for a destination. */
function isOlder(dir, minimum) {
  if (dir === undefined || minimum === undefined) return false
  const { version } = otherPackage(dir)
  return isVersion(version) && compareVersions(version, minimum) < 0
}

/** The command that installs what is missing, in the package of the destination: the nearest package.json, or its own folder. */
function installCommand(root, folder, row, dirs) {
  const place = resolve(root, folder)
  const above = between(place, root)
  const dir = above.find((path) => isFile(join(path, "package.json"))) ?? place
  const missing = row.install.flatMap((spec) => {
    const [, name, version] = spec.match(/^(@?[^@]+)(?:@(.+))?$/)
    const found = packageDir(name, [...above, ...dirs])
    if (found === undefined || (version !== undefined && otherPackage(found).version !== version)) return [spec]
    // With its version: a name alone would keep the older one that the project declares.
    return isOlder(found, row.minimum?.[name]) ? [name + "@" + row.minimum[name]] : []
  })
  return missing.length ? setupHint(root, dir, missing, false) : undefined
}

function installStep(root, folder, row, dirs) {
  const command = installCommand(root, folder, row, dirs)
  const pinned = (row.exact ?? []).map((name) => { const spec = row.install.find((other) => other.startsWith(name + "@")); return spec ? name + " to exactly " + spec.slice(name.length + 1) : "the exact version of " + name })
  return (command ? command + ", then add its target to the e2e config" : "its packages are installed: add its target to the e2e config") + (pinned.length ? "; pin " + pinned.join(", ") : "")
}

/** One line for each place the product runs. A missing target never changes the exit code. */
function inspectDestinations(root, { destinations, interfaces, links, leftOut, mayRender, warnings }, dirs, isE2EOn) {
  const say = report
  for (const text of warnings) say("WARN", "destinations: " + text)
  if (links) say("INFO", "destinations: " + links + " links were not followed")
  if (leftOut) say("INFO", "destinations: " + leftOut + " more in folders of tests, examples, demos or reports were left out; declare in ux.destinations one that is a product")
  for (const { folder, file, field, name } of mayRender) say("WARN", "destinations: could not tell if there are pages in " + folder + ": " + name + " can send them (" + file + (field ? ", " + field : "") + "); declare web in ux.destinations with its path, or with applies: false and the reason")
  if (!destinations.length) return say("INFO", "destinations: none was recognised; the suggestions above assume a page. Declare what the project offers in ux.destinations")
  say("INFO", "destinations: a target is only a configuration, not proof of a test: compare what it opens with the destination; /qa-workflow plan proposes the tests for each one")
  for (const { file, by } of interfaces) say("INFO", "destinations: " + file + " is taken as the interface of the app of " + by + "; declare web in ux.destinations if it is also published as a page")
  for (const place of destinations) {
    const label = "destination " + place.id + " (" + place.folder + "): "
    const evidence = "; found by " + place.evidence.slice(0, 5).map(({ file, field }) => file + (field === undefined ? "" : " (" + field + ")")).join(", ") + (place.evidence.length > 5 ? " and " + (place.evidence.length - 5) + " more" : "") + (place.isAssumed ? "; the system is assumed, because the project does not declare which ones it is built for" : "")
    const fact = ({ sources }) => " [" + sources.map(({ url, read, package: name, version }) => url + ", " + name + " " + version + ", read on " + read).join("; ") + "]"
    if (place.status === "not applicable") say("SKIP", label + "declared not applicable: " + place.reason + evidence)
    else if (place.status === "no tool known") say(place.screen ? "WARN" : "INFO", label + "no tool of this skill drives it: " + place.why + "; use instead " + place.instead + fact(place) + evidence)
    else if (place.status === "has a target") {
      const used = place.tools.filter(({ id }) => place.targets.some((target) => target.driver === id))
      const old = used.filter((row) => Object.entries(row.minimum ?? {}).some(([name, minimum]) => isOlder(packageDir(name, [...between(resolve(root, place.folder), root), ...dirs]), minimum)))
      if (old.length) say("WARN", label + "the installed " + old[0].tool + " is older than " + Object.values(old[0].minimum)[0] + ", the first version that works there: " + installCommand(root, place.folder, old[0], dirs))
      say("OK", label + "has a target: " + place.targets.map(({ config, opens }) => config + " opens " + opens).filter((text, index, all) => all.indexOf(text) === index).join("; ") + "; " + used.map((row) => row.tool + ", from " + row.from + (row.stated ? "" : "; " + row.reach) + fact(row)).join("; ") + evidence)
    } else {
      const isUnknown = place.status === "could not tell"
      // One tool is enough: the first row of the matrix is the one to suggest.
      const [row] = place.tools
      const step = isE2EOn ? installStep(root, place.folder, row, dirs) : "the modes that use e2e are disabled or use another tool"
      say(isE2EOn ? "WARN" : "INFO", label + (isUnknown ? "could not tell whether a target opens it: " + place.doubts.join("; ") + "; if none does, " : "available, not configured: ") +
        row.tool + (row.experimental ? " (experimental)" : "") + ", from " + row.from + ": " + row.reach + "; " + step + fact(row) + evidence)
    }
  }
}

/** One line when the facts may be old. It uses no network: the command that does is only named. */
function inspectFacts(root, dirs) {
  const { oldest, days } = ageOf(today())
  const newer = [...installedIn(root, dirs.map((dir) => relative(root, dir) || "."))].filter(([name, { highest }]) => compareVersions(highest, versionRead(name)) > 0)
  const why = [...(days > maxAge ? ["they were read from " + oldest + " on, " + days + (days === 1 ? " day" : " days") + " ago"] : []), ...newer.map(([name, { highest }]) => "the project has " + name + " " + highest + ", and they are of " + versionRead(name))]
  if (why.length) report("INFO", "facts: what this check knows of the tools may be old: " + why.join("; ") + "; to see what is new, with the network: node " + JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), "destinations.mjs")) + " " + JSON.stringify(root) + " --news")
}

async function doctor(root, start) {
  if (!isDirectory(root)) throw new Error("project root is not a directory: " + root)
  const settings = loadSettings(root)
  inspectCatalog(root, settings.catalogRoot)
  const runnerRoot = resolve(root, settings.regression.root)
  const roots = [...new Set([runnerRoot, root])]
  const manifestDir = roots.find((dir) => isFile(join(dir, "package.json"))) ?? root
  const withTools = new Set(roots) // and the apps of a monorepo that have a tool
  const known = inspect(root, settings.destinations)
  const applied = known.destinations.filter(({ status }) => status !== "not applicable")
  // With nothing recognised there is no reason to leave the page out: the general suggestion stays.
  const hasPage = !known.destinations.length || known.mayRender.length > 0 || applied.some(({ id }) => id === "web" || id === "flutter-web")
  // Tear runs the page of an app too, not only a site.
  const hasInterface = hasPage || known.interfaces.length > 0
  const isDriven = ({ status }) => status !== "no tool known"
  const hasScreen = !known.destinations.length || known.mayRender.length > 0 || applied.some((place) => place.screen && isDriven(place))
  // With one package only for the page, or for the screen, the general lines name the same folder as its own line.
  const homeOf = (test) => {
    const homes = new Set(applied.filter(test).map(({ folder }) => between(resolve(root, folder), root).find((path) => isFile(join(path, "package.json"))) ?? resolve(root, folder)))
    return homes.size === 1 && manifestDir === root ? [...homes][0] : manifestDir
  }
  const pageDir = homeOf(({ id }) => id === "web" || id === "flutter-web")
  // Tear goes in the root; without a package there, in the only package with a page.
  const ofPages = new Set([...applied.filter(({ id }) => id === "web" || id === "flutter-web"), ...known.interfaces].map(({ folder }) => between(resolve(root, folder), root).find((path) => isFile(join(path, "package.json")))).filter(Boolean))
  const tearDir = !isFile(join(manifestDir, "package.json")) && ofPages.size === 1 ? [...ofPages][0] : manifestDir
  const inUse = new Map() // tool -> the strongest requirement of the enabled modes that use it

  for (const mode of Object.keys(defaults)) {
    const { tool, requirement } = settings[mode]
    if (requirement === "disabled") { report("SKIP", mode + ": disabled by configuration"); continue }
    if (tool === "session-browser") {
      report("INFO", mode + ": session-browser selected; verify the live browser in the agent session; a journey without a screen needs only the terminal")
      continue
    }
    const packages = hasPage ? packagesByTool[tool] : packagesByTool[tool].filter((name) => !webPackages.includes(name))
    const packageName = packages[0]
    const declares = (dir, name = packageName) => {
      const manifest = otherPackage(dir)
      return manifest.dependencies?.[name] || manifest.devDependencies?.[name]
    }
    const isReady = (dirs) => packageDir(packageName, dirs) !== undefined
    let available = isReady(roots) || (tool === "e2e" && packageOnPath(tool, roots) !== undefined)
    let declaringDir = roots.find((dir) => declares(dir))
    let places = ""
    if (!available && !declaringDir) {
      const inside = packageFolders(root).filter((dir) => !roots.includes(dir) && (isReady([dir]) || declares(dir)))
      const ready = inside.filter((dir) => isReady([dir]))
      available = ready.length > 0
      declaringDir = inside[0]
      if (available) places = " in " + ready.map((dir) => relative(root, dir)).join(", ")
      for (const dir of inside) withTools.add(dir)
    }
    const dirs = [...withTools]
    const configDir = dirs.find((dir) => ["ts", "js", "mts", "mjs", "cts", "cjs"].some((ext) => isFile(join(dir, tool + ".config." + ext))))
    const configHint = configDir ? "configuration exists under " + (relative(root, configDir) || ".") + "; " : ""
    const other = tool === "e2e" && !available && findExecutable(tool, roots) !== undefined
    if (other) report("WARN", mode + ": e2e not checked: the program of that name that was found is not known to be the e2e package; to install the package, " + setupHint(root, declaringDir ?? (tool === "tear" ? tearDir : pageDir), packages, Boolean(declaringDir)))
    else if (!available && !declaringDir && !configDir && requirement === "optional" && tool === "playwright" && !hasPage)
      report("INFO", mode + ": playwright drives pages, and no page was found; for each destination, see below")
    else if (!available && !declaringDir && !configDir && requirement === "optional" && mode === "exploration" && !hasScreen)
      report("INFO", mode + ": e2e explore needs a screen" + (applied.some(({ screen }) => screen) ? " that a tool drives, and none was found (see the destinations below)" : ", and none was found") + "; explore in the session's terminal (references/e2e-exploration.md#journeys-without-a-screen)")
    else inspectDependency(mode, tool + places, requirement, available, configHint + setupHint(root, declaringDir ?? (tool === "tear" ? tearDir : pageDir), packages, Boolean(declaringDir)), packageName)
    if (tool === "tear" && hasInterface) {
      // Beside Tear, where it is: a package of its own, that only the tests of a page need.
      const place = dirs.find((dir) => declares(dir, tearBrowser))
      const beside = place ?? declaringDir ?? dirs.find((dir) => isFile(join(dir, "node_modules", packageName, "package.json"))) ?? tearDir
      if (packageDir(tearBrowser, dirs) !== undefined) report("OK", mode + ": " + tearBrowser + " is available, for tests of a component in the browser")
      else report("INFO", mode + ": " + tearBrowser + " is not installed; it is optional, and only the tests of a component or of a page in the browser need it: " + setupHint(root, beside, [tearBrowser], place !== undefined) + tearBrowserHint)
    }
    const present = available || packageDir(packageName, dirs) !== undefined
    if ((tool === "e2e" || tool === "tear") && (present || declaringDir || configDir || requirement === "required"))
      inUse.set(tool, inUse.get(tool) === "required" ? "required" : requirement)
    const { heavyRuns, heavyRunsDeclared } = settings[mode]
    if (heavyRuns === "local") report("INFO", mode + ": heavy runs stay local (ux." + mode + ".heavyRuns); keep the fast gate per change")
    else if (heavyRuns === "ci") report("INFO", mode + ": heavy runs go to CI" + (heavyRunsDeclared ? " (ux." + mode + ".heavyRuns)" : " by default; set ux." + mode + ".heavyRuns to local if the developer prefers to run them locally"))
  }
  const dirs = [...withTools]
  const isE2EOn = ["walkthrough", "exploration", "regression"].some((mode) => settings[mode].requirement !== "disabled" && settings[mode].tool === "e2e")
  inspectDestinations(root, known, dirs, isE2EOn)
  inspectFacts(root, dirs)
  const folders = [...new Set(dirs.flatMap(upwards))]
  for (const [tool, requirement] of inUse) {
    inspectSkill(tool, folders, tool === "e2e" ? "e2e-inc/e2e" : "anomalyco/tear")
    const place = packageDir(tool === "e2e" ? "e2e" : "@anomaly/tear", dirs) ?? (tool === "e2e" ? packageOnPath(tool, roots) : undefined)
    const range = place && otherPackage(place).engines?.node
    if (range) inspectNode(tool, range, requirement === "required" ? "ERROR" : "WARN")
    if (tool === "tear") report("INFO", "tear mcp: the Tear CLI has no MCP server; there is none to register")
    else {
      const { walkthrough } = settings
      await inspectServer(root, dirs, walkthrough.tool === "e2e" && walkthrough.requirement === "required" ? "ERROR" : "WARN", start)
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
  // The option is of this call only: no file of the project can turn it on.
  const words = process.argv.slice(2).filter((word) => word !== "--start-mcp")
  if (words.length > 1 || words[0]?.startsWith("-")) throw new Error("Usage: node doctor.mjs [project-root] [--start-mcp]")
  await doctor(resolve(words[0] ?? process.cwd()), process.argv.slice(2).includes("--start-mcp"))
} catch (error) {
  const [first, ...others] = error.message.split("\n")
  report("ERROR", first)
  for (const line of others) console.log(printable(line))
}
