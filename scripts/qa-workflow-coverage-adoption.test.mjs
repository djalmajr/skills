// What the first project that replaced its own program found missing.
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, commit, coverage, project, readJson, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const CREDENTIALS = { variable: "E2E_EXPLORE_CREDENTIALS", names: ["root"] }
const start = ({ header = "", credentials, report } = {}) => project({
  "coverage.config.json": {
    version: 1,
    surfaces: { op: { list: { items: ["GET /a", "POST /login"].map((id) => ({ id, files: ["src/a.js"] })) }, outcomes: ["ok"], ...(report ? { report } : {}) } },
    sources: Object.fromEntries(["explore", "other"].map((name) => [name, { manual: "by hand", surfaces: ["op"] }])),
    journeys: { path: "journeys", ...(credentials ? { credentials } : {}) },
  },
  "src/a.js": "export const a = 1\n",
  "journeys/one.md": `---\nid: one\ngoal: g\nstart: s\nresult: r\n${header}surfaces: ["op:GET /a"]\n---\n`,
})
const explore = (root, script, env, source = "explore") => coverage(root, ["run", "--only", source, "--journey", "one", "--", process.execPath, "-e", script], { env })
const uses = (began, lines) => `const fs = require("fs"), d = process.env.COVERAGE_DIR
  ${began === null ? "" : `fs.writeFileSync(d + "/started-explore.txt", ${JSON.stringify(began)})`}
  fs.writeFileSync(d + "/surface-a.jsonl", ${JSON.stringify(lines.map((line) => JSON.stringify({ surface: "op", outcome: "ok", ...line })).join("\n"))})`
const entryOf = (root) => readJson(root, "coverage-records/journeys/one.json").explorations[0]
const recorded = (root) => Object.keys(entryOf(root).surfaces.op ?? {})
const record = (root, ...more) => coverage(root, ["record", "--journey", "one", ...more])
const statusOf = (root) => report(root).journeys.find(({ id }) => id === "one").explorations[0]

test("a use of the preparation is not of the exploration, even when it ends after the mark", () => {
  const root = start()
  explore(root, uses("2026-01-02T10:00:04.700Z", [
    { id: "POST /login", startedAt: "2026-01-02T10:00:04.600Z" },
    { id: "GET /a", startedAt: "2026-01-02T10:00:04.700Z" },
  ]))
  assert.equal(record(root).status, 0)
  assert.deepEqual(recorded(root), ["GET /a"])
})

test("the latest of several marks counts, and the terminal says how many uses it left out", () => {
  const root = start()
  const script = uses("2026-01-02T10:00:00.000Z", [
    { id: "POST /login", startedAt: "2026-01-02T10:01:00.000Z" },
    { id: "GET /a", startedAt: "2026-01-02T10:06:00.000Z" },
  ])
  const run = explore(root, `${script}; fs.writeFileSync(d + "/started-second.txt", "2026-01-02T10:05:00.000Z")`)
  assert.match(run.stderr, /NOTE explore: 1 use\(s\) started before the mark/)
  assert.equal(run.status, 0)
  assert.equal(record(root).status, 0)
  assert.deepEqual(recorded(root), ["GET /a"])
  assert.equal(entryOf(root).ended, "finished")
})

test("the date of a use may come from a group of the pattern", () => {
  const root = start({ report: { files: "access.log", pattern: "^(?<startedAt>\\S+) (?<id>\\S+ \\S+) (?<outcome>\\w+)$" } })
  explore(root, `const fs = require("fs"), d = process.env.COVERAGE_DIR
    fs.writeFileSync(d + "/started-explore.txt", "2026-01-02T10:00:04.700Z")
    fs.writeFileSync(d + "/access.log", "2026-01-02T10:00:04.600Z POST /login ok\\n2026-01-02T10:00:04.800Z GET /a ok\\n")`)
  assert.equal(record(root).status, 0)
  assert.deepEqual(recorded(root), ["GET /a"])
})

test("without a mark every use counts, and needs no date", () => {
  const root = start()
  explore(root, uses(null, [{ id: "POST /login" }, { id: "GET /a" }]))
  assert.equal(record(root).status, 0)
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
  assert.equal(record(root).status, 0)
  rmSync(join(root, ".coverage-runs"), { recursive: true }) // another machine
  assert.match(coverage(root, ["report"]).stdout, /WARN explore: run \S+, of [^\n]*: its command exited with 3/)
})

for (const [name, source, change] of [["of the same source", "explore", false], ["of another source", "other", false], ["over a changed file", "explore", true]]) {
  test(`a later run ${name} that failed with nothing measured takes nothing from the exploration`, () => {
    const root = start()
    explore(root, uses(null, [{ id: "GET /a" }]))
    assert.equal(record(root).status, 0)
    if (change) {
      write(root, "src/a.js", "export const a = 2\n")
      commit(root)
    }
    const [{ runs, ...before }, { status, date }] = [entryOf(root), statusOf(root)]
    explore(root, "process.exit(3)", {}, source)
    assert.equal(record(root).status, 0)
    const { runs: after, ...now } = entryOf(root)
    assert.deepEqual(now, before)
    assert.deepEqual([after.length, after.at(-1).notWhole.length > 0], [runs.length + 1, true])
    const said = statusOf(root)
    assert.deepEqual([said.status, said.date], [status, date])
    rmSync(join(root, ".coverage-runs"), { recursive: true }) // another machine
    assert.match(coverage(root, ["report"]).stdout, new RegExp(`WARN ${source}: run \\S+, of [^\\n]*: its command exited with 3`))
  })
}

test("a run that used nothing cannot be said to be finished", () => {
  const root = start()
  explore(root, "process.exit(130)")
  const refused = record(root, "--ended", "finished")
  assert.equal(refused.status, 1)
  assert.match(refused.all, /exercised nothing/)
  assert.equal(record(root).status, 0)
  assert.equal(entryOf(root).ended, "partial")
})

for (const ended of ["finished", "partial"]) {
  test(`a journey without surfaces, stopped by hand and recorded as ${ended}, is explored again after a change`, () => {
    const root = start()
    write(root, "journeys/one.md", "---\nid: one\ngoal: g\nstart: s\nresult: r\nfiles: [src/a.js]\nno_surfaces: [op]\n---\n")
    commit(root)
    const again = () => {
      explore(root, "process.exit(130)")
      assert.equal(record(root, "--ended", ended).status, 0)
      return statusOf(root).status
    }
    const expected = ended === "finished" ? "current" : "partial"
    assert.equal(again(), expected)
    write(root, "src/a.js", "export const a = 2\n")
    commit(root)
    assert.equal(statusOf(root).status, "expired")
    assert.equal(again(), expected)
  })
}

test("data brought from elsewhere with nothing in it is still refused", () => {
  const root = start()
  write(root, "data/surface-a.jsonl", "")
  coverage(root, ["run", "--only", "explore", "--journey", "one", "--from", "data"])
  const refused = record(root, "--ended", "partial")
  assert.equal(refused.status, 1)
  assert.match(refused.all, /exercised nothing/)
})

test("one that ended well and used nothing is still refused", () => {
  const root = start()
  explore(root, "")
  assert.notEqual(record(root).status, 0)
})

test("an exported credential reaches only the journey that declares it", () => {
  const got = (header) => explore(start({ header, credentials: CREDENTIALS }), 'console.log("got=[" + process.env.E2E_EXPLORE_CREDENTIALS + "]")', { E2E_EXPLORE_CREDENTIALS: "root" }).stdout.match(/got=\[.*?\]/)[0]
  assert.equal(got(""), "got=[]")
  assert.equal(got("credentials: [root]\n"), "got=[root]")
})

test("a journey gets every credential it declares, and a run without a journey keeps the variable", () => {
  const credentials = { ...CREDENTIALS, names: ["root", "boss"] }
  const print = 'console.log("got=[" + process.env.E2E_EXPLORE_CREDENTIALS + "]")'
  assert.match(explore(start({ header: "credentials: [root, boss]\n", credentials }), print).stdout, /got=\[root,boss\]/)
  const alone = coverage(start({ credentials }), ["run", "--only", "explore", "--", process.execPath, "-e", print], { env: { E2E_EXPLORE_CREDENTIALS: "boss" } })
  assert.match(alone.stdout, /got=\[boss\]/)
})

test("journeys.credentials needs the name of a variable and names", () => {
  const said = (credentials) => coverage(start({ credentials }), ["report"])
  for (const [credentials, field] of [[{ variable: "NOT A NAME", names: ["root"] }, "variable"], [{ names: ["root"] }, "variable"], [{ variable: "X", names: [] }, "names"], [{ variable: "X", names: "root" }, "names"], [{ variable: "X", names: ["a b"] }, "names"]]) {
    const { status, stderr } = said(credentials)
    assert.equal(status, 1)
    assert.match(stderr, new RegExp(`journeys\\.credentials\\.${field}: must be`))
  }
})

test("credentials outside a list, or not in the configuration, are refused with a clear message", () => {
  const said = (header) => coverage(start({ header, credentials: CREDENTIALS }), ["report"])
  const one = said("credentials: root\n")
  assert.equal(one.status, 1)
  assert.match(one.stderr, /journeys\/one\.md: credentials: must be a list, not one text: write credentials: \[root\]/)
  assert.match(said("credentials: [boss]\n").stderr, /"boss" is not in journeys\.credentials\.names of coverage\.config\.json/)
})
