// Lists and reads the files of an unknown project: with limits, without following a link, and without running anything.
import { closeSync, constants, fstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs"
import { join } from "node:path"
import { lex } from "./code.mjs"

export const limits = { entries: 50_000, depth: 10, fileBytes: 2 * 1024 * 1024, totalBytes: 64 * 1024 * 1024 }

/** Dependencies and build output: nobody looks for the product there. */
export const skipped = new Set([
  "node_modules", "bower_components", "vendor", "Pods", "Carthage", "DerivedData", "dist", "build", "out", "target",
  "coverage", "tmp", "temp", "venv", "__pycache__",
])

const testFolders = new Set(["test", "tests", "__tests__", "spec", "specs", "e2e"])
const sampleFolder = /^(fixtures?|__fixtures__|testdata|examples?|demos?|samples?|playground|htmlcov|test-results|storybook-static|.+-reports?)$/i

/** Whether a path is in an example, a sample or a report. */
export const isSample = (path) => path.split("/").some((part) => sampleFolder.test(part))
/** The same, or in the tests: what is there serves the product, and is not a place where it runs. */
export const isAside = (path) => isSample(path) || path.split("/").some((part) => testFolders.has(part.toLowerCase()))

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** Text of a project as it is safe to print: on one line, with nothing that moves the cursor or the order. */
export const printable = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, "?")

/**
 * Paths are relative to the root, with "/", in an order that does not depend on
 * the disk. `folders` has the folders that were seen, also the ones not entered.
 */
export function scan(top, max = limits) {
  const root = realpathSync(top)
  const files = new Set()
  const folders = new Set(["."])
  const warnings = []
  let entries = 0
  let bytes = 0
  let links = 0
  let isFull = false

  function read(path) {
    if (!files.has(path)) return undefined
    let handle
    try {
      // The file may have become a link, or a pipe, after it was listed.
      handle = openSync(join(root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      const stat = fstatSync(handle)
      if (!stat.isFile()) throw new Error("not a file")
      if (stat.size > max.fileBytes) { warn(path + ": not read: it has more than " + max.fileBytes + " bytes"); return undefined }
      if (bytes + stat.size > max.totalBytes) { warn(path + ": not read: the files read before it reached the limit of " + max.totalBytes + " bytes"); return undefined }
      const buffer = Buffer.alloc(stat.size)
      let size = 0
      for (let n; size < buffer.length && (n = readSync(handle, buffer, size, buffer.length - size, size)) > 0; ) size += n
      bytes += size
      return buffer.toString("utf8", 0, size).replace(/^\uFEFF/, "")
    } catch {
      warn(path + ": not read: it cannot be opened")
      return undefined
    } finally {
      if (handle !== undefined) closeSync(handle)
    }
  }
  const texts = new Map()
  const text = (path) => {
    if (!texts.has(path)) texts.set(path, read(path))
    return texts.get(path)
  }
  function warn(message) {
    if (!warnings.includes(message)) warnings.push(message)
  }

  // Level by level, so that a limit cuts what is deep and not what comes last in the alphabet.
  let level = ["."]
  for (let depth = 0; level.length && !isFull; depth++) {
    const next = []
    for (const folder of level) {
      let found
      try { found = readdirSync(join(root, folder), { withFileTypes: true }) } catch {
        warn(folder + ": not read: this folder cannot be listed")
        continue
      }
      const at = (name) => (folder === "." ? name : folder + "/" + name)
      for (const entry of found.sort((a, b) => byName(a.name, b.name))) {
        if (entry.isSymbolicLink()) { links++; continue }
        if (++entries > max.entries) { isFull = true; break }
        const path = at(entry.name)
        if (entry.isFile()) files.add(path)
        else if (entry.isDirectory()) {
          folders.add(path)
          if (!entry.name.startsWith(".") && !skipped.has(entry.name)) next.push(path)
        }
      }
      if (isFull) break
      // Another checkout of the same repository: its files are not a second product.
      if (folder !== "." && files.has(at(".git")) && /[\\/]worktrees[\\/]/.test(text(at(".git")) ?? "")) {
        for (const set of [files, folders]) for (const path of [...set]) if (path.startsWith(folder + "/")) set.delete(path)
        for (let i = next.length - 1; i >= 0; i--) if (next[i].startsWith(folder + "/")) next.splice(i, 1)
      }
    }
    if (depth === max.depth && next.length) {
      warn("folders below level " + max.depth + " were not looked at, for example " + next[0])
      break
    }
    level = next
  }
  if (isFull) warn("the search stopped after " + max.entries + " entries; declare in ux.destinations what it did not reach")
  return { root, files: [...files].sort(byName), folders, links, warnings, warn, text }
}

/** JSON; with `isLoose`, also with comments and trailing commas. Undefined, with a warning, when it is broken. */
export function json(project, path, isLoose = false) {
  const text = project.text(path)
  if (text === undefined) return undefined
  try {
    if (!isLoose) return JSON.parse(text)
    const { text: bare, code } = lex(text)
    let plain = ""
    for (let i = 0; i < bare.length; i++) if (code[i] !== "," || !/^\s*[}\]]/.test(code.slice(i + 1, i + 200))) plain += bare[i]
    return JSON.parse(plain)
  } catch {
    project.warn(path + ": broken JSON; its fields were not read")
    return undefined
  }
}

export const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
export const folderOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".")
export const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1)
export const under = (folder, name) => (folder === "." ? name : folder + "/" + name)
export const isInside = (path, folder) => folder === "." || path === folder || path.startsWith(folder + "/")

/** A path written in a file of `folder`; undefined when it is a URL, absolute, or leaves the project. */
export function follow(folder, path) {
  if (typeof path !== "string" || /^([a-z][a-z0-9+.-]*:|[\\/])/i.test(path)) return undefined
  const parts = folder === "." ? [] : folder.split("/")
  for (const part of path.split(/[\\/]/)) {
    if (part === "..") { if (parts.pop() === undefined) return undefined }
    else if (part !== "" && part !== ".") parts.push(part)
  }
  return parts.join("/") || "."
}

/** The nearest folder of a set, from one up to the root. */
export function nearest(folder, set) {
  for (let at = folder; ; at = folderOf(at)) {
    if (set.has(at)) return at
    if (at === ".") return undefined
  }
}
