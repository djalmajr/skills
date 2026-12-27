// Apps whose window is a web view: the ones made in Rust without Tauri, the page of a Tauri app, and the tools that are only warned about.
import assert from "node:assert/strict"
import { symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { inspect } from "../skills/qa-workflow/scripts/destinations.mjs"
import { readVite } from "../skills/qa-workflow/scripts/destinations/code.mjs"
import { detect } from "../skills/qa-workflow/scripts/destinations/detect.mjs"
import { scan } from "../skills/qa-workflow/scripts/destinations/scan.mjs"
import { systemsOf } from "../skills/qa-workflow/scripts/destinations/rust.mjs"
import { cleanUp, doctor, fixture, settings } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const look = (files, declared) => inspect(fixture(files), declared)
const places = ({ destinations }) => destinations.map(({ id, folder }) => `${id} ${folder}`)
/** Without the program itself, which is still listed as a command, as before there were apps in Rust here. */
const windows = (seen) => places(seen).filter((place) => !/^(cli|library) /.test(place))
const inner = ({ interfaces }) => interfaces.map(({ file, by }) => [file, by])
const crate = (rest, name = "a") => `[package]\nname = "${name}"\n${rest}`
const main = { "src/main.rs": "fn main() {}\n" }
const mac = `[target.'cfg(target_os = "macos")'.dependencies]\n`
const unclear = /could not be told; declare webview-macos, webview-windows or webview-linux in ux\.destinations/

// ---- U2 ----

test("U2.1: wry only in the dependencies of macOS is an app on macOS alone", () => {
  const seen = look({ "Cargo.toml": crate(`[dependencies]\nserde = "1"\n${mac}wry = "0.57"\n`), ...main })
  assert.deepEqual(windows(seen), ["webview-macos ."])
  assert.deepEqual(seen.destinations[1].evidence, [{ file: "Cargo.toml", field: "dependencies.wry on macos" }])
  assert.equal(seen.destinations[1].isAssumed, false)
  assert.deepEqual(seen.warnings, [])
})

test("each form of a dependency by platform is read", () => {
  const of = (table) => windows(look({ "Cargo.toml": crate(table), ...main })).map((place) => place.replace(/ \.$/, ""))
  assert.deepEqual(of(`${mac}wry = { version = "0.57", optional = true }\n[target.'cfg(target_os = "linux")'.dependencies]\nwry.workspace = true\n`), ["webview-linux", "webview-macos"])
  assert.deepEqual(of(`[target.'cfg(windows)'.dependencies.wry]\nversion = "0.57"\n`), ["webview-windows"])
  assert.deepEqual(of(`[target.x86_64-pc-windows-msvc.dependencies]\nwry = "0.57"\n`), ["webview-windows"])
  assert.deepEqual(of(`${mac}view = { package = "wry", version = "0.57" }\n`), ["webview-macos"])
  for (const other of ["wryly = \"1\"", "a = \"wry\"", "# wry = \"1\""]) assert.deepEqual(of(`[dependencies]\n${other}\n`), [], other)
  assert.deepEqual(of(`[dev-dependencies]\nwry = "1"\n`), [])
})

test("a condition is read as Cargo does, and one that tells nothing apart is not clear", () => {
  const all = ["windows", "macos", "linux"]
  for (const [condition, expected] of [
    ["'cfg(unix)'", ["macos", "linux"]],
    [`'cfg(any(target_os = "macos", windows))'`, ["windows", "macos"]],
    [`'cfg(not(target_os = "windows"))'`, ["macos", "linux"]],
    [`'cfg(all(target_os = "macos", target_arch = "aarch64"))'`, ["macos"]],
    [`"cfg(target_os = \\"linux\\")"`, ["linux"]],
    ["aarch64-apple-darwin", ["macos"]],
    ["aarch64-linux-android", []],
    [`'cfg(target_os = "ios")'`, []],
    [`'cfg(not(any(target_os = "android", target_os = "ios")))'`, undefined],
    [`'cfg(feature = "window")'`, undefined],
    [undefined, undefined],
    ["cfg(" + "not(".repeat(200), undefined],
    ["cfg(" + "any(".repeat(5000), undefined],
  ]) assert.deepEqual(systemsOf(condition), expected && all.filter((system) => expected.includes(system)), String(condition).slice(0, 60))
})

test("a dependency for every system: the files that pack the app say which ones", () => {
  const app = { "Cargo.toml": crate(`[dependencies]\ntao = "0.37"\nwry = "0.57"\ntray-icon = "0.26"\n`), ...main }
  const linux = look({ ...app, "packaging/a.desktop": "[Desktop Entry]\n", "packaging/linux/b.patch": "" })
  assert.deepEqual(windows(linux), ["webview-linux ."])
  assert.deepEqual(linux.destinations[1].evidence.map(({ file }) => file), ["Cargo.toml", "packaging/a.desktop"])
  assert.deepEqual(windows(look({ ...app, PKGBUILD: "" })), ["webview-linux ."])
  assert.deepEqual(windows(look({ ...app, "macos/Info.plist": "<plist/>" })), ["webview-macos ."])
  assert.deepEqual(windows(look({ ...app, "packaging/macos/make.sh": "" })), ["webview-macos ."])
  assert.deepEqual(windows(look({ ...app, "a.wxs": "", PKGBUILD: "" })), ["webview-linux .", "webview-windows ."])
  assert.deepEqual(windows(look({ ...app, "ios/Info.plist": "<key>LSRequiresIPhoneOS</key>" })), [])
  assert.deepEqual(windows(look({ ...app, "Cargo.toml": app["Cargo.toml"] + "[package.metadata.deb]\nsection = \"net\"\n" })), ["webview-linux ."])
  // The files of a system where the web view is not used are no evidence of it.
  assert.deepEqual(windows(look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), ...main, "a.desktop": "" })), ["webview-macos ."])
})

test("when the system is not clear there is a warning, also in the doctor, until the project declares it", () => {
  const app = { "Cargo.toml": crate(`[dependencies]\nwry = "0.57"\n`), ...main }
  const seen = look(app)
  assert.deepEqual(windows(seen), [])
  assert.equal(seen.warnings.length, 1)
  assert.match(seen.warnings[0], /^Cargo\.toml: an app with a window of its own \(wry\)/)
  assert.match(seen.warnings[0], unclear)
  assert.match(doctor(fixture(app)).text, /^WARN +destinations: Cargo\.toml: an app with a window of its own/m)
  const said = doctor(fixture({ ...app, ...settings({ destinations: [{ destination: "webview-linux" }] }) }))
  assert.equal(said.status, 0)
  assert.doesNotMatch(said.text, /window of its own/)
  assert.equal(said.about("destination webview-linux").length, 1)
})

test("tao or tray-icon without wry is found, and the doubt about the web view is said", () => {
  for (const name of ["tao", "tray-icon"]) {
    const seen = look({ "Cargo.toml": crate(`${mac}${name} = "0.37"\n`), ...main })
    assert.deepEqual(windows(seen), ["webview-macos ."], name)
    assert.match(seen.warnings[0], /taken as a web view although wry is not in its dependencies/, name)
  }
  const part = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n[target.'cfg(windows)'.dependencies]\ntao = "0.37"\n`), ...main })
  assert.deepEqual(windows(part), ["webview-macos ."])
  assert.match(part.warnings[0], /tao is also used on windows, where wry is not/)
})

test("a library that uses wry is still a library, and is said", () => {
  const seen = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), "src/lib.rs": "" })
  assert.deepEqual(places(seen), ["library ."])
  assert.match(seen.warnings[0], /a library that uses wry/)
})

test("U2.2: a Tauri app, with wry in its lock file and even in its manifest, is one Tauri app", () => {
  const files = { "index.html": "", "src-tauri/tauri.conf.json": { bundle: { targets: ["dmg"] } }, "src-tauri/Cargo.lock": '[[package]]\nname = "wry"\n[[package]]\nname = "tao"\n', "src-tauri/src/main.rs": "" }
  for (const more of ["", 'wry = "0.57"\n']) {
    const seen = look({ ...files, "src-tauri/Cargo.toml": crate(`[dependencies]\ntauri = "2"\n${more}`) })
    assert.deepEqual(places(seen), ["tauri-macos src-tauri"], more)
    assert.deepEqual(seen.warnings, [], more)
  }
})

test("F5: the commands and the library that were listed without the app are still listed with it", () => {
  const wry = `${mac}wry = "0.57"\n`
  const two = crate(`[[bin]]\nname = "gui"\npath = "src/gui.rs"\n[[bin]]\nname = "ctl"\npath = "src/ctl.rs"\n`)
  for (const [manifest, more, expected] of [
    [two, { "src/gui.rs": "", "src/ctl.rs": "" }, ["cli .: bin: gui, bin: ctl"]],
    [crate('[dependencies]\nclap = "4"\n'), main, ["cli .: src/main.rs"]],
    [crate(""), { ...main, "src/lib.rs": "", "src/bin/helper.rs": "" }, ["cli .: src/main.rs, src/bin/helper.rs", "library .: src/lib.rs"]],
  ]) {
    const listed = (text) => look({ "Cargo.toml": text, ...more }).destinations.filter(({ id }) => !id.startsWith("webview")).map(({ id, folder, evidence }) => `${id} ${folder}: ${evidence.map(({ file, field }) => field ?? file).join(", ")}`)
    assert.deepEqual(listed(manifest), expected)
    assert.deepEqual(listed(manifest + wry), expected)
    assert.ok(places(look({ "Cargo.toml": manifest + wry, ...more })).includes("webview-macos ."))
  }
})

const embeds = (source, files = {}) => look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), "src/main.rs": source, "ui/index.html": "", "ui/package.json": { private: true }, "site/index.html": "", ...files })
test("a page embedded in the program is the interface of the app, and the site beside it is not", () => {
  for (const [source, files] of [
    ['const PAGE: &str = include_str!("../ui/index.html");'],
    ['static PAGE: &[u8] = include_bytes!("../ui/dist/index.html");'],
    ['static PAGE: &[u8] = include_bytes!(\n    "../ui/dist/index.html"\n);'],
    ['include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/ui/index.html"))'],
    ['#[derive(RustEmbed)]\n#[folder = "ui/dist/"]\nstruct Assets;'],
    ['#[folder = "$CARGO_MANIFEST_DIR/ui/dist"]'],
    ['include_dir!("$CARGO_MANIFEST_DIR/ui/dist")'],
    ['include_str!("../assets/index.html")', { "ui/vite.config.ts": 'export default { build: { outDir: "../assets" } }' }],
  ]) {
    const seen = embeds(source, files)
    assert.deepEqual(windows(seen), ["web site", "webview-macos ."], source)
    assert.deepEqual(inner(seen), [["ui/index.html", "Cargo.toml"]], source)
    assert.deepEqual(seen.warnings, [], source)
  }
  assert.deepEqual(inner(embeds('include_str!("../panel.html")', { "panel.html": "" })), [["panel.html", "Cargo.toml"]])
})

test("a page that no program embeds stays web, with a warning; a server that embeds one is not an app", () => {
  for (const source of ["", '// include_str!("../ui/index.html")', 'include_str!("../notes.txt")', 'include_str!("/etc/index.html")', 'include_str!("../../../index.html")']) {
    const seen = embeds(source)
    assert.deepEqual(windows(seen), ["web site", "web ui", "webview-macos ."], source)
    assert.match(seen.warnings[0], /^Cargo\.toml: which page this app shows could not be told/, source)
  }
  // Embedded from a build whose page nothing tells.
  const built = embeds('include_str!("../dist/index.html")', { "ui/vite.config.ts": "export default { build: { outDir: process.env.OUT } }" })
  assert.deepEqual(windows(built), ["web site", "web ui", "webview-macos ."])
  assert.match(built.warnings[0], /which page this app shows could not be told/)
  const server = look({ "Cargo.toml": crate('[dependencies]\naxum = "0.8"\n'), "src/main.rs": 'include_str!("../ui/index.html")', "ui/index.html": "" })
  assert.deepEqual(windows(server), ["api .", "web ui"])
})

// ---- U3 ----

test("no engine is offered for a window that is a web view, and what is left is said", () => {
  const files = { "Cargo.toml": crate(`${mac}wry = "0.57"\n`), "src/main.rs": 'include_str!("../ui/index.html")', "ui/index.html": "" }
  const result = doctor(fixture(files))
  assert.equal(result.status, 0)
  const [said, ...others] = result.about("destination webview-macos")
  assert.equal(others.length, 0)
  assert.match(said, /^WARN .*: no tool of this skill drives it: its window is a web view, and @e2e-dev\/desktop runs on macOS only and does not support web views; use instead the page in a browser, when it opens alone.*Tear for the logic.*the project's own test runner \[https:\/\/e2e\.com\/docs\/desktop, /)
  assert.doesNotMatch(result.text, /install[^\n]*@e2e-dev\/desktop/)
  assert.doesNotMatch(result.text, /install[^\n]* e2e /)
  assert.match(result.about("exploration")[0], /^INFO .*needs a screen that a tool drives, and none was found/)
  // Not even with a target of that engine.
  const target = 'import { desktop } from "@e2e-dev/desktop";\nexport default { targets: [{ engine: desktop(), app: { appPath: "a.app" } }] }'
  assert.equal(look({ ...files, "e2e.config.ts": target }).destinations.find(({ id }) => id === "webview-macos").status, "no tool known")
  // The control: a native app gets it.
  const native = doctor(fixture({ "A.xcodeproj/project.pbxproj": 'productType = "com.apple.product-type.application";\nSDKROOT = macosx;\n' }))
  assert.match(native.about("destination macos")[0], /@e2e-dev\/desktop.*npm install --save-dev e2e @e2e-dev\/desktop/)
})

// ---- U4 ----

const vite = (config) => ({ "frontend/index.html": "", "frontend/package.json": { name: "front", private: true, scripts: { build: "vite build" } }, "frontend/vite.config.ts": config })
const plain = 'import { defineConfig } from "vite"\nexport default defineConfig({ build: { outDir: "../dist" } })'
const computed = "export default { build: { outDir: process.env.OUT } }"
const conf = (build) => ({ "tauri.conf.json": { build, bundle: { targets: ["deb"] } } })

test("the page whose build Tauri shows is the interface of the app, and U4.1: a site beside it stays web", () => {
  for (const config of [
    plain,
    'export default defineConfig(({ mode }) => ({ plugins: [], build: { outDir: "../dist" } }))',
    'export default defineConfig(() => { return { build: { emptyOutDir: true, outDir: "../dist" } } })',
    'const outDir = "../dist"\nexport default { build: { outDir } }',
  ]) {
    const seen = look({ ...conf({ frontendDist: "dist" }), ...vite(config), "site/index.html": "" })
    assert.deepEqual(places(seen), ["tauri-linux .", "web site"], config)
    assert.deepEqual(inner(seen), [["frontend/index.html", "tauri.conf.json"]], config)
    assert.deepEqual(seen.warnings, [], config)
  }
  // With a page in the root too, the command says which one it is.
  const root = look({ ...conf({ frontendDist: "dist", beforeBuildCommand: "npm --prefix frontend run build" }), ...vite(plain), "index.html": "" })
  assert.deepEqual([places(root), inner(root), root.warnings], [["tauri-linux .", "web ."], [["frontend/index.html", "tauri.conf.json"]], []])
  const usual = look({ "src-tauri/tauri.conf.json": { build: { frontendDist: "../dist" }, bundle: { targets: ["deb"] } }, ...vite(plain), "site/index.html": "" })
  assert.deepEqual(places(usual), ["tauri-linux src-tauri", "web site"])
  assert.deepEqual(inner(usual), [["frontend/index.html", "src-tauri/tauri.conf.json"]])
})

test("the commands of the app name its page when outDir does not", () => {
  const scripts = { "package.json": { name: "root", private: true, scripts: { "build:ui": "npm --prefix frontend run build", both: "npm run build:ui && npm --prefix site run build" } } }
  const site = { "site/index.html": "", "site/package.json": { name: "site" } }
  const seen = (build, files = {}) => look({ ...conf({ frontendDist: "dist", ...build }), ...vite(computed), ...scripts, ...site, ...files })
  for (const build of [
    { beforeBuildCommand: { script: "npm run build", cwd: "frontend" } },
    { beforeBuildCommand: { script: "npm run build", cwd: "./frontend" }, beforeDevCommand: "npm run dev" },
    { beforeBuildCommand: "cd frontend && npm run build" },
    { beforeBuildCommand: "npm --prefix frontend run build" },
    { beforeBuildCommand: "pnpm --filter front build" },
    { beforeBuildCommand: "vite build --config frontend/vite.config.ts" },
    { beforeBuildCommand: "npm run build:ui" },
    { beforeDevCommand: { script: "vite", cwd: "frontend", wait: false } },
  ]) {
    const result = seen(build)
    assert.deepEqual(places(result), ["tauri-linux .", "web site"], JSON.stringify(build))
    assert.deepEqual(inner(result), [["frontend/index.html", "tauri.conf.json"]], JSON.stringify(build))
  }
  // Two pages, or none: it is said, and nothing is hidden.
  for (const build of [{ beforeBuildCommand: "npm run both" }, { beforeBuildCommand: "make" }, { beforeBuildCommand: { script: 7, cwd: [] } }, {}]) {
    const result = seen(build)
    assert.deepEqual(places(result), ["tauri-linux .", "web frontend", "web site"], JSON.stringify(build))
    assert.match(result.warnings[0], /^tauri\.conf\.json: which page this app shows could not be told/, JSON.stringify(build))
  }
  const two = seen({ beforeBuildCommand: "npm --prefix frontend run build" }, { "frontend/vite.config.ts": plain, "site/vite.config.ts": plain })
  assert.deepEqual(places(two), ["tauri-linux .", "web site"]) // both write there, and the command says which
})

test("a script that calls itself does not hold the search", () => {
  const seen = look({ ...conf({ frontendDist: "dist", beforeBuildCommand: "npm run a" }), "package.json": { private: true, scripts: { a: "npm run b && npm run b", b: "npm run a && npm run a" } }, ...vite(computed) })
  assert.deepEqual(places(seen), ["tauri-linux .", "web frontend"])
})

// ---- the other tools whose window is a web view ----

test("an app of another tool with a web view is at least a warning", () => {
  const cases = {
    Wails: { "go.mod": "module a\n\nrequire github.com/wailsapp/wails/v2 v2.10.1\n", "main.go": "package main\n" },
    "webview in Go": { "go.mod": "module a\nrequire (\n\tgithub.com/webview/webview_go v0.0.0\n)\n", "main.go": "package main\n" },
    Neutralino: { "neutralino.config.json": {} },
    "pywebview in a list": { "requirements.txt": "pywebview==5.1\n" },
    "pywebview in a project": { "pyproject.toml": '[project]\ndependencies = ["pywebview>=5"]\n' },
    WebView2: { "A.csproj": '<Project><ItemGroup><PackageReference Include="Microsoft.Web.WebView2" Version="1.0" /></ItemGroup></Project>' },
    Photino: { "A.csproj": '<PackageReference Include="Photino.NET" Version="3" />' },
    "Blazor in MAUI": { "A.csproj": '<PackageReference Include="Microsoft.AspNetCore.Components.WebView.Maui" />' },
    Electrobun: { "package.json": { private: true, dependencies: { electrobun: "1" } } },
    Dioxus: { "Cargo.toml": crate('[dependencies]\ndioxus = { version = "0.6", features = ["desktop"] }\n'), ...main },
  }
  for (const [what, files] of Object.entries(cases)) {
    const seen = look(files)
    assert.equal(seen.warnings.length, 1, `${what}: ${seen.warnings}`)
    assert.match(seen.warnings[0], unclear, what)
    assert.deepEqual(look(files, [{ id: "webview-macos", applies: true }]).warnings, [], what)
  }
  for (const files of [
    { "go.mod": "module a\n// github.com/wailsapp/wails/v2 v2\n", "main.go": "package main\n" }, { "requirements.txt": "pywebview-tools\n" },
    { "A.csproj": '<PackageReference Include="Newtonsoft.Json" />' }, { "Cargo.toml": crate('[dependencies]\ndioxus = { version = "0.6", features = ["web"] }\n'), ...main },
  ]) assert.deepEqual(look(files).warnings, [], JSON.stringify(files))
})

test("a Mac app that links WebKit is said, and stays a native app", () => {
  const project = (more) => ({ "A.xcodeproj/project.pbxproj": `productType = "com.apple.product-type.application";\nSDKROOT = macosx;\n${more}` })
  const seen = look(project("/* WebKit.framework in Frameworks */"))
  assert.deepEqual(places(seen), ["macos ."])
  assert.match(seen.warnings[0], /links WebKit, so its window may be a web view, which @e2e-dev\/desktop does not support; if it is, declare webview-macos/)
  assert.deepEqual(look(project("")).warnings, [])
  assert.match(look({ "Package.swift": '.executableTarget(name: "a", linkerSettings: [.linkedFramework("WebKit")])' }).warnings[0], /links WebKit/)
})

// ---- what is only a part of the evidence, of another owner, or one match among several ----

const also = /^Cargo\.toml: wry is used on every system, and the project shows the app only on ([a-z, ]+); whether it is also for ([a-z, ]+) could not be told; declare [\w-, ]+ in ux\.destinations, or with applies: false and the reason$/
const general = '[dependencies]\nwry = "0.57"\n'
const linux = `[target.'cfg(target_os = "linux")'.dependencies]\nwry = { version = "0.57", features = ["x11"] }\n`
for (const [name, table, files, shown, missing] of [
  ["F1.1: a general dependency and a table of Linux", general + linux, {}, "linux", "windows, macos"],
  ["F1.2: every system but the phones, and a table of Linux", `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]\nwry = "0.57"\n${linux}`, {}, "linux", "windows, macos"],
  ["F1.3: a general dependency and a table of macOS", `${general}${mac}wry = "0.57"\n`, {}, "macos", "windows, linux"],
  ["F1.4: a general dependency, a table of Linux and an Info.plist", general + linux, { "Info.plist": "" }, "macos, linux", "windows"],
  ["F1.5: a general dependency and one file that packs", general, { PKGBUILD: "" }, "linux", "windows, macos"],
]) test(`${name}: what could not be told is said`, () => {
  const files2 = { "Cargo.toml": crate(table), ...main, ...files }
  const seen = look(files2)
  assert.deepEqual(windows(seen), shown.split(", ").map((system) => `webview-${system} .`).sort())
  assert.equal(seen.warnings.length, 1)
  assert.deepEqual(seen.warnings[0].match(also)?.slice(1, 3).map((list) => list.split(", ").sort()), [shown, missing].map((list) => list.split(", ").sort()), seen.warnings[0])
  // Each system can be answered with a no; one that has no answer is still asked.
  const no = missing.split(", ").map((system) => ({ id: `webview-${system}`, applies: false, reason: "no" }))
  assert.deepEqual(look(files2, no).warnings, [])
  if (no.length > 1) assert.equal(look(files2, no.slice(1)).warnings.length, 1)
})

test("a general dependency with a sign of every system, or none of them general, has no warning", () => {
  assert.deepEqual(look({ "Cargo.toml": crate(general), ...main, PKGBUILD: "", "Info.plist": "", "a.wxs": "" }).warnings, [])
  assert.deepEqual(look({ "Cargo.toml": crate(linux), ...main }).warnings, [])
})

test("the window crate for every system, beside wry for one, is said", () => {
  const seen = look({ "Cargo.toml": crate(`[dependencies]\ntao = "0.37"\n${mac}wry = "0.57"\n`), ...main })
  assert.deepEqual(windows(seen), ["webview-macos ."])
  assert.match(seen.warnings[0], /tao is also used on windows, linux, where wry is not/)
})

const app = (place = "") => ({ [`${place}Cargo.toml`]: crate(`${mac}wry = "0.57"\n`), [`${place}src/main.rs`]: 'include_str!("../ui/index.html")', [`${place}ui/index.html`]: "" })
const server = (place) => ({ [`${place}Cargo.toml`]: crate('[dependencies]\naxum = "0.8"\n', "server"), [`${place}src/main.rs`]: 'include_str!("../admin/index.html")', [`${place}admin/index.html`]: "" })
test("F2.1: the page that another crate embeds is not the interface of the app above it", () => {
  const seen = look({ ...app(), ...server("crates/server/") })
  assert.deepEqual(windows(seen), ["api crates/server", "web crates/server/admin", "webview-macos ."])
  assert.deepEqual(inner(seen), [["ui/index.html", "Cargo.toml"]])
})

test("F2.2: what packs another crate is no evidence for the app above it", () => {
  const files = { ...app(), "Cargo.toml": crate(general), ...server("server/") }
  for (const file of ["server/PKGBUILD", "server/packaging/linux/a.sh", "server/a.desktop"]) assert.deepEqual(windows(look({ ...files, [file]: "" })).filter((place) => place.startsWith("webview")), [], file)
  assert.ok(windows(look({ ...files, PKGBUILD: "" })).includes("webview-linux ."))
})

test("F2.3: with sibling members each one has its own files, and one of no crate is only of the app when it is of a window", () => {
  const files = { "Cargo.toml": "[workspace]\n", ...app("app/"), "app/Cargo.toml": crate(general), ...server("server/") }
  assert.deepEqual(inner(look(files)), [["app/ui/index.html", "app/Cargo.toml"]])
  assert.ok(places(look(files)).includes("web server/admin"))
  assert.ok(!places(look({ ...files, PKGBUILD: "" })).includes("webview-linux app")) // it may pack the server
  assert.ok(places(look({ ...files, "a.desktop": "" })).includes("webview-linux app"))
  const alone = { "Cargo.toml": "[workspace]\n", ...app("app/"), "app/Cargo.toml": crate(general), PKGBUILD: "" }
  assert.ok(places(look(alone)).includes("webview-linux app"))
})

const src = (build) => ({ "src-tauri/tauri.conf.json": { build: { frontendDist: "../dist", ...build }, bundle: { targets: ["deb"] } } })
// ---- the folder of the page, written from the place of the config ----

const here = (path, more = "") => `fileURLToPath(new URL(${path}, import.meta.url${more}))`
const node = 'import { fileURLToPath } from "node:url"\n'
const rooted = (root, before = node, rest = "") => `${before}export default defineConfig({ root: ${root}, build: { outDir: "../dist" }${rest} })`

test("a root that a config takes from its own address is a folder that is known", () => {
  for (const config of [
    rooted(here('"."')),
    rooted(here("'./'")),
    rooted("page", `${node}const page = ${here('"."')}\n`),
    rooted("page", `${node}const page: string = fileURLToPath(\n  new URL(".", import.meta.url),\n)\n`),
    rooted(here('"."').replace("fileURLToPath", "toPath"), 'import { fileURLToPath as toPath } from "url"\n'),
    rooted("url." + here('"."'), 'import * as url from "node:url"\n'),
  ]) {
    const { root, outDir } = readVite(config)
    assert.deepEqual([root?.replace("/", ""), outDir], [".", "../dist"], config)
  }
  assert.equal(readVite(rooted(here('"./web"'))).root, "./web")
  assert.equal(readVite(rooted(here('"../web/"'))).root, "../web/")

  const seen = look({ ...conf({ frontendDist: "dist" }), ...vite(rooted("page", `${node}const page = ${here('"."')}\n`)), "site/index.html": "" })
  assert.deepEqual(places(seen).filter((place) => place.startsWith("web ")), ["web site"])
  assert.deepEqual(inner(seen).map(([file]) => file), ["frontend/index.html"])
})

test("a root that only looks like the address of the config is not guessed", () => {
  for (const config of [
    rooted(here("process.env.ROOT")),
    rooted(here("`./${name}`")),
    rooted(here('""')), // the config itself, and not its folder
    rooted(here('"/web"')),
    rooted(here('"file:///web"')),
    rooted(here('"./a%20b"')),
    rooted(here('"./web?x"')),
    rooted(here('" ./web"')), // an address drops the space
    rooted('fileURLToPath(new URL(".", base))'),
    rooted(here('"."') + ' + "/web"'),
    rooted('process.env.BASE + ' + here('"."')),
    rooted(`join(${here('"."')}, "web")`),
    rooted(here('"."'), 'import { fileURLToPath } from "./own.mjs"\n'),
    rooted(here('"."'), ""),
    rooted(here('"."'), node, ", ...shared"),
    rooted("page", `${node}let page = ${here('"."')}\n`),
    // In a function, the `root` that is found may be of something else.
    `${node}const paths = { root: ${here('".."')} }\nexport default defineConfig(({ mode }) => ({ build: { outDir: "../dist" } }))`,
    `${node}export default defineConfig(({ mode }) => ({ test: { root: ${here('"./tests"')} } }))`,
  ]) assert.equal(readVite(config).root, undefined, config)
  // In an object, only its own field counts.
  assert.equal(readVite(`${node}export default defineConfig({ test: { root: ${here('"./tests"')} } })`).root, ".")
  // The folder of the build starts at the root, and not at the config.
  for (const wrap of [(fields) => `defineConfig(${fields})`, (fields) => `defineConfig(() => (${fields}))`]) {
    assert.equal(readVite(`${node}export default ${wrap(`{ root: "web", build: { outDir: ${here('"../dist"')} } }`)}`).outDir, undefined)
  }
})

const site = { "site/index.html": "", "site/package.json": {}, "site/vite.config.ts": 'export default { build: { outDir: "../dist" } }' }
const rootIs = (seen, ...others) => {
  assert.deepEqual(inner(seen), [["index.html", "src-tauri/tauri.conf.json"]])
  assert.deepEqual(places(seen), ["tauri-linux src-tauri", ...others])
}
test("F3.1: the page of the root, without a Vite config, is not replaced by a site that writes to the same folder", () => {
  const files = { "package.json": { private: true, scripts: { build: "tsc && vite build" } }, "index.html": "", ...site }
  const doubt = look({ ...src(), ...files })
  rootIs(doubt, "web site")
  assert.match(doubt.warnings[0], /^src-tauri\/tauri\.conf\.json: which page this app shows could not be told, because more than one could be; .*: site$/)
  // The command is the answer, and then there is no doubt.
  for (const command of ["npm run build", "vite build", { script: "npm run build", cwd: ".." }]) {
    const seen = look({ ...src({ beforeBuildCommand: command }), ...files })
    rootIs(seen, "web site")
    assert.deepEqual(seen.warnings, [], JSON.stringify(command))
  }
})

test("F3.2: the page of the root, with a computed outDir, is not replaced either", () => {
  const files = { "package.json": { private: true, scripts: { build: "vite build" } }, "index.html": "", "vite.config.ts": 'export default { build: { outDir: resolve(__dirname, "dist") } }', ...site }
  const doubt = look({ ...src(), ...files })
  rootIs(doubt, "web site")
  assert.equal(doubt.warnings.length, 1)
  const seen = look({ ...src({ beforeBuildCommand: "npm run build" }), ...files })
  rootIs(seen, "web site")
  assert.deepEqual(seen.warnings, [])
})

test("F3.3: a page of tests that writes to the same folder does not take the place of the root", () => {
  const files = { "package.json": { private: true, scripts: { build: "vite build" } }, "index.html": "", "vite.config.ts": "export default {}", "harness/index.html": "", "harness/vite.config.ts": 'export default { build: { outDir: "../dist" } }' }
  const seen = look({ ...src({ beforeBuildCommand: "npm run build" }), ...files })
  rootIs(seen, "web harness")
  assert.deepEqual(seen.warnings, [])
  rootIs(look({ ...src(), ...files }), "web harness")
})

test("F3.4: a site that writes to a folder of its own changes nothing", () => {
  const seen = look({ ...src(), "index.html": "", ...site, "site/vite.config.ts": 'export default { build: { outDir: "../dist/site" } }' })
  rootIs(seen, "web site")
  assert.deepEqual(seen.warnings, [])
})

test("F3.5: the only page that writes there is a doubt while another one does not say where it writes", () => {
  const seen = look({ ...src(), ...site, "app/index.html": "", "app/vite.config.ts": "export default { build: { outDir: process.env.OUT } }" })
  assert.deepEqual(places(seen), ["tauri-linux src-tauri", "web app", "web site"])
  assert.match(seen.warnings[0], /could not be told.*: app, site$/)
})

test("F3.6: a program beside the page does not say which page it builds", () => {
  const seen = look({ ...src({ beforeBuildCommand: "node build.mjs" }), "package.json": {}, "build.mjs": "", "index.html": "", ...site })
  rootIs(seen, "web site")
  assert.equal(seen.warnings.length, 1)
})

const lib = (name = "view") => ({ [`crates/${name}/Cargo.toml`]: crate(general, name), [`crates/${name}/src/lib.rs`]: "" })
test("F4.1: a library with wry beside the app that was found is not said to have no app", () => {
  for (const order of ["crates/app/", "crates/zapp/"]) assert.deepEqual(look({ "Cargo.toml": "[workspace]\n", ...lib(), ...app(order) }).warnings, [], order)
})

test("F4.2: beside a Tauri app there is no warning, and alone there is one", () => {
  assert.deepEqual(look({ ...lib(), "index.html": "", ...src() }).warnings, [])
  assert.match(look(lib()).warnings[0], /^crates\/view\/Cargo\.toml: a library that uses wry, and the app that is made with it was not found/)
})

test("F4.3: a program that gets its window from a library of the project is said, also beside another app", () => {
  const user = (dependency) => ({ "crates/desk/Cargo.toml": crate(`[dependencies]\n${dependency}\n`, "desk"), "crates/desk/src/main.rs": "" })
  for (const more of [{}, app("crates/app/")]) for (const dependency of ["view = { path = \"../view\" }", "v = { package = \"view\", path = \"../view\" }"]) {
    const seen = look({ ...lib(), ...user(dependency), ...more })
    assert.equal(seen.warnings.length, 1, dependency)
    assert.match(seen.warnings[0], /^crates\/desk\/Cargo\.toml: a program that uses a library of the project with a window \(wry\).*with the path crates\/desk/)
  }
  // Through another library too.
  const far = look({ ...lib(), "crates/mid/Cargo.toml": crate("[dependencies]\nview.path = \"../view\"\n", "mid"), "crates/mid/src/lib.rs": "", ...user("mid = { path = \"../mid\" }") })
  assert.match(far.warnings[0], /^crates\/desk\/Cargo\.toml: a program that uses a library/)
})

test("F6: the files are gone over a fixed number of times, whatever the number of apps", () => {
  const cost = (count) => {
    const files = {}
    for (let i = 0; i < count; i++) Object.assign(files, { [`a${i}/Cargo.toml`]: crate(`${mac}wry = "0.57"\n`, `a${i}`), [`a${i}/src/main.rs`]: 'include_str!("../ui/index.html")', [`a${i}/ui/index.html`]: "", [`a${i}/ui/vite.config.ts`]: "export default {}" })
    const project = scan(fixture(files))
    let visits = 0
    const reads = new Map()
    const counted = new Proxy(project.files, { get: (list, key) => { if (typeof key === "string" && /^\d+$/.test(key)) visits++; return Reflect.get(list, key) } })
    const { destinations } = detect({ ...project, files: counted, text: (path) => { reads.set(path, (reads.get(path) ?? 0) + 1); return project.text(path) } })
    assert.equal(destinations.filter(({ id }) => id === "webview-macos").length, count)
    return { visits: visits / project.files.length, reads: Math.max(...reads.values()) }
  }
  assert.deepEqual(cost(40), cost(10))
})

test("F7: the text of a condition is not shown, only the systems that were understood", () => {
  const files = { "Cargo.toml": crate(`[target.'cfg(all(target_os = "macos", token = "sk-live-123"))'.dependencies]\nwry = "0.57"\n[package.metadata.deb.variants.sk-live-456]\na = 1\n`), ...main }
  const seen = look(files)
  assert.deepEqual(windows(seen), ["webview-macos ."])
  assert.ok(JSON.stringify(seen).includes("dependencies.wry on macos"))
  assert.doesNotMatch(JSON.stringify(seen) + doctor(fixture(files)).text, /sk-live|token/)
  const packed = look({ ...files, "Cargo.toml": files["Cargo.toml"].replace(/\[target[^\n]*/, "[dependencies]") })
  assert.ok(JSON.stringify(packed).includes("package.metadata.deb"))
  assert.doesNotMatch(JSON.stringify(packed), /sk-live/)
})

test("F9: a web that is declared in one folder does not answer for another one", () => {
  const files = { ...conf({ frontendDist: "dist" }), ...vite(computed), "site/index.html": "" }
  const web = (folder, applies) => ({ id: "web", folder, applies, ...(applies ? {} : { reason: "inside" }) })
  const asked = (...declared) => look(files, declared).warnings.map((text) => text.match(/could not be told.*: ([^:]*)$/)?.[1])
  assert.deepEqual(asked(), ["frontend, site"])
  assert.deepEqual(asked(web("site", true)), ["frontend"])
  assert.deepEqual(asked(web("site", false)), ["frontend"])
  assert.deepEqual(asked(web("frontend", false)), ["site"])
  assert.deepEqual(asked(web("frontend", false), web("site", true)), [])
  assert.deepEqual(asked({ id: "api", applies: true }), ["frontend, site"])
  // The same for the systems of two apps.
  const two = { ...app("a/"), "a/Cargo.toml": crate(general), ...app("b/"), "b/Cargo.toml": crate(general) }
  assert.deepEqual(look(two, [{ id: "webview-linux", folder: "a", applies: true }]).warnings.map((text) => text.split(":")[0]), ["b/Cargo.toml"])
  assert.equal(look(two, [{ id: "webview-linux", folder: ".", applies: true }]).warnings.length, 2)
})

// ---- the command says more than the config ----

const front = (script, more = {}) => ({ "package.json": { private: true }, "frontend/package.json": { name: "front", scripts: { build: script } }, "frontend/index.html": "", "frontend/vite.config.ts": "export default defineConfig({ plugins: [] })", ...more })
const { "frontend/vite.config.ts": _, ...bare } = front("vite build")
for (const [name, script, command] of [
  ["C1: --outDir in the script", "vite build --outDir ../dist", "npm --prefix frontend run build"],
  ["C2: --outDir= in the script, with cwd", "tsc && vite build --outDir=../dist", { script: "npm run build", cwd: "../frontend" }],
  ["C3: --outDir in the command of Tauri", "vite build", "cd frontend && npx vite build --outDir ../dist"],
  ["C4: the build is copied by the script", "vite build && cp -r dist ../dist", "npm --prefix frontend run build"],
]) test(`${name}: the page that the command builds is the interface, also beside a site that writes there`, () => {
  for (const [more, others] of [[{}, []], [site, ["web site"]]]) {
    const seen = look({ ...src({ beforeBuildCommand: command }), ...front(script, more) })
    assert.deepEqual([places(seen), inner(seen), seen.warnings], [["tauri-linux src-tauri", ...others], [["frontend/index.html", "src-tauri/tauri.conf.json"]], []])
  }
})

for (const [name, files] of [
  ["C5: a page without a Vite config that the package of the app builds", { ...bare, "package.json": { private: true, scripts: { build: "npm --prefix frontend run build" } } }],
  ["C5b: a page that another builder builds", { ...bare, "frontend/package.json": { scripts: { build: "webpack" } } }],
  ["C6: a page whose script passes --outDir", front("vite build --outDir ../dist")],
  ["C7: a page whose script copies the build", front("vite build && cp -r dist ../dist")],
  ["C8: a page that a script of the root sends there", front("vite build", { "package.json": { private: true, scripts: { ui: "vite build frontend --outDir ../dist" } } })],
  ["C9: a page that a script of the root copies there", front("vite build", { "package.json": { private: true, scripts: { ui: "npm --prefix frontend run build && cp -r frontend/dist dist" } } })],
]) test(`${name}, and no command that says it: the site that writes there is not taken in silence`, () => {
  for (const build of [{}, { beforeBuildCommand: "make ui" }]) {
    const seen = look({ ...src(build), ...files, ...site })
    assert.deepEqual([places(seen), inner(seen)], [["tauri-linux src-tauri", "web frontend", "web site"], []])
    assert.match(seen.warnings[0], /could not be told, because more than one could be|could not be told; .*: frontend, site$/)
  }
})

test("C10: the usual page is kept, and said, beside one whose script sends its build there", () => {
  for (const config of [{}, { "vite.config.ts": "export default {}" }]) {
    const seen = look({ ...src(), ...front("vite build --outDir ../dist"), "index.html": "", ...config })
    rootIs(seen, "web frontend")
    assert.match(seen.warnings[0], /because more than one could be.*: frontend$/)
  }
})

const plainSites = {
  "without a config, built by Vite": { "site/index.html": "", "site/package.json": { scripts: { dev: "vite", build: "tsc && vite build" } } },
  "with a config without outDir": { "site/index.html": "", "site/package.json": { scripts: { build: "vite build" } }, "site/vite.config.ts": "export default {}" },
  "static": { "site/index.html": "", "site/deep/index.html": "" },
  "with a package and no build": { "site/index.html": "", "site/package.json": { scripts: { start: "serve ." } } },
}
for (const [kind, other] of Object.entries(plainSites)) test(`C11: a site ${kind} is no rival, and nothing is asked`, () => {
  const rust = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), "src/main.rs": 'include_str!("../assets/index.html")', "ui/index.html": "", "ui/package.json": { scripts: { build: "vite build" } }, "ui/vite.config.ts": 'export default { build: { outDir: "../assets" } }', ...other })
  assert.deepEqual([windows(rust), inner(rust), rust.warnings], [["web site", "webview-macos ."], [["ui/index.html", "Cargo.toml"]], []])
  for (const build of [{}, { beforeBuildCommand: "make ui" }]) {
    const seen = look({ ...src(build), ...vite(plain), ...other })
    assert.deepEqual([places(seen), inner(seen), seen.warnings], [["tauri-linux src-tauri", "web site"], [["frontend/index.html", "src-tauri/tauri.conf.json"]], []])
    // Beside the usual page, without a config or with a computed one.
    for (const config of [{}, { "vite.config.ts": computed }]) {
      const root = look({ ...src(build), "index.html": "", "package.json": { private: true, scripts: { build: "vite build" } }, ...config, ...other })
      rootIs(root, "web site")
      assert.deepEqual(root.warnings, [])
    }
  }
})

test("C15: a folder that an option gives has its own scripts, and not the ones above", () => {
  const { "frontend/package.json": _, ...files } = front("vite build", { "package.json": { private: true, scripts: { build: "vite build" } }, "index.html": "" })
  const seen = look({ ...src({ beforeBuildCommand: "npm --prefix frontend run build" }), ...files })
  assert.deepEqual([places(seen), inner(seen), seen.warnings], [["tauri-linux src-tauri", "web ."], [["frontend/index.html", "src-tauri/tauri.conf.json"]], []])
})

test("C11b: Vite without a config writes to dist beside the page, and that is read as an answer", () => {
  const seen = look({ ...src({ frontendDist: "../frontend/dist" }), ...bare, ...site, "index.html": "" })
  assert.deepEqual([inner(seen), seen.warnings], [[["frontend/index.html", "src-tauri/tauri.conf.json"]], []])
  // Two pages write there then: the one without a config counts, and the usual one is kept with a warning.
  const two = look({ ...src(), "index.html": "", "package.json": { private: true, scripts: { build: "vite build" } }, ...site })
  rootIs(two, "web site")
  assert.equal(two.warnings.length, 1)
  const far = look({ ...src({ frontendDist: "../app/dist" }), ...front("vite build"), "app/index.html": "", "app/package.json": { scripts: { build: "vite build" } }, "frontend/vite.config.ts": computed })
  assert.deepEqual([inner(far), far.warnings], [[["app/index.html", "src-tauri/tauri.conf.json"]], []])
})

test("C12: of two pages that the command builds, the config says which one goes there", () => {
  const both = src({ beforeBuildCommand: "npm --prefix frontend run build && npm --prefix site run build" })
  const other = { "site/index.html": "", "site/package.json": {}, "site/vite.config.ts": "export default {}" }
  // The site goes to its own folder: the other one is the answer, when its config says it and when it says nothing.
  for (const config of [plain, computed]) {
    const seen = look({ ...both, ...front("vite build"), "frontend/vite.config.ts": config, ...other })
    assert.deepEqual([places(seen), inner(seen), seen.warnings], [["tauri-linux src-tauri", "web site"], [["frontend/index.html", "src-tauri/tauri.conf.json"]], []], config)
  }
})

for (const [name, files] of [["without a config", bare], ["with a computed outDir", front("vite build", { "frontend/vite.config.ts": computed })], ["with --outDir", front("vite build --outDir ../dist")]]) test(`C13: of two pages that the command builds, only the site says that it goes there, and the one of the app is ${name}: it is said`, () => {
  for (const command of ["npm --prefix frontend run build && npm --prefix site run build", "npm --prefix site run build && npm --prefix frontend run build"]) {
    const seen = look({ ...src({ beforeBuildCommand: command }), ...files, ...site })
    assert.deepEqual([places(seen), inner(seen)], [["tauri-linux src-tauri", "web frontend", "web site"], []])
    assert.match(seen.warnings[0], /because|could not be told; .*: frontend, site$/)
  }
  // The same with the page of the app in the root: it is kept, and said.
  const root = Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("frontend/")).map(([path, text]) => [path.slice(9), text]))
  const seen = look({ ...src({ beforeBuildCommand: "npm run build && npm --prefix site run build" }), ...root, ...site })
  rootIs(seen, "web site")
  assert.match(seen.warnings[0], /because more than one could be.*: site$/)
})

test("C14: the page that writes there is the answer when the package of the app builds it, or when it is the usual one", () => {
  const other = { ...site, "site/vite.config.ts": computed }
  const command = "npm run build && npm --prefix site run build"
  const seen = look({ ...src({ beforeBuildCommand: command }), ...front("vite build"), "frontend/vite.config.ts": plain, "package.json": { private: true, scripts: { build: "npm --prefix frontend run build" } }, ...other })
  assert.deepEqual([inner(seen), seen.warnings], [[["frontend/index.html", "src-tauri/tauri.conf.json"]], []])
  const root = look({ ...src({ beforeBuildCommand: command }), "index.html": "", "package.json": { private: true, scripts: { build: "vite build" } }, "vite.config.ts": "export default {}", ...other })
  rootIs(root, "web site")
  assert.deepEqual(root.warnings, [])
  // A computed one too, when the other page that the command builds is known to go to its own folder.
  const own = look({ ...src({ beforeBuildCommand: command }), "index.html": "", "package.json": { private: true, scripts: { build: "vite build" } }, "vite.config.ts": computed, ...plainSites["without a config, built by Vite"] })
  rootIs(own, "web site")
  assert.deepEqual(own.warnings, [])
  // Without the second sign it is asked.
  const asked = look({ ...src({ beforeBuildCommand: "npm --prefix frontend run build && npm --prefix site run build" }), ...front("vite build"), "frontend/vite.config.ts": plain, ...other })
  assert.equal(asked.warnings.length, 1)
})

// ---- rules that no test held ----

test("R1: what is in no package is of neither of two apps", () => {
  const seen = look({ "Cargo.toml": "[workspace]\n", ...app("a/"), "a/Cargo.toml": crate(general), ...app("b/"), "b/Cargo.toml": crate(general), "a.desktop": "", PKGBUILD: "" })
  assert.deepEqual(places(seen).filter((place) => place.startsWith("webview")), [])
  assert.equal(seen.warnings.length, 2)
})

test("R2: what is in no package may be of the Tauri or the Electron app beside", () => {
  const one = { "Cargo.toml": "[workspace]\n", ...app("tray/"), "tray/Cargo.toml": crate(general), "a.desktop": "" }
  const found = (files) => places(look(files)).includes("webview-linux tray")
  assert.equal(found(one), true)
  assert.equal(found({ ...one, ...src(), "index.html": "" }), false)
  assert.equal(found({ ...one, "desk/package.json": { private: true, devDependencies: { electron: "40" } } }), false)
})

test("R3: a crate with programs only in src/bin is an app, and not a library", () => {
  for (const file of ["src/bin/gui.rs", "src/bin/gui/main.rs"]) {
    const seen = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), [file]: "" })
    assert.ok(places(seen).includes("webview-macos ."), file)
    assert.deepEqual(seen.warnings, [], file)
  }
})

test("R4: a command in the root that names the config of a site builds the site, and not the page of the root", () => {
  const seen = look({ ...src({ beforeBuildCommand: "vite build --config site/vite.config.ts" }), "package.json": {}, "index.html": "", ...site, "site/vite.config.ts": computed })
  assert.deepEqual([places(seen), inner(seen), seen.warnings], [["tauri-linux src-tauri", "web ."], [["site/index.html", "src-tauri/tauri.conf.json"]], []])
})

// ---- files nobody checked ----

test("a large source, a link and a command made to be slow are read in little time", () => {
  const root = fixture({
    "Cargo.toml": crate(`${mac}wry = "0.57"\n`), "src/main.rs": "include_str!(".repeat(100_000), "src/b.rs": '#[folder = "'.repeat(100_000), "index.html": "",
    ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`src/big${i}.rs`, "a".repeat(1_500_000)])),
    "app/tauri.conf.json": { build: { frontendDist: "../dist", beforeBuildCommand: "cd a && ".repeat(50_000) } }, "v/vite.config.ts": "export default f(".repeat(10_000),
  })
  const outside = join(root, "../outside.rs")
  writeFileSync(outside, 'include_str!("../index.html")')
  try { symlinkSync(outside, join(root, "src/linked.rs")) } catch (error) { if (error.code !== "EPERM") throw error }
  const start = Date.now()
  const seen = inspect(root)
  assert.ok(Date.now() - start < 10_000, `${Date.now() - start} ms`)
  assert.ok(places(seen).includes("webview-macos ."))
  assert.ok(seen.warnings.some((text) => /only a part of its source was read/.test(text)), seen.warnings.join("\n"))
  assert.ok(!inner(seen).some(([, by]) => by === "Cargo.toml"))
})
