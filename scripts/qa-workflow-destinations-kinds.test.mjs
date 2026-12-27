// One project of each kind, looked at by the script as a user runs it.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, fixture, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
function look(files) {
  const result = spawnSync(process.execPath, [script, fixture(files)], { encoding: "utf8", timeout: 60_000 })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
const where = ({ destinations }) => destinations.map(({ id, folder, evidence }) => [id, folder, evidence.map(({ file, field }) => (field ? `${file} (${field})` : file)).join(", ")])
const ids = (seen) => seen.destinations.map(({ id }) => id)

const xcode = (platform, type = "application") => `productType = "com.apple.product-type.${type}";\nSDKROOT = ${platform};\n`
const kinds = {
  "a static page": [{ "public/index.html": "", "public/help/index.html": "" }, [["web", ".", "public/index.html, public/help/index.html"]]],
  "a page of a framework, without index.html": [{ "package.json": { private: true, dependencies: { next: "15" } } }, [["web", ".", "package.json (dependencies.next)"]]],
  "an HTTP API in Node": [{ "package.json": { main: "index.js", dependencies: { fastify: "5" } } }, [["api", ".", "package.json (dependencies.fastify)"]]],
  "an HTTP API by its description": [{ "docs/openapi.yaml": "" }, [["api", "docs", "docs/openapi.yaml"]]],
  "an HTTP API in Rust": [{ "Cargo.toml": '[package]\nname = "a"\n[dependencies]\naxum = "0.8"\n', "src/main.rs": "" }, [["api", ".", "Cargo.toml (dependencies.axum)"]]],
  "an HTTP API in Go": [{ "go.mod": "module a\n", "cmd/a/main.go": 'package main\nimport "net/http"\nfunc main() { http.ListenAndServe("", nil) }' }, [["api", ".", "cmd/a/main.go (net/http ListenAndServe)"]]],
  "an HTTP API in Python": [{ "pyproject.toml": '[project]\ndependencies = ["fastapi>=0.1"]\n[build-system]\n' }, [["api", ".", "pyproject.toml (fastapi)"]]],
  "a command in Node": [{ "package.json": { bin: { a: "a.mjs" }, main: "a.mjs" } }, [["cli", ".", "package.json (bin)"]]],
  "a command in Rust": [{ "Cargo.toml": '[package]\nname = "a"\n', "src/main.rs": "" }, [["cli", ".", "src/main.rs"]]],
  "a command in Go": [{ "go.mod": "module a\n", "main.go": "package main\n" }, [["cli", ".", "main.go"]]],
  "a command in Python": [{ "pyproject.toml": '[project.scripts]\na = "a:main"\n[build-system]\n' }, [["cli", ".", "pyproject.toml (project.scripts)"]]],
  "a library in Node": [{ "package.json": { exports: "./a.mjs" } }, [["library", ".", "package.json (exports)"]]],
  "a library in Rust": [{ "Cargo.toml": '[package]\nname = "a"\n[lib]\n', "src/lib.rs": "" }, [["library", ".", "Cargo.toml (lib)"]]],
  "a private package is not a library": [{ "package.json": { private: true, exports: "./a.mjs" }, "b/Cargo.toml": '[package]\npublish = false\n[lib]\n' }, []],
  "a service in a container": [{ "Dockerfile": 'FROM a\nCMD ["a"]\n' }, [["service", ".", "Dockerfile (CMD)"]]],
  "a service that takes messages": [{ "package.json": { private: true, dependencies: { bullmq: "5" } } }, [["service", ".", "package.json (dependencies.bullmq)"]]],
  "a Worker, by a file with comments": [{ "wrangler.jsonc": '{ // the program\n "main": "a//b.ts", }' }, [["service", ".", "wrangler.jsonc (main)"]]],
  "a Tauri app that does not say its systems": [{ "src-tauri/tauri.conf.json": {}, "index.html": "" }, ["linux", "macos", "windows"].map((s) => [`tauri-${s}`, "src-tauri", "src-tauri/tauri.conf.json"])],
  "a Tauri app that says its systems": [{ "src-tauri/tauri.conf.json": { bundle: { targets: ["nsis", "deb"] } } }, [["tauri-linux", "src-tauri", "src-tauri/tauri.conf.json (bundle.targets: deb)"], ["tauri-windows", "src-tauri", "src-tauri/tauri.conf.json (bundle.targets: nsis)"]]],
  "a Tauri app for phones, by its files": [
    { "src-tauri/tauri.conf.json": { bundle: { targets: "dmg" } }, "src-tauri/tauri.ios.conf.json": {}, "src-tauri/gen/android/app/build.gradle.kts": 'id("com.android.application")', "src-tauri/gen/android/app/src/main/assets/tauri.conf.json": {} },
    [["tauri-android", "src-tauri", "src-tauri/gen/android"], ["tauri-ios", "src-tauri", "src-tauri/tauri.ios.conf.json"], ["tauri-macos", "src-tauri", "src-tauri/tauri.conf.json (bundle.targets: dmg)"]],
  ],
  "an Electron app that does not say its systems": [{ "package.json": { main: "a.js", devDependencies: { electron: "40" } }, "index.html": "" }, ["linux", "macos", "windows"].map((s) => [`electron-${s}`, ".", "package.json (devDependencies.electron)"])],
  "an Electron app that says its systems": [{ "package.json": { devDependencies: { electron: "40" } }, "electron-builder.yml": "appId: a\nwin:\n  target: nsis\n" }, [["electron-windows", ".", "package.json (devDependencies.electron), electron-builder.yml (win)"]]],
  "an Electron app of Forge": [{ "package.json": { devDependencies: { electron: "40" } }, "forge.config.js": "makers: [{ name: '@electron-forge/maker-zip', platforms: ['darwin'] }, { name: '@electron-forge/maker-deb' }]" }, ["linux", "macos"].map((s) => [`electron-${s}`, ".", "package.json (devDependencies.electron), forge.config.js (makers)"])],
  "a Capacitor app": [{ "capacitor.config.ts": "", "ios/App/App.xcodeproj/project.pbxproj": xcode("iphoneos"), "index.html": "" }, [["capacitor-ios", ".", "capacitor.config.ts, ios"]]],
  "a React Native app": [{ "package.json": { private: true, dependencies: { "react-native": "0.80" } }, "android/app/build.gradle": 'apply plugin: "com.android.application"' }, [["react-native-android", ".", "package.json (dependencies.react-native), android"]]],
  "an Expo app": [{ "package.json": { private: true, dependencies: { expo: "54" } }, "app.json": { expo: { platforms: ["ios", "web"] } } }, [["react-native-ios", ".", "package.json (dependencies.expo), app.json (expo.platforms)"], ["web", ".", "app.json (expo.platforms)"]]],
  "a Flutter app": [{ "pubspec.yaml": "dependencies:\n  flutter:\n    sdk: flutter\n", "windows/a.cc": "", "web/index.html": "" }, [["flutter-web", ".", "pubspec.yaml (sdk: flutter), web"], ["flutter-windows", ".", "pubspec.yaml (sdk: flutter), windows"]]],
  "a native Android app": [{ "build.gradle.kts": 'id("com.android.application") version "8" apply false', "app/build.gradle.kts": 'id("com.android.application")' }, [["android", "app", "app/build.gradle.kts (com.android.application)"]]],
  "a native iOS app": [{ "A.xcodeproj/project.pbxproj": xcode("iphoneos") }, [["ios", ".", "A.xcodeproj/project.pbxproj (SDKROOT: iphoneos)"]]],
  "a native macOS app": [{ "A.xcodeproj/project.pbxproj": xcode("macosx") }, [["macos", ".", "A.xcodeproj/project.pbxproj (SDKROOT: macosx)"]]],
  "nothing known": [{ "README.md": "" }, []],
}
for (const [what, [files, expected]] of Object.entries(kinds)) test(`finds ${what}`, () => assert.deepEqual(where(look(files)), expected))

test("a system that is assumed is said, and one that is declared is not", () => {
  const assumed = (files) => look(files).destinations.map(({ id, isAssumed }) => [id, isAssumed])
  assert.deepEqual(assumed({ "tauri.conf.json": {}, "tauri.macos.conf.json": {} }), [["tauri-linux", true], ["tauri-macos", false], ["tauri-windows", true]])
  assert.deepEqual(assumed({ "tauri.conf.json": { bundle: { targets: "all" } } }), [["tauri-linux", false], ["tauri-macos", false], ["tauri-windows", false]])
})

test("several products in one repository, without its dependencies, its build output and its other checkouts", () => {
  const page = { "index.html": "" }
  const at = (folder, files) => Object.fromEntries(Object.entries(files).map(([path, contents]) => [`${folder}/${path}`, contents]))
  const seen = look({
    "package.json": { private: true, workspaces: ["apps/*"] },
    ...at("apps/shop", { "package.json": { private: true }, ...page }),
    ...at("apps/desk", { ...page, "src-tauri/tauri.conf.json": { bundle: { targets: ["msi"] } } }),
    ...at("services/orders", { "Cargo.toml": "[dependencies.axum]\nversion = \"0.8\"\n[package]\n" }),
    ...at("tools/say", { "package.json": { private: true, bin: "say.mjs" } }),
    ...at("examples/basic", page), ...at("apps/shop/tests", { "openapi.json": {} }),
    ...at("node_modules/a", page), ...at("apps/shop/dist", page), ...at("vendor/b", page), ...at(".hidden", page),
    ...at("copy", { ".git": "gitdir: /elsewhere/.git/worktrees/copy\n", ...page, "deep/index.html": "" }),
    ...at("module", { ".git": "gitdir: ../.git/modules/module\n", ...page, "package.json": {} }),
  })
  assert.deepEqual(where(seen), [
    ["api", "services/orders", "services/orders/Cargo.toml (dependencies.axum)"],
    ["cli", "tools/say", "tools/say/package.json (bin)"],
    ["tauri-windows", "apps/desk/src-tauri", "apps/desk/src-tauri/tauri.conf.json (bundle.targets: msi)"],
    ["web", "apps/shop", "apps/shop/index.html"],
    ["web", "module", "module/index.html"],
  ])
  assert.deepEqual(seen.interfaces, [{ file: "apps/desk/index.html", folder: "apps/desk", by: "apps/desk/src-tauri/tauri.conf.json" }])
  assert.deepEqual(seen.languages, ["rust", "typescript"])
  assert.equal(seen.leftOut, 2)
})

test("folders of tests, examples, demos and reports are left out and counted, unless one is declared", () => {
  const folders = ["test", "e2e", "examples/basic", "demo", "samples/a", "fixtures/b", "coverage-report", "playwright-report"]
  const files = { "package.json": { exports: "./a.js" }, ...Object.fromEntries(folders.map((folder) => [`${folder}/index.html`, ""])) }
  const seen = look(files)
  assert.deepEqual(where(seen), [["library", ".", "package.json (exports)"]])
  assert.equal(seen.leftOut, folders.length)
  assert.equal(look({ "index.html": "", "reports/index.html": "" }).leftOut, 0) // a product may be called reports
  const declared = look({ ...files, "skills.config.json": { ux: { destinations: [{ destination: "web", path: "demo" }] } } })
  assert.deepEqual(where(declared), [["library", ".", "package.json (exports)"], ["web", "demo", "demo/index.html"]])
  assert.equal(declared.leftOut, folders.length - 1)
})

test("the description of an API beside its code is the same API", () => {
  const express = { private: true, dependencies: { express: "5" } }
  const api = (files) => where(look(files)).filter(([id]) => id === "api")
  assert.deepEqual(api({ "package.json": express, "docs/openapi.yaml": "" }), [["api", ".", "package.json (dependencies.express), docs/openapi.yaml"]])
  assert.deepEqual(api({ "server/package.json": express, "docs/openapi.yaml": "" }), [["api", "server", "server/package.json (dependencies.express), docs/openapi.yaml"]])
  // With two, the one that has the file; a file outside both is of neither.
  assert.deepEqual(api({ "a/package.json": express, "b/package.json": express, "b/docs/openapi.yaml": "", "docs/swagger.json": {} }), [["api", "a", "a/package.json (dependencies.express)"], ["api", "b", "b/package.json (dependencies.express), b/docs/openapi.yaml"], ["api", "docs", "docs/swagger.json"]])
})

test("a server that can send pages is said, and one that cannot is not", () => {
  const pages = (files) => look(files).mayRender
  assert.deepEqual(pages({ "requirements.txt": "Django==5\n" }), [{ folder: ".", file: "requirements.txt", field: "django", name: "django" }])
  assert.deepEqual(pages({ "package.json": { private: true, dependencies: { fastify: "5" } }, "views/home.ejs": "" }), [{ folder: ".", file: "views/home.ejs", name: "fastify" }])
  assert.deepEqual(pages({ "package.json": { private: true, dependencies: { fastify: "5" } } }), [])
  assert.deepEqual(pages({ "package.json": { private: true, dependencies: { express: "5" } }, "index.html": "" }), [])
  const said = { ux: { destinations: [{ destination: "web", applies: false, reason: "only JSON" }] } }
  assert.deepEqual(pages({ "requirements.txt": "Django==5\n", "skills.config.json": said }), [])
})

test("what one app says about itself changes where it runs", () => {
  const conf = "src-tauri/tauri.conf.json"
  const old = look({ [conf]: { package: {}, tauri: { bundle: { targets: "all" } } }, "index.html": "" })
  assert.deepEqual(old.destinations, []) // Tauri 1
  assert.match(old.warnings[0], /^src-tauri\/tauri\.conf\.json: this is a Tauri 1 app/)
  const idle = look({ [conf]: { bundle: { active: false, targets: ["deb"] } } }).destinations
  assert.deepEqual(idle.map(({ id, isAssumed }) => [id, isAssumed]), [["tauri-linux", true], ["tauri-macos", true], ["tauri-windows", true]])
  // The page of the app is where the app says, and the other one is a site.
  const seen = look({ [conf]: { build: { frontendDist: "../ui/dist" }, bundle: { targets: ["deb"] } }, "ui/index.html": "", "index.html": "" })
  assert.deepEqual(where(seen).at(-1), ["web", ".", "index.html"])
  assert.deepEqual(seen.interfaces.map(({ file }) => file), ["ui/index.html"])
  const native = look({ "package.json": { private: true, dependencies: { "react-native": "0.81", "react-native-web": "0.21" } } })
  assert.deepEqual(where(native).at(-1), ["web", ".", "package.json (dependencies.react-native-web)"])
})

// ---- what a config drives ----

const status = (config, files, name = "e2e.config.ts") => Object.fromEntries(look({ ...files, [name]: config }).destinations.map((d) => [d.id, d.status]))
const phone = { "capacitor.config.json": { appId: "com.example.app" }, "package.json": { private: true } }
const both = (android, ios) => ({ "capacitor-android": android, "capacitor-ios": ios })
const no = "available, not configured"
const doubt = "could not tell"
const has = "has a target"
const app = 'app: { bundleId: "com.example.app" }'
const mobile = 'import { mobile } from "@e2e-dev/mobile";\n'

test("the engine is recognised by its import and its call, in the forms people write", () => {
  for (const [config, expected] of [
    [`${mobile}export default { targets: [{ engine: mobile({ platform: "ios" }), ${app} }] }`, both(no, has)],
    [`${mobile}export default { targets: [{ engine: mobile({ device: "a", platform: 'android', }), ${app} }, { engine: mobile({ platform: "ios" }), ${app} }] }`, both(has, has)],
    [`import { mobile as phone } from "@e2e-dev/mobile";\nconst targets = [{ engine: phone({ platform: "ios" }), ${app} }];\nexport default { targets }`, both(no, has)],
    [`import * as m from "@e2e-dev/mobile";\nexport default { targets: [{ engine: m.mobile({ platform: "ios" }), ${app} }] }`, both(no, has)],
    [`const { mobile } = require("@e2e-dev/mobile");\nconst engine = mobile({ platform: "ios" });\nmodule.exports = { targets: [{ engine, ${app} }] }`, both(no, has)],
    [`${mobile}const p = process.env.P;\nexport default { targets: [{ engine: mobile({ platform: p }) }] }`, both(doubt, doubt)],
    [`${mobile}export default { targets: [] }`, both(doubt, doubt)],
    [`${mobile}const config: E2EConfig = { targets: [{ engine: mobile({ platform: "ios" }), app: { appPath: "ios/App.app" } }] as const };\nexport default config`, both(no, has)],
    [`import { defineConfig } from "e2e";\n${mobile}export default defineConfig({ targets: [{ engine: mobile({ platform: "ios" }), ${app} }] } satisfies E2EConfig)`, both(no, has)],
    ['import { phones } from "./engines";\nexport default { targets: [{ engine: phones() }] }', both(doubt, doubt)],
    ['import { base } from "./base";\nexport default base', both(doubt, doubt)],
    ['import { all } from "./targets";\nexport default { targets: [...all] }', both(doubt, doubt)],
    ['export default { targets: [{ name: "a }] }', both(doubt, doubt)],
    [`// ${mobile}export default { targets: [{ name: 'api' /* engine: mobile({ platform: "ios" }) */ }] }`, both(no, no)],
    [`import type { mobile } from "@e2e-dev/mobile";\nconst text = "engine: mobile({ platform: 'ios' })";\nexport default { targets: [{ name: "api" }] }`, both(no, no)],
  ]) assert.deepEqual(status(config, phone), expected, config)
})

test("a target without an engine drives the API, and one with an engine does not", () => {
  const api = { "openapi.json": {} }
  assert.deepEqual(status('export default { targets: [{ name: "api", app: { url: "http://localhost:1" } }] }', api), { api: has })
  assert.deepEqual(status('import { web } from "@e2e-dev/web";\nexport default { targets: [{ engine: web(), app: {} }] }', api), { api: no })
})
