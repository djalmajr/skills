// Apps whose window is a web view: the ones made in Rust without Tauri, the page of a Tauri app, and the tools that are only warned about.
import assert from "node:assert/strict"
import { symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { inspect } from "../skills/ux-flows/scripts/destinations.mjs"
import { systemsOf } from "../skills/ux-flows/scripts/destinations/rust.mjs"
import { cleanUp, doctor, fixture, settings } from "./ux-flows-doctor-fixture.test.mjs"

afterEach(cleanUp)

const look = (files, declared) => inspect(fixture(files), declared)
const places = ({ destinations }) => destinations.map(({ id, folder }) => `${id} ${folder}`)
const inner = ({ interfaces }) => interfaces.map(({ file, by }) => [file, by])
const crate = (rest, name = "a") => `[package]\nname = "${name}"\n${rest}`
const main = { "src/main.rs": "fn main() {}\n" }
const mac = `[target.'cfg(target_os = "macos")'.dependencies]\n`
const unclear = /could not be told; declare webview-macos, webview-windows or webview-linux in ux\.destinations/

// ---- U2 ----

test("U2.1: wry only in the dependencies of macOS is an app on macOS alone", () => {
  const seen = look({ "Cargo.toml": crate(`[dependencies]\nserde = "1"\n${mac}wry = "0.57"\n`), ...main })
  assert.deepEqual(places(seen), ["webview-macos ."])
  assert.deepEqual(seen.destinations[0].evidence, [{ file: "Cargo.toml", field: `target.'cfg(target_os = "macos")'.dependencies.wry` }])
  assert.equal(seen.destinations[0].isAssumed, false)
  assert.deepEqual(seen.warnings, [])
})

test("each form of a dependency by platform is read", () => {
  const of = (table) => places(look({ "Cargo.toml": crate(table), ...main })).map((place) => place.replace(/ \.$/, ""))
  assert.deepEqual(of(`${mac}wry = { version = "0.57", optional = true }\n[target.'cfg(target_os = "linux")'.dependencies]\nwry.workspace = true\n`), ["webview-linux", "webview-macos"])
  assert.deepEqual(of(`[target.'cfg(windows)'.dependencies.wry]\nversion = "0.57"\n`), ["webview-windows"])
  assert.deepEqual(of(`[target.x86_64-pc-windows-msvc.dependencies]\nwry = "0.57"\n`), ["webview-windows"])
  assert.deepEqual(of(`${mac}view = { package = "wry", version = "0.57" }\n`), ["webview-macos"])
  for (const other of ["wryly = \"1\"", "a = \"wry\"", "# wry = \"1\""]) assert.deepEqual(of(`[dependencies]\n${other}\n`), ["cli"], other)
  assert.deepEqual(of(`[dev-dependencies]\nwry = "1"\n`), ["cli"])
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
  assert.deepEqual(places(linux), ["webview-linux ."])
  assert.deepEqual(linux.destinations[0].evidence.map(({ file }) => file), ["Cargo.toml", "packaging/a.desktop"])
  assert.deepEqual(places(look({ ...app, PKGBUILD: "" })), ["webview-linux ."])
  assert.deepEqual(places(look({ ...app, "macos/Info.plist": "<plist/>" })), ["webview-macos ."])
  assert.deepEqual(places(look({ ...app, "packaging/macos/make.sh": "" })), ["webview-macos ."])
  assert.deepEqual(places(look({ ...app, "a.wxs": "", PKGBUILD: "" })), ["webview-linux .", "webview-windows ."])
  assert.deepEqual(places(look({ ...app, "ios/Info.plist": "<key>LSRequiresIPhoneOS</key>" })), [])
  assert.deepEqual(places(look({ ...app, "Cargo.toml": app["Cargo.toml"] + "[package.metadata.deb]\nsection = \"net\"\n" })), ["webview-linux ."])
  // The files of a system where the web view is not used are no evidence of it.
  assert.deepEqual(places(look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), ...main, "a.desktop": "" })), ["webview-macos ."])
})

test("when the system is not clear there is a warning, also in the doctor, until the project declares it", () => {
  const app = { "Cargo.toml": crate(`[dependencies]\nwry = "0.57"\n`), ...main }
  const seen = look(app)
  assert.deepEqual(places(seen), [])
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
    assert.deepEqual(places(seen), ["webview-macos ."], name)
    assert.match(seen.warnings[0], /taken as a web view although wry is not in its dependencies/, name)
  }
  const part = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n[target.'cfg(windows)'.dependencies]\ntao = "0.37"\n`), ...main })
  assert.deepEqual(places(part), ["webview-macos ."])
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

test("the program of the app is not a command, and the ones beside it are", () => {
  const seen = look({ "Cargo.toml": crate(`${mac}wry = "0.57"\n`), ...main, "src/lib.rs": "", "src/bin/helper.rs": "" })
  assert.deepEqual(places(seen), ["cli .", "webview-macos ."])
  assert.deepEqual(seen.destinations[0].evidence, [{ file: "src/bin/helper.rs" }])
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
    assert.deepEqual(places(seen), ["web site", "webview-macos ."], source)
    assert.deepEqual(inner(seen), [["ui/index.html", "Cargo.toml"]], source)
    assert.deepEqual(seen.warnings, [], source)
  }
  assert.deepEqual(inner(embeds('include_str!("../panel.html")', { "panel.html": "" })), [["panel.html", "Cargo.toml"]])
})

test("a page that no program embeds stays web, with a warning; a server that embeds one is not an app", () => {
  for (const source of ["", '// include_str!("../ui/index.html")', 'include_str!("../notes.txt")', 'include_str!("/etc/index.html")', 'include_str!("../../../index.html")']) {
    const seen = embeds(source)
    assert.deepEqual(places(seen), ["web site", "web ui", "webview-macos ."], source)
    assert.match(seen.warnings[0], /^Cargo\.toml: which page this app shows could not be told/, source)
  }
  // Embedded from a build whose page nothing tells.
  const built = embeds('include_str!("../dist/index.html")', { "ui/vite.config.ts": "export default { build: { outDir: process.env.OUT } }" })
  assert.deepEqual(places(built), ["web site", "web ui", "webview-macos ."])
  assert.match(built.warnings[0], /which page this app shows could not be told/)
  const server = look({ "Cargo.toml": crate('[dependencies]\naxum = "0.8"\n'), "src/main.rs": 'include_str!("../ui/index.html")', "ui/index.html": "" })
  assert.deepEqual(places(server), ["api .", "web ui"])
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
    const seen = look({ ...conf({ frontendDist: "dist" }), ...vite(config), "site/index.html": "", "index.html": "" })
    assert.deepEqual(places(seen), ["tauri-linux .", "web ."], config)
    assert.deepEqual(inner(seen), [["frontend/index.html", "tauri.conf.json"]], config)
    assert.deepEqual(seen.warnings, [], config)
  }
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
