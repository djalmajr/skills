// Where a project may be, and what happens around its files: folders of a
// larger repository, worktrees, many files, strange names, links, an update of
// the scripts, and two commands at the same time.
import assert from "node:assert/strict"
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { SKILL, cleanUp, collect, coverage, git, project, readJson, report, start, write } from "./ux-flows-coverage-fixture.test.mjs"

afterEach(cleanUp)

const lcov = (path, line = 1) => `SF:${path}\nDA:${line},1\nDA:2,0\nend_of_record\n`
const suite = 'import { appendFileSync } from "node:fs"\nimport { used } from "./tools/coverage/report-surface.mjs"\nused("command", "one")\nappendFileSync(`${process.env.COVERAGE_DIR}/a.lcov`, "SF:src/a.x\\nDA:1,1\\nDA:2,0\\nend_of_record\\n")\n'
const config = {
  version: 1,
  platforms: { code: { format: "lcov", files: ["src/**"] } },
  surfaces: { command: { list: { items: [{ id: "one", files: ["src/a.x"] }] } } },
  sources: { tests: { command: ["node", "suite.mjs"], inputs: [{ platform: "code", files: "*.lcov" }], surfaces: ["command"] } },
  journeys: { path: "journeys" },
}
const files = { "src/a.x": "1\n2\n", "suite.mjs": suite, "journeys/use.md": "---\nid: use\ngoal: g\nstart: s\nresult: r\nsurfaces: [command:one]\n---\n", "coverage.config.json": config }

/** Measures, records, and expires: every command that reads a hash. */
function works(root) {
  const run = coverage(root, ["run", "--only", "tests", "--journey", "use"])
  assert.equal(run.status, 0, run.all)
  const before = report(root)
  assert.deepEqual([before.status, before.total["platform:code"].sum.lines, before.total["surface:command"].sum.used], [0, { hit: 1, total: 2 }, { hit: 1, total: 1 }])
  assert.equal(coverage(root, ["record", "--journey", "use"]).status, 0)
  assert.equal(readJson(root, "coverage-records/journeys/use.json").explorations[0].basis["app:src/a.x"], git(root, "rev-parse", "HEAD:./src/a.x"))
  write(root, "src/a.x", "1\nchanged\n")
  assert.equal(report(root).journeys[0].explorations[0].status, "expired")
}

test("a project at the top of its repository", () => works(project(files)))
test("a project in a folder of a larger repository", () => works(project(files, { within: "apps/one" })))
test("a project in a folder with spaces and accents", () => works(project(files, { within: "minhas aplicações/a one" })))
test("a project in a folder of a worktree", () => {
  const root = project(files, { within: "apps/one" })
  const tree = join(root, "../../../other tree")
  git(root, "worktree", "add", "-q", "-b", "other", tree)
  works(join(tree, "apps/one"))
})

test("two roots of one repository, with a file of the same name in both", () => {
  const root = project({
    "src/a.x": "1\n2\n",
    "../native/src/a.x": "native\n2\n",
    "coverage.config.json": { version: 1, roots: { ui: { path: "." }, native: { path: "../native" } }, platforms: { ui: { format: "lcov", files: ["src/**"] }, native: { format: "lcov", root: "native", files: ["src/**"] } }, sources: { tests: { manual: "by hand", inputs: [{ platform: "ui", files: "*.data" }, { platform: "native", files: "*.data" }] } } },
  }, { within: "desktop/ui" })
  assert.deepEqual(collect(root, "tests", { "a.data": lcov("src/a.x") + lcov("../native/src/a.x", 2).replace("DA:2,0\n", "") }).problems, [])
  const { total } = report(root)
  assert.deepEqual([total["platform:ui"].sum.lines, total["platform:native"].sum.lines], [{ hit: 1, total: 2 }, { hit: 1, total: 1 }])
  write(root, "../native/src/a.x", "changed\n2\n")
  assert.deepEqual(report(root).expired.tests.files, ["native:src/a.x"])
})

test("more files than one Git call takes, and names that start with a dash", () => {
  // Above 2 MB of paths: more than macOS and Linux take in one command.
  const folder = `${"a".repeat(240)}/`.repeat(2)
  const many = Object.fromEntries(Array.from({ length: 4500 }, (_, i) => [`src/${folder}file-${i}.x`, `${i}\n`]))
  const root = project({ ...many, "--stdin-paths": "1\n", "-w": "2\n", "coverage.config.json": { ...config, platforms: { code: { format: "lcov", files: ["src/**", "-*"] } }, surfaces: {}, journeys: undefined, sources: { tests: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] } } } })
  const all = [...Object.keys(many), "--stdin-paths", "-w"]
  assert.deepEqual(collect(root, "tests", { "a.data": all.map((path) => `SF:${path}\nDA:1,1\nend_of_record\n`).join("") }).problems, [])
  const result = report(root)
  assert.deepEqual([result.status, result.total["platform:code"].sum.lines], [0, { hit: 4502, total: 4502 }])
  const run = readdirSync(join(root, ".coverage-runs/tests"))[0]
  const kept = readJson(root, `.coverage-runs/tests/${run}/run.json`).files
  for (const path of ["--stdin-paths", "-w", all[0], all[4499]]) assert.equal(kept[`app:${path}`].hash, git(root, "rev-parse", `HEAD:${path}`), path)
})

test("a link to nothing is refused as a folder of records, and nothing is written outside", () => {
  const root = project(files)
  symlinkSync(join(root, "../elsewhere"), join(root, "coverage-records"))
  const result = coverage(root, ["report"])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /records: must be a path inside the folder of the configuration/)
  assert.equal(existsSync(join(root, "../elsewhere")), false)
})

test("the update of the reference replaces the scripts of a project", () => {
  const root = project(files)
  const text = readFileSync(join(SKILL, "references/coverage.md"), "utf8")
  assert.match(text, /cp -R "<installed skill directory>\/scripts\/coverage\/\." tools\/coverage\/\n/)
  write(root, "tools/coverage/report.mjs", "// of an older version\n")
  // What `cp -R <folder>/. <folder>/` does.
  cpSync(`${join(SKILL, "scripts/coverage")}/.`, join(root, "tools/coverage"), { recursive: true })
  assert.equal(existsSync(join(root, "tools/coverage/coverage")), false)
  assert.equal(coverage(root, ["run"]).status, 0)
  assert.equal(git(root, "status", "--porcelain"), "")
})

test("an inline list keeps the commas inside braces and quotes", () => {
  const header = (list) => `---\nid: use\ngoal: g\nstart: s\nresult: r\n${list}\n---\n`
  const lists = {
    'files: ["src/{a,b}.x"]': 2, "files: [src/{a,b}.x, src/c.x] # both": 3, "files: ['src/{a,{b,c}}.x']": 3, "files:\n  - src/{a,b}.x": 2, 'files: ["src/d,e.x", src/a.x]': 2, "files: [src/it's.x, src/a.x]": 2,
  }
  const root = project({ ...files, "src/b.x": "1\n", "src/c.x": "1\n", "src/d,e.x": "1\n", "src/it's.x": "1\n" })
  for (const [list, count] of Object.entries(lists)) {
    write(root, "journeys/use.md", header(list))
    const result = report(root, "--journey", "use", "--missing")
    assert.deepEqual(result.errors, [], list)
    assert.equal(result.missing.filesNotMeasured.length, count, list)
  }
})

test("two runs at the same time do not mix, and both count", async () => {
  const root = project(files)
  const both = await Promise.all([start(root, ["run"]), start(root, ["run"])])
  assert.deepEqual(both.map((run) => run.status), [0, 0], both.map((run) => run.all).join())
  assert.equal(readdirSync(join(root, ".coverage-runs/tests")).length, 2)
  assert.deepEqual([report(root).status, report(root).total["platform:code"].sum.lines], [0, { hit: 1, total: 2 }])
})

test("two records at the same time are both written", async () => {
  const persona = (id) => `---\nid: ${id}\n---\n`
  const root = project({ ...files, "personas/a.md": persona("a"), "personas/b.md": persona("b"), "journeys/use.md": "---\nid: use\npersonas: [a, b]\nsurfaces: [command:one]\n---\n", "coverage.config.json": { ...config, journeys: { path: "journeys", personas: "personas" } } })
  for (const id of ["a", "b"]) assert.equal(coverage(root, ["run", "--only", "tests", "--journey", "use", "--persona", id]).status, 0)
  const both = await Promise.all(["a", "b"].map((id) => start(root, ["record", "--journey", "use", "--persona", id])))
  assert.deepEqual(both.map((run) => run.status), [0, 0], both.map((run) => run.all).join())
  assert.deepEqual(readJson(root, "coverage-records/journeys/use.json").explorations.map((entry) => entry.persona), ["a", "b"])
  assert.equal(existsSync(join(root, ".coverage-runs/record.lock")), false)
})

test("a record waits for the one that is being written", async () => {
  const root = project(files)
  assert.equal(coverage(root, ["run", "--only", "tests", "--journey", "use"]).status, 0)
  write(root, ".coverage-runs/record.lock", "")
  const second = start(root, ["record", "--journey", "use"])
  const first = await Promise.race([second.then(() => "written"), new Promise((done) => setTimeout(done, 4000, "waiting"))])
  assert.equal(first, "waiting")
  assert.equal(existsSync(join(root, "coverage-records")), false)
  rmSync(join(root, ".coverage-runs/record.lock"))
  assert.equal((await second).status, 0)
  assert.equal(readJson(root, "coverage-records/journeys/use.json").explorations.length, 1)
})
