// "Covered" makes a team stop looking: it needs a target that can only be of that place.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, fixture, SKILL } from "./ux-flows-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
function look(files) {
  const result = spawnSync(process.execPath, [script, fixture(files)], { encoding: "utf8", timeout: 60_000 })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout).destinations
}
const each = (files) => look(files).map(({ id, folder, status }) => [id, folder, status])
const of = (files, id) => look(files).find((place) => place.id === id)
const no = "available, not configured"
const doubt = "could not tell"
const page = { "index.html": "" }
const web = 'import { web } from "@e2e-dev/web";\n'
const mobile = 'import { mobile } from "@e2e-dev/mobile";\n'
const playwright = (config) => { const { status, doubts } = of({ ...page, "playwright.config.ts": config }, "web"); return [status, doubts?.[0]?.replace("playwright.config.ts: ", "")] }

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
    ["export default { use: { baseURL: 'http://localhost:1' } }", ["covered", undefined]],
    ["import { defineConfig } from '@playwright/test'\nconst use = { baseURL: 'http://localhost:1' }\nexport default defineConfig({ use })", ["covered", undefined]],
    ["module.exports = { webServer: { command: 'npm run dev' } }", ["covered", undefined]],
  ]) assert.deepEqual(playwright(config), expected, config)
})

test("the page inside an app is not the site beside it", () => {
  const app = { "package.json": { private: true }, ...page, "src-tauri/tauri.conf.json": { bundle: { targets: ["deb"] } }, "site/index.html": "" }
  const site = (files) => { const { folder, status, doubts } = of({ ...app, ...files }, "web"); return [folder, status, doubts?.length] }
  const opens = (address) => `${web}export default { targets: [{ name: "site", engine: web(), app: ${address} }] }`
  assert.deepEqual(site({ "e2e.config.ts": opens("{ url: 'http://localhost:1420' }") }), ["site", doubt, 1])
  assert.deepEqual(site({ "playwright.config.ts": "export default { use: { baseURL: 'http://localhost:1420' }, webServer: { command: 'npm run dev' } }" }), ["site", doubt, 1])
  const electron = { "package.json": { private: true, devDependencies: { electron: "39" } }, ...page, "site/package.json": {}, "site/index.html": "", "e2e.config.ts": opens("{ url: 'http://localhost:1' }") }
  assert.equal(of(electron, "web").status, doubt)
  // The control: the config of the site, or an app that names its folder.
  assert.deepEqual(site({ "site/e2e.config.ts": opens("{ url: 'http://localhost:1' }") }), ["site", "covered", undefined])
  assert.deepEqual(site({ "e2e.config.ts": opens("{ url: 'http://localhost:1', command: { executable: 'npx', args: ['vite', './site'] } }") }), ["site", "covered", undefined])
})

test("an engine kept in a constant that no target uses covers nothing", () => {
  const phone = { "capacitor.config.json": {}, "ios/a": "", "android/a": "" }
  const later = `${mobile}${web}const phone = mobile({ platform: "ios" }); // later\nexport default { targets: [{ engine: web(), app: {} }] }`
  const { status, doubts } = of({ ...phone, "e2e.config.ts": later }, "capacitor-ios")
  assert.deepEqual([status, doubts], [doubt, ["e2e.config.ts: it calls the engine of @e2e-dev/mobile outside its list of targets"]])
})

test("an engine that is called outside the targets, or only sometimes, is a doubt", () => {
  const phone = { "capacitor.config.json": {}, "ios/a": "" }
  const ios = "{ engine: mobile({ platform: 'ios' }) }"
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
  ]) assert.equal(of({ ...phone, "e2e.config.ts": mobile + config }, "capacitor-ios").status, doubt, config)
  assert.equal(of({ ...phone, "e2e.config.ts": `${mobile}export default { ...base, targets: [${ios}] }` }, "capacitor-ios").status, "covered")
})

test("a web target that says no page is a doubt", () => {
  assert.equal(of({ ...page, "e2e.config.ts": `${web}export default { targets: [{ engine: web() }] }` }, "web").status, doubt)
})

test("with two places for one engine, the folder decides, and without it there is a doubt", () => {
  const pages = { "a/index.html": "", "b/index.html": "" }
  const config = (app) => `${web}export default { targets: [{ engine: web(), app: ${app} }] }`
  assert.deepEqual(each({ ...pages, "a/e2e.config.ts": config("{}") }), [["web", "a", "covered"], ["web", "b", no]])
  assert.deepEqual(each({ ...pages, "e2e/e2e.explore.config.mjs": config("{}") }), [["web", "a", doubt], ["web", "b", doubt]])
  assert.deepEqual(each({ ...pages, "e2e.config.ts": config("{ command: { executable: 'npm', cwd: 'b' } }") }), [["web", "a", no], ["web", "b", "covered"]])
  // Two kinds of app for the same phone are two places also.
  const phones = { "a/capacitor.config.json": {}, "a/ios/x": "", "b/package.json": { private: true, dependencies: { "react-native": "1" } }, "b/ios/x": "" }
  const ios = `${mobile}export default { targets: [{ engine: mobile({ platform: "ios" }) }] }`
  assert.deepEqual(each({ ...phones, "e2e.config.ts": ios }), [["capacitor-ios", "a", doubt], ["react-native-ios", "b", doubt]])
})

test("a config in the examples of a project says nothing about the project", () => {
  assert.deepEqual(each({ ...page, "examples/a/e2e.config.ts": `${web}export default { targets: [{ engine: web(), app: {} }] }` }), [["web", ".", no]])
})
