// The rules of journeys, personas and records, over data already collected.
import assert from "node:assert/strict"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, collect, commit, coverage, git, project, readJson, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const config = {
  version: 1,
  platforms: { code: { format: "lcov", files: ["src/**"] } },
  surfaces: { screen: { list: { items: [{ id: "/", files: ["src/a.x"] }, { id: "/admin", files: ["src/b.x"], roles: ["admin"] }] } } },
  sources: { explore: { manual: "by hand", inputs: [{ platform: "code", files: "*.lcov" }], surfaces: ["screen"] } },
  journeys: { path: "journeys", personas: "personas", roles: ["admin", "reader"] },
}
const journey = (id, extra) => `---\nid: ${id}\n${extra}\n---\n`
const base = {
  "coverage.config.json": config,
  "src/a.x": "1\n2\n3\n",
  "src/b.x": "1\n2\n3\n",
  "personas/boss.md": "---\nid: boss\nrole: admin\n---\n",
  "personas/guest.md": "---\nid: guest\nrole: reader\n---\n",
  "journeys/use.md": journey("use", "persona: boss\npersonas: [guest]\nfiles: [src/a.x]"),
}
const data = (lines, screens = ["/"]) => ({
  "a.lcov": `SF:src/a.x\nFN:1,one\nFNDA:${lines.includes(1) ? 1 : 0},one\nFN:3,three\nFNDA:${lines.includes(3) ? 1 : 0},three\n${[1, 2, 3].map((n) => `DA:${n},${lines.includes(n) ? 1 : 0}`).join("\n")}\nend_of_record\n`,
  ...(screens.length > 0 ? { "surface-1.jsonl": screens.map((id) => JSON.stringify({ surface: "screen", id })).join("\n") } : {}),
})
const exploreAs = (root, id, persona, files, ended = "finished") => {
  const run = collect(root, "explore", files, "--journey", id, ...(persona ? ["--persona", persona] : []))
  return { run, record: coverage(root, ["record", "--journey", id, "--ended", ended, ...(persona ? ["--persona", persona] : [])]) }
}
const pairs = (root, id = "use") => Object.fromEntries(report(root).journeys.find((j) => j.id === id).explorations.map((e) => [e.persona, e.status]))
const errorsOf = (root) => JSON.parse(coverage(root, ["report", "--json"]).stdout).errors.map((e) => `${e.file} ${e.field}: ${e.message}`).join("\n")

test("one persona does not cover another, nor do its screens and code count for it", () => {
  const root = project(base)
  assert.equal(exploreAs(root, "use", "boss", data([1, 2], ["/", "/admin"])).record.status, 0)
  assert.deepEqual(pairs(root), { boss: "current", guest: "never" })
  const { personas } = report(root)
  assert.deepEqual(personas.map((p) => [p.id, p.surfaces.screen]), [["boss", { hit: 2, total: 2 }], ["guest", { hit: 0, total: 1 }]])
  assert.equal(report(root, "--persona", "guest").total["platform:code"].sum.lines.hit, null)
  const several = coverage(root, ["record", "--journey", "use"])
  assert.equal(several.status, 2)
  assert.match(several.stderr, /has several personas; use --persona boss \| guest/)
})

test("a wrong persona, role, or journey without persona and without goal is said", () => {
  const root = project({ ...base, "personas/boss.md": "---\nid: boss\nrole: root\n---\n", "personas/guest.md": "---\nid: guest\n---\n", "journeys/use.md": journey("use", "persona: nobody\nfiles: [src/gone.x]"), "journeys/bare.md": journey("bare", "goal: something\nfiles: [../x]\nsurfaces: [window:/]\nno_surfaces: [door]") })
  const text = errorsOf(root)
  for (const part of ['personas/boss.md role: is "root"; use one of admin, reader', "personas/guest.md role: is missing", 'journeys/use.md persona: there is no persona "nobody"', "journeys/bare.md start: is missing", "journeys/bare.md result: is missing", 'journeys/bare.md files: "../x" must be a pattern', 'journeys/bare.md surfaces: "window:/" must be <surface>:<id>', 'journeys/bare.md no_surfaces: surface "door" is not declared']) assert.ok(text.includes(part), `${part} not in:\n${text}`)
  assert.doesNotMatch(text, / goal: /) // it has one
})

test("a pattern of a journey that matches no file is said", () => {
  const root = project({ ...base, "journeys/use.md": journey("use", "persona: boss\nfiles: [src/gone.x]") })
  assert.match(errorsOf(root), /no file in Git matches "src\/gone\.x"/)
})

test("personas without roles are allowed, and so are journeys without personas beside them", () => {
  const { roles, ...journeys } = config.journeys
  const root = project({ ...base, "coverage.config.json": { ...config, surfaces: { screen: { list: { items: [{ id: "/", files: ["src/a.x"] }] } } }, journeys }, "personas/boss.md": "---\nid: boss\n---\n", "journeys/free.md": journey("free", "goal: g\nstart: s\nresult: r\nfiles: [src/b.x]") })
  assert.ok(roles)
  assert.equal(exploreAs(root, "free", null, data([1])).record.status, 0)
  assert.deepEqual([pairs(root, "free"), pairs(root)], [{ null: "current" }, { boss: "never", guest: "never" }])
})

test("a new exploration of the same content adds up; one of new content replaces the old", () => {
  const root = project(base)
  exploreAs(root, "use", "boss", data([1, 2]))
  exploreAs(root, "use", "boss", data([3]), "partial")
  const file = "coverage-records/journeys/use.json"
  let entry = readJson(root, file).explorations[0]
  assert.deepEqual([entry.ended, entry.runs.length, entry.files["app:src/a.x"].ran], ["finished", 2, { functions: "1~7692c3,3~8b5b9d", lines: "1-3", branches: "" }])
  assert.deepEqual(pairs(root), { boss: "current", guest: "never" })
  write(root, "src/a.x", "1\n2\n3\n4\n")
  assert.equal(pairs(root).boss, "expired")
  exploreAs(root, "use", "boss", data([2]), "partial")
  entry = readJson(root, file).explorations[0]
  assert.deepEqual([entry.ended, entry.files["app:src/a.x"].ran.lines, entry.files["app:src/a.x"].hash], ["partial", "2", git(root, "hash-object", "src/a.x")])
  assert.equal(pairs(root).boss, "partial")
})

test("a run already recorded is refused, and one from data says how it ended", () => {
  const root = project(base)
  collect(root, "explore", data([1]), "--journey", "use", "--persona", "boss")
  const silent = coverage(root, ["record", "--journey", "use", "--persona", "boss"])
  assert.equal(silent.status, 2)
  assert.match(silent.stderr, /use --ended finished or --ended partial/)
  const args = ["record", "--journey", "use", "--persona", "boss", "--ended", "finished"]
  assert.equal(coverage(root, args).status, 0)
  assert.match(coverage(root, args).stderr, /is already recorded/)
  const nothing = coverage(root, ["record", "--journey", "use", "--persona", "guest", "--ended", "finished"])
  assert.equal(nothing.status, 1)
  assert.match(nothing.stderr, /there is no run of use as guest here/)
})

test("a journey may say it opens no screen; the declaration does not hide one that did", () => {
  const root = project(base)
  assert.match(exploreAs(root, "use", "boss", data([1], [])).run.problems.join(), /it recorded nothing of screen/)
  write(root, "journeys/use.md", journey("use", "persona: boss\nfiles: [src/a.x]\nno_surfaces: [screen]"))
  const declared = exploreAs(root, "use", "boss", data([1], []))
  assert.deepEqual([declared.run.status, declared.run.problems], [0, []])
  assert.match(collect(root, "explore", data([1], ["/"]), "--journey", "use").problems.join(), /says no_surfaces: screen, but this journey used it/)
  write(root, "journeys/use.md", journey("use", "persona: boss\nfiles: [src/a.x]"))
  assert.equal(exploreAs(root, "use", "boss", data([1], ["/"])).record.status, 0)
  write(root, "journeys/use.md", journey("use", "persona: boss\nfiles: [src/a.x]\nno_surfaces: [screen]"))
  assert.match(collect(root, "explore", data([1], []), "--journey", "use").problems.join(), /already recorded it: remove the declaration/)
})

test("a record that was cut, or is of a journey that is gone, is said", () => {
  const root = project(base)
  exploreAs(root, "use", "boss", data([1]))
  commit(root)
  write(root, "coverage-records/journeys/old.json", {})
  assert.match(report(root).warnings.join(), /coverage-records\/journeys\/old\.json is the record of something that no longer exists/)
  write(root, "coverage-records/journeys/use.json", '{"version": 2, "journey": "use", "explorations": [{"persona": "boss"}]}')
  const result = report(root)
  assert.equal(result.status, 1)
  assert.match(result.errors[0].message, /the exploration of boss is not whole/)
})

test("templates of a path take one part of it, and the most exact one wins", () => {
  const items = ["GET /users", "GET /users/new", "GET /users/{id}", "GET /users/:id/notes"]
  const root = project({ "a.txt": "x", "coverage.config.json": { version: 1, surfaces: { operation: { match: "path", outcomes: { ok: "2\\d\\d", refused: "4\\d\\d" }, list: { items }, report: { files: "access.log", pattern: "^(?<id>\\S+ \\S+) (?<outcome>\\d+)$", skip: "^#" } } }, sources: { api: { manual: "by hand", surfaces: ["operation"] } } } })
  const result = collect(root, "api", { "access.log": "# start\nGET /users/new 200\nGET /users/7 404\nGET /users/7/notes/ 201\nGET /users/7/other/x 404\n" })
  assert.deepEqual([result.status, result.warnings], [0, ['access.log: operation has no "GET /users/7/other/x"']])
  assert.deepEqual(report(root, "--missing").missing.surfaces.map((s) => [s.id, s.used, s.outcomes]), [["GET /users", false, ["ok", "refused"]], ["GET /users/:id/notes", true, ["refused"]], ["GET /users/new", true, ["refused"]], ["GET /users/{id}", true, ["ok"]]])
  const cut = collect(root, "api", { "access.log": "GET /users 200\nGET /us" })
  assert.match(cut.problems.join(), /access\.log:2 cannot be read/)
  assert.ok(join(root, "a.txt"))
})
