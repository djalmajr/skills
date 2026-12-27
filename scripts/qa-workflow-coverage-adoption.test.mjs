// What the first project that replaced its own program found missing.
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, coverage, project, readJson } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const CREDENTIALS = { variable: "E2E_EXPLORE_CREDENTIALS", names: ["root"] }
const start = ({ header = "", credentials } = {}) => project({
  "coverage.config.json": {
    version: 1,
    surfaces: { op: { list: { items: ["GET /a", "POST /login"].map((id) => ({ id, files: ["src/a.js"] })) }, outcomes: ["ok"] } },
    sources: { explore: { manual: "by hand", surfaces: ["op"] } },
    journeys: { path: "journeys", ...(credentials ? { credentials } : {}) },
  },
  "src/a.js": "export const a = 1\n",
  "journeys/one.md": `---\nid: one\ngoal: g\nstart: s\nresult: r\n${header}surfaces: ["op:GET /a"]\n---\n`,
})
const explore = (root, script, env) => coverage(root, ["run", "--only", "explore", "--journey", "one", "--", process.execPath, "-e", script], { env })
const uses = (began, lines) => `const fs = require("fs"), d = process.env.COVERAGE_DIR
  ${began === null ? "" : `fs.writeFileSync(d + "/started-explore.txt", ${JSON.stringify(began)})`}
  fs.writeFileSync(d + "/surface-a.jsonl", ${JSON.stringify(lines.map((line) => JSON.stringify({ surface: "op", outcome: "ok", ...line })).join("\n"))})`
const recorded = (root) => Object.keys(readJson(root, "coverage-records/journeys/one.json").explorations[0].surfaces.op ?? {})

test("a use of the preparation is not of the exploration, even when it ends after the mark", () => {
  const root = start()
  explore(root, uses("2026-01-02T10:00:04.700Z", [
    { id: "POST /login", startedAt: "2026-01-02T10:00:04.600Z" },
    { id: "GET /a", startedAt: "2026-01-02T10:00:04.700Z" },
  ]))
  assert.equal(coverage(root, ["record", "--journey", "one"]).status, 0)
  assert.deepEqual(recorded(root), ["GET /a"])
})

test("without a mark every use counts, and needs no date", () => {
  const root = start()
  explore(root, uses(null, [{ id: "POST /login" }, { id: "GET /a" }]))
  assert.equal(coverage(root, ["record", "--journey", "one"]).status, 0)
  assert.deepEqual(recorded(root).sort(), ["GET /a", "POST /login"])
})

test("with a mark, a use without a date and a mark that is not a date are said", () => {
  const undated = start()
  assert.match(explore(undated, uses("2026-01-02T10:00:04.700Z", [{ id: "GET /a" }])).all, /does not say when it started/)
  const broken = start()
  assert.match(explore(broken, uses("yesterday", [{ id: "GET /a", startedAt: "2026-01-02T10:00:05Z" }])).all, /started-\*\.txt has no date/)
})

test("an exploration that failed with nothing measured is recorded, with its cause", () => {
  const root = start()
  explore(root, "process.exit(3)")
  assert.equal(coverage(root, ["record", "--journey", "one"]).status, 0)
  rmSync(join(root, ".coverage-runs"), { recursive: true }) // another machine
  assert.match(coverage(root, ["report"]).stdout, /WARN explore: run \S+, of [^\n]*: its command exited with 3/)
})

test("one that ended well and used nothing is still refused", () => {
  const root = start()
  explore(root, "")
  assert.notEqual(coverage(root, ["record", "--journey", "one"]).status, 0)
})

test("an exported credential reaches only the journey that declares it", () => {
  const got = (header) => explore(start({ header, credentials: CREDENTIALS }), 'console.log("got=[" + process.env.E2E_EXPLORE_CREDENTIALS + "]")', { E2E_EXPLORE_CREDENTIALS: "root" }).stdout.match(/got=\[.*?\]/)[0]
  assert.equal(got(""), "got=[]")
  assert.equal(got("credentials: [root]\n"), "got=[root]")
})

test("credentials outside a list, or not in the configuration, are refused with a clear message", () => {
  const said = (header) => coverage(start({ header, credentials: CREDENTIALS }), ["report"])
  const one = said("credentials: root\n")
  assert.equal(one.status, 1)
  assert.match(one.stderr, /journeys\/one\.md: credentials: must be a list, not one text: write credentials: \[root\]/)
  assert.match(said("credentials: [boss]\n").stderr, /"boss" is not in journeys\.credentials\.names of coverage\.config\.json/)
})
