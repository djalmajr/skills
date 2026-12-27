// The first example project, run for real: a command line program, without an
// interface and without personas.
import assert from "node:assert/strict"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, commit, coverage, git, project, readJson, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const explore = (root, journey, ...walk) => {
  const result = coverage(root, ["run", "--only", "explore", "--journey", journey, "--", "node", "test/walk.mjs", ...walk])
  assert.equal(result.status, 0, result.all)
  const recorded = coverage(root, ["record", "--journey", journey])
  assert.equal(recorded.status, 0, recorded.all)
  return recorded
}
const statusOf = (result) => Object.fromEntries(result.journeys.map((j) => [j.id, j.explorations.map((e) => e.status).join()]))

test("the program is measured by its tests: commands, exit codes and code, without a persona", () => {
  const root = project({}, { example: "cli" })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 0, run.all)
  assert.match(run.stdout, /SKIP release: optional, and absent here: release-checks\/run is not here/)

  const result = report(root, "--missing")
  assert.equal(result.status, 3) // nobody explored yet
  assert.deepEqual(result.total["surface:command"].sum, { used: { hit: 2, total: 2 }, outcomes: { hit: 3, total: 3 } })
  assert.deepEqual(result.total["platform:program"].sum.functions, { hit: 2, total: 3 })
  assert.deepEqual(result.missing.functions, [{ file: "src/store.mjs", line: 13, name: "clearNotes" }])
  assert.deepEqual(result.personas, [])
  // What cannot be measured is said with its reason, in no total and not as 0%.
  assert.deepEqual(result.notMeasured, [
    { what: "program", reason: "it replaces the installed program", items: ["src/update.mjs"] },
    { what: "commands", reason: "it replaces the installed program", items: ["update"] },
  ])
  assert.deepEqual(result.warnings, [])
  // The optional source is said, and it alone does not change the exit code.
  assert.equal(result.total["surface:command"].sources.release.numbers.used.why, "optional, and absent here")
  assert.equal(result.total["surface:command"].sources.explore.numbers.used.why, "never measured")
  const text = coverage(root, ["report"]).stdout
  assert.match(text, /program: src\/update\.mjs \(it replaces the installed program\)/)
  assert.doesNotMatch(text, / 0\.0%/)
})

test("explorations recorded in Git tell another machine what does not need to run again", () => {
  const root = project({ "journeys/read-list.md": "---\nid: read-list\ngoal: read the notes\nstart: no note\nresult: an empty list\nfiles: [bin/*.mjs]\n---\n" }, { example: "cli" })
  assert.deepEqual(statusOf(report(root)), { "add-note": "never", "read-list": "never", "update-program": "never" })
  assert.match(explore(root, "add-note", "add buy milk", "list").stdout, /finished\. Commit it\nstatus now: current/)
  explore(root, "read-list", "list")
  assert.equal(coverage(root, ["run", "--only", "tests"]).status, 0)
  commit(root)

  const other = join(root, "../other machine")
  git(root, "clone", "-q", root, other)
  assert.equal(existsSync(join(other, ".coverage-runs")), false)
  const there = report(other)
  assert.deepEqual(statusOf(there), { "add-note": "current", "read-list": "current", "update-program": "never" })
  assert.deepEqual(there.total["surface:command"].sources.explore.numbers.used, { hit: 2, total: 2 })
  const basis = readJson(other, "coverage-records/journeys/add-note.json").explorations[0].basis
  assert.equal(basis["app:src/store.mjs"], git(root, "rev-parse", "HEAD:src/store.mjs"))

  // A changed file makes only its journeys expire.
  write(other, "src/store.mjs", `${readFileSync(join(other, "src/store.mjs"), "utf8")}\n// changed\n`)
  const after = report(other)
  assert.deepEqual(statusOf(after), { "add-note": "expired", "read-list": "current", "update-program": "never" })
  assert.deepEqual(after.journeys[0].explorations[0].changed, ["src/store.mjs"])
  write(other, "README.md", "not of any journey")
  assert.deepEqual(statusOf(report(other)), statusOf(after))
  git(other, "checkout", "-q", "src/store.mjs")
  assert.equal(statusOf(report(other))["add-note"], "current")
})

test("a source that runs on one machine only shows the date of its last measurement elsewhere", () => {
  const root = project({ ".gitignore": "release-checks\n" }, { example: "cli" })
  const never = coverage(root, ["report"]).stdout
  assert.match(never, /release \(optional\), only on the release machine: never measured/)
  write(root, "release-checks/run", '#!/bin/sh\nexec node test/walk.mjs "add one"\n')
  chmodSync(join(root, "release-checks/run"), 0o755)
  assert.equal(coverage(root, ["run", "--only", "release"]).status, 0)
  assert.equal(coverage(root, ["record", "--source", "release"]).status, 0)
  commit(root)
  const other = join(root, "../other")
  git(root, "clone", "-q", root, other)
  const { date } = readJson(other, "coverage-records/sources/release.json").runs[0]
  const release = report(other).sources.find((source) => source.name === "release")
  assert.deepEqual([release.measuredAt, release.here, release.recorded, release.machine], [date, false, true, "the release machine"])
  const text = coverage(other, ["report"]).stdout
  assert.ok(text.includes(`release (optional), only on the release machine: last measured ${date.slice(0, 16).replace("T", " ")}, from its record in Git`), text)
  assert.deepEqual(report(other).total["surface:command"].sources.release.numbers.used, { hit: 1, total: 2 })
  const again = coverage(root, ["record", "--source", "release"])
  assert.equal(again.status, 1)
  assert.match(again.stderr, /every run here is already recorded/)
})

test("the example says which test checks each criterion, and which one has none", () => {
  const root = project({}, { example: "cli" })
  const result = coverage(root, ["criteria"])
  assert.deepEqual([result.status, result.stderr], [0, ""])
  assert.equal(result.stdout, "2 journeys, 3 criteria: 2 tested, 0 partly tested, 1 without a test\n  add-note: 3 criteria: 2 tested, 0 partly tested, 1 without a test\njourneys without criteria: update-program\n")
  assert.equal(coverage(root, ["criteria", "--missing"]).stdout, "add-note C3 [command] Two notes are listed in the order they were added.\n  missing: Add two notes and read their order.\n")
  // A test that gets another name is noticed.
  const tests = readFileSync(join(root, "test/notes.test.mjs"), "utf8")
  write(root, "test/notes.test.mjs", tests.replace("add without a text is refused", "add needs a text"))
  const renamed = coverage(root, ["criteria"])
  assert.equal(renamed.status, 1)
  assert.match(renamed.stderr, /^FAIL criteria\/notes\.md:8: add-note C2: there is no test "add without a text is refused" in test\/notes\.test\.mjs/)
})
