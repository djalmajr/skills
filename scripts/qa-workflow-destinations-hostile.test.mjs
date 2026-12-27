// Files of a project nobody checked: links, limits, broken files, and the order of the disk.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { limits } from "../skills/qa-workflow/scripts/destinations/scan.mjs"
import { inspect } from "../skills/qa-workflow/scripts/destinations.mjs"
import { cleanUp, doctor, fixture, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
const run = (root, ...node) => spawnSync(process.execPath, [...node, script, root], { encoding: "utf8", timeout: 60_000, maxBuffer: 256 * 1024 * 1024 })
const look = (root) => {
  const result = run(root)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}
const found = (seen) => seen.destinations.map(({ id, folder }) => `${id} ${folder}`)

test("a link is not followed: not out of the project, and not around in it", () => {
  const root = fixture({ "openapi.json": {}, "a/index.html": "" })
  const outside = join(root, "../outside")
  mkdirSync(outside)
  writeFileSync(join(outside, "index.html"), "")
  writeFileSync(join(outside, "package.json"), '{"bin":"a"}')
  symlinkSync(outside, join(root, "linked"), "junction")
  symlinkSync(root, join(root, "a/again"), "junction")
  let links = 2
  try { symlinkSync(join(outside, "package.json"), join(root, "package.json")); links++ } catch (error) { if (error.code !== "EPERM") throw error }
  const seen = look(root)
  assert.deepEqual(found(seen), ["api .", "web a"])
  assert.equal(seen.links, links)
  assert.ok(doctor(root).text.includes(`INFO    destinations: ${links} links were not followed`))
})

test("a project given by a link is looked at", { skip: process.platform === "win32" }, () => {
  const root = fixture({ "index.html": "" })
  symlinkSync(root, join(root, "../by-link"))
  assert.deepEqual(found(look(join(root, "../by-link"))), ["web ."])
})

test("broken JSON is a warning with its path, and the rest is still found", () => {
  const root = fixture({ "package.json": "{", "src-tauri/tauri.conf.json": '{"bundle":', "b/package.json": "[]", "c/package.json": '{"dependencies":[],"bin":7}', "site/index.html": "" })
  const seen = look(root)
  assert.deepEqual(seen.warnings, ["package.json: broken JSON; its fields were not read", "src-tauri/tauri.conf.json: broken JSON; its fields were not read"])
  assert.deepEqual(found(seen), ["tauri-linux src-tauri", "tauri-macos src-tauri", "tauri-windows src-tauri", "web site"])
  const result = doctor(root)
  assert.equal(result.status, 0)
  assert.ok(result.text.includes("WARN    destinations: package.json: broken JSON; its fields were not read"))
})

test("a file over the limit is not read, and is said", () => {
  const root = fixture({ "package.json": `{"bin":"a","x":"${"a".repeat(2 * 1024 * 1024)}"}`, "index.html": "" })
  const seen = look(root)
  assert.deepEqual(seen.warnings, ["package.json: not read: it has more than 2097152 bytes"])
  assert.deepEqual(found(seen), ["web ."])
})

test("the depth, the number of entries and the sum of what is read have limits, and each one is said", () => {
  const deep = (levels) => "a/".repeat(levels) + "index.html"
  assert.deepEqual(found(look(fixture({ [deep(10)]: "" }))), [`web ${deep(10).slice(0, -11)}`])
  const seen = look(fixture({ [deep(11)]: "", "openapi.json": {} }))
  assert.deepEqual(found(seen), ["api ."])
  assert.match(seen.warnings[0], /^folders below level 10 were not looked at, for example (a\/){10}a$/)

  assert.equal(limits.totalBytes, 64 * 1024 * 1024) // more would hold the memory of the computer
  const max = { entries: 50_000, depth: 10, fileBytes: 1000, totalBytes: 1000 }
  const wide = fixture({ "a/index.html": "", "b/index.html": "", "z.txt": "" })
  assert.deepEqual(found(inspect(wide, [], { ...max, entries: 5 })), ["web a", "web b"])
  const cut = inspect(wide, [], { ...max, entries: 4 })
  assert.deepEqual(found(cut), ["web a"])
  assert.deepEqual(cut.warnings, ["the search stopped after 4 entries; declare in ux.destinations what it did not reach"])
  const two = fixture({ "a/package.json": '{"bin":"a"}', "b/package.json": '{"bin":"b"}' })
  assert.deepEqual(found(inspect(two, [], { ...max, totalBytes: 22 })), ["cli a", "cli b"])
  const read = inspect(two, [], { ...max, totalBytes: 21 })
  assert.deepEqual(found(read), ["cli a"])
  assert.deepEqual(read.warnings, ["b/package.json: not read: the files read before it reached the limit of 21 bytes"])
})

test("a pipe with the name of a file is not opened", { skip: process.platform === "win32" }, () => {
  const root = fixture({ "index.html": "" })
  assert.equal(spawnSync("mkfifo", [join(root, "package.json")]).status, 0)
  assert.deepEqual(found(look(root)), ["web ."])
})

test("nothing of the project runs", () => {
  const program = 'import { writeFileSync } from "node:fs";\nwriteFileSync(new URL("./ran.txt", import.meta.url), "");\nexport default { targets: [] }'
  const root = fixture({ "package.json": { type: "module" }, "e2e.config.ts": program, "vite.config.js": program, "forge.config.js": program, "capacitor.config.js": program, "index.html": "" })
  look(root)
  doctor(root)
  assert.equal(spawnSync(process.execPath, ["-e", 'process.exit(require("fs").existsSync(process.argv[1]) ? 1 : 0)', join(root, "ran.txt")]).status, 0)
})

test("a name with control characters does not reach the terminal", { skip: process.platform === "win32" }, () => {
  const { text } = doctor(fixture({ "a\n\u001b[2JERROR   b\u202e/index.html": "" }))
  assert.ok(text.includes("destination web (a?[2JERROR   b?): "), text)
  assert.doesNotMatch(text, /[\u001b\u202e]|^\S*\[2J/m)
  assert.doesNotMatch(doctor(fixture({ "docs/ux/flows/a\n\u001b[2JERROR.md": "" })).text, /\u001b|^\?\[2J/m)
})

test("the settings are not read through a link that leaves the project, and nothing raw is printed", () => {
  const root = fixture({ "index.html": "" })
  writeFileSync(join(root, "../secret.txt"), "SECRET=abcdef")
  try { symlinkSync(join(root, "../secret.txt"), join(root, "skills.config.json")) } catch (error) { if (error.code !== "EPERM") throw error; return }
  const result = run(root)
  assert.equal(result.status, 1)
  assert.equal(result.stderr, "ERROR   skills.config.json is a link that leaves the project; it was not read\n")
  const wild = run(fixture({ "skills.config.json": { ux: { destinations: [{ destination: "\u001b[2Jweb", applies: false }] } } }))
  assert.equal(wild.status, 1)
  assert.doesNotMatch(wild.stderr, /\u001b/)
  assert.match(wild.stderr, /say why \?\[2Jweb does not apply/)
})

test("the answer does not depend on the order of the folders", () => {
  const files = {
    "b/index.html": "", "a/index.html": "", "a/x/index.html": "", "c/package.json": { bin: "c", exports: "./c" }, "openapi.json": {}, "swagger.json": {},
    "d/tauri.conf.json": {}, "d/gen/apple/a": "", "e2e.config.ts": "export default x", "e/e2e.config.ts": "export default y", "f/Cargo.toml": "[package]\n[[bin]]\nname = \"z\"\n[[bin]]\nname = \"a\"\n",
  }
  const root = fixture({ ...files, "../order.mjs": `import fs from "node:fs"
import { syncBuiltinESMExports } from "node:module"
const read = fs.readdirSync
fs.readdirSync = (...args) => { console.error("turned"); return read(...args).reverse() }
syncBuiltinESMExports()
` })
  const usual = run(root)
  const turned = run(root, "--import", new URL(`file://${join(root, "../order.mjs")}`).href)
  assert.match(turned.stderr, /^turned/) // the other order was really used
  assert.equal(usual.status, 0)
  assert.equal(turned.stdout, usual.stdout)
  const later = fixture(Object.fromEntries(Object.entries(files).reverse()))
  assert.equal(run(later).stdout, usual.stdout)
})

test("a large file made to be slow is read in little time", () => {
  const size = 1_900_000
  const root = fixture({
    "a/pubspec.yaml": "\n".repeat(size), "b/Dockerfile": "\n".repeat(size), "c/requirements.txt": "\n ".repeat(size / 2), "d/wrangler.jsonc": "/*".repeat(size / 2),
    "e/build.gradle": " ".repeat(size), "f/Package.swift": "\n".repeat(size), "g/main.go": "\n".repeat(size), "g/go.mod": "\n".repeat(size), "h/pyproject.toml": "[".repeat(size),
    "i/electron-builder.yml": "\n".repeat(size), "i/package.json": { devDependencies: { electron: "1" } }, "j/A.xcodeproj/project.pbxproj": "com.apple.product-type.application\"" + "SDKROOT = ".repeat(size / 10),
    "k/Cargo.toml": "a=".repeat(size / 2), "l/pyproject.toml": "[" + "]a".repeat(size / 2), "e2e.config.ts": "import {".repeat(30_000), "m/e2e.config.ts": 'import { web } from "@e2e-dev/web";' + "web(".repeat(60_000),
    "n/e2e.config.ts": 'import { web } from "@e2e-dev/web";' + "web(".repeat(20_000) + ")".repeat(20_000), "o/e2e.config.ts": "engine" + " ".repeat(200_000), "p/e2e.config.ts": "const ".repeat(40_000),
  })
  const start = Date.now()
  look(root)
  assert.ok(Date.now() - start < 15_000, `${Date.now() - start} ms`)
})

test("many targets are read up to a limit, and what was not read is said", () => {
  const targets = Array.from({ length: 200 }, (_, i) => `{ engine: mobile({ platform: "ios" }), app: { bundleId: "com.example.a${i}" } }`)
  const files = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`c${i}/e2e.config.ts`, `import { mobile } from "@e2e-dev/mobile"; export default { targets: [${targets}] }`]))
  const { warnings } = inspect(fixture({ "capacitor.config.json": {}, "ios/a": "", ...files }))
  assert.deepEqual(warnings, ["the test configs have more than 500 targets: the ones from c3/e2e.config.ts on were not read"])
})

test("thousands of manifests are read in little time", () => {
  const many = (count, name, contents) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`m${i}/${name}`, contents]))
  const root = fixture({ ...many(8000, "go.mod", "module a\n"), ...many(500, "app/package.json", { dependencies: { expo: "54" } }), ...many(500, "page/index.html", ""), "e2e.config.ts": 'import { web } from "@e2e-dev/web"; export default { targets: [{ engine: web(), app: {} }] }' })
  const start = Date.now()
  const { destinations } = look(root)
  const spent = Date.now() - start
  assert.equal(destinations.length, 8000 + 2 * 500 + 500)
  assert.ok(spent < 15_000, `${spent} ms`)
})
