// "Has a target" makes a team stop looking: it needs something in the config that ties the target to that place.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { inspect } from "../skills/qa-workflow/scripts/destinations.mjs"
import { cleanUp, fixture, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
function look(files) {
  // The settings are read by the script; without them, the function gives the same and is faster.
  if (!files["skills.config.json"]) return inspect(fixture(files)).destinations
  const result = spawnSync(process.execPath, [script, fixture(files)], { encoding: "utf8", timeout: 60_000 })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout).destinations
}
const each = (files) => look(files).map(({ id, folder, status }) => [id, folder, status])
const of = (files, id) => look(files).find((place) => place.id === id)
const no = "available, not configured"
const has = "has a target"
const doubt = "could not tell"
const page = { "index.html": "" }
const web = 'import { web } from "@e2e-dev/web";\n'
const mobile = 'import { mobile } from "@e2e-dev/mobile";\n'
const playwright = (config) => { const { status, doubts } = of({ ...page, "playwright.config.ts": config }, "web"); return [status, doubts?.[0]?.replace("playwright.config.ts: ", "").replace(/ \(it opens .*/, "")] }

test("a Playwright config that is broken covers nothing", () => {
  assert.deepEqual(playwright("export default {{{"), [doubt, "its text could not be read to the end"])
})

test("a Playwright config covers the page only when it shows one", () => {
  const nothing = "it shows no page that it opens: it has no `use.baseURL` and no `webServer`"
  for (const [config, expected] of [
    ["", [doubt, "it is empty"]],
    ["export default {}", [doubt, nothing]],
    ["// use: { baseURL: 'http://localhost:1' }\nexport default { testDir: 'pages' }", [doubt, nothing]],
    ["import base from './base'\nexport default base", [doubt, "its configuration is not written in the file"]],
    ["export default { testMatch: 'api/**', use: { baseURL: 'http://x/api' } }", [doubt, "the names of its tests say api, and not a page"]],
    ["export default { testDir: 'e2e-electron', webServer: {} }", [doubt, "the names of its tests say electron, and not a page"]],
    ["export default { use: { baseURL: 'http://localhost:1' } }", [has, undefined]],
    ["import { defineConfig } from '@playwright/test'\nconst use = { baseURL: 'http://localhost:1' }\nexport default defineConfig({ use })", [has, undefined]],
    ["module.exports = { webServer: { command: 'npm run dev' } }", [has, undefined]],
  ]) assert.deepEqual(playwright(config), expected, config)
})

test("the page inside an app is not the site beside it, unless the target names the folder", () => {
  const app = { "package.json": { private: true }, ...page, "src-tauri/tauri.conf.json": { bundle: { targets: ["deb"] } }, "site/index.html": "" }
  const site = (files) => { const { folder, status, doubts } = of({ ...app, ...files }, "web"); return [folder, status, doubts?.length] }
  const opens = (address) => `${web}export default { targets: [{ name: "site", engine: web(), app: ${address} }] }`
  assert.deepEqual(site({ "e2e.config.ts": opens("{ url: 'http://localhost:1420' }") }), ["site", doubt, 1])
  assert.deepEqual(site({ "playwright.config.ts": "export default { use: { baseURL: 'http://localhost:1420' }, webServer: { command: 'npm run dev' } }" }), ["site", doubt, 1])
  const electron = { "package.json": { private: true, devDependencies: { electron: "39" } }, ...page, "site/package.json": {}, "site/index.html": "", "e2e.config.ts": opens("{ url: 'http://localhost:1' }") }
  assert.equal(of(electron, "web").status, doubt)
  // The control: the config of the site, or an app that names its folder.
  assert.deepEqual(site({ "site/e2e.config.ts": opens("{ url: 'http://localhost:1' }") }), ["site", has, undefined])
  assert.deepEqual(site({ "e2e.config.ts": opens("{ url: 'http://localhost:1', command: { executable: 'npx', args: ['vite', './site'] } }") }), ["site", has, undefined])
})

test("an engine kept in a constant that no target uses covers nothing", () => {
  const phone = { "capacitor.config.json": {}, "ios/a": "", "android/a": "" }
  const later = `${mobile}${web}const phone = mobile({ platform: "ios" }); // later\nexport default { targets: [{ engine: web(), app: {} }] }`
  const { status, doubts } = of({ ...phone, "e2e.config.ts": later }, "capacitor-ios")
  assert.deepEqual([status, doubts], [doubt, ["e2e.config.ts: it calls the engine of @e2e-dev/mobile outside its list of targets"]])
})

test("an engine that is called outside the targets, or only sometimes, is a doubt", () => {
  const phone = { "capacitor.config.json": { appId: "com.example.app" }, "ios/a": "" }
  const ios = "{ engine: mobile({ platform: 'ios' }), app: { bundleId: 'com.example.app' } }"
  for (const config of [
    `function later() { return ${ios} }\nexport default { targets: [] }`,
    `const targets = [${ios}]\nexport default { targets: [] }`,
    `export default { targets: process.env.IOS ? [${ios}] : [] }`,
    `export default { targets: [${ios}].filter(() => false) }`,
    `export default { targets: [process.env.IOS && ${ios}] }`,
    `export default { targets: [...(process.env.IOS ? [${ios}] : [])] }`,
    `export default { targets: [{ engine: process.env.IOS ? mobile({ platform: 'ios' }) : other() }] }`,
    `export default { targets: [${ios}], ...base }`,
    `let engine = mobile({ platform: 'ios' })\nengine = other()\nexport default { targets: [{ engine }] }`,
    `export default { targets: [{ engine: mobile({ platform: 'ios', ...options }) }] }`,
    `export default { targets: [{ engine: mobile({ platform: 'ios' }), ...options }] }`,
    `export default { targets: [{ engine: mobile({ platform: 'ios' }), app: { bundleId: 'com.example.app', ...options } }] }`,
  ]) assert.equal(of({ ...phone, "e2e.config.ts": mobile + config }, "capacitor-ios").status, doubt, config)
  assert.equal(of({ ...phone, "e2e.config.ts": `${mobile}export default { ...base, targets: [${ios}] }` }, "capacitor-ios").status, has)
})

test("a web target that says no page is a doubt", () => {
  assert.equal(of({ ...page, "e2e.config.ts": `${web}export default { targets: [{ engine: web() }] }` }, "web").status, doubt)
})

test("with two places for one engine, the folder decides, and without it there is a doubt", () => {
  const pages = { "a/index.html": "", "b/index.html": "" }
  const config = (app) => `${web}export default { targets: [{ engine: web(), app: ${app} }] }`
  const local = "{ url: 'http://localhost:1' }"
  assert.deepEqual(each({ ...pages, "a/e2e.config.ts": config(local) }), [["web", "a", has], ["web", "b", no]])
  assert.deepEqual(each({ ...pages, "e2e/e2e.explore.config.mjs": config(local) }), [["web", "a", doubt], ["web", "b", doubt]])
  assert.deepEqual(each({ ...pages, "e2e.config.ts": config("{ command: { executable: 'npm', cwd: 'b' } }") }), [["web", "a", no], ["web", "b", has]])
})

// ---- what the target opens has to be of the destination ----

const opens = (engine, app, name = "web") => `import { ${name} } from "@e2e-dev/${name}";\nexport default { targets: [{ engine: ${engine}${app ? `, app: ${app}` : ""} }] }`
const ios = (app) => ({ "e2e.config.ts": opens("mobile({ platform: 'ios' })", app, "mobile") })
const doubtsOf = (files, id) => { const { status, doubts } = of(files, id); return [status, ...(doubts ?? [])] }
const native = { "package.json": { private: true, dependencies: { "react-native": "1" } }, "ios/App.xcodeproj/project.pbxproj": "PRODUCT_BUNDLE_IDENTIFIER = com.example.app;\nPRODUCT_BUNDLE_IDENTIFIER = \"com.example.$(NAME)\";", "android/app/build.gradle": "android { defaultConfig { applicationId 'com.example.droid' }\n buildTypes { debug { applicationIdSuffix '.debug' } } }\n// applicationId 'com.example.old'" }

test("the app that e2e init writes is not the app of the project", () => {
  assert.deepEqual(doubtsOf({ ...native, ...ios("{ bundleId: 'Settings' }") }, "react-native-ios"), [doubt, "e2e.config.ts: its app is not the one of this destination, which is com.example.app (it opens app.bundleId: Settings)"])
})

test("a phone needs the identifier or a build of this app", () => {
  const status = (files, id = "react-native-ios") => of({ ...native, "packages/other/package.json": {}, ...files }, id).status
  const android = (id) => ({ "e2e.config.ts": opens("mobile({ platform: 'android' })", `{ bundleId: '${id}' }`, "mobile") })
  for (const [app, expected] of [
    ["{ bundleId: 'com.example.app' }", has],
    ["{ bundleId: 'com.apple.mobilesafari' }", doubt],
    ["{ bundleId: 'com.example.droid' }", doubt], // the identifier on the other system
    ["{ bundleId: process.env.APP }", doubt],
    ["", doubt],
    ["{ appPath: './ios/build/App.app' }", has],
    ["{ appPath: './ios/build/App.apk' }", doubt],
    ["{ appPath: '../other/App.app' }", doubt],
    ["{ appPath: 'examples/a/App.app' }", doubt],
    ["{ appPath: 'packages/other/build/App.app' }", doubt],
    ["{ appPath: 'node_modules/other/App.app' }", doubt],
    ["{ bundleId: 'Settings', appPath: './ios/build/App.app' }", doubt],
  ]) assert.equal(status(ios(app)), expected, app)
  for (const [id, expected] of [["com.example.droid", has], ["com.example.droid.debug", has], ["com.example.old", doubt], ["com.example.app", doubt]]) assert.equal(status(android(id), "react-native-android"), expected, id)
  // Without an identifier in the files, there is nothing to compare with, and a build of the app does not change what is opened.
  assert.match(doubtsOf({ "package.json": native["package.json"], ...ios("{ bundleId: 'Settings', appPath: 'ios/build/App.app' }") }, "react-native-ios")[1], /do not say its identifier as text/)
  assert.match(doubtsOf({ "package.json": native["package.json"], ...ios("{ bundleId: 'com.example.app' }") }, "react-native-ios")[1], /do not say its identifier as text/)
})

test("the identifier is read from the file that each kind of app has", () => {
  const id = "{ bundleId: 'com.example.app' }"
  for (const [name, files] of [
    ["tauri-ios", { "src-tauri/tauri.conf.json": { identifier: "com.example.app" }, "src-tauri/gen/apple/a": "" }],
    ["react-native-ios", { "package.json": { dependencies: { expo: "1" } }, "app.json": { expo: { ios: { bundleIdentifier: "com.example.app" }, android: { package: "com.example.droid" } } } }],
    ["capacitor-ios", { "capacitor.config.ts": "export default { appId: 'com.example.app' }", "ios/a": "" }],
    ["ios", { "App.xcodeproj/project.pbxproj": 'productType = "com.apple.product-type.application";\nSDKROOT = iphoneos;\nPRODUCT_BUNDLE_IDENTIFIER = com.example.app;' }],
  ]) {
    assert.equal(of({ ...files, ...ios(id) }, name).status, has, name)
    assert.equal(of({ ...files, ...ios("{ bundleId: 'com.example.other' }") }, name).status, doubt, name)
  }
  // Two apps with one identifier: the text does not say which one is installed.
  const twice = { "a/capacitor.config.json": { appId: "com.example.app" }, "a/ios/x": "", "b/capacitor.config.json": { appId: "com.example.app" }, "b/ios/x": "" }
  assert.deepEqual(each({ ...twice, ...ios(id) }), [["capacitor-ios", "a", doubt], ["capacitor-ios", "b", doubt]])
  assert.deepEqual(each({ ...twice, "b/capacitor.config.json": { appId: "com.example.b" }, ...ios(id) }), [["capacitor-ios", "a", has], ["capacitor-ios", "b", doubt]])
})

test("a packaged Electron app is of the system that its path says", () => {
  const desktop = { "package.json": { private: true, devDependencies: { electron: "39" }, build: { mac: {}, win: {}, linux: {} } } }
  const systems = (options, app) => each({ ...desktop, "e2e.config.ts": opens(`electron(${options})`, app, "electron") }).map(([, , status]) => status)
  assert.deepEqual(systems("{ executablePath: 'dist/mac/MyApp.app/Contents/MacOS/MyApp' }"), [no, has, no]) // linux, macos, windows
  assert.deepEqual(systems("{ executablePath: 'dist/win-unpacked/MyApp.exe' }"), [no, no, has])
  assert.deepEqual(systems("{ executablePath: 'dist/linux-unpacked/my-app' }"), [has, no, no])
  for (const options of ["{ executablePath: 'dist/my-app' }", "{ executablePath: 'node_modules/x/dist/mac/X.app/Contents/MacOS/X' }", "{ executablePath: '/Applications/Other.app/Contents/MacOS/Other' }", "{ executablePath: process.env.APP }"]) assert.deepEqual(systems(options), [doubt, doubt, doubt], options)
  assert.deepEqual(systems("", "{ appPath: '.' }"), [doubt, doubt, doubt]) // from the source, on any system
})

test("a Tauri window is of the app that the command names, on the system of its program", () => {
  const app = { "src-tauri/tauri.conf.json": { bundle: { targets: "all" } } }
  const said = (command, id) => doubtsOf({ ...app, "e2e.config.ts": `import { tauri } from "e2e-tauri";\nconst cargo = ["build", "--manifest-path", "src-tauri/Cargo.toml"];\nexport default { targets: [{ engine: tauri({ app: ${command} }) }] }` }, id)
  assert.deepEqual(said("{ command: 'src-tauri/target/release/bundle/macos/App.app/Contents/MacOS/app' }", "tauri-macos"), [has])
  assert.deepEqual(said("{ command: 'src-tauri/target/release/bundle/macos/App.app/Contents/MacOS/app' }", "tauri-linux"), [no])
  assert.match(said("{ build: { command: 'cargo', args: [...cargo, '--features', 'e2e'] }, command: appPath }", "tauri-linux")[1], /it starts this app on the system of the computer that runs the tests, .*: look at the job that runs them \(it opens app\.command: appPath, app\.build: cargo build --manifest-path src-tauri\/Cargo\.toml --features \.\.\.\)$/)
  assert.match(said("{ command: 'other/app' }", "tauri-macos")[1], /it does not say which app it starts/)
})

test("a page that is known but is no destination can be the one that opens", () => {
  const local = { "e2e.config.ts": opens("web()", "{ url: 'http://localhost:8000' }") }
  const front = { "frontend/package.json": { private: true }, "frontend/index.html": "" }
  assert.equal(of({ ...front, ...local }, "web").status, has) // the control: nothing else can answer
  assert.equal(of({ ...front, ...local, "requirements.txt": "django==5\n" }, "web").status, doubt)
  assert.equal(of({ ...front, ...local, "examples/basic/index.html": "" }, "web").status, doubt)
  assert.equal(of({ ...front, ...local, "examples/a/package.json": { dependencies: { express: "5" } } }, "web").status, doubt) // a server of an example can send pages
  assert.equal(of({ ...front, ...local, "examples/b/tauri.conf.json": {}, "examples/index.html": "" }, "web").status, doubt) // the page inside the app of an example
  assert.equal(of({ ...front, ...local, "playwright-report/index.html": "" }, "web").status, has) // a report is not served
  assert.equal(of({ ...front, ...local, "old/index.html": "", "skills.config.json": { ux: { destinations: [{ destination: "web", path: "old", applies: false, reason: "gone" }] } } }, "web").status, doubt)
})

test("a script of the root that starts a page makes the root a place", () => {
  const status = (script) => of({ "package.json": { private: true, scripts: { docs: script } }, "docs/index.md": "", "apps/site/index.html": "", "playwright.config.ts": "export default { use: { baseURL: 'http://localhost:5173' }, webServer: { command: 'npm run docs' } }" }, "web").status
  for (const script of ["vitepress dev docs", "NODE_ENV=x npx vuepress dev", "tsc && mkdocs serve"]) assert.equal(status(script), doubt, script)
  for (const script of ["vitepress build docs", "vite build", "tsc", "vite apps/site", "mkdocs build", "turbo run dev"]) assert.equal(status(script), has, script)
})

const shop = { "package.json": { private: true, workspaces: ["*/*"] }, "apps/site/package.json": { name: "@x/site", dependencies: { next: "15" } }, "packages/ui/package.json": { name: "@x/ui" } }
test("a config of another package that opens a Storybook is a doubt", () => {
  const config = (port, script) => `export default { use: { baseURL: 'http://localhost:${port}' }, webServer: { command: 'npm run ${script}' } }`
  assert.deepEqual(doubtsOf({ ...shop, "packages/ui/playwright.config.ts": config(6006, "storybook") }, "web"), [doubt, "packages/ui/playwright.config.ts: it opens a catalog of components (it opens use.baseURL: http://localhost:6006, webServer.command: npm run storybook)"])
  assert.match(doubtsOf({ ...shop, "packages/ui/playwright.config.ts": config(3000, "dev") }, "web")[1], /the config is of another package, packages\/ui/)
  // The control: the root is above both.
  assert.equal(of({ ...shop, "playwright.config.ts": config(3000, "dev") }, "web").status, has)
  assert.equal(of({ ...shop, "playwright.config.ts": config(3000, "storybook") }, "web").status, doubt)
})

test("the package that a command starts decides", () => {
  const status = (command, extra = "") => of({ ...shop, "playwright.config.ts": `export default { use: { baseURL: 'http://localhost:3000' }, webServer: { command: '${command}'${extra} } }` }, "web").status
  for (const command of ["pnpm --filter @x/site dev", "npm run dev --workspace=site", "cd apps/site && npm run dev", "npx next dev ./apps/site", "npx nx serve site"]) assert.equal(status(command), has, command)
  for (const command of ["pnpm --filter @x/ui dev", "npm run dev --workspace=ui", "cd packages/ui && npm run dev", "pnpm --filter @x/gone dev", "npx nx serve ui", "yarn workspace @x/ui dev", "turbo run dev --filter=ui"]) assert.equal(status(command), doubt, command)
  assert.equal(status("npm run dev", ", cwd: 'packages/ui'"), doubt)
  assert.equal(status("npm run dev", ", cwd: 'apps/site'"), has)
  assert.equal(status("npm run dev", ", cwd: folder"), doubt)
  const alone = (command) => of({ ...page, "test/pages/a.html": "", "test/serve.mjs": "", "coverage/a.html": "", "playwright.config.ts": `export default { webServer: { command: ${command}, port: 1 } }` }, "web").status
  for (const command of ["'npx http-server test/pages'", "'npx http-server test/built'", "'npx serve coverage'", "'npx serve playwright-report'", "start()"]) assert.equal(alone(command), doubt, command)
  assert.equal(alone("'node test/serve.mjs'"), has) // a program of the tests that starts the page
  const two = (port) => each({ "site/index.html": "", "server/package.json": { dependencies: { fastify: "5" } }, "playwright.config.ts": `export default { use: { baseURL: 'http://localhost:${port}' }, webServer: [{ command: 'npm start --prefix server', port: 4000 }, { command: 'npm start --prefix site', url: 'http://localhost:3000/' }] }` }).at(-1).at(-1)
  assert.deepEqual([two(3000), two(4000), two(5000)], [has, doubt, doubt])
})

test("an address of another computer, of an API or computed is a doubt", () => {
  const at = (url) => of({ ...page, "e2e.config.ts": opens("web()", `{ url: ${url} }`) }, "web").status
  for (const url of ["'http://localhost:3000'", "'http://127.0.0.1:0'", "`http://localhost:${port}/app`", "'localhost:3000'"]) assert.equal(at(url), has, url)
  for (const url of ["'https://example.com'", "'http://localhost.example.com'", "'http://localhost:3000/api/v1'", "process.env.URL", "`${base}/`", "'file:./index.html'"]) assert.equal(at(url), doubt, url)
  assert.match(doubtsOf({ ...page, "e2e.config.ts": opens("web()", "{ url: process.env.URL }") }, "web")[1], /its address is not written as text \(it opens app\.url: process\.env\.URL\)$/)
  // The other fields may bring a command that starts something else.
  assert.match(doubtsOf({ ...page, "e2e.config.ts": opens("web()", "{ ...shared, url: 'http://localhost:3000' }") }, "web")[1], /what it opens takes fields from another place/)
  assert.match(doubtsOf({ "openapi.json": {}, "e2e.config.ts": "export default { targets: [{ name: 'api' }] }" }, "api")[1], /it does not say what it opens: look at the addresses in its tests$/)
  const free = (url) => of({ "openapi.json": {}, "e2e.config.ts": `export default { targets: [{ name: 'a', app: { url: '${url}' } }] }` }, "api").status
  assert.equal(free("http://localhost:3000/api"), has)
  assert.equal(free("https://api.example.com"), doubt)
  assert.deepEqual(playwright("export default { use: { baseURL: 'http://localhost:1' }, projects: [{ use: { baseURL: 'http://localhost:2' } }] }"), [doubt, "its projects may open other addresses"])
})

test("a config in the examples of a project says nothing about the project", () => {
  assert.deepEqual(each({ ...page, "examples/a/e2e.config.ts": `${web}export default { targets: [{ engine: web(), app: {} }] }` }), [["web", ".", no]])
})
