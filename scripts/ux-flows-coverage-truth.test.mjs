// No path gives a number or a status above the truth, and what a run or a
// record keeps has nothing of the data.
import assert from "node:assert/strict"
import { readFileSync, readdirSync, rmSync, utimesSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, collect, commit, coverage, git, project, readJson, report, write } from "./ux-flows-coverage-fixture.test.mjs"

afterEach(cleanUp)

const lines = "1\n2\n3\n4\n5\n6\n7\n8\n9\n"
const clone = (root) => {
  commit(root)
  const other = join(root, "../clone")
  git(root, "clone", "-q", root, other)
  return other
}
const use = (id, surface = "operation") => JSON.stringify({ surface, id })
const uses = (...ids) => ({ "surface-1.jsonl": ids.map((id) => use(id)).join("\n") })

// ---- the text of a persona ----

const personas = {
  "src/a.x": lines,
  "personas/boss.md": "---\nid: boss\nrole: admin\n---\nFirst text.\n",
  "journeys/work.md": "---\nid: work\npersona: boss\nsurfaces: [operation:read, operation:write, operation:remove]\n---\n",
  "coverage.config.json": {
    version: 1,
    surfaces: { operation: { list: { items: ["read", "write", "remove"].map((id) => ({ id, files: ["src/a.x"] })) } } },
    sources: { explore: { manual: "by hand", surfaces: ["operation"] }, other: { manual: "by hand", surfaces: ["operation"] } },
    journeys: { path: "journeys", personas: "personas", roles: ["admin", "reader"] },
  },
}
const explore = (root, ids, source = "explore") => {
  assert.equal(collect(root, source, uses(...ids), "--journey", "work").status, 0)
  const recorded = coverage(root, ["record", "--journey", "work", "--ended", "finished"])
  assert.equal(recorded.status, 0, recorded.all)
}
const ofBoss = (root) => report(root).personas[0].surfaces.operation

test("what was explored under another text of the persona does not count under the new one", () => {
  const root = project(personas)
  explore(root, ["read", "write", "remove"])
  assert.deepEqual(ofBoss(root), { hit: 3, total: 3 })
  write(root, "personas/boss.md", "---\nid: boss\nrole: reader\n---\nSecond text.\n")
  explore(root, ["read"])
  assert.deepEqual(ofBoss(clone(root)), { hit: 1, total: 3 })
})

test("with the same text of the persona, explorations keep adding up", () => {
  const root = project(personas)
  explore(root, ["read", "write"])
  explore(root, ["remove"])
  assert.deepEqual(ofBoss(clone(root)), { hit: 3, total: 3 })
})

test("what one source explored is not said of another", () => {
  const root = project(personas)
  explore(root, ["read", "write"])
  explore(root, ["remove"], "other")
  const { sources } = report(clone(root)).total["surface:operation"]
  assert.deepEqual([sources.other.numbers.used, sources.explore.numbers.used.hit], [{ hit: 1, total: 3 }, null])
})

test("what was used at another content does not stay in the record", () => {
  const root = project({ ...personas, "src/b.x": lines, "coverage.config.json": { ...personas["coverage.config.json"], platforms: { code: { format: "lcov", files: ["src/**"] } }, sources: { explore: { manual: "by hand", surfaces: ["operation"], inputs: [{ platform: "code", files: "*.lcov" }] } } } })
  const both = (ids, ...paths) => ({ ...uses(...ids), "a.lcov": paths.map((path) => `SF:${path}\nDA:1,1\nend_of_record\n`).join("") })
  const record = () => assert.equal(coverage(root, ["record", "--journey", "work", "--ended", "finished"]).status, 0)
  collect(root, "explore", both(["read", "write"], "src/a.x", "src/b.x"), "--journey", "work")
  record()
  write(root, "src/a.x", `${lines}changed\n`)
  collect(root, "explore", both(["read"], "src/b.x"), "--journey", "work")
  record()
  const [entry] = readJson(root, "coverage-records/journeys/work.json").explorations
  assert.deepEqual([Object.keys(entry.surfaces.operation), Object.keys(entry.files)], [["read"], ["app:src/b.x"]])
})

test("an older run does not take the place of a newer exploration", () => {
  const root = project(personas)
  const first = collect(root, "explore", uses("read"), "--journey", "work").run
  write(root, "src/a.x", `${lines}changed\n`)
  explore(root, ["read"])
  const result = coverage(root, ["record", "--journey", "work", "--ended", "finished", "--run", first])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /is older than the last one recorded, and of other content/)
  assert.equal(report(root).journeys[0].explorations[0].status, "current")
})

// ---- a recorded run that failed ----

const release = (extra = {}) => ({
  "src/a.x": lines,
  "suite.mjs": 'import { used } from "./tools/coverage/report-surface.mjs"\nused("operation", "read")\nif (process.argv[2] === "warn") used("operation", "unlisted")\nif (process.argv[2] === "fail") process.exitCode = 7\n',
  "coverage.config.json": { version: 1, surfaces: { operation: { list: { items: [{ id: "read", files: ["src/a.x"] }] } } }, sources: { release: { command: ["node", "suite.mjs"], surfaces: ["operation"], machine: "one machine" } }, ...extra },
})
const measure = (root, ...args) => coverage(root, ["run", "--only", "release", "--", ...args])
const recordRelease = (root) => coverage(root, ["record", "--source", "release"])

test("a recorded run that failed is said by record and on every machine", () => {
  const root = project(release())
  assert.equal(measure(root, "fail").status, 1)
  assert.match(recordRelease(root).stdout, /WARN run \S+: its command exited with 7/)
  const there = report(clone(root))
  assert.equal(there.status, 3)
  assert.match(there.warnings.join(), /^release: run \S+, of [^,]+: its command exited with 7: what ran counts, but the run is not whole$/)
})

test("a failed run and a whole one recorded together still say the failure", () => {
  const root = project(release())
  measure(root, "fail")
  measure(root, "warn")
  measure(root, "well")
  assert.equal(recordRelease(root).status, 0)
  const { warnings } = report(clone(root))
  assert.equal(warnings.length, 2)
  assert.match(warnings.join("\n"), /exited with 7/)
  assert.match(warnings.join("\n"), /a use of operation that is not in its list$/m)
})

test("a whole run recorded after a failed one clears the warning", () => {
  const root = project(release())
  measure(root, "fail")
  recordRelease(root)
  rmSync(join(root, ".coverage-runs"), { recursive: true })
  measure(root, "well")
  assert.equal(recordRelease(root).status, 0)
  const there = report(clone(root))
  assert.deepEqual([there.status, there.warnings], [0, []])
  assert.deepEqual(readJson(root, "coverage-records/sources/release.json").runs.map((run) => run.status), [7, 0])
})

test("an exploration that was not whole is said on another machine too", () => {
  const root = project(personas)
  collect(root, "explore", uses("read", "unlisted"), "--journey", "work")
  coverage(root, ["record", "--journey", "work", "--ended", "finished"])
  const there = report(clone(root))
  assert.equal(there.status, 3)
  assert.match(there.warnings.join(), /a use of operation that is not in its list/)
})

// ---- the identity of an item ----

const code = (format = "lcov") => project({ "src/a.x": lines, "coverage.config.json": { version: 1, platforms: { code: { format, files: ["src/**"] } }, sources: { one: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] }, two: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] } } } })
const functions = (...list) => `SF:src/a.x\n${list.map(([name, n]) => `FN:1,${name}\nFNDA:${n},${name}\n`).join("")}DA:1,1\nend_of_record\n`
const branches = (...list) => `SF:src/a.x\nDA:1,1\n${list.map((b) => `BRDA:1,${b}\n`).join("")}end_of_record\n`
const sum = (root, kind) => report(root).total["platform:code"].sum[kind]

test("a function that only one piece has does not count as another of its line", () => {
  const root = code()
  // `one` never ran. The second piece does not have it.
  collect(root, "one", { "1.data": functions(["one", 0], ["two", 0]), "2.data": functions(["two", 1]) })
  assert.deepEqual(sum(root, "functions"), { hit: 1, total: 2 })
  assert.deepEqual(report(root, "--missing").missing.functions, [{ file: "src/a.x", line: 1, name: "one" }])
})

test("the same, when the two pieces are of two runs or of two sources", () => {
  const root = code()
  collect(root, "one", { "1.data": functions(["one", 0], ["two", 0]) })
  collect(root, "two", { "1.data": functions(["two", 1]) })
  collect(root, "one", { "1.data": functions(["two", 1]) })
  assert.deepEqual(sum(root, "functions"), { hit: 1, total: 2 })
})

test("the same function in two pieces is one, and adds up", () => {
  const root = code()
  collect(root, "one", { "1.data": functions(["one", 0], ["two", 1]), "2.data": functions(["one", 1], ["two", 0]) })
  assert.deepEqual(sum(root, "functions"), { hit: 2, total: 2 })
})

test("functions without a name give the larger count, never the sum of places", () => {
  const root = code()
  // Three without a name on one line; each piece numbers them its own way.
  collect(root, "one", { "1.data": functions(["anonymous_0", 1], ["anonymous_1", 0], ["anonymous_2", 0]), "2.data": functions(["anonymous_4", 0], ["anonymous_5", 1]) })
  assert.deepEqual(sum(root, "functions"), { hit: 1, total: 3 })
})

test("branches with the same names add up; with other names, one piece stands", () => {
  const same = code()
  collect(same, "one", { "1.data": branches("0,0,1", "0,1,0"), "2.data": branches("0,0,0", "0,1,1") })
  assert.deepEqual(sum(same, "branches"), { hit: 2, total: 2 })
  const pieces = code()
  collect(pieces, "one", { "1.data": branches("0,0,1", "0,1,0", "1,0,0"), "2.data": branches("0,0,0", "0,1,1") })
  assert.deepEqual(sum(pieces, "branches"), { hit: 1, total: 3 })
  const other = code()
  collect(other, "one", { "1.data": branches("0,0,1", "0,1,0", "1,0,0") })
  collect(other, "two", { "1.data": branches("0,0,0", "0,1,1") })
  const { sources, sum: all } = report(other).total["platform:code"]
  assert.deepEqual([all.branches, sources.one.numbers.branches, sources.two.numbers.branches], [{ hit: 1, total: 3 }, { hit: 1, total: 3 }, { hit: 0, total: 3 }])
})

const istanbul = (columns, hits) => JSON.stringify({ "src/a.x": { path: "src/a.x", fnMap: Object.fromEntries(columns.map((column, i) => [i, { name: `f${i}`, decl: { start: { line: 1, column } } }])), f: Object.fromEntries(hits.map((n, i) => [i, n])), statementMap: { 0: { start: { line: 1 } } }, s: { 0: 1 }, branchMap: {}, b: {} } })

test("Istanbul: two instrumenters that agree on the line but not on the column do not add up", () => {
  const root = code("istanbul")
  assert.equal(collect(root, "one", { "1.data": istanbul([0, 9], [1, 0]) }).status, 0)
  assert.equal(collect(root, "two", { "1.data": istanbul([4, 20], [0, 1]) }).status, 0)
  const result = report(root)
  assert.deepEqual(result.total["platform:code"].sum.functions, { hit: 1, total: 2 })
  assert.match(result.warnings.join(), /two: src\/a\.x was counted by another instrumenter/)
})

const jacoco = (...methods) => `<report name="r"><package name="src"><class name="src/A" sourcefilename="a.x">${methods.map(([name, n]) => `<method name="${name}" desc="()V" line="1"><counter type="METHOD" missed="${n ? 0 : 1}" covered="${n ? 1 : 0}"/></method>`).join("")}</class><sourcefile name="a.x"><line nr="1" mi="0" ci="1" mb="0" cb="0"/></sourcefile></package></report>`

test("JaCoCo: a method that only one report has does not count as another of its line", () => {
  const root = code("jacoco")
  collect(root, "one", { "1.data": jacoco(["one", 0], ["two", 0]), "2.data": jacoco(["two", 1]) })
  assert.deepEqual(report(root, "--missing").missing.functions, [{ file: "src/a.x", line: 1, name: "one" }])
})

// ---- what makes a use expire ----

test("a use without files expires when any root changes", () => {
  const root = project({
    "src/a.x": lines,
    "coverage.config.json": { version: 1, roots: { app: { path: "." }, core: { path: "../core" } }, platforms: { app: { format: "lcov", files: ["src/**"] }, core: { format: "lcov", root: "core", files: ["lib/**"] } }, surfaces: { operation: { list: { items: ["read"] } } }, sources: { one: { manual: "by hand", surfaces: ["operation"] } } },
    "../core/lib/c.x": lines,
  }, { within: "app" })
  assert.equal(collect(root, "one", uses("read")).status, 0)
  assert.deepEqual(report(root).total["surface:operation"].sum.used, { hit: 1, total: 1 })
  write(root, "../core/lib/c.x", "changed\n")
  const after = report(root)
  assert.equal(after.total["surface:operation"].sum.used.hit, null)
  assert.deepEqual(after.expired.one.surfaces, [{ surface: "operation", id: "read" }])
})

test("an item that left the list is not called expired", () => {
  const root = project(personas)
  const drop = (...ids) => write(root, "coverage.config.json", { ...personas["coverage.config.json"], sources: { explore: { manual: "by hand", surfaces: ["operation"] } }, journeys: undefined, surfaces: { operation: { list: { items: ids.map((id) => ({ id, files: ["src/a.x"] })) } } } })
  drop("read", "write")
  collect(root, "explore", uses("read", "write"))
  drop("read")
  const result = report(root)
  assert.deepEqual([result.status, result.expired.explore.surfaces, result.total["surface:operation"].sum.used], [0, [], { hit: 1, total: 1 }])
})

// ---- a build older than the source ----

const built = (value, build = "") => ({
  ".gitignore": "dist\n",
  "src/a.x": lines,
  "server/b.x": lines,
  "suite.mjs": `import { mkdirSync, writeFileSync } from "node:fs"\nimport { used } from "./tools/coverage/report-surface.mjs"\n${build}\nused("operation", "read")\nused("operation", "write")\nwriteFileSync(process.env.COVERAGE_DIR + "/a.lcov", "SF:src/a.x\\nDA:1,1\\nend_of_record\\nSF:server/b.x\\nDA:1,1\\nend_of_record\\n")\n`,
  "coverage.config.json": {
    version: 1,
    platforms: { page: { format: "lcov", files: ["src/**"] }, server: { format: "lcov", files: ["server/**"] } },
    surfaces: { operation: { list: { items: [{ id: "read", files: ["src/a.x"] }, { id: "write", files: ["server/b.x"] }] } } },
    sources: { suite: { command: ["node", "suite.mjs"], inputs: [{ platform: "page", files: "*.lcov" }, { platform: "server", files: "*.lcov" }], surfaces: ["operation"], ...(value === undefined ? {} : { built: value }) } },
  },
})
const age = (root, path, seconds) => {
  const when = Date.now() / 1000 - seconds
  utimesSync(join(root, path), when, when)
}

test("nothing measured over a build older than its source counts", () => {
  const root = project(built({ page: ["dist/**/*.js"] }))
  write(root, "dist/js/page.js", "old")
  age(root, "dist/js/page.js", 100)
  age(root, "src/a.x", 50)
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /FAIL suite: the build of page \(dist\/\*\*\/\*\.js\) is older than its source, and nothing measured over it counts/)
  const { total } = report(root)
  // The server was not built from what changed: it still counts.
  assert.deepEqual([total["platform:page"].sum.lines.hit, total["platform:server"].sum.lines, total["surface:operation"].sum.used], [null, { hit: 1, total: 1 }, { hit: 1, total: 2 }])
  write(root, "dist/js/page.js", "new")
  assert.equal(coverage(root, ["run"]).status, 0)
  const again = report(root)
  assert.deepEqual([again.total["platform:page"].sum.lines, again.total["surface:operation"].sum.used, again.sources[0].buildKnown], [{ hit: 1, total: 1 }, { hit: 2, total: 2 }, true])
})

test("a build that is not there is refused, and one made by the command is accepted", () => {
  const absent = project(built({ page: ["dist/page.js"] }))
  assert.match(coverage(absent, ["run"]).stderr, /the build of page \(dist\/page\.js\) is not there/)
  const root = project(built({ page: ["dist/page.js"] }, 'mkdirSync("dist", { recursive: true })\nwriteFileSync("dist/page.js", "x")'))
  assert.equal(coverage(root, ["run"]).status, 0)
  const result = report(root)
  assert.deepEqual([result.status, result.sources[0].buildKnown], [0, true])
  assert.doesNotMatch(coverage(root, ["report"]).stdout, /cannot know/)
})

test("without the field the report says that it cannot know, here and in a clone", () => {
  const root = project(built(undefined))
  assert.equal(coverage(root, ["run"]).status, 0)
  assert.equal(report(root).status, 0)
  assert.match(coverage(root, ["report"]).stdout, /cannot know whether what ran was built from the present source: suite /)
  coverage(root, ["record", "--source", "suite"])
  assert.match(coverage(clone(root), ["report"]).stdout, /cannot know whether what ran was built from the present source: suite /)
  const direct = project(built(false))
  coverage(direct, ["run"])
  assert.doesNotMatch(coverage(direct, ["report"]).stdout, /cannot know/)
  collect(direct, "suite", { "a.lcov": "SF:src/a.x\nDA:1,1\nend_of_record\n" })
  assert.match(coverage(direct, ["report"]).stdout, /cannot know/) // data from elsewhere
})

test("a wrong value of built is said", () => {
  const root = project(built({ page: ["../dist"], nothing: ["dist"] }))
  const { stderr } = coverage(root, ["report"])
  assert.match(stderr, /sources\.suite\.built\.page\[0\]: must be a pattern/)
  assert.match(stderr, /sources\.suite\.built\.nothing: platform "nothing" is not declared/)
})

// ---- what an exploration has to do with its journey ----

test("an exploration that used nothing of its journey is partial, and says so", () => {
  const root = project({ ...personas, "src/z.x": lines, "journeys/far.md": "---\nid: far\ngoal: g\nstart: s\nresult: r\nfiles: [src/z.x]\n---\n" })
  assert.equal(coverage(root, ["run", "--only", "explore", "--journey", "far", "--", "node", "-e", "require('fs').writeFileSync(process.env.COVERAGE_DIR + '/surface-1.jsonl', '{\"surface\":\"operation\",\"id\":\"read\"}')"]).status, 0)
  const recorded = coverage(root, ["record", "--journey", "far"])
  assert.match(recorded.stdout, /status now: partial\nWARN it used nothing of the journey far/)
  assert.match(report(clone(root)).warnings.join(), /it used nothing of the journey far/)
  collect(root, "explore", uses("read"), "--journey", "work")
  const some = coverage(root, ["record", "--journey", "work", "--ended", "finished"]).stdout
  assert.match(some, /status now: current\nWARN not used in this run: operation:write, operation:remove/)
})

// ---- what is kept ----

test("no argument, unknown path, variable or text of the data is kept in a run or a record", () => {
  const secret = (n) => `sk-secret-${n}`
  const suiteText = `import { writeFileSync } from "node:fs"
const dir = process.env.COVERAGE_DIR
writeFileSync(dir + "/surface-1.jsonl", [{ surface: "operation", id: "read", outcome: "ok" }, { surface: "operation", id: "/invite/${secret("id")}", outcome: "ok" }, { surface: "operation", id: "write", outcome: "${secret("outcome")}" }, { surface: "${secret("surface")}", id: "x" }].map((line) => JSON.stringify(line)).join("\\n") + "\\n{${secret("line")}")
writeFileSync(dir + "/a.lcov", "SF:src/a.x\\nDA:1,1\\nend_of_record\\nSF:/home/${secret("path")}/x.js\\nDA:1,1\\nend_of_record\\n")
writeFileSync(dir + "/${secret("file")}.lcov", "${secret("data")}")
writeFileSync(dir + "/warning-1.txt", "${secret("loss")}")
`
  const base = personas["coverage.config.json"]
  const root = project({ ...personas, "suite.mjs": suiteText, "coverage.config.json": { ...base, platforms: { code: { format: "lcov", files: ["src/**"] } }, surfaces: { operation: { ...base.surfaces.operation, outcomes: ["ok"] } }, sources: { explore: { manual: "by hand", env: { OTHER: secret("env") }, inputs: [{ platform: "code", files: "*.lcov" }], surfaces: ["operation"] } } } })
  const run = coverage(root, ["run", "--only", "explore", "--journey", "work", "--", "node", "suite.mjs", `--token=${secret("argument")}`], { env: { MINE: secret("outer") } })
  assert.equal(run.status, 1)
  // Whoever ran it sees what was wrong.
  for (const part of ["id", "outcome", "surface", "path", "file", "loss"]) assert.ok(run.all.includes(secret(part)), part)
  assert.equal(coverage(root, ["record", "--journey", "work"]).status, 0)
  const [id] = readdirSync(join(root, ".coverage-runs/explore"))
  const kept = readFileSync(join(root, ".coverage-runs/explore", id, "run.json"), "utf8")
  const record = readFileSync(join(root, "coverage-records/journeys/work.json"), "utf8")
  // Only the text a collector wrote for the reader stays in the run, not in Git.
  assert.deepEqual(kept.match(/sk-secret-\w+/g), [secret("loss")])
  assert.doesNotMatch(record, /sk-secret/)
  const [{ notWhole }] = JSON.parse(record).explorations[0].runs
  assert.deepEqual(notWhole, ["a file of *.lcov cannot be read, and is left out", "1 path(s) of the data leave the root of code", "write ended in a way that surfaces.operation.outcomes does not have", "a line that reports a use cannot be read (2 times)", "a use of operation that is not in its list", "its collectors said 1 loss(es): see run.json where it ran"])
})
