#!/usr/bin/env node
// Where a project runs, which tool drives each destination and which kinds of test fit there.
// It reads files only and runs nothing of the project. Only --news uses the network.
import { closeSync, fstatSync, openSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { readConfig, readPlaywright } from "./destinations/code.mjs"
import { detect } from "./destinations/detect.mjs"
import { facts, kindTables, kindsFor, sourcesOf } from "./destinations/facts.mjs"
import { folderOf, follow, isAside, isInside, isRecord, isSample, nameOf, nearest, printable, scan } from "./destinations/scan.mjs"

export { printable }
const engines = [...new Map(facts.drivers.filter((row) => row.engine.package).map((row) => [row.engine.package, row.engine])).values()]
const maxConfigs = 200

/** Reads `ux.destinations`: what the project adds, and what it says that does not apply. */
export function declarations(value, root) {
  const errors = []
  const declared = []
  if (value === undefined) return { errors, declared }
  if (!Array.isArray(value)) return { errors: ["ux.destinations must be an array"], declared }
  const seen = new Set()
  for (const [index, item] of value.entries()) {
    const label = "ux.destinations[" + index + "]"
    const before = errors.length
    if (!isRecord(item)) { errors.push(label + " must contain an object"); continue }
    for (const key of Object.keys(item)) if (!["destination", "path", "applies", "reason"].includes(key)) errors.push(label + ": there is no field " + JSON.stringify(key) + "; use destination, path, applies and reason")
    if (typeof item.destination !== "string" || !Object.hasOwn(facts.destinations, item.destination))
      errors.push(label + ".destination: there is no destination " + JSON.stringify(item.destination) + "; use one of " + Object.keys(facts.destinations).join(", "))
    if ("applies" in item && typeof item.applies !== "boolean") errors.push(label + ".applies must be true or false")
    const hasReason = typeof item.reason === "string" && item.reason.trim() !== ""
    if (item.applies === false && !hasReason) errors.push(label + ".reason: say why " + item.destination + " does not apply")
    if (item.applies !== false && "reason" in item) errors.push(label + ".reason goes with applies: false")
    const folder = item.path === undefined ? undefined : follow(".", item.path)
    if (item.path !== undefined && (folder === undefined || item.path.trim() === "" || item.path.includes("\0"))) errors.push(label + ".path must be a non-empty project-relative path")
    else if (folder !== undefined && !statSync(join(root, folder), { throwIfNoEntry: false })?.isDirectory()) errors.push(label + ".path: there is no folder " + JSON.stringify(item.path) + " in the project")
    const key = item.destination + "\n" + (folder ?? "")
    if (seen.has(key)) errors.push(label + ": " + item.destination + " is declared twice")
    seen.add(key)
    if (errors.length === before) declared.push({ id: item.destination, folder, applies: item.applies !== false, reason: item.reason?.trim(), field: label })
  }
  return { errors: errors.map(printable), declared }
}

/** `ux.destinations` of skills.config.json. Its text is never shown: it may be of another file. */
function declaredIn(root) {
  const path = join(root, "skills.config.json")
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return []
  if (!realpathSync(path).startsWith(realpathSync(root) + sep)) throw new Error("skills.config.json is a link that leaves the project; it was not read")
  let config
  const handle = openSync(path, "r")
  try {
    if (fstatSync(handle).size > 2 * 1024 * 1024) throw new Error("skills.config.json has more than 2 MB")
    config = readFileSync(handle, "utf8")
  } finally { closeSync(handle) }
  try { config = JSON.parse(config) } catch { throw new Error("skills.config.json: broken JSON") }
  const { errors, declared } = declarations(config?.ux?.destinations, root)
  if (errors.length) throw new Error(errors.join("\n"))
  return declared
}

function readConfigs(project) {
  const configs = []
  for (const path of project.files) {
    const tool = nameOf(path).match(/^(e2e|playwright)(\.[\w-]+)*\.config\.[cm]?[jt]s$/)?.[1]
    if (!tool || isSample(path)) continue
    if (configs.length === maxConfigs) { project.warn("only the first " + maxConfigs + " test configs were read"); break }
    const text = project.text(path)
    const unread = { targets: [], doubts: [{ why: "it could not be read" }] }
    configs.push({ path, tool, ...(text === undefined ? unread : tool === "e2e" ? readConfig(text, engines) : readPlaywright(text)) })
  }
  return configs
}

const engineOf = ({ engine }) => engine.config ?? (engine.free ? "free" : engine.package + " " + (engine.platform ?? ""))
/** The folder, among these, that the app of a target names: the one its command starts, for example. */
function namedBy(target, folders) {
  for (const text of target.strings) {
    const path = follow(".", text.trim())
    const folder = path === undefined || path === "." ? undefined : nearest(path, folders)
    if (folder !== undefined && folder !== ".") return folder
  }
}

/**
 * What a config says about one destination and one row of the matrix. "Covered"
 * needs a target that can only be of this place: with another place that the same
 * engine could open, the target has to name the folder, or be inside it.
 */
function drives(config, row, place, folders) {
  const { engine, tool } = row
  const doubts = config.tool === (engine.config ?? "e2e") ? config.doubts.filter((doubt) => doubt.package === undefined || doubt.package === engine.package).map(({ why }) => why) : []
  const isAlone = folders.size === 1
  const home = nearest(folderOf(config.path), folders)
  const isHome = home === place.folder && home !== "."
  if (home !== undefined && home !== "." && !isHome) return { doubts: [] } // the config of another place
  let isCovered = false
  for (const target of config.targets) {
    if (engine.config ? config.tool !== engine.config : config.tool !== "e2e" || (engine.free ? !target.isFree : target.package !== engine.package)) continue
    if (engine.platform && target.platform === undefined) { doubts.push("the platform of its " + tool + " target could not be read"); continue }
    if (engine.platform && target.platform !== engine.platform) continue
    if (engine.export === "web" && !target.hasApp) { doubts.push("its " + tool + " target does not say which page it opens"); continue }
    const named = isAlone ? undefined : namedBy(target, folders)
    if (named !== undefined && named !== place.folder) continue
    if (isAlone || isHome || named === place.folder) isCovered = true
    else doubts.push("a target of " + tool + " exists, and which of " + [...folders].slice(0, 5).join(", ") + " it opens could not be told")
  }
  return { isCovered, doubts }
}

export function inspect(top, declared = [], limits) {
  const project = scan(top, limits)
  const asked = declared.map(({ folder }) => folder).filter((folder) => folder !== undefined && folder !== ".")
  const isLeft = (path) => isAside(path) && !asked.some((folder) => isInside(path, folder))
  const { destinations, interfaces, languages, mayRender } = detect({ ...project, files: project.files.filter((path) => !isLeft(path)), folders: new Set([...project.folders].filter((path) => !isLeft(path))) })
  // The same search over what was left out, only to say how much it was.
  const aside = project.files.filter(isLeft)
  const leftOut = aside.length ? detect({ ...project, files: aside, warn: () => {} }).destinations.length : 0
  for (const item of declared) {
    const same = destinations.filter((place) => place.id === item.id && (item.folder === undefined || place.folder === item.folder))
    if (!item.applies) for (const place of same) place.reason = item.reason
    if (!same.length) destinations.push({ id: item.id, folder: item.folder ?? ".", evidence: [{ file: "skills.config.json", field: item.field }], isAssumed: false, isDeclared: true, ...(item.applies ? {} : { reason: item.reason }) })
  }
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  destinations.sort((a, b) => order(a.id, b.id) || order(a.folder, b.folder))
  const configs = readConfigs(project)

  // Every place that an engine could open, also the page inside an app: it opens in a browser as well.
  const rivals = new Map()
  const rowsOf = new Map(Object.keys(facts.destinations).map((id) => [id, facts.drivers.filter((row) => row.destinations.includes(id))]))
  const contest = (row, folder) => { const engine = engineOf(row); if (!rivals.has(engine)) rivals.set(engine, new Set()); rivals.get(engine).add(folder) }
  for (const place of destinations) if (place.reason === undefined) for (const row of rowsOf.get(place.id)) contest(row, place.folder)
  for (const { folder } of interfaces) for (const row of rowsOf.get("web")) contest(row, folder)

  const applied = destinations.filter(({ reason }) => reason === undefined).map(({ id }) => id)
  const places = destinations.map((place) => {
    const { name, screen } = facts.destinations[place.id]
    const base = { id: place.id, name, folder: place.folder, screen, evidence: place.evidence, isAssumed: place.isAssumed, isDeclared: place.isDeclared === true }
    if (place.reason !== undefined) return { ...base, status: "not applicable", reason: place.reason }
    const kinds = kindsFor(place.id, languages, applied)
    const missing = facts.notStated.filter((row) => row.destinations.includes(place.id)).map((row) => ({ name: row.name, instead: row.instead, sources: sourcesOf(row) }))
    const tools = rowsOf.get(place.id)
    if (!tools.length) {
      const row = facts.withoutDriver.find((other) => other.destinations.includes(place.id))
      return { ...base, status: "no tool known", why: row.why, instead: row.instead, sources: sourcesOf(row), kinds, notStated: missing }
    }
    const targets = []
    const doubts = new Set()
    for (const config of configs) for (const row of tools) {
      const answer = drives(config, row, place, rivals.get(engineOf(row)))
      if (answer.isCovered) targets.push({ config: config.path, driver: row.id })
      for (const doubt of answer.doubts) doubts.add(config.path + ": " + doubt)
    }
    const status = targets.length ? "covered" : doubts.size ? "could not tell" : "available, not configured"
    return { ...base, status, targets, ...(targets.length ? {} : { doubts: [...doubts] }), tools: tools.map(({ destinations: _, engine: __, sources: ___, ...row }, index) => ({ ...row, sources: sourcesOf(tools[index]) })), kinds, notStated: missing }
  })
  return {
    destinations: places,
    mayRender: mayRender.filter(({ folder }) => !destinations.some((place) => place.id === "web" && (place.folder === folder || (place.isDeclared && place.folder === ".")))),
    leftOut,
    interfaces,
    languages,
    tear: facts.tear.filter((row) => row.language === "any" || languages.includes(row.language)).map((row) => ({ ...row, sources: sourcesOf(row) })),
    configs: configs.map(({ path, tool }) => ({ path, tool })),
    links: project.links,
    warnings: project.warnings,
  }
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) } catch { return false } }

if (isMain()) {
  try {
    const words = process.argv.slice(2)
    const option = words.find((word) => word.startsWith("-"))
    const rest = words.filter((word) => word !== option)
    if (rest.length > 1 || (option && !["--news", "--kinds"].includes(option)) || (option === "--kinds" && rest.length)) throw new Error("Usage: node destinations.mjs [project-root] [--news], or node destinations.mjs --kinds")
    if (option === "--kinds") process.stdout.write(kindTables())
    else {
      const root = resolve(rest[0] ?? process.cwd())
      if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error("project root is not a directory: " + root)
      if (option === "--news") {
        const { news } = await import("./destinations/news.mjs")
        process.exitCode = await news(root, (line) => console.log(printable(line)))
      } else console.log(JSON.stringify({ about: "Covered means that a configured target drives the destination, not that it was tested.", ...inspect(root, declaredIn(root)) }, null, 2))
    }
  } catch (error) {
    console.error(error.message.split("\n").map((line, index) => (index ? "" : "ERROR   ") + printable(line)).join("\n"))
    process.exitCode = 1
  }
}
