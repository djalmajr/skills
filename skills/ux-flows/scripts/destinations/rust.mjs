// Reads Cargo.toml as text: the programs that open a window of their own, with a web view, and the systems they are for.
import { folderOf, follow, nameOf, nearest, under } from "./scan.mjs"

const desktops = ["windows", "macos", "linux"]
/** `wry` is the web view. The other two make the window and the icon of the bar, usually beside it. */
const windowCrates = ["wry", "tao", "tray-icon"]
const maxSource = 8 * 1024 * 1024 // characters of Rust read to find the pages that a program embeds

/** The keys of each table of a TOML file, without the values that take more than one line. */
export function toml(text) {
  const tables = []
  let current = { name: "", keys: new Map() }
  tables.push(current)
  for (const line of text.split(/\r?\n/)) {
    const table = line.match(/^\s*\[\[?([^\]]+(?:\][^\]]+)*)\]\]?\s*(?:#.*)?$/)
    if (table) tables.push((current = { name: table[1].trim(), keys: new Map() }))
    else {
      const pair = line.match(/^\s*["']?([\w.-]+)["']?\s*=\s*(.*)$/)
      if (pair && !current.keys.has(pair[1])) current.keys.set(pair[1], pair[2].trim())
    }
  }
  return tables
}

/** The field, as it is shown: with the systems that were understood, never with the text of the condition. */
const fieldOf = ({ name, systems }) => "dependencies." + name + (systems ? " on " + systems.join(", ") : "")
const isRenamed = (value, name) => value?.match(/\bpackage\s*=\s*["']([\w-]+)["']/)?.[1] === name

/** Where a manifest asks for a crate, and for which systems: undefined when it does not tell them apart. */
function usesOf(tables, name) {
  const uses = []
  for (const table of tables) {
    const [, condition, one] = table.name.match(/^(?:target\.(.+)\.)?dependencies(?:\.["']?([\w-]+)["']?)?$/) ?? []
    if (!/^(target\..+\.)?dependencies(\.|$)/.test(table.name)) continue
    const isUsed = one !== undefined ? one === name || isRenamed("package = " + table.keys.get("package"), name)
      : [...table.keys].some(([key, value]) => key === name || key.startsWith(name + ".") || isRenamed(value, name))
    if (isUsed) uses.push({ name, systems: systemsOf(condition) })
  }
  return uses
}

/** Whether a `cfg(...)` holds on a system: true, false, or undefined when it asks for something else. */
function holds(text, system) {
  const words = text.match(/[A-Za-z_]\w*|"[^"]*"|[(),=]/g) ?? []
  let at = 0
  const isOf = { target_os: { macos: "macos", windows: "windows", linux: "linux" }, target_family: { macos: "unix", windows: "windows", linux: "unix" }, target_vendor: { macos: "apple", windows: "pc", linux: "unknown" } }
  function read(depth) {
    const name = words[at++]
    if (depth > 20 || name === undefined) { at = words.length; return undefined }
    if (words[at] === "(") {
      at++
      const all = []
      while (at < words.length && words[at] !== ")") { all.push(read(depth + 1)); if (words[at] === ",") at++ }
      at++
      if (name === "not") return all[0] === undefined ? undefined : !all[0]
      const [stop, other] = name === "any" ? [true, false] : [false, true]
      if (name !== "any" && name !== "all" && name !== "cfg") return undefined
      return all.includes(stop) ? stop : all.includes(undefined) ? undefined : other
    }
    if (words[at] === "=") {
      const value = words[at + 1]?.replace(/"/g, "")
      at += 2
      return Object.hasOwn(isOf, name) ? isOf[name][system] === value : undefined
    }
    return name === "unix" ? system !== "windows" : name === "windows" ? system === "windows" : undefined
  }
  return read(0)
}

/** The systems a condition is for; undefined when it does not tell them apart. */
export function systemsOf(condition) {
  if (condition === undefined || condition.length > 1000) return undefined
  const bare = condition.replace(/^(["'])([\s\S]*)\1$/, "$2").replace(/\\"/g, '"')
  const signs = { windows: /-windows/, macos: /-apple-darwin/, linux: /-linux-(?!android)/ }
  const seen = desktops.filter((system) => (bare.startsWith("cfg") ? holds(bare, system) !== false : signs[system].test(bare)))
  return seen.length === desktops.length ? undefined : seen
}

const packaging = { macos: "mac|macos|osx|darwin", linux: "linux", windows: "win|windows" }
const packingFolder = (system) => new RegExp("(^|/)(packag(e|es|ing)|installers?|bundle)/(" + packaging[system] + ")/", "i")
/** The system that a file packs or installs a program on. */
function packs(path, text) {
  const name = nameOf(path)
  if (/\.desktop$/.test(name) || name === "PKGBUILD") return "linux"
  if (/\.(wxs|iss|nsi)$/.test(name)) return "windows"
  if (name === "Info.plist") return /LSRequiresIPhoneOS|UIDeviceFamily/.test(text(path) ?? "") ? undefined : "macos"
  if (/\.entitlements$/.test(name)) return "macos"
  return desktops.find((system) => packingFolder(system).test(path))
}
const metadata = { deb: "linux", "generate-rpm": "linux", appimage: "linux", wix: "windows" }

/** The names of the crates that a manifest depends on, also the ones of `package = "<name>"`. */
function dependenciesOf(tables) {
  const names = new Set()
  const add = (name, value) => names.add((value?.match(/\bpackage\s*=\s*["']([\w-]+)["']/)?.[1] ?? name).replace(/_/g, "-"))
  for (const { name, keys } of tables) {
    const [, one] = name.match(/^(?:target\..+\.)?dependencies(?:\.["']?([\w-]+)["']?)?$/) ?? [undefined, undefined]
    if (one !== undefined) add(one, "package = " + keys.get("package"))
    else if (/^(target\..+\.)?dependencies$/.test(name)) for (const [key, value] of keys) add(key.split(".")[0], value)
  }
  return names
}

/** Goes over the files once, and gives each one to the nearest folder that has a manifest. */
function filesByOwner(files, owners, text) {
  const found = new Map([...owners].map((folder) => [folder, { sources: [], packs: [], isProgram: false }]))
  const unowned = []
  for (const path of files) {
    const folder = folderOf(path)
    const isSource = path.endsWith(".rs")
    const system = isSource ? undefined : packs(path, text)
    if (!isSource && !system) continue
    const owner = found.get(nearest(folder, owners))
    // The folder of a file says less than its name.
    const sign = system && { system, file: path, isByFolder: !/\.(desktop|wxs|iss|nsi|entitlements)$|(^|\/)(PKGBUILD|Info\.plist)$/.test(path), isOfWindow: /\.(desktop|entitlements)$|(^|\/)Info\.plist$/.test(path) }
    if (!owner) { if (sign) unowned.push(sign); continue }
    if (sign) owner.packs.push(sign)
    else {
      owner.sources.push(path)
      const inside = nearest(folder, owners) === "." ? path : path.slice(nearest(folder, owners).length + 1)
      if (/^src\/(main\.rs|bin\/([^/]+|[^/]+\/main)\.rs)$/.test(inside)) owner.isProgram = true
    }
  }
  return { found, unowned }
}

/** The pages that the source of a program embeds. */
function pagesIn(sources, folder, take) {
  const pages = []
  const inCrate = (name) => follow(folder, name.replace(/^\$CARGO_MANIFEST_DIR/, "").replace(/^[/\\]+/, ""))
  for (const path of sources) {
    const source = (take(path) ?? "").replace(/^[ \t]*\/\/[^\n]*/gm, "")
    for (const [, base, name] of source.matchAll(/\binclude_(?:str|bytes)!\s{0,20}[([{]\s{0,20}(concat!\s{0,20}\(\s{0,20}env!\s{0,5}\(\s{0,5}"CARGO_MANIFEST_DIR"\s{0,5}\)\s{0,20},\s{0,20})?r?"([^"\n]{1,300})"/g)) {
      const page = /\.html?$/i.test(name) ? (base ? inCrate(name) : follow(folderOf(path), name)) : undefined
      if (page !== undefined) pages.push({ file: page, folder: folderOf(page) })
    }
    for (const [, name] of source.matchAll(/(?:#\[\s{0,20}folder\s{0,20}=\s{0,20}|\binclude_dir!\s{0,20}[([{]\s{0,20})r?"([^"\n]{1,300})"/g)) {
      const at = inCrate(name)
      if (at !== undefined) pages.push({ folder: at })
    }
  }
  return pages
}

/**
 * The programs in Rust that open a window by themselves. `others` has the folders of
 * the other apps, whose files are not of these. `unclear` has what a person has to
 * say, with the systems that are `missing` an answer.
 */
export function windowApps({ files, text, warn }, manifests, others) {
  const crates = []
  for (const path of manifests) {
    const tables = toml(text(path) ?? "")
    const own = tables.find(({ name }) => name === "package")
    if (own) crates.push({ folder: folderOf(path), file: path, tables, name: own.keys.get("name")?.match(/["']([\w-]+)["']/)?.[1].replace(/_/g, "-") }) // the others are only a workspace
  }
  // Every package has its files: what is of a server is no evidence about the app above it.
  const { found, unowned } = filesByOwner(files, new Set([...crates.map(({ folder }) => folder), ...others]), text)
  const apps = []
  const libraries = []
  const programs = []
  const unclear = []
  for (const crate of crates) {
    const { folder, file, tables } = crate
    crate.isProgram = found.get(folder).isProgram || tables.some(({ name }) => name === "bin")
    crate.isTauri = ["tauri", "tauri-runtime-wry"].some((name) => usesOf(tables, name).length)
    if (crate.isTauri) continue // it has its own destinations
    const uses = windowCrates.flatMap((name) => usesOf(tables, name))
    if (uses.length) { (crate.isProgram ? apps : libraries).push({ ...crate, uses }); continue }
    if (crate.isProgram) programs.push(crate)
    const [other] = ["dioxus-desktop", "web-view"].flatMap((name) => usesOf(tables, name))
    const desktop = !other && tables.some((table) => /^(target\..+\.)?dependencies$/.test(table.name) && /["']desktop["']/.test(table.keys.get("dioxus") ?? ""))
    if (other || desktop) unclear.push({ folder, file, name: other?.name ?? "dioxus, desktop", missing: desktops })
  }

  // Only now all the apps are known. A program whose window comes from a library of the project is one more.
  if (libraries.length) {
    const users = new Map() // name of a crate -> the ones that depend on it
    for (const crate of crates) for (const name of dependenciesOf(crate.tables)) users.set(name, [...(users.get(name) ?? []), crate])
    const known = new Set(apps.map(({ folder }) => folder))
    const isAsked = new Set()
    for (const library of libraries) {
      const seen = new Set([library.folder])
      const queue = [library]
      for (let at = queue.shift(); at; at = queue.shift()) for (const user of users.get(at.name) ?? []) if (!seen.has(user.folder)) { seen.add(user.folder); if (!user.isProgram) queue.push(user) }
      for (const { folder, file } of programs) if (seen.has(folder) && !known.has(folder) && !isAsked.has(folder)) { isAsked.add(folder); unclear.push({ folder, file, name: library.uses[0].name, isByLibrary: true, missing: desktops }) }
      if (seen.size === 1 && !apps.length && !others.length) unclear.push({ folder: library.folder, file: library.file, name: library.uses[0].name, isLibrary: true, missing: desktops })
    }
  }

  let size = 0
  for (const app of apps) {
    const { folder, file, uses, tables } = app
    const view = uses.filter(({ name }) => name === "wry")
    const main = view.length ? view : uses
    const systems = new Map() // system -> its evidence
    const see = (system, evidence) => systems.set(system, [...(systems.get(system) ?? []), evidence])
    for (const use of main) for (const system of use.systems ?? []) see(system, { file, field: fieldOf(use) })
    const open = main.find((use) => use.systems === undefined) // for every system, as far as the manifest says
    // What packs the project and is in no package is of the app only when nothing else could be packed, or when it is of a window.
    const shared = apps.length === 1 && !others.length ? unowned.filter(({ isOfWindow }) => isOfWindow || !programs.length) : []
    const shown = [...found.get(folder).packs, ...shared]
    for (const { name, keys } of tables) {
      const tool = name.match(/^package\.metadata\.([\w-]+)/)?.[1]
      if (tool !== undefined && Object.hasOwn(metadata, tool)) shown.push({ system: metadata[tool], file, field: "package.metadata." + tool })
      if (tool === "bundle" && [...keys.keys()].some((key) => key.startsWith("osx_"))) shown.push({ system: "macos", file, field: "package.metadata.bundle" })
    }
    for (const system of desktops) {
      const all = shown.filter((sign) => sign.system === system)
      if (!all.length || !(open || systems.has(system))) continue
      if (open) see(system, { file, field: fieldOf(open) })
      const named = all.filter(({ isByFolder }) => !isByFolder)
      for (const { file: from, field } of named.length ? named.slice(0, 3) : all.slice(0, 1)) see(system, field === undefined ? { file: from } : { file: from, field })
    }
    app.systems = systems
    const name = main[0].name
    const missing = desktops.filter((system) => !systems.has(system))
    if (systems.size && !view.length) unclear.push({ folder, file, name, isWindowOnly: true, missing: [...systems.keys()] })
    if (open) { if (missing.length) unclear.push({ folder, file, name, known: [...systems.keys()], missing }) }
    else for (const use of view.length ? uses.filter((other) => other.name !== "wry") : []) {
      // The window is asked for on a system where the web view is not: another kind of app there.
      const more = (use.systems ?? desktops).filter((system) => !systems.has(system))
      if (more.length) { unclear.push({ folder, file, name: use.name, isElsewhere: true, missing: more }); break }
    }

    app.pages = pagesIn(found.get(folder).sources, folder, (path) => {
      if (size > maxSource) { warn(file + ": only a part of its source was read to find the pages that it embeds"); return undefined }
      const source = text(path)
      size += source?.length ?? 0
      return source
    })
  }
  return { apps, unclear }
}
