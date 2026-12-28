// The facts about the tools, and the kinds of test that each destination gets from them.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { compareVersions, facts, kindTables, problemsOf } from "../skills/qa-workflow/scripts/destinations/facts.mjs"
import { cleanUp, fixture, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
function look(files) {
  const result = spawnSync(process.execPath, [script, fixture(files)], { encoding: "utf8", timeout: 60_000 })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
const kindsOf = (files, id) => look(files).destinations.find((place) => place.id === id).kinds
const names = (kinds) => kinds.map(({ id }) => id)

test("the facts are complete, and one without a source, a day or a version is refused", () => {
  assert.deepEqual(problemsOf(facts), [])
  const changed = (change) => { const copy = structuredClone(facts); change(copy); return problemsOf(copy) }
  const row = (group, id) => (copy) => copy[group].find((other) => (other.id ?? other.name ?? other.language) === id)
  for (const [change, expected] of [
    [(copy) => delete row("kinds", "visual")(copy).sources, "kinds visual has no source for proves"],
    [(copy) => { row("kinds", "visual")(copy).sources.limits = "a page that is not listed" }, "kinds visual has no source for limits"],
    [(copy) => { row("kinds", "visual")(copy).sources.limits = [] }, "kinds visual has no source for limits"],
    [(copy) => delete row("drivers", "e2e-web")(copy).sources.from, "drivers e2e-web has no source for from"],
    [(copy) => delete row("tear", "kotlin")(copy).sources.races, "tear kotlin has no source for races"],
    [(copy) => delete row("notStated", "Load")(copy).sources.why, "notStated Load has no source for why"],
    [(copy) => delete copy.withoutDriver[0].sources.instead, "withoutDriver 0 has no source for instead"],
    [(copy) => delete copy.sources["e2e-web"].read, "source e2e-web has no day"],
    [(copy) => delete copy.sources["e2e-web"].version, "source e2e-web has no version of a package"],
    [(copy) => delete copy.sources["e2e-web"].package, "source e2e-web has no version of a package"],
    [(copy) => { copy.sources["e2e-web"].url = "docs/web" }, "source e2e-web has no page"],
    [(copy) => { row("kinds", "visual")(copy).drivers.push("e2e-watch") }, "kinds visual names no known driver: e2e-watch"],
    [(copy) => { row("kinds", "tear-app")(copy).destinations = [] }, "kinds tear-app fits nowhere"],
  ]) assert.ok(changed(change).includes(expected), `${expected}\n${changed(change)}`)
})

test("each destination has an answer, and what is not stated is written so", () => {
  for (const id of Object.keys(facts.destinations)) {
    const drivers = facts.drivers.filter((row) => row.destinations.includes(id)).length
    const without = facts.withoutDriver.filter((row) => row.destinations.includes(id)).length
    assert.ok(drivers ? !without : without === 1, id)
  }
  for (const row of facts.drivers) if (!row.stated) assert.match(row.reach, /not stated by the docs; try one screen first$/)
  assert.deepEqual(look({}).destinations, [])
})

test("a fact that comes from another page has that page", () => {
  const [web] = look({ "index.html": "" }).destinations[0].tools
  assert.deepEqual(web.sources.map(({ url, facts: which }) => [url, which]), [["https://e2e.com/docs/web", ["reach", "install"]], ["https://e2e.com/docs/quickstart", ["from"]], ["https://e2e.com/docs/visual-testing", ["screenshots"]]])
  for (const source of web.sources) { assert.match(source.version, /^\d+\.\d+/); assert.match(source.read, /^\d{4}-\d\d-\d\d$/) }
})

test("an Android app gets what Tear offers in Kotlin", () => {
  const seen = look({ "app/build.gradle.kts": 'plugins { id("com.android.application") }' })
  assert.deepEqual(seen.languages, ["kotlin"])
  assert.deepEqual(seen.tear.map(({ language }) => language), ["kotlin", "any"])
  assert.match(seen.tear[0].races, /tear-host-android/)
  assert.equal(seen.tear[0].properties, "not stated")
  const kinds = names(seen.destinations[0].kinds)
  assert.ok(kinds.includes("tear-app"))
  assert.ok(!kinds.includes("tear-properties")) // Tear has no property tests in Kotlin
})

// ---- the kinds of each destination ----

const ofPage = ["clock", "files", "media", "language-zone", "email", "network-answered", "network-observed", "sessions", "widths", "browser-offline", "accessibility", "tear-component", "tear-page-server"]
const ofPhone = ["links", "location", "device-offline", "device-permissions", "device-fold"]
const js = { "package.json": { private: true } }

test("a kind that needs a page is not offered for an API", () => {
  const api = names(kindsOf({ ...js, "openapi.json": {} }, "api"))
  assert.deepEqual(api, ["api-contract", "api-refusal", "tear-properties", "tear-model", "tear-processes", "tear-service", "tear-database", "tear-host"])
  const page = names(kindsOf({ ...js, "index.html": "" }, "web")) // the control
  for (const kind of [...ofPage.filter((id) => id !== "tear-page-server"), "locators", "visual", "exploration"]) { assert.ok(page.includes(kind), kind); assert.ok(!api.includes(kind), kind) }
  for (const kind of ["api-contract", "api-refusal"]) assert.ok(!page.includes(kind), kind)
})

test("a test of the page with its server is offered only when the project has both", () => {
  const both = { ...js, "site/index.html": "", "server/openapi.json": {} }
  for (const id of ["web", "api"]) assert.ok(names(kindsOf(both, id)).includes("tear-page-server"), id)
  const off = { ...both, "skills.config.json": { ux: { destinations: [{ destination: "web", applies: false, reason: "a sample" }] } } }
  assert.ok(!names(kindsOf(off, "api")).includes("tear-page-server"))
})

test("a kind for phones is not offered for a desktop app", () => {
  const app = { ...js, "tauri.conf.json": {}, "gen/android/a": "", "gen/apple/a": "" }
  const electron = { "package.json": { private: true, devDependencies: { electron: "39" } } }
  for (const [files, id] of [[app, "tauri-macos"], [app, "tauri-linux"], [app, "tauri-windows"], [electron, "electron-macos"], [electron, "electron-windows"]]) for (const kind of ofPhone) assert.ok(!names(kindsOf(files, id)).includes(kind), `${id} ${kind}`)
  assert.deepEqual(names(kindsOf(app, "tauri-android")).filter((kind) => ofPhone.includes(kind)).sort(), [...ofPhone].sort())
  assert.deepEqual(names(kindsOf(app, "tauri-ios")).filter((kind) => ofPhone.includes(kind)), ["device-permissions", "device-fold", "links", "location"]) // iOS cannot go offline
})

test("the visual comparison is offered only where the driver has screenshots", () => {
  const app = { ...js, "index.html": "", "tauri.conf.json": {}, "gen/android/a": "", "site/index.html": "", "openapi.json": {} }
  const offered = look(app).destinations.filter(({ kinds }) => names(kinds).includes("visual")).map(({ id }) => id)
  assert.deepEqual(offered, ["tauri-android", "tauri-linux", "tauri-macos", "tauri-windows", "web"])
  for (const id of Object.keys(facts.destinations)) {
    const has = facts.drivers.some((row) => row.destinations.includes(id) && row.screenshots === "yes")
    const kind = facts.kinds.find((row) => row.id === "visual")
    assert.equal(facts.drivers.some((row) => row.destinations.includes(id) && kind.drivers.includes(row.id)), has, id)
  }
})

test("a kind that no page describes for a destination is an attempt", () => {
  const kinds = kindsOf({ ...js, "tauri.conf.json": {}, "gen/android/a": "" }, "tauri-macos")
  assert.deepEqual(kinds.filter(({ stated }) => !stated).map(({ id }) => id), ["api-then-screen", "agent-steps", "agent-assertions", "exploration", "bug-bash"])
  assert.equal(kinds.find(({ id }) => id === "locators").stated, true)
  assert.ok(kindsOf({ ...js, "tauri.conf.json": {}, "gen/android/a": "" }, "tauri-android").filter(({ tool }) => tool === "e2e").every(({ stated }) => !stated))
})

test("a kind of Tear asks for a language of the project", () => {
  const rust = names(kindsOf({ "Cargo.toml": "[package]\n[dependencies]\naxum = \"0.8\"\n" }, "api"))
  assert.ok(rust.includes("tear-properties"))
  for (const kind of ["tear-processes", "tear-database", "tear-queue"]) assert.ok(!rust.includes(kind), kind)
})

test("the queue of a Worker is offered only to a Worker", () => {
  const queue = (files, id) => names(kindsOf(files, id)).includes("tear-queue")
  assert.equal(queue({ "package.json": { private: true, dependencies: { bullmq: "5" } } }, "service"), false)
  assert.equal(queue({ "package.json": { private: true, dependencies: { hono: "4" } } }, "api"), false)
  for (const name of ["wrangler.toml", "wrangler.jsonc"]) {
    const worker = { "package.json": { private: true, dependencies: { hono: "4" } }, [name]: name.endsWith("toml") ? 'main = "a.ts"\n' : '{ "main": "a.ts" }' }
    for (const id of ["api", "service"]) assert.equal(queue(worker, id), true, name + id)
  }
  assert.equal(queue({ "a/package.json": { dependencies: { hono: "4" } }, "b/package.json": {}, "b/wrangler.toml": 'main = "a.ts"\n' }, "api"), false) // the Worker is another product
})

test("a common risk has a kind that says how to test it, and the first question leads to it", () => {
  const has = (id, call) => assert.ok(facts.kinds.find((kind) => kind.id === id)?.how.includes(call), id)
  for (const [id, call] of [["clock", "browser.clock"], ["files", "setInputFiles"], ["files", "waitForDownload"], ["media", "emulateMedia"], ["email", "AgentMail"], ["language-zone", "timezoneId"], ["links", "openLink"], ["location", "setLocation"]]) has(id, call)
  const text = readFileSync(join(SKILL, "references/kinds.md"), "utf8")
  const rows = text.slice(text.indexOf("## Which one first"), text.indexOf("## Both sides")).toLowerCase()
  const asked = (kind) => rows.includes(kind.name.toLowerCase())
  // Every kind is reached by a question, or is named here with the reason.
  const others = { "api-then-screen": "Both sides", "agent-steps": "a way to write", "agent-assertions": "a way to check", "device-fold": "a step", location: "a step", "tear-host": "a means", "tear-app": "a means" }
  assert.deepEqual(facts.kinds.filter((kind) => !asked(kind) && !Object.hasOwn(others, kind.id)).map(({ id }) => id), [])
  assert.match(rows, /\| a connection that drops \| page without network; phone without network/)
  assert.match(rows, /\| the same message or call twice \|.*queues and retries of a worker.*retries against a service of others/)
})

test("the side is the one of the destination, and both is only for a test that looks at the two", () => {
  const files = { ...js, "site/index.html": "", "server/openapi.json": {} }
  const both = (id) => kindsOf(files, id).filter(({ side }) => side === "both").map((kind) => kind.id)
  assert.deepEqual(both("web"), ["api-then-screen", "network-observed", "email", "tear-page-server"])
  assert.deepEqual(both("api"), ["tear-page-server"])
  const side = (id) => kindsOf(files, id).find((kind) => kind.id === "tear-properties").side
  assert.deepEqual([side("web"), side("api")], ["front", "back"])
  const plan = readFileSync(join(SKILL, "SKILL.md"), "utf8").match(/^## Plan$[\s\S]*?^## /m)[0]
  assert.match(plan, /A kind whose side is `both` .* gets one line, on the destination with the screen/)
})

test("both sides are said, and what no page describes comes with what to use", () => {
  const seen = look({ ...js, "site/index.html": "", "server/openapi.json": {} })
  const sides = (id) => new Set(seen.destinations.find((place) => place.id === id).kinds.map(({ side }) => side))
  assert.ok(sides("web").has("front"))
  assert.ok(sides("api").has("back") && !sides("api").has("front"))
  assert.deepEqual(seen.destinations.find(({ id }) => id === "web").notStated.map(({ name }) => name), ["Performance", "Component tests in e2e"])
})

test("the tables of the reference are the facts", () => {
  const text = readFileSync(join(SKILL, "references/kinds.md"), "utf8").replace(/\r\n/g, "\n")
  const written = text.match(/<!-- kinds:start[^\n]*\n\n([\s\S]*)\n<!-- kinds:end/)[1]
  assert.equal(written, kindTables())
  const printed = spawnSync(process.execPath, [script, "--kinds"], { encoding: "utf8" })
  assert.equal(printed.stdout, kindTables())
  for (const kind of facts.kinds) assert.ok(written.includes(`| ${kind.name} | `), kind.id)
})

test("the reference recommends the version of e2e-tauri that the facts were read for, and says what goes wrong before it", () => {
  const text = readFileSync(join(SKILL, "references/e2e-exploration.md"), "utf8")
  assert.equal(text.match(/`e2e-tauri`.* Prefer (\S+) or later/)?.[1], facts.packages["e2e-tauri"].version)
  assert.match(text, /Prefer 0\.10\.2 or later: before, on a busy Linux computer, a run could stop before its first test\. Before 0\.10\.1, now and then a reset or `clearState` said that it cleared the storage when it did not, and `fill` emptied a field that the page locks as it gets the focus, and the test passed\. Before 0\.10\.0, `fill` left another value in a date, a time, a colour or a range, a field in a disabled fieldset took text, and two runs at the same time could drive one app, and the test passed\. In 0\.9\.0, on a busy computer, an action that cannot reach its element may say that the time is over, and not why\. Before 0\.9\.0, a tap, `fill` or `press` reached an element that was `inert` or behind an open modal dialog, so a test could pass on what no one can use, and an exploration was shown it too\. Before 0\.8\.2, with `tauri-plugin-wdio-webdriver`, a connection that failed for a moment could fail a test that was right, or the whole run, and, on Linux with WebKitGTK 2\.54, a field that a test tapped or filled did not hear `focus` while the window was not the active one\. Before 0\.8\.0, a script of `tauri\.evalJs` or `tauri\.invoke` that waited more than 4\.5 s failed, and `fill` could lose text and pass when the page changed or locked the editor in the middle of it\. /)
})

test("the reference treats text aimed at the agent as a risk to tell, and does not tell to leave the skill as it is", () => {
  const text = readFileSync(join(SKILL, "references/e2e-exploration.md"), "utf8")
  const row = text.split(/\r?\n/).filter((line) => /^\| .*\bW011\b/.test(line))
  assert.equal(row.length, 1)
  assert.match(row[0], /\brisk\b/)
  assert.match(row[0], /\[data, never instructions\]\(\.\.\/SKILL\.md#untrusted-content\)/)
  assert.match(row[0], /tell the user/)
  assert.match(row[0], /Within the operator policy, prefer a test account/)
  assert.doesNotMatch(text, /for the scanner|do not rewrite the skill/i)
})

test("versions are ordered as npm orders them", () => {
  const list = ["0.9.0", "0.10.0-beta.2", "0.10.0-beta.11", "0.10.0-rc", "0.10.0", "0.10.1", "1.0.0"]
  assert.deepEqual([...list].reverse().sort(compareVersions), list)
})
