#!/usr/bin/env node
// Where a project runs, which tool drives each destination and which kinds of test fit there.
// It reads files only and runs nothing of the project. Only --news uses the network.
import { closeSync, fstatSync, openSync, readFileSync, realpathSync, statSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { readConfig, readPlaywright } from "./destinations/code.mjs"
import { detect } from "./destinations/detect.mjs"
import { facts, kindTables, kindsFor, sourcesOf } from "./destinations/facts.mjs"
import { folderOf, follow, isAside, isInside, isRecord, isSample, nameOf, printable, scan, under } from "./destinations/scan.mjs"
import { opened, startsPage } from "./destinations/shown.mjs"
import { identifiersOf, identityFiles, isReport, judge } from "./destinations/targets.mjs"

export { printable }
const engines = [...new Map(facts.drivers.filter((row) => row.engine.package).map((row) => [row.engine.package, row.engine])).values()]
const maxConfigs = 200
const maxTargets = 500 // of all the configs together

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
    if (configs.reduce((sum, { targets }) => sum + targets.length, 0) > maxTargets) { project.warn("the test configs have more than " + maxTargets + " targets: the ones from " + path + " on were not read"); break }
    const text = project.text(path)
    const unread = { targets: [], doubts: [{ why: "it could not be read" }] }
    configs.push({ path, tool, ...(text === undefined ? unread : tool === "e2e" ? readConfig(text, engines) : readPlaywright(text)) })
  }
  return configs
}

/** Everything that a target could open instead of a destination: also what is not one, such as an example. */
function surroundings(project, all) {
  const { destinations, interfaces, mayRender, aside } = all
  const places = destinations.concat(aside.destinations.filter(({ folder }) => !isReport(folder)))
  const inner = [interfaces, mayRender, aside.interfaces, aside.mayRender].flat().map(({ folder }) => folder).filter((folder) => !isReport(folder))
  const of = (...ids) => places.filter(({ id }) => ids.includes(id)).map(({ folder }) => folder)
  const manifests = project.files.filter((path) => nameOf(path) === "package.json")
  const packages = manifests.map(folderOf)
  const names = new Map() // of a package, or of its folder -> the folder
  for (const folder of packages) if (folder !== ".") for (const name of [nameOf(folder), folder]) names.set(name, folder)
  const scripts = new Set()
  let ofRoot = []
  for (const path of manifests) {
    let manifest
    try { manifest = JSON.parse(project.text(path)) } catch { continue } // said when it was read
    if (typeof manifest?.name === "string") names.set(manifest.name, folderOf(path))
    if (!isRecord(manifest?.scripts)) continue
    for (const name of Object.keys(manifest.scripts)) scripts.add(name)
    if (path === "package.json") ofRoot = Object.values(manifest.scripts)
  }
  const known = { places: new Set([...places.map(({ folder }) => folder), ...inner]), packages: new Set([".", ...packages]), names, scripts, folders: project.folders, files: new Set(project.files), named: new WeakMap(), shown: new WeakMap() }

  // Only a target of a phone or of a Mac asks for these: they are read then, once.
  const systems = new Map()
  let files
  const ofSystem = (system) => {
    if (!systems.has(system)) {
      files ??= identityFiles(project.files, known.places)
      const ids = new Map() // folder -> its identifiers
      const owners = new Map() // identifier -> its folders
      for (const { id, folder } of places) {
        if (!new RegExp("(^|-)" + system + "$").test(id) || ids.has(folder)) continue
        ids.set(folder, identifiersOf(project, files.get(folder) ?? [], system))
        for (const name of ids.get(folder)) owners.set(name, (owners.get(name) ?? 0) + 1)
      }
      systems.set(system, { ids, owners })
    }
    return systems.get(system)
  }
  known.identifiers = (folder, system) => ofSystem(system).ids.get(folder) ?? new Set()
  known.isShared = (name, system) => ofSystem(system).owners.get(name) > 1
  // A script of the root can start a page that no file shows, such as a site of documents.
  const root = ofRoot.some((script) => startsPage(script, known)) ? ["."] : []
  return { known, pages: new Set([...of("web", "flutter-web"), ...inner, ...root]), apis: new Set(of("api")) }
}

/** What a config says about one destination and one row of the matrix: the targets that open it, and the doubts. */
function drives(config, row, place, { known, pages, apis }) {
  const { engine } = row
  const targets = []
  if (config.tool !== (engine.config ?? "e2e")) return { targets, doubts: [] }
  const doubts = config.doubts.filter((doubt) => doubt.package === undefined || doubt.package === engine.package).map(({ why }) => why)
  for (const target of config.targets) {
    if (!engine.config && (engine.free ? !target.isFree : target.package !== engine.package)) continue
    const opens = opened(target, known)
    const answer = engine.platform && target.platform === undefined ? { why: "the platform of its " + row.tool + " target could not be read" }
      : engine.platform && target.platform !== engine.platform ? {}
      : judge(target, folderOf(config.path), place, engine, known, engine.free ? apis : pages)
    if (answer.isTarget) targets.push({ config: config.path, driver: row.id, opens })
    else if (answer.why) doubts.push(answer.why + (opens ? " (it opens " + opens + ")" : ""))
  }
  return { targets, doubts }
}

export function inspect(top, declared = [], limits) {
  const project = scan(top, limits)
  const asked = declared.map(({ folder }) => folder).filter((folder) => folder !== undefined && folder !== ".")
  const isLeft = (path) => isAside(path) && !asked.some((folder) => isInside(path, folder))
  const { destinations, interfaces, languages, mayRender, unclear } = detect({ ...project, files: project.files.filter((path) => !isLeft(path)), folders: new Set([...project.folders].filter((path) => !isLeft(path))) })
  // The same search over what was left out: to say how much it was, and because a target may open it.
  const aside = project.files.filter(isLeft)
  const others = aside.length ? detect({ ...project, files: aside, warn: () => {} }) : { destinations: [], interfaces: [], mayRender: [] }
  const leftOut = others.destinations.length
  for (const item of declared) {
    const same = destinations.filter((place) => place.id === item.id && (item.folder === undefined || place.folder === item.folder))
    if (!item.applies) for (const place of same) place.reason = item.reason
    if (!same.length) destinations.push({ id: item.id, folder: item.folder ?? ".", evidence: [{ file: "skills.config.json", field: item.field }], isAssumed: false, isDeclared: true, ...(item.applies ? {} : { reason: item.reason }) })
  }
  // A declaration answers for its own folder, or for all when it has none: never for another one.
  const said = (folder, ...ids) => declared.filter((item) => ids.includes(item.id) && (item.folder === undefined || item.folder === folder))
  for (const { folder, text, missing, pages, by, isTied } of unclear) {
    if (pages) {
      const open = pages.filter((page) => !said(page, "web").length)
      if (open.length) project.warn(by + ": which page this app shows could not be told" + (isTied ? ", because more than one could be" : "") + "; if one of these, listed as web, is only the inside of the app, declare web in ux.destinations with its path, applies: false and the reason, and declare the others as web: " + open.slice(0, 5).join(", ") + (open.length > 5 ? " and " + (open.length - 5) + " more" : ""))
      continue
    }
    // To declare one of the systems in question says which ones the app is for; what does not apply is said one by one.
    const answers = missing.map((system) => said(folder, "webview-" + system, system))
    if (!answers.some((list) => list.some(({ applies }) => applies)) && !answers.every((list) => list.length)) project.warn(text)
  }
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  destinations.sort((a, b) => order(a.id, b.id) || order(a.folder, b.folder))
  const configs = readConfigs(project)

  const around = surroundings(project, { destinations, interfaces, mayRender, aside: others })
  const rowsOf = new Map(Object.keys(facts.destinations).map((id) => [id, facts.drivers.filter((row) => row.destinations.includes(id))]))

  const all = new Set(project.files)
  const applied = destinations.filter(({ reason }) => reason === undefined).map(({ id }) => id)
  const places = destinations.map((place) => {
    const { name, screen } = facts.destinations[place.id]
    const base = { id: place.id, name, folder: place.folder, screen, evidence: place.evidence, isAssumed: place.isAssumed, isDeclared: place.isDeclared === true }
    if (place.reason !== undefined) return { ...base, status: "not applicable", reason: place.reason }
    const kinds = kindsFor(place.id, languages, applied, (name) => all.has(under(place.folder, name)))
    const missing = facts.notStated.filter((row) => row.destinations.includes(place.id)).map((row) => ({ name: row.name, instead: row.instead, sources: sourcesOf(row) }))
    const tools = rowsOf.get(place.id)
    if (!tools.length) {
      const row = facts.withoutDriver.find((other) => other.destinations.includes(place.id))
      return { ...base, status: "no tool known", why: row.why, instead: row.instead, sources: sourcesOf(row), kinds, notStated: missing }
    }
    const targets = []
    const doubts = new Set()
    for (const config of configs) for (const row of tools) {
      const answer = drives(config, row, place, around)
      targets.push(...answer.targets)
      for (const doubt of answer.doubts) doubts.add(config.path + ": " + doubt)
    }
    const status = targets.length ? "has a target" : doubts.size ? "could not tell" : "available, not configured"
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
      } else console.log(JSON.stringify({ about: "A target is only a configuration: compare what it opens with the destination, and look for the test that uses it.", ...inspect(root, declaredIn(root)) }, null, 2))
    }
  } catch (error) {
    console.error(error.message.split("\n").map((line, index) => (index ? "" : "ERROR   ") + printable(line)).join("\n"))
    process.exitCode = 1
  }
}
