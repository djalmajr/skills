#!/usr/bin/env node
// Where a project runs, and which tool drives each destination. Reads files only: it runs nothing of the project.
import { readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { readConfig } from "./destinations/code.mjs"
import { detect } from "./destinations/detect.mjs"
import { follow, folderOf, isInside, isRecord, nameOf, scan } from "./destinations/scan.mjs"

export { printable } from "./destinations/scan.mjs"
export const matrix = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "destinations/matrix.json"), "utf8"))
const engines = [...new Map(matrix.drivers.filter((row) => row.engine.package).map((row) => [row.engine.package, row.engine])).values()]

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
    if (typeof item.destination !== "string" || !Object.hasOwn(matrix.destinations, item.destination))
      errors.push(label + ".destination: there is no destination " + JSON.stringify(item.destination) + "; use one of " + Object.keys(matrix.destinations).join(", "))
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
  return { errors, declared }
}

function readTargets(project) {
  const configs = []
  for (const path of project.files) {
    const name = nameOf(path)
    if (/^playwright(\.[\w-]+)*\.config\.[cm]?[jt]s$/.test(name)) configs.push({ path, tool: "playwright", calls: [], isFree: false, doubts: [] })
    if (!/^e2e(\.[\w-]+)*\.config\.[cm]?[jt]s$/.test(name)) continue
    const text = project.text(path)
    configs.push({ path, tool: "e2e", ...(text === undefined ? { calls: [], isFree: false, doubts: ["it could not be read"] } : readConfig(text, engines)) })
  }
  return configs
}

/** Whether a config drives the destinations of a row: "yes", "maybe" (with the reason), or undefined. */
function drives(config, { engine }) {
  if (engine.config) return config.tool === engine.config ? { is: "yes" } : undefined
  if (config.tool !== "e2e") return undefined
  if (engine.free) return config.isFree ? { is: "yes" } : undefined
  const calls = config.calls.filter((call) => call.package === engine.package)
  if (calls.some((call) => engine.platform === undefined || call.platform === engine.platform)) return { is: "yes" }
  if (calls.some((call) => call.platform === undefined)) return { is: "maybe", why: "the platform of its " + engine.package + " target could not be read" }
}

export function inspect(top, declared = [], limits) {
  const project = scan(top, limits)
  const { destinations, interfaces, languages } = detect(project)
  for (const item of declared) {
    const same = destinations.filter((place) => place.id === item.id && (item.folder === undefined || place.folder === item.folder))
    if (!item.applies) for (const place of same) place.reason = item.reason
    if (!same.length) destinations.push({ id: item.id, folder: item.folder ?? ".", evidence: [{ file: "skills.config.json", field: item.field }], isAssumed: false, isDeclared: true, ...(item.applies ? {} : { reason: item.reason }) })
  }
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  destinations.sort((a, b) => order(a.id, b.id) || order(a.folder, b.folder))
  const configs = readTargets(project)

  const places = destinations.map((place) => {
    const { name, screen } = matrix.destinations[place.id]
    const base = { id: place.id, name, folder: place.folder, screen, evidence: place.evidence, isAssumed: place.isAssumed, isDeclared: place.isDeclared === true }
    if (place.reason !== undefined) return { ...base, status: "not applicable", reason: place.reason }
    const tools = matrix.drivers.filter((row) => row.destinations.includes(place.id))
    if (!tools.length) return { ...base, status: "no tool known", ...matrix.withoutDriver.find((row) => row.destinations.includes(place.id)), destinations: undefined }
    const targets = []
    const doubts = []
    const rivals = destinations.filter((other) => other.id === place.id && other.reason === undefined)
    for (const config of configs) {
      const home = rivals.filter((other) => other.folder !== "." && isInside(folderOf(config.path), other.folder)).sort((a, b) => b.folder.length - a.folder.length)[0]
      if (home && home !== place) continue // the config of another app of the same kind
      for (const row of tools) {
        const answer = drives(config, row)
        if (answer?.is === "yes" && (home || rivals.length === 1)) targets.push({ config: config.path, driver: row.id })
        else if (answer?.is === "yes") doubts.push(config.path + ": a target of " + row.tool + " exists, and which of the " + rivals.length + " places it opens could not be told")
        else if (answer) doubts.push(config.path + ": " + answer.why)
      }
      for (const doubt of config.doubts) doubts.push(config.path + ": " + doubt)
    }
    const status = targets.length ? "covered" : doubts.length ? "could not tell" : "available, not configured"
    return { ...base, status, targets, ...(targets.length ? {} : { doubts }), tools: tools.map(({ destinations: _, engine: __, ...row }) => row) }
  })
  return {
    destinations: places,
    interfaces,
    languages,
    tear: matrix.tear.filter((row) => row.language === "any" || languages.includes(row.language)),
    configs: configs.map(({ path, tool }) => ({ path, tool })),
    links: project.links,
    warnings: project.warnings,
  }
}

const isMain = () => { try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) } catch { return false } }

if (isMain()) {
  try {
    const words = process.argv.slice(2)
    if (words.length > 1 || words[0]?.startsWith("-")) throw new Error("Usage: node destinations.mjs [project-root]")
    const root = resolve(words[0] ?? process.cwd())
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error("project root is not a directory: " + root)
    const path = join(root, "skills.config.json")
    const config = statSync(path, { throwIfNoEntry: false })?.isFile() ? JSON.parse(readFileSync(path, "utf8")) : {}
    const { errors, declared } = declarations(config?.ux?.destinations, root)
    if (errors.length) throw new Error(errors.join("\n"))
    console.log(JSON.stringify({ about: "Covered means that a configured target drives the destination, not that it was tested.", ...inspect(root, declared) }, null, 2))
  } catch (error) {
    console.error("ERROR   " + error.message)
    process.exitCode = 1
  }
}
