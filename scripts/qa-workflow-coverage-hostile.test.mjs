// Data the coverage must refuse or say: half a file, another version, and
// paths that leave the declared root.
import assert from "node:assert/strict"
import { symlinkSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, collect, coverage, git, project, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const lines = (n) => Array.from({ length: n }, (_, i) => `// line ${i + 1}\n`).join("")
const configOf = (format, extra = {}, input = {}) => ({
  version: 1,
  platforms: { code: { format, files: ["src/**"], ...extra } },
  sources: { tests: { manual: "by hand", inputs: [{ platform: "code", files: "**/*.data", ...input }] } },
})
const one = (format, extra) => project({ "src/a.x": lines(20), "src/b.x": lines(20), "coverage.config.json": configOf(format, extra) })
const sumOf = (root) => report(root).total["platform:code"].sum

const lcov = (path, { fn = {}, da = {}, brda = [] }) => ["TN:", `SF:${path}`, ...Object.entries(fn).flatMap(([name, [line, n]]) => [`FN:${line},${name}`, `FNDA:${n},${name}`]), ...brda.map((b) => `BRDA:${b}`), ...Object.entries(da).map(([line, n]) => `DA:${line},${n}`), "end_of_record", ""].join("\n")

const problemsOf = (root, text) => collect(root, "tests", { "a.data": text })

const istanbul = (path, f, s, extra = {}) => ({ [path]: { path, fnMap: { 0: { name: "one", decl: { start: { line: 1 } } }, 1: { name: "two", loc: { start: { line: 1 } } } }, f: { 0: f[0], 1: f[1] }, statementMap: { 0: { start: { line: 2 } }, 1: { start: { line: 2 } }, 2: { start: { line: 3 } } }, s: { 0: s[0], 1: s[1], 2: s[2] }, branchMap: { 0: { loc: { start: { line: 3 } }, locations: [{ start: { line: 3 } }, { start: {} }] } }, b: { 0: [s[2], 0] }, ...extra } })

const jacoco = (ci, cb) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd"><report name="app"><sessioninfo id="x" start="1" dump="2"/><group name="g"><package name="com/x"><class name="com/x/A" sourcefilename="A.java"><method name="&lt;init&gt;" desc="()V" line="3"><counter type="INSTRUCTION" missed="0" covered="${ci}"/><counter type="METHOD" missed="${ci ? 0 : 1}" covered="${ci ? 1 : 0}"/></method><method name="run" desc="()V" line="5"><counter type="METHOD" missed="1" covered="0"/></method><counter type="METHOD" missed="1" covered="1"/></class><sourcefile name="A.java"><line nr="3" mi="0" ci="${ci}" mb="0" cb="0"/><line nr="5" mi="1" ci="${cb}" mb="${4 - cb}" cb="${cb}"/></sourcefile></package></group></report>`

// Half a file, another version, another format: each one fails and is named.
const good = lcov("src/a.x", { da: { 1: 1, 2: 1 } })
const broken = {
  lcov: { "half a record": good.slice(0, -"end_of_record\n".length), "half a number": good.slice(0, -16), "half a line": `${good.slice(0, -20)}\nDA:\nend_of_record\n`, "a type of line it does not know": good.replace("TN:", "XYZ:1"), "a count that is not a number": good.replace("DA:1,1", "DA:1,NaN"), "Istanbul in its place": "{}" },
  istanbul: { "half a file": JSON.stringify(istanbul("src/a.x", [1, 1], [1, 1, 1])).slice(0, -9), "no counts": { "src/a.x": { fnMap: {}, statementMap: {}, branchMap: {} } }, "a function without a count": istanbul("src/a.x", [1, 1], [1, 1, 1], { f: { 0: 1 } }), "a count without a function": istanbul("src/a.x", [1, 1], [1, 1, 1], { f: { 0: 1, 1: 1, 2: 1 } }), "a list": "[]" },
  go: { "half a line": "mode: set\nsrc/a.x:1.1,2.2 1 1\nsrc/a.x:3.1,4", "no last line end": "mode: set\nsrc/a.x:1.1,2.2 1 1", "no mode": "src/a.x:1.1,2.2 1 1\n", "a line that is not a block": "mode: set\nnothing\n" },
  jacoco: { "half a file": jacoco(1, 1).slice(0, 700), "another root": "<coverage></coverage>", "an element that is not closed": jacoco(1, 1).replace("</group>", ""), "no numbers": jacoco(1, 1).replace(' nr="3"', "") },
}
for (const [format, cases] of Object.entries(broken)) {
  test(`${format}: data that cannot be read is an error, and never a smaller number`, () => {
    const root = one(format, { ignore: ["com/**"] })
    for (const [what, text] of Object.entries(cases)) {
      const result = problemsOf(root, text)
      assert.equal(result.status, 1, what)
      assert.match(result.problems.join("\n"), /^a\.data cannot be read, and is left out: /, what)
    }
    const after = report(root)
    assert.equal(after.status, 3)
    assert.equal(after.total["platform:code"].sum.functions.hit, null)
    assert.equal(after.warnings.filter((warning) => warning.endsWith("a file of **/*.data cannot be read, and is left out")).length, Object.keys(cases).length)
  })
}

test("a broken piece does not take the others with it", () => {
  const root = one("lcov")
  assert.equal(collect(root, "tests", { "1.data": good, "2.data": "SF:src/b.x\nDA:1,1\n" }).status, 1)
  assert.deepEqual(report(root).total["platform:code"].sources.tests.numbers.lines, { hit: 2, total: 2 })
})

test("data of another content, beyond the end of the file, is refused", () => {
  const root = one("lcov")
  const result = problemsOf(root, lcov("src/a.x", { da: { 1: 1, 900: 1 } }))
  assert.match(result.problems[0], /src\/a\.x has lines beyond the end of the file/)
  assert.equal(report(root).total["platform:code"].sum.lines.hit, null)
})

test("a path that leaves the root, or is not a file of it, is said and not counted", () => {
  const root = one("lcov")
  write(root, "../secret.x", lines(3))
  const result = problemsOf(root, good + lcov("../secret.x", { da: { 1: 1 } }) + lcov("/etc/hosts", { da: { 1: 1 } }) + lcov("src/../../secret.x", { da: { 1: 1 } }) + lcov("src/gone.x", { da: { 1: 1 } }))
  assert.equal(result.status, 1)
  assert.equal(result.problems.length, 2)
  assert.match(result.problems[0], /^3 path\(s\) of the data leave the root of code, such as \.\.\/secret\.x/)
  assert.match(result.problems[1], /^1 path\(s\) of the data are not files of the root of code, such as src\/gone\.x/)
  const { total } = report(root)
  assert.deepEqual(total["platform:code"].sources.tests.numbers.lines, { hit: 2, total: 2 })
})

test("paths of another machine enter through paths, and ignore leaves a file out", () => {
  const root = one("lcov", { paths: { "D:/a/work/": "" }, ignore: ["src/b.x"] })
  const result = problemsOf(root, lcov("D:\\a\\work\\src\\a.x", { da: { 1: 1 } }) + lcov("D:\\a\\work\\src\\b.x", { da: { 1: 1 } }))
  assert.deepEqual(result.problems, [])
  assert.deepEqual(sumOf(root).lines, { hit: 1, total: 1 })
})

test("a link in the data is not followed", () => {
  const root = one("lcov")
  write(root, "../data/keep", "")
  write(root, "../outside.data", good)
  symlinkSync(join(root, "../outside.data"), join(root, "../data/a.data"))
  const result = coverage(root, ["run", "--only", "tests", "--from", "../data"])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /a\.data is a link, and is not followed/)
  assert.match(result.stderr, /collected nothing of code/)
})

test("two repositories: each root has its own commit, and one report counts both", () => {
  const root = project({
    "src/a.x": lines(5),
    "coverage.config.json": {
      version: 1,
      roots: { app: { path: "." }, core: { path: "../core lib" } },
      platforms: { app: { format: "lcov", files: ["src/**"] }, core: { format: "lcov", root: "core", files: ["lib/**"] } },
      sources: { tests: { manual: "by hand", inputs: [{ platform: "app", files: "*.data" }, { platform: "core", files: "*.data" }] } },
    },
  })
  const core = join(root, "../core lib")
  write(core, "lib/c.x", lines(5))
  git(core, "init", "-q")
  git(core, "add", "-A")
  git(core, "commit", "-qm", "core")
  assert.deepEqual(collect(root, "tests", { "a.data": lcov("src/a.x", { da: { 1: 1 } }) + lcov("../core lib/lib/c.x", { da: { 1: 1, 2: 0 } }) }).problems, [])
  const result = report(root)
  assert.deepEqual([result.total["platform:app"].sum.lines, result.total["platform:core"].sum.lines], [{ hit: 1, total: 1 }, { hit: 1, total: 2 }])
  assert.deepEqual([result.roots.app.commit, result.roots.core.commit], [git(root, "rev-parse", "HEAD"), git(core, "rev-parse", "HEAD")])
  assert.notEqual(result.roots.app.commit, result.roots.core.commit)
  write(core, "lib/c.x", lines(6))
  const after = report(root)
  assert.deepEqual(after.expired.tests.files, ["core:lib/c.x"])
  assert.deepEqual(after.total["platform:app"].sum.lines, { hit: 1, total: 1 })
})

test("a path written with an accent in two characters is the file Git has", () => {
  const root = project({ "src/résumé.x": lines(3), "coverage.config.json": configOf("lcov") })
  assert.deepEqual(problemsOf(root, lcov(join(root, "src/résumé.x").normalize("NFD"), { da: { 1: 1 } })).problems, [])
  assert.deepEqual(sumOf(root).lines, { hit: 1, total: 1 })
})
