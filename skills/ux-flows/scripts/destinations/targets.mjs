// What a target of a config opens, and whether the text ties it to one destination. When in doubt, it says the doubt.
import { lex } from "./code.mjs"
import { folderOf, follow, isAside, isInside, isRecord, json, nameOf, nearest } from "./scan.mjs"

const isLocal = (address) => /^(https?:\/\/)?(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\]|[\w-]+\.localhost)(?=[:/?#]|$)/i.test(address)
const isOfApi = (address) => /^(https?:\/\/)?[^/]*\/(.*\/)?(api|graphql|rest|rpc|v\d+)(\/|$)/i.test(address)
const isOfComponents = (text) => /storybook|histoire|ladle|styleguid|localhost:6006/i.test(text)

/** The system a packaged program is of, read in its path; undefined when the path does not say it, or says two. */
function systemOf(path) {
  const signs = { macos: /\.app(\/|\\|$)|\.dmg$|(^|[-_/\\])(darwin|mac|macos)([-_/\\]|$)/i, windows: /\.(exe|msi)$|(^|[-_/\\])(win|win32|windows)([-_/\\]|$)/i, linux: /\.(appimage|deb|rpm)$|(^|[-_/\\])linux([-_/\\]|$)/i }
  const found = Object.keys(signs).filter((system) => signs[system].test(path))
  return found.length === 1 ? found[0] : undefined
}

const hasIdentifier = /^(tauri(\.[\w-]+)*\.conf\.json|app\.json|app\.config\.[cm]?[jt]s|capacitor\.config\.(json|ts|js)|build\.gradle(\.kts)?|project\.pbxproj|.+\.xcconfig)$/

/** The files that can name an app, by the place they are in. An example inside a place is not part of it. */
export function identityFiles(files, places) {
  const found = new Map()
  for (const path of files) {
    if (!hasIdentifier.test(nameOf(path))) continue
    const folder = nearest(folderOf(path), places)
    if (folder === undefined || (isAside(path) && !isAside(folder))) continue
    if (!found.has(folder)) found.set(folder, [])
    found.get(folder).push(path)
  }
  return found
}

/** The identifiers that the files of an app give it on one system. */
export function identifiersOf(project, files, system) {
  const found = new Set()
  const add = (value) => { if (typeof value === "string" && /^[A-Za-z][\w-]*(\.[\w-]+)+$/.test(value)) found.add(value) }
  for (const path of files) {
    const name = nameOf(path)
    const isTauri = /^tauri(\.[\w-]+)*\.conf\.json$/.test(name)
    const isExpo = name === "app.json" || /^app\.config\.[cm]?[jt]s$/.test(name)
    const isCapacitor = /^capacitor\.config\.(json|ts|js)$/.test(name)
    const isGradle = system === "android" && /^build\.gradle(\.kts)?$/.test(name)
    const isXcode = system !== "android" && (name === "project.pbxproj" || name.endsWith(".xcconfig"))
    if (!isTauri && !isExpo && !isCapacitor && !isGradle && !isXcode) continue
    if (isTauri) {
      const other = name.match(/^tauri\.(android|ios|macos|windows|linux)\./)?.[1]
      if (other === undefined || other === system) add(json(project, path)?.identifier)
      continue
    }
    if (name === "app.json") {
      const expo = json(project, path)?.expo
      if (isRecord(expo)) add(system === "android" ? expo.android?.package : expo.ios?.bundleIdentifier)
      continue
    }
    const text = isXcode ? project.text(path) ?? "" : lex(project.text(path) ?? "").text
    const field = isXcode ? /\bPRODUCT_BUNDLE_IDENTIFIER\s{0,20}=\s{0,20}"?([^";\n]{1,200})/g : isGradle ? /\bapplicationId\s{0,20}=?\s{0,20}["']([^"'\n]{1,200})["']/g : isCapacitor ? /["']?\bappId["']?\s{0,20}:\s{0,20}["']([^"'\n]{1,200})["']/g : system === "android" ? /\bpackage\s{0,20}:\s{0,20}["']([^"'\n]{1,200})["']/g : /\bbundleIdentifier\s{0,20}:\s{0,20}["']([^"'\n]{1,200})["']/g
    const ids = [...text.matchAll(field)].map((match) => match[1].trim())
    ids.forEach(add)
    if (isGradle) for (const [, suffix] of text.matchAll(/\bapplicationIdSuffix\s{0,20}=?\s{0,20}["']([^"'\n]{1,100})["']/g)) for (const id of ids) add(id + (suffix.startsWith(".") ? "" : ".") + suffix)
  }
  return found
}

export const isReport = (path) => path.split("/").some((part) => /^(htmlcov|test-results|coverage|storybook-static|.+-reports?)$/i.test(part))

/** Whether a file is of a dependency, of an example or of a package that does not have the place. */
function isOfOthers(path, place, known) {
  const owner = nearest(path, known.packages)
  return /(^|\/)(node_modules|vendor)\//.test(path) || (isAside(path) && !isAside(place.folder)) || (owner !== undefined && owner !== "." && !isInside(place.folder, owner))
}

/** What the words of a command and its folder name: places that are known, and other packages of the project. */
function namedBy(target, base, known) {
  if (!known.named.has(target)) known.named.set(target, namesIn(target, base, known))
  return known.named.get(target)
}

function namesIn(target, base, known) {
  let places = new Set()
  let others = new Set()
  let isUnknown = false
  const look = (folder, path) => {
    const at = follow(folder, path)
    if (at === undefined || at === ".") return
    // A server of the files of a test, or of a report, does not show the product. A report may not be there yet.
    const isFolder = known.folders.has(at) || (!known.files.has(at) && !/\.\w+$/.test(at) && (path.includes("/") || isReport(at)))
    if (isFolder && !known.places.has(at) && (isAside(at) || isReport(at))) return others.add(at)
    // One word alone is a folder only when there is one with that name.
    if (!(path.includes("/") || known.folders.has(at) || known.files.has(at))) return
    const place = nearest(at, known.places)
    const owner = nearest(at, known.packages)
    // The deeper of the two says whose it is.
    if (place !== undefined && place !== "." && (owner === undefined || isInside(place, owner))) places.add(place)
    else if (owner !== undefined && owner !== ".") (known.places.has(owner) ? places : others).add(owner)
  }
  const all = { places, others }
  const options = new Map() // the two commands of a condition -> what each one names
  for (const { text, isPlain, cwd, option } of target.opens.filter(({ field }) => field.endsWith("command") || field === "app.build")) {
    ;({ places, others } = option === undefined ? all : { places: new Set(), others: new Set() })
    if (option !== undefined) options.set(option, { places, others })
    let from = base
    if (!isPlain) isUnknown = true
    if (cwd) {
      if (cwd.isPlain) { look(base, cwd.text); from = follow(base, cwd.text) ?? base }
      else if (!/^(__dirname|import\.meta\.dirname|process\.cwd\(\))$/.test(cwd.text)) isUnknown = true
    }
    const words = text.split(/[\s"']+/).filter(Boolean).slice(0, 200)
    for (const [index, word] of words.entries()) {
      const before = words[index - 1]
      const flag = word.match(/^(--?[\w-]+)=(.+)$/)
      const [name, value] = flag ? [flag[1], flag[2]] : [before, word]
      if (/^(--filter|-F|--workspace|-w|--scope|--project|workspace)$/.test(name ?? "") && !value.startsWith("-")) {
        const bare = value.replace(/^[.{]+|[.}]+$/g, "")
        const folder = known.names.get(bare)
        if (folder === undefined) isUnknown = true
        else look(".", folder)
      } else if (value.startsWith("-") || (before === "run" && !value.includes("/"))) continue // an option, or the name of a script
      else if (before && !/^(&&|;|\|\|)$/.test(before) && known.names.has(value)) look(".", known.names.get(value)) // `nx serve site`
      else look(from, value)
    }
  }
  const keys = new Set([...options.values()].map((one) => JSON.stringify([[...one.places].sort(), [...one.others].sort()])))
  for (const one of options.values()) { for (const place of one.places) all.places.add(place); for (const other of one.others) all.others.add(other) }
  return { ...all, isUnknown, isSplit: keys.size > 1 }
}

/**
 * What one target says about one place: `isTarget`, `why` there is a doubt, or
 * nothing when it is clearly of another place. `group` has every folder that the
 * same engine could open.
 */
export function judge(target, base, place, engine, known, group) {
  const at = (field) => target.opens.find((other) => other.field === field)
  if (!target.isWhole) return { why: "what it opens takes fields from another place" }
  const names = namedBy(target, base, known)
  const isNamed = names.places.size === 1 && names.places.has(place.folder) && !names.others.size
  const isOther = (names.places.size > 0 || names.others.size > 0) && !names.places.has(place.folder)

  if (names.isSplit) return { why: "its two commands lead to different places" }

  if (engine.package === "@e2e-dev/mobile" || engine.package === "@e2e-dev/desktop") return ofDevice(at, base, place, engine.platform ?? "macos", known)
  if (engine.package === "@e2e-dev/electron") {
    const program = at("executablePath")
    if (!program) {
      const folder = at("app.appPath")?.isPlain ? nearest(follow(base, at("app.appPath").text) ?? "", known.places) : undefined
      return folder !== undefined && folder !== place.folder && known.places.has(place.folder) ? {} : { why: "it starts the app on the system of the computer that runs the tests, and the config does not say which one: look at the job that runs them" }
    }
    if (!program.isPlain) return { why: "the path of its program is not written as text" }
    const path = follow(base, program.text)
    if (path === undefined) return { why: "its program is outside the project" }
    if (isOfOthers(path, place, known)) return { why: "its program is of another package" }
    if (nearest(path, known.places) !== place.folder) return known.places.has(nearest(path, known.places)) && nearest(path, known.places) !== "." ? {} : { why: "its program is not in the folder of this app" }
    const system = systemOf(program.text)
    if (system === undefined) return { why: "the system of its program is not in its path" }
    return "electron-" + system === place.id ? { isTarget: true } : {}
  }
  if (engine.package === "e2e-tauri") {
    if (isOther) return {}
    if (!isNamed) return { why: "it does not say which app it starts" }
    const systems = new Set(target.opens.filter(({ field }) => field === "app.command").map(({ isPlain, text }) => (isPlain ? systemOf(text) : undefined)))
    const [system] = systems
    if (system === undefined || systems.size > 1) return { why: "it starts this app on the system of the computer that runs the tests, and the config does not say which one: look at the job that runs them" }
    return "tauri-" + system === place.id ? { isTarget: true } : {}
  }

  // ---- an address: a page, or an API ----

  const address = at("app.url") ?? at("use.baseURL") ?? at("webServer.url")
  if (!address && !target.opens.length) return { why: "it does not say what it opens" + (engine.free ? ": look at the addresses in its tests" : "") }
  if (isOther && !names.others.size && !names.isUnknown && [...names.places].every((folder) => group.has(folder))) return {}
  if (names.others.size) {
    // Only what is in the project is written: a word with the form of a path may be the value of an option, and a secret.
    const shown = [...names.others].filter((other) => known.folders.has(other) || known.packages.has(other)).slice(0, 3)
    return { why: "it starts " + (shown.join(", ") || "a folder of tests, of an example or of a report") + ", which is not this destination" }
  }
  if (names.isUnknown) return { why: "what it starts is not written as text" }
  if (names.places.size > 1) return { why: "it starts several places: " + [...names.places].slice(0, 5).join(", ") }
  if (isOther) return { why: "it starts " + [...names.places][0] + ", which is another place" }
  if (address && !address.isPlain) return { why: "its address is not written as text" }
  if (address && !isLocal(address.text)) return { why: "its address is not of this computer, and whose it is could not be told" }
  if (!engine.free && address && isOfApi(address.text)) return { why: "its address is of an API" }
  if (!engine.free && target.opens.some(({ text }) => isOfComponents(text))) return { why: "it opens a catalog of components" }
  if (isNamed) return { isTarget: true }
  const home = nearest(base, group)
  if (home !== undefined && home !== "." && home !== place.folder) return {} // the config of another place
  const owner = nearest(base, known.packages)
  if (owner !== undefined && owner !== "." && !isInside(place.folder, owner)) return { why: "the config is of another package, " + owner }
  if (home === place.folder && home !== ".") return { isTarget: true }
  if (group.size === 1) return { isTarget: true }
  return { why: "which of " + [...group].slice(0, 5).join(", ") + " it opens could not be told" }
}

/** A phone or a Mac: the identifier of this app, or a build in its folder. */
function ofDevice(at, base, place, system, known) {
  const id = at("app.bundleId")
  const build = at("app.appPath")
  if (!id && !build) return { why: "it does not say which app it opens" }
  if (id && !id.isPlain) return { why: "the identifier of its app is not written as text" }
  const mine = id && known.identifiers(place.folder, system)
  if (id && mine.size && !mine.has(id.text)) return { why: "its app is not the one of this destination, which is " + [...mine].slice(0, 5).join(", ") }
  if (id && !mine.size) return { why: "the files of this app do not say its identifier as text" }
  if (id && known.isShared(id.text, system)) return { why: "several apps of the project have this identifier" }
  if (id) return { isTarget: true }
  if (!build.isPlain) return { why: "the path of its build is not written as text" }
  const path = follow(base, build.text)
  const isOfSystem = (system === "android" ? /\.(apk|aab)$/i : system === "ios" ? /\.(app|ipa)$/i : /\.app$/i).test(build.text.replace(/\/$/, ""))
  if (path === undefined) return { why: "its build is outside the project" }
  if (!isOfSystem) return { why: "its build is not an app of " + system }
  if (isOfOthers(path, place, known)) return { why: "its build is of another package" }
  const owner = nearest(path, known.places)
  if (owner === place.folder) return { isTarget: true }
  return owner !== undefined && owner !== "." && owner !== place.folder ? {} : { why: "its build is not in the folder of this app" }
}
