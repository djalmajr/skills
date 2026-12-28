// What is new in the tools: with a network and a day that the test gives.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, test } from "node:test"
import { facts, versionRead } from "../skills/qa-workflow/scripts/destinations/facts.mjs"
import { cleanUp, doctor, envOf, fixture, SKILL } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const script = join(SKILL, "scripts/destinations.mjs")
const registry = "https://registry.npmjs.org/-/"
const docs = "https://e2e.com/docs/llms.txt"
const tags = (name) => `${registry}package/${name.replace("/", "%2f")}/dist-tags`
const known = Object.keys(facts.packages)

/** Every address the command may ask, answered as on the day of the facts. */
function sameAsFacts() {
  const answers = { [docs]: { text: known.filter((name) => name.startsWith("@e2e-dev/")).join("\n") } }
  for (const scope of ["e2e-dev", "anomaly"]) answers[`${registry}org/${scope}/package`] = { json: Object.fromEntries(known.filter((name) => name.startsWith(`@${scope}/`)).map((name) => [name, "write"])) }
  for (const name of known) answers[tags(name)] = { json: { latest: facts.packages[name].version, beta: "99.0.0-beta.1" } }
  return answers
}

/** Runs the command with a fake network: { json }, { text }, { status }, { fails } or { hangs }; what is not listed is refused and noted. */
function news(answers, files = {}, env = {}) {
  const root = fixture(files)
  const [preload, given, asked] = ["fake.mjs", "answers.json", "asked.txt"].map((name) => join(root, "..", name))
  writeFileSync(given, JSON.stringify(answers))
  writeFileSync(preload, `import { appendFileSync, readFileSync } from "node:fs"
const answers = JSON.parse(readFileSync(${JSON.stringify(given)}, "utf8"))
globalThis.fetch = async (url, options) => {
  appendFileSync(${JSON.stringify(asked)}, JSON.stringify({ url: String(url), options: { ...options, signal: undefined } }) + "\\n")
  const answer = answers[url]
  if (!answer || answer.fails) throw new TypeError("fetch failed")
  if (answer.late) throw new DOMException("late", "TimeoutError")
  return new Response(" ".repeat(answer.spaces ?? 0) + (answer.text ?? JSON.stringify(answer.json)), { status: answer.status ?? 200 })
}
`)
  const result = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, script, root, "--news"], { encoding: "utf8", env: envOf(root, { UX_FLOWS_TODAY: "2026-12-24", ...env }), timeout: 60_000 })
  assert.equal(result.stderr, "")
  return { status: result.status, text: result.stdout, root, asked: readFileSync(asked, "utf8").trim().split("\n").map((line) => JSON.parse(line)), lines: (level) => result.stdout.split("\n").filter((line) => line.startsWith(level.padEnd(8))) }
}
const nothingNew = /nothing new/

test("with the versions of the facts, there is nothing new", () => {
  const result = news(sameAsFacts())
  assert.equal(result.status, 0, result.text)
  assert.match(result.lines("OK")[0], /^OK +nothing new: \d+ packages have the version of the facts, and the scopes @e2e-dev and @anomaly have no other package$/)
  assert.deepEqual([...result.lines("NEW"), ...result.lines("NEWS"), ...result.lines("WARN")], [])
})

test("a newer version is said with the facts, the project and the pages to read", () => {
  const answers = sameAsFacts()
  answers[tags("@e2e-dev/web")].json.latest = "9.1.0"
  const result = news(answers, { "node_modules/@e2e-dev/web/package.json": { version: "0.1.0" }, "apps/a/package.json": {}, "apps/a/node_modules/@e2e-dev/web/package.json": { version: "0.2.0" } })
  assert.equal(result.status, 0)
  assert.deepEqual(result.lines("NEWS"), [`NEWS    @e2e-dev/web: 9.1.0 is published; the facts are of ${versionRead("@e2e-dev/web")}; the project has 0.1.0 to 0.2.0; read again https://e2e.com/docs/web and https://e2e.com/docs/reference/web`])
  assert.doesNotMatch(result.text, nothingNew)
})

test("e2e-tauri is found on npm, and one installed from the address of a release has its version read", () => {
  const url = "https://github.com/djalmajr/e2e-tauri/releases/download/v0.4.1/e2e-tauri-0.4.1.tgz"
  const project = { "package.json": { devDependencies: { "e2e-tauri": url } }, "node_modules/e2e-tauri/package.json": { name: "e2e-tauri", version: "0.4.1" } }
  const same = news(sameAsFacts(), project)
  assert.ok(same.asked.some((one) => one.url === "https://registry.npmjs.org/-/package/e2e-tauri/dist-tags"))
  assert.ok(same.asked.every((one) => !one.url.includes("github.com")))
  assert.ok(same.lines("INFO").includes("INFO    e2e-tauri: 0.10.2 is published and known; the project has 0.4.1"), same.text)
  const answers = sameAsFacts()
  answers[tags("e2e-tauri")].json.latest = "0.11.0"
  assert.match(news(answers, project).lines("NEWS")[0], /^NEWS    e2e-tauri: 0\.11\.0 is published; the facts are of 0\.10\.2; the project has 0\.4\.1; read again https:\/\/github\.com\/djalmajr\/e2e-tauri\/blob\/v0\.10\.2\/README\.md/)
})

test("a published version older than the facts is said, and is not nothing new", () => {
  const answers = sameAsFacts()
  answers[tags("e2e")].json.latest = "0.1.0"
  const result = news(answers)
  assert.equal(result.status, 0)
  assert.deepEqual(result.lines("NEWS"), [`NEWS    e2e: the published version is 0.1.0, older than the ${versionRead("e2e")} of the facts`])
  assert.doesNotMatch(result.text, nothingNew)
})

test("a package that the facts do not know is listed, from the registry or from the documentation", () => {
  const answers = sameAsFacts()
  answers[`${registry}org/e2e-dev/package`].json["@e2e-dev/windows"] = "write"
  answers[`${registry}org/anomaly/package`].json["@anomaly/tear-postgres"] = "write"
  answers[tags("@e2e-dev/windows")] = { json: { latest: "0.0.0" } }
  answers[tags("@anomaly/tear-postgres")] = { json: { latest: "0.5.0" } }
  answers[tags("@e2e-dev/watch")] = { json: { latest: "1.0.0" } }
  answers[docs].text += "\n- [Watch](https://e2e.com/docs/watch.md): run it with @e2e-dev/watch."
  const result = news(answers)
  assert.deepEqual(result.lines("NEW").map((line) => line.replace(/; read https.*/, "")), [
    "NEW     @anomaly/tear-postgres 0.5.0: the facts do not know this package",
    "NEW     @e2e-dev/watch 1.0.0: the facts do not know this package; the e2e documentation names it",
    "NEW     @e2e-dev/windows 0.0.0, which may only reserve the name: the facts do not know this package",
  ])
  assert.doesNotMatch(result.text, nothingNew)
  assert.equal(result.status, 0)
})

test("a package outside the two scopes is never listed", () => {
  const answers = sameAsFacts()
  Object.assign(answers[`${registry}org/e2e-dev/package`].json, { "@babel/core": "write", "expo-router": "write", "@e2e-dev/../x": "write", "@e2e-dev/a b": "write", "@e2e-development/x": "write" })
  const result = news(answers)
  assert.deepEqual(result.lines("NEW"), [])
  assert.doesNotMatch(result.text, /babel|expo|development/)
  assert.match(result.text, nothingNew)
})

test("no network, a late answer or one that is not understood is never nothing new", () => {
  const none = news({})
  assert.equal(none.status, 3)
  assert.match(none.text, /could not check: no connection/)
  assert.match(none.lines("WARN").at(-1), /could not be checked: this does not mean that nothing is new$/)
  assert.doesNotMatch(none.text, /^OK/m)
  const org = `${registry}org/e2e-dev/package`
  for (const [address, answer, why] of [
    [tags("e2e"), { fails: true }, "e2e: could not check: no connection"],
    [tags("e2e"), { late: true }, "e2e: could not check: no answer in time"],
    [tags("e2e"), { status: 500, json: {} }, "e2e: could not check: the answer was 500"],
    [tags("e2e"), { text: "<html>" }, "e2e: could not check: the answer was not understood"],
    [tags("e2e"), { json: [] }, "e2e: could not check: the answer was not understood"],
    [tags("e2e"), { json: {} }, "e2e: could not check: the answer has no version"],
    [tags("e2e"), { json: { latest: "9.0.0\u001b[2J" } }, "e2e: could not check: the answer has no version"],
    [tags("e2e"), { spaces: 600_000, json: { latest: versionRead("e2e") } }, "e2e: could not check: the answer is too large"],
    [tags("e2e-tauri"), { status: 403, json: {} }, "e2e-tauri: could not check: the answer was 403"],
    [org, { status: 404, json: { error: "Scope not found" } }, "new packages of @e2e-dev: could not check: the answer was 404"],
    [org, { json: {} }, "new packages of @e2e-dev: could not check: the answer is not the list of its packages"],
    [org, { json: { error: "maintenance" } }, "new packages of @e2e-dev: could not check: the answer is not the list of its packages"],
    [org, { json: { "@e2e-dev/unknown": "write", "@anomaly/tear": "write" } }, "new packages of @e2e-dev: could not check: the answer is not the list of its packages"],
    [docs, { text: "<!doctype html><title>Moved</title>" }, "packages named by the e2e documentation: could not check: the answer is not the index of the documentation"],
    [docs, { text: "@e2e-dev/website @e2e-dev/mobile" }, "packages named by the e2e documentation: could not check: the answer is not the index of the documentation"],
    [docs, { fails: true }, "packages named by the e2e documentation: could not check: no connection"],
  ]) {
    const result = news({ ...sameAsFacts(), [address]: answer })
    assert.equal(result.status, 3, why)
    assert.ok(result.lines("WARN")[0].startsWith(`WARN    ${why}`), result.text)
    assert.doesNotMatch(result.text, /nothing new|\u001b/)
  }
})

test("nothing of the project is sent, and only fixed addresses are asked", () => {
  const { asked, root } = news(sameAsFacts(), { "package.json": { name: "secret-product", dependencies: { "@e2e-dev/private-thing": "1", "secret-lib": "2" } }, "node_modules/@e2e-dev/private-thing/package.json": { version: "1.0.0" } })
  const allowed = new Set([docs, `${registry}org/e2e-dev/package`, `${registry}org/anomaly/package`, ...known.map(tags)])
  for (const { url, options } of asked) {
    assert.ok(allowed.has(url), url)
    assert.deepEqual(options, { redirect: "error", headers: { accept: "application/json, text/plain" } })
  }
  assert.doesNotMatch(JSON.stringify(asked), /secret|private-thing/)
  assert.ok(!JSON.stringify(asked).includes(root))
})

test("without the option, the network is not used", () => {
  const root = fixture({ "index.html": "" })
  const preload = join(root, "../no-network.mjs")
  writeFileSync(preload, `import { writeFileSync } from "node:fs"\nglobalThis.fetch = () => { writeFileSync(${JSON.stringify(join(root, "../used.txt"))}, ""); throw new Error("used") }\n`)
  for (const program of [script, join(SKILL, "scripts/doctor.mjs")]) assert.equal(spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, program, root], { env: envOf(root, { UX_FLOWS_TODAY: "2030-01-01" }) }).status, 0)
  assert.equal(existsSync(join(root, "../used.txt")), false)
  const wrong = spawnSync(process.execPath, [script, root, "--new"], { encoding: "utf8" })
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /^ERROR +Usage: node destinations\.mjs/)
})

// ---- the doctor says that the facts may be old ----

const oldest = Object.values(facts.sources).map(({ read }) => read).sort()[0]
const after = (days) => new Date(Date.parse(oldest) + days * 86_400_000).toISOString().slice(0, 10)

test("the doctor says it once when the facts have more than 30 days, and nothing else changes", () => {
  const root = fixture({ "index.html": "" })
  const at = (days) => doctor(root, { env: { UX_FLOWS_TODAY: after(days) } })
  assert.deepEqual(at(30).about("facts"), [])
  const old = at(31)
  assert.equal(old.about("facts").length, 1)
  assert.match(old.about("facts")[0], new RegExp(`^INFO +facts: what this check knows of the tools may be old: they were read from ${oldest} on, 31 days ago; to see what is new, with the network: node ".*destinations\\.mjs" ".*" --news$`))
  assert.equal(old.status, 0)
  assert.equal(old.text.replace(/^INFO +facts:.*\n/m, ""), at(30).text)
})

test("the doctor says it when the project has a newer version than the facts", () => {
  const env = { UX_FLOWS_TODAY: oldest }
  const having = (version) => doctor(fixture({ "index.html": "", "node_modules/@e2e-dev/web/package.json": { name: "@e2e-dev/web", version } }), { env })
  assert.deepEqual(having(versionRead("@e2e-dev/web")).about("facts"), [])
  const result = having("99.0.0")
  assert.equal(result.status, 0)
  assert.match(result.about("facts")[0], new RegExp(`^INFO +facts: .*: the project has @e2e-dev/web 99\\.0\\.0, and they are of ${versionRead("@e2e-dev/web").replaceAll(".", "\\.")}; to see`))
  assert.deepEqual(having("\u001b[2J").about("facts"), [])
})
