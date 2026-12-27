// Says where a product runs from the files it has. Each answer carries the file, and the field, that gave it.
import { pageFinder } from "./pages.mjs"
import { toml, windowApps } from "./rust.mjs"
import { follow, folderOf, isInside, isRecord, json, nameOf, nearest, under } from "./scan.mjs"

const systemsOfDesktop = ["windows", "macos", "linux"]
const pageFrameworks = ["next", "nuxt", "astro", "gatsby", "@sveltejs/kit", "@angular/core", "@remix-run/react", "@react-router/dev", "@tanstack/react-start", "@tanstack/solid-start", "@solidjs/start"]
const apiFrameworks = {
  node: ["express", "fastify", "hono", "koa", "elysia", "@nestjs/core", "@hapi/hapi"],
  cargo: ["axum", "actix-web", "rocket", "warp", "poem", "salvo"],
  go: ["github.com/gin-gonic/gin", "github.com/labstack/echo", "github.com/go-chi/chi", "github.com/gofiber/fiber", "github.com/gorilla/mux"],
  python: ["fastapi", "flask", "django", "starlette", "litestar"],
}
/** The ones whose own documentation renders pages with templates. */
const canRender = new Set(["express", "@nestjs/core", "@hapi/hapi", "rocket", "github.com/gin-gonic/gin", "github.com/labstack/echo", "github.com/gofiber/fiber", "flask", "django", "starlette", "fastapi", "litestar"])
const isTemplate = (path) => /(^|\/)(templates|views)\/(.+\/)?[^/]+\.(html?|jinja2?|j2|ejs|pug|hbs|handlebars|njk|eta|mustache|tmpl|gohtml|tera)$/i.test(path)
const queueClients = ["bullmq", "kafkajs", "amqplib"]
const argumentParsers = ["clap", "argh", "pico-args", "lexopt", "structopt", "bpaf"]
/** Other tools whose app is a page in a window. What each one builds for is not in a field that this reads. */
const windowTools = {
  node: ["electrobun", "@neutralinojs/lib", "@webviewjs/webview"],
  go: ["github.com/wailsapp/wails", "github.com/webview/webview_go", "github.com/webview/webview"],
  python: ["pywebview"],
  dotnet: ["Microsoft.Web.WebView2", "Photino.NET", "Photino.Blazor", "Microsoft.AspNetCore.Components.WebView"],
}
const bundles = { deb: "linux", rpm: "linux", appimage: "linux", nsis: "windows", msi: "windows", app: "macos", dmg: "macos" }

const own = (record, key) => (isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined)

export function detect(project) {
  const { files, folders, text, warn } = project
  const has = new Set(files)
  const found = new Map() // id and folder -> { id, folder, evidence, assumed }
  const interfaces = []
  const languages = new Set()
  const servers = [] // frameworks that answer requests: { folder, file, field, name }

  function add(id, folder, file, field, isAssumed = false) {
    const key = id + "\n" + folder
    if (!found.has(key)) found.set(key, { id, folder, evidence: [], isAssumed, seen: new Set() })
    const place = found.get(key)
    place.isAssumed &&= isAssumed
    if (place.seen.has(file + "\n" + field)) return
    place.seen.add(file + "\n" + field)
    place.evidence.push(field === undefined ? { file } : { file, field })
  }
  function serve(folder, file, field, name) {
    add("api", folder, file, field)
    servers.push({ folder, file, field, name })
  }

  // What an app generates for a system is part of that app: its files are not a product of their own.
  const claimed = new Set()
  const isClaimed = (path) => claimed.size > 0 && nearest(path, claimed) !== undefined
  const claim = (folder, names) => { for (const name of names) claimed.add(under(folder, name)) }
  const depthOf = (path) => path.split("/").length
  const named = (test) => files.filter((path) => test(nameOf(path)) && !isClaimed(path))
  const manifests = new Map()
  for (const path of named((name) => name === "package.json")) {
    languages.add("typescript")
    const manifest = json(project, path)
    manifests.set(folderOf(path), isRecord(manifest) ? manifest : {})
  }
  const field = (manifest, name) => ["dependencies", "devDependencies"].find((group) => own(manifest[group], name) !== undefined)

  // ---- apps that carry their own window: the page inside them is not a web page of the product ----

  const pages = [] // folders whose page is the interface of an app: { folder, by }
  const unclear = [] // apps with a window that a person has to complete: { folder, text }
  const lost = [] // apps whose page was not found: { folder, by }
  const isPage = (folder) => ["index.html", "public/index.html"].some((name) => has.has(under(folder, name))) || isOwnVite(folder) || pageFrameworks.some((name) => field(manifests.get(folder) ?? {}, name))
  const isOwnVite = (folder) => ["js", "ts", "mjs", "mts", "cjs", "cts"].some((ext) => has.has(under(folder, "vite.config." + ext)))
  const pagesOf = pageFinder(project, manifests, isPage)

  const tauriFiles = named((name) => /^(tauri\.conf\.json5?|Tauri\.toml)$/.test(name))
  for (const path of tauriFiles.sort((a, b) => depthOf(a) - depthOf(b))) {
    if (isClaimed(path)) continue
    const folder = folderOf(path)
    const read = (name) => (has.has(under(folder, name)) ? json(project, under(folder, name)) : undefined)
    const config = path.endsWith(".json") ? json(project, path) : undefined
    if (isRecord(own(config, "tauri"))) {
      warn(path + ": this is a Tauri 1 app; what is known here is of Tauri 2. Declare its destinations in ux.destinations")
      pages.push({ folder: folderOf(folder), by: path })
      continue
    }
    if (!path.endsWith(".json")) warn(path + ": its fields were not read, only its name")
    const targets = (value) => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((item) => typeof item === "string") : []).map((item) => item.toLowerCase())
    const declared = own(own(config, "bundle"), "active") === false ? [] : targets(own(own(config, "bundle"), "targets"))
    for (const system of systemsOfDesktop) {
      const ofSystem = "tauri." + system + ".conf.json"
      const special = targets(own(own(read(ofSystem), "bundle"), "targets"))
      const [list, file] = special.length ? [special, under(folder, ofSystem)] : [declared, path]
      const known = list.filter((item) => item === "all" || Object.hasOwn(bundles, item))
      if (!known.length) add("tauri-" + system, folder, path, undefined, true)
      else for (const item of known) if (item === "all" || bundles[item] === system) add("tauri-" + system, folder, file, "bundle.targets: " + item)
      if (has.has(under(folder, ofSystem)) && found.has("tauri-" + system + "\n" + folder)) add("tauri-" + system, folder, under(folder, ofSystem))
    }
    for (const [system, generated] of [["android", "gen/android"], ["ios", "gen/apple"]]) {
      if (folders.has(under(folder, generated))) add("tauri-" + system, folder, under(folder, generated))
      if (has.has(under(folder, "tauri." + system + ".conf.json"))) add("tauri-" + system, folder, under(folder, "tauri." + system + ".conf.json"))
    }
    const build = own(config, "build")
    const built = follow(folder, own(build, "frontendDist"))
    // Its commands run in the folder of the page, which has the package.json; `cwd` is from the folder of the config.
    const inner = pagesOf(built, folderOf(folder), [own(build, "beforeBuildCommand"), own(build, "beforeDevCommand")], folder, nearest(folderOf(folder), manifests) ?? folderOf(folder))
    for (const page of inner.folders) pages.push({ folder: page, by: path })
    if (inner.isDoubt || (!inner.isFound && built !== undefined)) lost.push({ folder, by: path, isDoubt: inner.isDoubt })
    claim(folder, ["gen"])
  }

  for (const [folder, manifest] of manifests) {
    const file = under(folder, "package.json")
    const electron = field(manifest, "electron")
    if (electron) {
      const { systems, from, at } = electronSystems(folder, manifest)
      for (const system of systems) {
        add("electron-" + system, folder, file, electron + ".electron", !from)
        if (from) add("electron-" + system, folder, from, at(system))
      }
      pages.push({ folder, by: file, isWhole: true })
    }
    const native = own(manifest.dependencies, "react-native") !== undefined ? "react-native" : own(manifest.dependencies, "expo") !== undefined ? "expo" : undefined
    if (native) {
      const appFile = under(folder, "app.json")
      const app = has.has(appFile) ? json(project, appFile) : undefined
      const expo = own(app, "expo")
      const platforms = Array.isArray(own(expo, "platforms")) ? expo.platforms : undefined
      const seen = ["android", "ios"].filter((system) => platforms ? platforms.includes(system) : folders.has(under(folder, system)) || isRecord(own(expo, system)))
      for (const system of seen.length || platforms ? seen : ["android", "ios"]) {
        const id = "react-native-" + system
        add(id, folder, file, "dependencies." + native, !seen.length)
        if (platforms) add(id, folder, appFile, "expo.platforms")
        else if (isRecord(own(expo, system))) add(id, folder, appFile, "expo." + system)
        if (folders.has(under(folder, system))) add(id, folder, under(folder, system))
      }
      if (platforms?.includes("web")) add("web", folder, appFile, "expo.platforms")
      else if (own(manifest.dependencies, "react-native-web") !== undefined) add("web", folder, file, "dependencies.react-native-web")
      claim(folder, ["android", "ios"])
    }
  }

  function electronSystems(folder, manifest) {
    const file = under(folder, "package.json")
    const keys = { macos: "mac", windows: "win", linux: "linux" }
    const builder = own(manifest, "build")
    const inPackage = systemsOfDesktop.filter((system) => own(builder, keys[system]) !== undefined)
    if (inPackage.length) return { systems: inPackage, from: file, at: (system) => "build." + keys[system] }
    for (const name of ["electron-builder.yml", "electron-builder.yaml", "electron-builder.json", "electron-builder.json5"]) {
      const path = under(folder, name)
      const content = has.has(path) ? text(path) ?? "" : ""
      const config = name.endsWith(".json") && has.has(path) ? json(project, path) : undefined
      const systems = systemsOfDesktop.filter((system) => name.endsWith(".json") ? own(config, keys[system]) !== undefined : new RegExp("^[ \\t]{0,2}[\"']?" + keys[system] + "[\"']?[ \\t]*:", "m").test(content))
      if (systems.length) return { systems, from: path, at: (system) => keys[system] }
    }
    const forge = ["forge.config.js", "forge.config.cjs", "forge.config.mjs", "forge.config.ts"].map((name) => under(folder, name)).find((path) => has.has(path))
    const source = forge ? text(forge) ?? "" : JSON.stringify(own(own(own(manifest, "config"), "forge"), "makers") ?? "")
    const makers = { windows: ["squirrel", "wix", "msix", "appx"], macos: ["dmg", "pkg"], linux: ["deb", "rpm", "flatpak", "snap"] }
    const systems = systemsOfDesktop.filter((system) => makers[system].some((name) => source.includes("@electron-forge/maker-" + name)))
    // The zip maker is of any system, unless it names one.
    if (source.includes("@electron-forge/maker-zip")) {
      if (!/["'](darwin|win32|linux)["']/.test(source)) return { systems: systemsOfDesktop }
      for (const [name, system] of [["darwin", "macos"], ["win32", "windows"], ["linux", "linux"]]) if (new RegExp("[\"']" + name + "[\"']").test(source) && !systems.includes(system)) systems.push(system)
    }
    return systems.length ? { systems, from: forge ?? file, at: () => (forge ? "makers" : "config.forge.makers") } : { systems: systemsOfDesktop }
  }

  const shellFolders = [...new Set([...found.values()].map(({ folder }) => folder))]
  const windows = windowApps(project, named((name) => name === "Cargo.toml"), shellFolders)
  for (const { folder, file, systems, pages: embedded } of windows.apps) {
    for (const [system, evidence] of systems) for (const { file: from, field } of evidence) add("webview-" + system, folder, from, field)
    for (const { file: page, folder: at } of embedded) {
      const inner = pagesOf(at, folder)
      for (const one of inner.folders) pages.push({ folder: one, by: file })
      if (page !== undefined && nameOf(page) !== "index.html" && has.has(page)) interfaces.push({ file: page, folder: at, by: file })
      if (inner.isDoubt || (!inner.isFound && !has.has(page))) lost.push({ folder, by: file, isDoubt: inner.isDoubt })
    }
    if (!embedded.length) lost.push({ folder, by: file })
  }
  const teach = (folder, missing) => "; declare " + ["macos", "windows", "linux"].filter((system) => missing.includes(system)).map((system) => "webview-" + system).join(", ").replace(/, ([^,]*)$/, " or $1") + " in ux.destinations" + (folder === "." ? "" : ", with the path " + folder)
  const inside = ", and web with applies: false if its page is only the inside of the app"
  const ask = (folder, missing, text) => unclear.push({ folder, missing, text })
  for (const { folder, file, name, known, missing, isLibrary, isByLibrary, isWindowOnly, isElsewhere } of windows.unclear) ask(folder, missing, file + ": " + (
    isLibrary ? "a library that uses " + name + ", and the app that is made with it was not found" + teach(folder, missing) + ", when there is one"
      : isByLibrary ? "a program that uses a library of the project with a window (" + name + "): whether it opens one, and on which systems, could not be told" + teach(folder, missing) + ", or with applies: false and the reason"
      : isWindowOnly ? "an app with a window of its own (" + name + "), taken as a web view although wry is not in its dependencies; if it draws its window without one, declare windows, macos or linux in ux.destinations, and the webview- ones with applies: false"
      : isElsewhere ? name + " is also used on " + missing.join(", ") + ", where wry is not: what the window is there could not be told" + teach(folder, missing) + ", or windows, macos or linux when it is not a web view"
      : known?.length ? name + " is used on every system, and the project shows the app only on " + known.join(", ") + "; whether it is also for " + missing.join(", ") + " could not be told" + teach(folder, missing) + ", or with applies: false and the reason"
      : "an app with a window of its own (" + name + "), and the systems it is for could not be told" + teach(folder, missing) + inside))
  const saw = (file, name) => ask(folderOf(file), systemsOfDesktop, file + ": an app whose window is a web view (" + name + "), made with a tool that this check does not know; the systems it is for could not be told" + teach(folderOf(file), systemsOfDesktop) + inside)
  for (const [folder, manifest] of manifests) for (const name of windowTools.node) if (field(manifest, name)) { saw(under(folder, "package.json"), name); break }
  for (const path of named((name) => name === "neutralino.config.json")) saw(path, "Neutralinojs")
  for (const path of named((name) => /\.(cs|fs|vb)proj$/.test(name))) {
    const content = text(path) ?? ""
    const name = windowTools.dotnet.find((one) => new RegExp("<PackageReference\\s[^>]{0,200}[\"']" + one.replace(/\./g, "\\.") + "(\\.[\\w.]+)?[\"']", "i").test(content))
    if (name) saw(path, name)
  }

  const capacitors = new Map()
  for (const path of named((name) => /^capacitor\.config\.(json|ts|js)$/.test(name))) capacitors.set(folderOf(path), path)
  for (const [folder, manifest] of manifests) if (!capacitors.has(folder) && own(manifest.dependencies, "@capacitor/core") !== undefined && ["android", "ios"].some((system) => field(manifest, "@capacitor/" + system))) capacitors.set(folder, undefined)
  for (const [folder, path] of capacitors) {
    const manifest = manifests.get(folder) ?? {}
    if (path?.endsWith(".json")) json(project, path)
    const from = path ?? under(folder, "package.json")
    const seen = ["android", "ios"].filter((system) => folders.has(under(folder, system)) || field(manifest, "@capacitor/" + system))
    for (const system of seen.length ? seen : ["android", "ios"]) {
      const id = "capacitor-" + system
      const group = field(manifest, "@capacitor/" + system)
      add(id, folder, from, path ? undefined : "dependencies.@capacitor/core", !seen.length)
      if (group) add(id, folder, under(folder, "package.json"), group + ".@capacitor/" + system)
      if (folders.has(under(folder, system))) add(id, folder, under(folder, system))
    }
    pages.push({ folder, by: from })
    claim(folder, ["android", "ios"])
  }

  for (const path of named((name) => name === "pubspec.yaml")) {
    if (!/^[ \t]+sdk[ \t]*:[ \t]*flutter\b/m.test(text(path) ?? "")) continue
    const folder = folderOf(path)
    const systems = [...systemsOfDesktop, "android", "ios", "web"]
    const seen = systems.filter((system) => folders.has(under(folder, system)))
    for (const system of seen) {
      add("flutter-" + system, folder, path, "sdk: flutter")
      add("flutter-" + system, folder, under(folder, system))
    }
    if (!seen.length) add("library", folder, path, "sdk: flutter, with no folder of a system")
    claim(folder, systems)
  }
  // ---- pages ----

  const isOwnApp = (folder) => manifests.has(folder) || isOwnVite(folder)
  const appOf = (folder) => {
    for (let at = folder; at !== "."; at = folderOf(at)) if (isOwnApp(at)) return at
    return "."
  }
  const shells = new Map(pages.map((page) => [page.folder, page]))
  const wholes = new Map(pages.filter((page) => page.isWhole).map((page) => [page.folder, page]))
  const shellOf = (folder) => {
    if (shells.has(folder)) return shells.get(folder)
    const above = nearest(folder, wholes)
    return above !== undefined && appOf(folder) === appOf(above) ? wholes.get(above) : undefined
  }
  const html = named((name) => name === "index.html")
  const roots = new Set()
  for (const path of html.sort((a, b) => depthOf(a) - depthOf(b) || (a < b ? -1 : 1))) {
    const folder = nameOf(folderOf(path)) === "public" ? folderOf(folderOf(path)) : folderOf(path)
    const shell = shellOf(folder)
    if (shell) { interfaces.push({ file: path, folder, by: shell.by }); continue }
    // Pages below another page are the same site, unless they are an app of their own.
    let above = isOwnApp(folder) ? undefined : nearest(folder, roots)
    if (above !== undefined && appOf(folder) !== appOf(above)) above = undefined
    if (above === undefined) roots.add(folder)
    add("web", above ?? folder, path)
  }
  for (const [folder, manifest] of manifests) for (const name of pageFrameworks) {
    const group = field(manifest, name)
    if (!group) continue
    const file = under(folder, "package.json")
    const shell = shellOf(folder)
    if (shell) interfaces.push({ file, folder, by: shell.by })
    else if (name !== "@angular/core" || has.has(under(folder, "angular.json"))) add("web", folder, file, group + "." + name)
  }

  // Each page that is listed as web may be the one: the question is about all of them.
  const listed = [...found.values()].filter(({ id }) => id === "web").map(({ folder }) => folder)
  const shown = new Set(interfaces.map(({ by }) => by))
  for (const { folder, by, isDoubt } of lost) if (isDoubt || !shown.has(by)) unclear.push({ folder, pages: listed, by, isTied: isDoubt && shown.has(by) })

  // ---- commands, operations, libraries and services ----

  for (const [folder, manifest] of manifests) {
    const file = under(folder, "package.json")
    for (const name of apiFrameworks.node) if (own(manifest.dependencies, name) !== undefined) serve(folder, file, "dependencies." + name, name)
    for (const name of queueClients) if (own(manifest.dependencies, name) !== undefined) add("service", folder, file, "dependencies." + name)
    const bin = own(manifest, "bin")
    if (typeof bin === "string" || (isRecord(bin) && Object.keys(bin).length)) add("cli", folder, file, "bin")
    // `npm init` writes "main" in every project: alone, it says something only when nothing else does.
    const isOther = bin !== undefined || ["api", "web", "service"].some((id) => found.has(id + "\n" + folder))
    const entry = ["exports", "module", "types", ...(isOther ? [] : ["main"])].find((name) => own(manifest, name) !== undefined)
    if (entry && manifest.private !== true && !field(manifest, "electron")) add("library", folder, file, entry)
  }

  const programs = new Map() // src/bin of a crate -> its files
  for (const path of files) if (path.endsWith(".rs") && nameOf(folderOf(path)) === "bin") programs.set(folderOf(path), [...(programs.get(folderOf(path)) ?? []), path])
  for (const path of named((name) => name === "Cargo.toml")) {
    languages.add("rust")
    const folder = folderOf(path)
    const tables = toml(text(path) ?? "")
    const table = (name) => tables.find((t) => t.name === name)?.keys
    const dependency = (name) => tables.some((t) => /^(target\..*\.)?dependencies$/.test(t.name) ? t.keys.has(name) || [...t.keys.keys()].some((key) => key.startsWith(name + ".")) : new RegExp("^(target\\..*\\.)?dependencies\\." + name + "$").test(t.name))
    if (!table("package")) continue // only a workspace
    const isTauri = dependency("tauri")
    const api = apiFrameworks.cargo.filter(dependency)
    const hasMain = has.has(under(folder, "src/main.rs"))
    for (const name of api) if (!isTauri) serve(folder, path, "dependencies." + name, name)
    const bins = tables.filter((t) => t.name === "bin").map((t) => ({ name: t.keys.get("name")?.match(/["']([^"']+)["']/)?.[1] ?? "?", path: t.keys.get("path")?.match(/["']([^"']+)["']/)?.[1] }))
    const others = bins.filter((bin) => bin.path !== "src/main.rs" && (bin.path !== undefined || bins.length > 1 || !hasMain))
    const parser = argumentParsers.find(dependency)
    if (isTauri || api.length) {
      if (parser) for (const bin of others) add("cli", folder, path, "bin: " + bin.name)
    } else if (bins.length) for (const bin of bins) add("cli", folder, path, "bin: " + bin.name)
    else if (hasMain) add("cli", folder, under(folder, "src/main.rs"))
    if (parser || !(isTauri || api.length)) for (const file of programs.get(under(folder, "src/bin")) ?? []) add("cli", folder, file)
    if (!isTauri && table("package").get("publish") !== "false" && (table("lib") || has.has(under(folder, "src/lib.rs")))) add("library", folder, table("lib") ? path : under(folder, "src/lib.rs"), table("lib") ? "lib" : undefined)
  }

  const modules = new Set(named((name) => name === "go.mod").map(folderOf))
  const mainsOf = new Map([...modules].map((folder) => [folder, []]))
  if (modules.size) for (const path of files) if (nameOf(path) === "main.go") mainsOf.get(nearest(folderOf(path), modules))?.push(path)
  for (const path of named((name) => name === "go.mod")) {
    const folder = folderOf(path)
    const content = (text(path) ?? "").replace(/\/\/[^\n]*/g, "")
    const requires = (name) => new RegExp("^[ \\t]*(?:require[ \\t]+)?" + name.replace(/[.]/g, "\\.") + "(?:/v\\d+)?\\s+v", "m").test(content)
    const window = windowTools.go.find(requires)
    if (window) saw(path, window)
    for (const name of apiFrameworks.go) if (requires(name)) serve(folder, path, "require " + name, name)
    const mains = mainsOf.get(folder)
    for (const file of mains) {
      const source = text(file) ?? ""
      if (/"net\/http"/.test(source) && /\bListenAndServe/.test(source)) serve(folder, file, "net/http ListenAndServe", "net/http")
      else if (!/^[ \t]*package[ \t]+main\b/m.test(source)) continue
      else if (!apiFrameworks.go.some((name) => source.includes('"' + name))) add("cli", folder, file)
    }
    if (!mains.length) add("library", folder, path, "no main.go")
  }

  for (const path of named((name) => name === "pyproject.toml" || name === "requirements.txt")) {
    const folder = folderOf(path)
    const content = text(path) ?? ""
    const isList = path.endsWith(".txt")
    const requires = (name) => new RegExp(isList ? "^[ \\t]*" + name + "[ \\t]*(?:[\\[=<>~!;#]|$)" : "[\"']" + name + "\\s*(?:[\\[=<>~!;][^\"']*)?[\"']|^" + name + "[ \\t]*=", "mi").test(content)
    for (const name of apiFrameworks.python) if (requires(name)) serve(folder, path, name, name)
    for (const name of windowTools.python) if (requires(name)) saw(path, name)
    if (isList) continue
    const tables = toml(content)
    const scripts = tables.find((t) => t.name === "project.scripts" || t.name === "tool.poetry.scripts")
    if (scripts?.keys.size) add("cli", folder, path, scripts.name)
    else if (tables.some((t) => t.name === "build-system") && !found.has("api\n" + folder)) add("library", folder, path, "build-system")
  }

  for (const path of named(() => true)) {
    const name = nameOf(path)
    const folder = folderOf(path)
    if (/^(.+\.)?Dockerfile(\..+)?$/.test(name)) {
      const start = (text(path) ?? "").match(/^[ \t]*(CMD|ENTRYPOINT)\b/im)?.[1]
      if (start) add("service", folder, path, start.toUpperCase())
    } else if (name === "Procfile" || name === "Chart.yaml") add("service", folder, path)
    else if (name.endsWith(".service") && /^\[Service\]/m.test(text(path) ?? "")) add("service", folder, path, "[Service]")
    else if (/^wrangler\.jsonc?$/.test(name)) { if (own(json(project, path, true), "main") !== undefined) add("service", folder, path, "main") }
    else if (name === "wrangler.toml") { if (toml(text(path) ?? "")[0].keys.has("main")) add("service", folder, path, "main") }
  }

  // ---- native apps ----

  for (const path of named((name) => /^build\.gradle(\.kts)?$/.test(name))) {
    if (/kotlin|com\.android\./i.test(text(path) ?? "")) languages.add("kotlin")
    const lines = (text(path) ?? "").split("\n").filter((line) => !/\bapply\s*\(?\s*false|^\s*\/\//.test(line))
    const plugin = (name) => lines.some((line) => line.includes("com.android." + name) || new RegExp("libs\\.plugins\\.[\\w.]*android\\.?" + name + "\\b", "i").test(line))
    if (plugin("application")) add("android", folderOf(path), path, "com.android.application")
    else if (plugin("library")) add("library", folderOf(path), path, "com.android.library")
  }
  const webKit = (folder, file) => unclear.push({ folder, missing: ["macos"], text: file + ": it links WebKit, so its window may be a web view, which @e2e-dev/desktop does not support; if it is, declare webview-macos in ux.destinations, and macos with applies: false" })
  for (const path of named((name) => name === "project.pbxproj")) {
    const bundle = folderOf(path)
    if (!bundle.endsWith(".xcodeproj")) continue
    languages.add("swift")
    const content = text(path)
    const folder = folderOf(bundle)
    if (content === undefined) continue
    if (!content.includes("com.apple.product-type.application\"")) { if (/com\.apple\.product-type\.(framework|library)/.test(content)) add("library", folder, path, "productType"); continue }
    const seen = new Set()
    for (const [, key, value] of content.matchAll(/\b(SDKROOT|SUPPORTED_PLATFORMS)\s*=\s*"?([^";\n]*)/g)) {
      if (/\biphoneos/.test(value)) { seen.add("ios"); add("ios", folder, path, key + ": iphoneos") }
      if (/\bmacosx/.test(value)) { seen.add("macos"); add("macos", folder, path, key + ": macosx") }
    }
    if (seen.has("macos") && content.includes("WebKit.framework")) webKit(folder, path)
    if (!seen.size) warn(path + ": an Apple app, and the system it is for could not be told; declare ios or macos in ux.destinations")
  }
  for (const path of named((name) => name === "Package.swift")) {
    languages.add("swift")
    const content = (text(path) ?? "").replace(/^[ \t]*\/\/[^\n]*/gm, "")
    if (/\.executable(Target)?\s*\(/.test(content)) add("cli", folderOf(path), path, "executableTarget")
    if (/\.library\s*\(/.test(content)) add("library", folderOf(path), path, "library")
    if (/\.linkedFramework\(\s{0,20}"WebKit"/.test(content)) webKit(folderOf(path), path)
  }

  // The description of an API is evidence of the API beside it. Alone, it is an API whose code is somewhere else.
  const apis = new Set([...found.values()].filter(({ id }) => id === "api").map(({ folder }) => folder))
  for (const path of named((name) => /^(openapi|swagger)\.(json|ya?ml)$/.test(name))) add("api", nearest(folderOf(path), apis) ?? (apis.size === 1 ? [...apis][0] : folderOf(path)), path)

  // A server can also send pages, and its manifest does not say it.
  const templates = files.filter(isTemplate)
  const mayRender = []
  for (const { folder, file, field, name } of servers) {
    if (mayRender.some((other) => other.folder === folder) || found.has("web\n" + folder)) continue
    const template = templates.find((path) => isInside(path, folder))
    if (template) mayRender.push({ folder, file: template, name })
    else if (canRender.has(name)) mayRender.push({ folder, file, field, name })
  }

  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  return {
    unclear,
    mayRender: mayRender.sort((a, b) => order(a.folder, b.folder)),
    destinations: [...found.values()].map(({ seen: _, ...place }) => place).sort((a, b) => order(a.id, b.id) || order(a.folder, b.folder)),
    interfaces: interfaces.sort((a, b) => order(a.file, b.file)),
    languages: [...languages].sort(),
  }
}
