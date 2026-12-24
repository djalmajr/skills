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

const isRenamed = (value, name) => value?.match(/\bpackage\s*=\s*["']([\w-]+)["']/)?.[1] === name

/** Where a manifest asks for a crate: the field, and the condition of `[target.<condition>.dependencies]`. */
function usesOf(tables, name) {
  const uses = []
  for (const table of tables) {
    const [, condition, one] = table.name.match(/^(?:target\.(.+)\.)?dependencies(?:\.["']?([\w-]+)["']?)?$/) ?? []
    if (!/^(target\..+\.)?dependencies(\.|$)/.test(table.name)) continue
    const isUsed = one !== undefined ? one === name || isRenamed("package = " + table.keys.get("package"), name)
      : [...table.keys].some(([key, value]) => key === name || key.startsWith(name + ".") || isRenamed(value, name))
    if (isUsed) uses.push({ name, condition, field: (condition === undefined ? "" : "target." + condition.slice(0, 120) + ".") + "dependencies." + name })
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
const metadata = [[/^package\.metadata\.(deb|generate-rpm|appimage)\b/, "linux"], [/^package\.metadata\.wix\b/, "windows"]]

/**
 * The programs in Rust that open a window by themselves. `others` has the folders of
 * the other apps, whose files are not of these. `unclear` has what a person has to say.
 */
export function windowApps({ files, text, warn }, manifests, others) {
  const apps = []
  const unclear = []
  const has = new Set(files)
  for (const path of manifests) {
    const folder = folderOf(path)
    const tables = toml(text(path) ?? "")
    if (!tables.some(({ name }) => name === "package")) continue // only a workspace
    if (["tauri", "tauri-runtime-wry"].some((name) => usesOf(tables, name).length)) continue // Tauri has its own destinations
    const uses = windowCrates.flatMap((name) => usesOf(tables, name))
    if (!uses.length) {
      const [other] = ["dioxus-desktop", "web-view"].flatMap((name) => usesOf(tables, name))
      const desktop = !other && tables.find((table) => /^(target\..+\.)?dependencies$/.test(table.name) && /["']desktop["']/.test(table.keys.get("dioxus") ?? ""))
      if (other || desktop) unclear.push({ folder, file: path, name: other?.name ?? "dioxus, desktop" })
      continue
    }
    const isProgram = has.has(under(folder, "src/main.rs")) || tables.some(({ name }) => name === "bin") || files.some((file) => file.endsWith(".rs") && folderOf(file) === under(folder, "src/bin"))
    if (!isProgram) { if (!others.length) unclear.push({ folder, file: path, name: uses[0].name, isLibrary: true }); continue }
    apps.push({ folder, file: path, uses, tables })
  }

  const owners = new Set([...apps.map(({ folder }) => folder), ...others])
  const signs = apps.length ? files.map((path) => [path, packs(path, text)]).filter(([, system]) => system) : []
  for (const app of apps) {
    const { folder, file, uses, tables } = app
    const view = uses.filter(({ name }) => name === "wry")
    const systems = new Map() // system -> its evidence
    const see = (system, evidence) => systems.set(system, [...(systems.get(system) ?? []), evidence])
    const read = (list) => list.map((use) => ({ use, systems: systemsOf(use.condition) }))
    const from = read(view.length ? view : uses)
    for (const { use, systems: list } of from) for (const system of list ?? []) see(system, { file, field: use.field })
    const isOpen = from.some(({ systems: list }) => list === undefined) // for every system, as far as the manifest says
    const shown = signs.filter(([path]) => { const owner = nearest(folderOf(path), owners); return owner === folder || (owner === undefined && owners.size === 1) }).map(([path, system]) => [system, { file: path }, packingFolder(system).test(path) && !/\.(desktop|wxs|iss|nsi|entitlements)$|(^|\/)(PKGBUILD|Info\.plist)$/.test(path)])
    for (const { name } of tables) for (const [pattern, system] of metadata) if (pattern.test(name)) shown.push([system, { file, field: name }])
    if (tables.some(({ name, keys }) => name === "package.metadata.bundle" && [...keys.keys()].some((key) => key.startsWith("osx_")))) shown.push(["macos", { file, field: "package.metadata.bundle" }])
    for (const system of desktops) {
      const all = shown.filter(([other]) => other === system)
      // The folder of a file says less than its name: it is shown only when it is all there is.
      const named = all.filter(([, , isByFolder]) => !isByFolder)
      const signsOf = (named.length ? named.slice(0, 3) : all.slice(0, 1)).map(([, evidence]) => evidence)
      if (!signsOf.length || !(isOpen || systems.has(system))) continue
      if (isOpen) see(system, { file, field: from.find(({ systems: list }) => list === undefined).use.field })
      for (const evidence of signsOf) see(system, evidence)
    }
    app.systems = systems
    app.name = view.length ? "wry" : uses[0].name
    if (!systems.size) unclear.push({ folder, file, name: app.name })
    else if (!view.length) unclear.push({ folder, file, name: app.name, isWindowOnly: true })
    // The window is asked for on a system where the web view is not: another kind of app there.
    else for (const { use, systems: list } of read(uses.filter(({ name }) => name !== "wry"))) {
      const more = (list ?? shown.map(([system]) => system)).filter((system) => !systems.has(system))
      if (more.length && !isOpen) { unclear.push({ folder, file, name: use.name, more: [...new Set(more)] }); break }
    }
  }

  // The pages inside the programs.
  let size = 0
  for (const app of apps) {
    app.pages = []
    for (const path of files) {
      if (!path.endsWith(".rs") || nearest(folderOf(path), owners) !== app.folder) continue
      if (size > maxSource) { warn(app.file + ": only a part of its source was read to find the pages that it embeds"); break }
      const source = (text(path) ?? "").replace(/^[ \t]*\/\/[^\n]*/gm, "")
      size += source.length
      const inCrate = (name) => follow(app.folder, name.replace(/^\$CARGO_MANIFEST_DIR/, "").replace(/^[/\\]+/, ""))
      for (const [, base, name] of source.matchAll(/\binclude_(?:str|bytes)!\s{0,20}[([{]\s{0,20}(concat!\s{0,20}\(\s{0,20}env!\s{0,5}\(\s{0,5}"CARGO_MANIFEST_DIR"\s{0,5}\)\s{0,20},\s{0,20})?r?"([^"\n]{1,300})"/g)) {
        const page = /\.html?$/i.test(name) ? (base ? inCrate(name) : follow(folderOf(path), name)) : undefined
        if (page !== undefined) app.pages.push({ file: page, folder: folderOf(page) })
      }
      for (const [, name] of source.matchAll(/(?:#\[\s{0,20}folder\s{0,20}=\s{0,20}|\binclude_dir!\s{0,20}[([{]\s{0,20})r?"([^"\n]{1,300})"/g)) {
        const folder = inCrate(name)
        if (folder !== undefined) app.pages.push({ folder })
      }
    }
  }
  return { apps, unclear }
}
