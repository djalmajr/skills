// What /qa-workflow doctor says for each destination, and what it suggests to install.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, doctor, fixture, settings, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const line = (result, id) => {
  const lines = result.about(`destination ${id} `)
  assert.equal(lines.length, 1, `${id}: ${result.text}`)
  return lines[0]
}
const versions = { e2e: "0.26.1", "e2e-tauri": "0.10.2" }
const installed = (...names) => Object.fromEntries(names.map((name) => [`node_modules/${name}/package.json`, { name, version: versions[name] }]))
const desktopTarget = 'import { tauri } from "e2e-tauri";\nexport default { targets: [{ name: "desktop", engine: tauri({ app: { command: "src-tauri/target/release/bundle/macos/A.app/Contents/MacOS/a" } }) }] }'
const tauri = { "package.json": { private: true }, "index.html": "", "src-tauri/tauri.conf.json": { bundle: { targets: "all" } }, "src-tauri/gen/android/app/a.txt": "", "src-tauri/gen/apple/a.txt": "" }

test("a Tauri app for phones with only a desktop target: the phones and Windows are said", () => {
  const result = doctor(fixture({ ...tauri, "e2e.config.ts": desktopTarget }))
  assert.equal(result.status, 0)
  for (const [id, folder] of [["tauri-android", "android"], ["tauri-ios", "apple"]]) {
    const said = line(result, id)
    assert.match(said, /^WARN .*: available, not configured: @e2e-dev\/mobile/)
    assert.match(said, /an app made of a web view is not stated by the docs; try one screen first; in \. run npm install --save-dev e2e @e2e-dev\/mobile, then add its target/)
    assert.match(said, /\[https:\/\/e2e\.com\/docs\/mobile, @e2e-dev\/mobile \d+\.\d+\.\d+, read on \d{4}-\d\d-\d\d; /)
    assert.ok(said.endsWith(`]; found by src-tauri/gen/${folder}`), said)
  }
  assert.match(line(result, "tauri-windows"), /^WARN .*: available, not configured: e2e-tauri, from Windows, without WSL/)
  assert.match(line(result, "tauri-macos"), /^OK .*: has a target: e2e\.config\.ts opens app\.command: src-tauri\/target\/release\/bundle\/macos\/A\.app\/Contents\/MacOS\/a; e2e-tauri/)
  assert.match(line(result, "tauri-linux"), /^WARN .*: available, not configured/)
  assert.match(result.text, /^INFO +destinations: a target is only a configuration, not proof of a test: compare what it opens with the destination/m)
  assert.doesNotMatch(result.text, /\bcovered\b/i)
})

test("an installed package without a target covers nothing", () => {
  const result = doctor(fixture({ ...tauri, ...installed("e2e", "@e2e-dev/mobile", "e2e-tauri") }))
  for (const id of ["tauri-android", "tauri-ios", "tauri-macos", "tauri-linux", "tauri-windows"]) assert.match(line(result, id), /^WARN .*: available, not configured: .*; its packages are installed: add its target to the e2e config/)
  assert.doesNotMatch(result.text, /has a target/)
})

test("only what is missing is asked for, with the package manager of the project", () => {
  const result = doctor(fixture({ ...tauri, "pnpm-lock.yaml": "", ...installed("e2e") }))
  assert.match(line(result, "tauri-ios"), /in \. run pnpm add -D @e2e-dev\/mobile, then/)
  assert.match(line(result, "tauri-macos"), /in \. run pnpm add -D e2e-tauri, then .*; pin e2e to exactly 0\.26\.1/)
})

test("a Tauri app published for Windows gets e2e-tauri, from npm, with what was tried by hand", () => {
  const app = { "package.json": { private: true }, "index.html": "", "src-tauri/tauri.conf.json": { bundle: { targets: ["nsis"] } } }
  const said = line(doctor(fixture(app)), "tauri-windows")
  assert.match(said, /^WARN .*: available, not configured: e2e-tauri, from Windows, without WSL.*; in \. run npm install --save-dev e2e@0\.26\.1 e2e-tauri, then add its target/)
  assert.match(said, /the app is ended at once, without a chance to save; a command that is a script, such as npm, goes through cmd; what a build left running is not looked for; closing Windows Terminal, killing it or Ctrl-C in it, in the middle of a run, ended the app and what it started every time, as https:\/\/github\.com\/djalmajr\/e2e-tauri\/releases\/tag\/v0\.8\.0 says \(tried by hand by its author with 0\.7\.1, on x64 only\)/)
  assert.match(said, /blob\/v0\.10\.2\/README\.md, .*releases\/tag\/v0\.10\.2, e2e-tauri 0\.10\.2, read on 2026-12-28/)
  assert.doesNotMatch(said, /no tool|untested|\.tgz/)
  const target = { "e2e.config.ts": desktopTarget.replace(/src-tauri\/[^"]*/, "src-tauri/target/release/a.exe") }
  assert.match(line(doctor(fixture({ ...app, ...target })), "tauri-windows"), /^OK .*: has a target: .*a\.exe; e2e-tauri, from Windows/)
  // The versions before 0.5.0 do not open the app there, and are enough for the other systems.
  const old = { "node_modules/e2e/package.json": { name: "e2e", version: "0.26.1" }, "node_modules/e2e-tauri/package.json": { name: "e2e-tauri", version: "0.4.1" } }
  assert.match(line(doctor(fixture({ ...app, ...old })), "tauri-windows"), /in \. run npm install --save-dev e2e-tauri@0\.5\.0, then/)
  const both = doctor(fixture({ ...app, ...old, ...target })).about("destination tauri-windows ")
  assert.equal(both.length, 2)
  assert.match(both[0], /^WARN .*: the installed e2e-tauri is older than 0\.5\.0, the first version that works there: in \. run npm install --save-dev e2e-tauri@0\.5\.0$/)
  assert.match(line(doctor(fixture({ ...app, ...old, "src-tauri/tauri.conf.json": { bundle: { targets: ["deb"] } } })), "tauri-linux"), /its packages are installed/)
})

test("on every system, e2e-tauri says what the app needs, and what goes wrong before 0.10.1, 0.10.0, 0.9.0, 0.8.2, 0.8.0, 0.7.1, 0.7.0 and 0.6.0", () => {
  for (const [bundle, id] of [["dmg", "tauri-macos"], ["deb", "tauri-linux"], ["nsis", "tauri-windows"]]) {
    const said = line(doctor(fixture({ "package.json": { private: true }, "index.html": "", "src-tauri/tauri.conf.json": { bundle: { targets: [bundle] } } })), id)
    assert.match(said, /another than `main` from 0\.5\.1, as https:\/\/github\.com\/djalmajr\/e2e-tauri\/releases\/tag\/v0\.5\.1 says/, id)
    assert.match(said, /before 0\.6\.0, an app that is slow to open its window can fail with "bridge timeout", and some names, roles and keys differ from those of a browser; the rare differences left are in https:\/\/github\.com\/djalmajr\/e2e-tauri\/releases\/tag\/v0\.6\.0,/, id)
    assert.match(said, /has tauri-plugin-wdio-webdriver, from 0\.7\.0 and with Tauri 2\.13, or tauri-plugin-mcp-bridge, without native menus/, id)
    assert.match(said, /; before 0\.10\.1, now and then a reset or `clearState` says that it cleared the storage when it did not, and `fill` empties a field that the page locks as it gets the focus, and the test passes; before 0\.10\.0,/, id)
    assert.match(said, /; before 0\.10\.0, `fill` leaves another value in a date, a time, a colour or a range, a field in a disabled fieldset takes text, and two runs at the same time can drive one app, and the test passes; before 0\.9\.0,/, id)
    assert.match(said, /; before 0\.9\.0, an action reaches what is `inert` or behind an open modal dialog, so a test can pass on what no one can use, and an agent is shown it too; before 0\.8\.2,/, id)
    assert.match(said, /before 0\.8\.2, with tauri-plugin-wdio-webdriver, a connection that fails for a moment can fail a test that is right, or the whole run; /, id)
    assert.match(said, /; before 0\.8\.0, a script of `tauri\.evalJs` or `tauri\.invoke` that waits more than 4\.5 s fails, and `fill` can lose text and pass when the page changes or locks the editor in the middle of it;/, id)
    const focus = "or the whole run; before 0.8.2, with WebKitGTK 2.54, a field that a test taps or fills does not hear `focus` while the window is not the active one; before 0.8.0,"
    assert.equal(said.includes(focus), id === "tauri-linux", id)
    assert.equal(said.includes("WebKitGTK 2.54"), id === "tauri-linux", id)
    assert.equal(said.includes("; before 0.10.2, on a busy computer, a run can stop before its first test and say that a build left processes running; before 0.10.1,"), id === "tauri-linux", id)
    assert.match(said, /before 0\.7\.1, `fill` or `clear` in an editor, such as CodeMirror, can empty the whole document, and the test passes;/, id)
    assert.match(said, /before 0\.7\.0, as https:\/\/github\.com\/djalmajr\/e2e-tauri\/releases\/tag\/v0\.7\.0 says, there are no screenshots, now and then a reset fails or ends on another page, and a tap comes before the scroll it needs;/, id)
  }
})

const web = /@e2e-dev\/web|@playwright\/test|tear-browser|chromium/i // without an interface: Tear also runs the page of an app
test("a project without a page gets no suggestion of a web package", () => {
  const projects = {
    api: { "openapi.json": {} },
    command: { "package.json": { private: true, bin: "a.mjs" } },
    library: { "package.json": { exports: "./a.mjs" } },
    service: { "Procfile": "" },
    phone: { "app/build.gradle": "com.android.application" },
    tauri: { "src-tauri/tauri.conf.json": {} },
  }
  for (const [what, files] of Object.entries(projects)) {
    const result = doctor(fixture(files))
    assert.equal(result.status, 0, what)
    assert.doesNotMatch(result.text, web, what)
    assert.match(result.about("regression: playwright")[0], /^INFO .*playwright drives pages, and no page was found/, what)
    assert.match(result.about("races: @anomaly/tear ")[0], /^WARN .*npm install --save-dev @anomaly\/tear$/, what)
  }
  assert.match(doctor(fixture(projects.command)).about("exploration")[0], /^INFO .*needs a screen, and none was found; explore in the session's terminal/)
  assert.match(doctor(fixture(projects.phone)).about("exploration")[0], /^WARN .*npm install --save-dev e2e ai @ai-sdk\/openai-compatible$/)
  // The control: with a page, each of them is suggested.
  const page = doctor(fixture({ "index.html": "" }))
  for (const name of ["@e2e-dev/web", "@playwright/test", "@anomaly/tear-browser"]) assert.ok(page.text.includes(name), name)
  assert.match(line(page, "web"), /^WARN .*npm install --save-dev e2e @e2e-dev\/web, then/)
})

test("a tool that is required stays an error without a page", () => {
  const result = doctor(fixture({ "openapi.json": {}, ...settings({ regression: { requirement: "required" }, exploration: { requirement: "required" } }) }))
  assert.equal(result.status, 1)
  for (const mode of ["regression: @playwright/test", "exploration: e2e"]) assert.match(result.about(mode)[0], /^ERROR .*is missing \(required\)/)
})

test("without a mode that uses e2e, nothing is suggested to install for it", () => {
  const off = { requirement: "disabled" }
  const result = doctor(fixture({ "openapi.json": {}, ...settings({ exploration: off }) }))
  assert.match(line(result, "api"), /^INFO .*the modes that use e2e are disabled or use another tool/)
  assert.doesNotMatch(result.text, /npm install --save-dev e2e/)
})

test("a config in doubt is said as a doubt, with its path", () => {
  const result = doctor(fixture({ "index.html": "", "e2e.config.ts": 'import { a } from "./a";\nexport default { targets: [{ engine: a }] }' }))
  assert.equal(result.status, 0)
  assert.match(line(result, "web"), /^WARN .*: could not tell whether a target opens it: e2e\.config\.ts: it has an engine this check does not know; if none does, @e2e-dev\/web/)
})

// ---- ux.destinations ----

test("what does not apply is said with its reason, detected or not, and asks for nothing", () => {
  const result = doctor(fixture({ ...tauri, ...settings({ destinations: [
    { destination: "tauri-ios", applies: false, reason: "not published yet" },
    { destination: "electron-linux", applies: false, reason: "src/ has no Electron" },
    { destination: "web", path: "src-tauri" },
  ] }) }))
  assert.equal(result.status, 0)
  assert.match(line(result, "tauri-ios"), /^SKIP .*: declared not applicable: not published yet; found by src-tauri\/gen\/apple$/)
  assert.match(line(result, "electron-linux"), /^SKIP .*: declared not applicable: src\/ has no Electron; found by skills\.config\.json \(ux\.destinations\[1\]\)$/)
  assert.match(line(result, "web"), /^WARN +destination web \(src-tauri\): available, not configured: .*found by skills\.config\.json \(ux\.destinations\[2\]\)$/)
  assert.match(result.text, /@playwright\/test/) // the page was declared
})

test("a page that does not apply brings no web package", () => {
  assert.doesNotMatch(doctor(fixture({ "index.html": "", ...settings({ destinations: [{ destination: "web", applies: false, reason: "a sample" }] }) })).text, web)
})

test("each wrong declaration has its own message, in the doctor and in the script", () => {
  const wrong = [
    [{ destination: "web", applies: false }, "ux.destinations[0].reason: say why web does not apply"],
    [{ destination: "web", applies: false, reason: "  " }, "ux.destinations[0].reason: say why web does not apply"],
    [{ destination: "web", reason: "a" }, "ux.destinations[0].reason goes with applies: false"],
    [{ destination: "watch" }, 'ux.destinations[0].destination: there is no destination "watch"; use one of web, api, cli'],
    [{ destination: "toString" }, 'ux.destinations[0].destination: there is no destination "toString"'],
    [{ destination: "web", path: "gone" }, 'ux.destinations[0].path: there is no folder "gone" in the project'],
    [{ destination: "web", path: "../a" }, "ux.destinations[0].path must be a non-empty project-relative path"],
    [{ destination: "web", applies: "no" }, "ux.destinations[0].applies must be true or false"],
    [{ destination: "web", aplies: false }, 'ux.destinations[0]: there is no field "aplies"'],
    ["web", "ux.destinations[0] must contain an object"],
  ]
  for (const [item, message] of wrong) {
    const root = fixture({ "index.html": "", ...settings({ destinations: [item] }) })
    const result = doctor(root)
    assert.equal(result.status, 1, message)
    assert.ok(result.text.startsWith(`ERROR   ${message}`), `${message}\n${result.text}`)
    const alone = spawnSync(process.execPath, [join(SKILL, "scripts/destinations.mjs"), root], { encoding: "utf8" })
    assert.equal(alone.status, 1)
    assert.ok(alone.stderr.startsWith(`ERROR   ${message}`), alone.stderr)
    assert.equal(alone.stdout, "")
  }
  const twice = doctor(fixture(settings({ destinations: [{ destination: "web" }, { destination: "web", applies: false, reason: "a" }] })))
  assert.match(twice.text, /^ERROR +ux\.destinations\[1\]: web is declared twice/)
  assert.match(doctor(fixture(settings({ destinations: {} }))).text, /^ERROR +ux\.destinations must be an array/)
})

test("the example of the reference is accepted as written", () => {
  const example = readFileSync(join(SKILL, "references/destinations.md"), "utf8").match(/```json\n([\s\S]*?)```/)[1]
  const result = doctor(fixture({ "apps/site/a.txt": "", "skills.config.json": example }))
  assert.equal(result.status, 0, result.text)
  assert.match(line(result, "web"), /^WARN +destination web \(apps\/site\)/)
  assert.match(line(result, "tauri-ios"), /^SKIP .*not published yet/)
})

test("the install step is for the package of the destination, with its manager", () => {
  const split = doctor(fixture({ "frontend/package.json": { private: true }, "frontend/pnpm-lock.yaml": "", "frontend/index.html": "", "backend/openapi.json": {} }))
  assert.match(line(split, "web"), /; in frontend run pnpm add -D e2e @e2e-dev\/web, then/)
  assert.match(line(split, "api"), /; in backend run npm install --save-dev e2e, then/)
  // An app of a workspace: its own package, and the lock of the workspace.
  const workspace = doctor(fixture({ "package.json": { private: true }, "yarn.lock": "", "apps/shop/package.json": { private: true }, "apps/shop/index.html": "" }))
  assert.match(line(workspace, "web"), /; in apps\/shop run yarn add --dev e2e @e2e-dev\/web, then/)
})

test("the general lines install in the same folder as the line of the only page", () => {
  const split = doctor(fixture({ "frontend/package.json": { private: true }, "frontend/pnpm-lock.yaml": "", "frontend/index.html": "" }))
  for (const mode of ["exploration", "regression: @playwright/test"]) assert.match(split.about(mode)[0], /in frontend run pnpm add -D /, mode)
  const two = doctor(fixture({ "package.json": { private: true }, "a/package.json": {}, "a/index.html": "", "b/package.json": {}, "b/index.html": "" }))
  assert.match(two.about("regression: @playwright/test")[0], /npm install --save-dev @playwright\/test/)
  assert.doesNotMatch(two.about("regression: @playwright/test")[0], /in [ab] run/)
})

test("without a package.json in the root, Tear goes in the only package with a page", () => {
  const tear = (files) => doctor(fixture(files)).about("races: @anomaly/tear").map((text) => text.match(/ in (\S+) run (npm install --save-dev|pnpm add -D) @anomaly\/(tear(?:-browser)?)(?![\w-])/)?.slice(1))
  const front = { "frontend/package.json": { private: true }, "frontend/pnpm-lock.yaml": "", "frontend/index.html": "" }
  assert.deepEqual(tear(front), [["frontend", "pnpm add -D", "tear"], ["frontend", "pnpm add -D", "tear-browser"]])
  // The page of an app counts too.
  assert.deepEqual(tear({ ...front, "src-tauri/tauri.conf.json": { build: { frontendDist: "../frontend/dist" } } })[0], ["frontend", "pnpm add -D", "tear"])
  // With a package in the root, or two with a page, it is the root.
  assert.deepEqual(tear({ ...front, "package.json": { private: true } })[0], [".", "npm install --save-dev", "tear"])
  assert.deepEqual(tear({ ...front, "other/package.json": {}, "other/index.html": "" })[0], [".", "npm install --save-dev", "tear"])
})

test("the exact version is asked for when another one is installed", () => {
  const other = doctor(fixture({ ...tauri, ...installed("e2e-tauri"), "node_modules/e2e/package.json": { name: "e2e", version: "0.27.0" } }))
  assert.match(line(other, "tauri-macos"), /in \. run npm install --save-dev e2e@0\.26\.1, then .*; pin e2e to exactly 0\.26\.1 \[/)
})

test("a server that may send pages keeps the web suggestions, and says how to answer", () => {
  const django = { "requirements.txt": "Django==5\n", "app/templates/home.html": "" }
  const result = doctor(fixture(django))
  assert.equal(result.status, 0)
  assert.match(result.text, /^WARN +destinations: could not tell if there are pages in \.: django can send them \(app\/templates\/home\.html\); declare web in ux\.destinations with its path, or with applies: false and the reason$/m)
  assert.match(result.about("regression: @playwright/test")[0], /^WARN .*@playwright\/test/)
  assert.match(result.about("exploration")[0], /^WARN .*@e2e-dev\/web/)
  const none = doctor(fixture({ ...django, ...settings({ destinations: [{ destination: "web", applies: false, reason: "only JSON" }] }) }))
  assert.doesNotMatch(none.text, web)
})

test("an assumed system and what was left out are said", () => {
  const result = doctor(fixture({ "tauri.conf.json": {}, "examples/a/index.html": "" }))
  assert.match(line(result, "tauri-linux"), /; the system is assumed, because the project does not declare which ones it is built for$/)
  assert.match(result.text, /^INFO +destinations: 1 more in folders of tests, examples, demos or reports were left out/m)
})

test("broken settings do not show their text", () => {
  const root = fixture({ "skills.config.json": "SECRET=abcdef" })
  for (const text of [doctor(root).text, spawnSync(process.execPath, [join(SKILL, "scripts/destinations.mjs"), root], { encoding: "utf8" }).stderr]) assert.equal(text, "ERROR   skills.config.json: broken JSON\n")
})
