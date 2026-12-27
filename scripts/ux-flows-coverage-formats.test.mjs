import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, collect, coverage, git, project, report } from "./ux-flows-coverage-fixture.test.mjs"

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

test("LCOV: the pieces of two shards in one run add up", () => {
  const root = one("lcov")
  const result = collect(root, "tests", {
    "shard-1/a.data": lcov("src/a.x", { fn: { one: [1, 1], two: [5, 0] }, da: { 1: 1, 2: 1, 5: 0, 6: 0 }, brda: ["2,0,0,1", "2,0,1,0"] }),
    "shard-2/a.data": lcov("src/a.x", { fn: { one: [1, 0], two: [5, 3] }, da: { 1: 0, 2: 0, 5: 1, 6: 0 }, brda: ["2,0,0,-", "2,0,1,2"] }) + lcov("src/b.x", { fn: { three: [1, 0] }, da: { 1: 0 } }),
  })
  assert.deepEqual([result.status, result.problems], [0, []])
  assert.deepEqual(sumOf(root), { functions: { hit: 2, total: 3 }, lines: { hit: 3, total: 5 }, branches: { hit: 2, total: 2 } })
})

test("LCOV: two runs of one source, and lines only one system compiles, add up", () => {
  const root = one("lcov")
  collect(root, "tests", { "a.data": lcov("src/a.x", { fn: { linux: [2, 1] }, da: { 1: 1, 2: 1 } }) })
  collect(root, "tests", { "a.data": lcov("src/a.x", { fn: { mac: [4, 1] }, da: { 1: 1, 4: 1, 5: 0 } }) + lcov("src/b.x", { da: { 1: 1 } }) })
  assert.deepEqual(sumOf(root), { functions: { hit: 2, total: 2 }, lines: { hit: 4, total: 5 }, branches: { hit: 0, total: 0 } })
})

test("the folders of runs of two machines join in one, and add up", () => {
  const root = one("lcov")
  const other = join(root, "../another path")
  git(root, "clone", "-q", root, other)
  collect(root, "tests", { "a.data": lcov(join(root, "src/a.x"), { da: { 1: 1, 2: 0 } }) })
  collect(other, "tests", { "a.data": lcov(join(other, "src/a.x"), { da: { 1: 0, 2: 1 } }) })
  cpSync(join(other, ".coverage-runs"), join(root, ".coverage-runs"), { recursive: true })
  assert.deepEqual(sumOf(root).lines, { hit: 2, total: 2 })
})

// `bun test` writes this: how many functions, and not which.
const bun = (path, da) => lcov(path, { da }).replace("end_of_record", "FNF:4\nFNH:1\nend_of_record")
const missingText = (root, ...args) => coverage(root, ["report", "--missing", ...args]).stdout

test("LCOV that names no function: the report says so, and lists the lines that never ran", () => {
  const root = one("lcov")
  collect(root, "tests", { "1.data": bun("src/a.x", { 1: 1, 2: 0, 3: 0, 4: 0, 9: 0 }) + bun("src/b.x", { 1: 1 }) })
  collect(root, "tests", { "1.data": bun("src/a.x", { 1: 0, 2: 0, 3: 0, 4: 2, 9: 0 }) })
  const { missing } = report(root, "--missing")
  assert.deepEqual(missing.functions, [])
  assert.deepEqual(missing.functionsNotNamed, [{ title: "code", files: [{ file: "src/a.x", count: 3, lines: "2-3,9" }] }])
  const text = missingText(root)
  assert.ok(text.includes("functions that never ran in code: not known, because its data does not name them\nlines that never ran in code (3):\n  src/a.x: 2-3,9\n"), text)
  assert.ok(!text.includes("functions that never ran (0)"), text)
})

test("code that nothing measured is not said to have functions without a name", () => {
  const root = one("lcov")
  assert.deepEqual(report(root, "--missing").missing.functionsNotNamed, [])
  assert.match(missingText(root), /^functions that never ran \(0\):\n\nfiles not measured \(2\):$/m)
})

test("one file without a function does not hide the names of the others", () => {
  const root = project({ "src/a.x": lines(20), "src/b.x": lines(20), "journeys/b.md": "---\nid: b\ngoal: g\nstart: s\nresult: r\nfiles: [src/b.x]\n---\n", "coverage.config.json": { ...configOf("lcov"), journeys: { path: "journeys" } } })
  collect(root, "tests", { "1.data": lcov("src/a.x", { fn: { get: [2, 1] }, da: { 2: 1 } }) + lcov("src/b.x", { da: { 1: 1, 2: 0 } }) })
  for (const args of [[], ["--journey", "b"]]) {
    assert.deepEqual(report(root, "--missing", ...args).missing.functionsNotNamed, [])
    assert.match(missingText(root, ...args), /^functions that never ran \(0\):$/m)
  }
})

test("a platform whose data names the functions is listed beside one whose data does not", () => {
  const root = project({ "src/a.x": lines(20), "web/b.x": lines(20), "web/c.x": lines(20), "page/d.x": lines(20), "coverage.config.json": {
    version: 1,
    platforms: { code: { format: "lcov", files: ["src/**"] }, web: { title: "the web", format: "lcov", files: ["web/**"] }, page: { format: "none", files: ["page/**"] } },
    sources: { tests: { manual: "by hand", inputs: [{ platform: "code", files: "1.data" }, { platform: "web", files: "2.data" }] } },
    notMeasured: [{ platform: "web", files: ["web/c.x"], reason: "it is an example" }, { platform: "page", reason: "nothing reads it" }],
  } })
  collect(root, "tests", { "1.data": lcov("src/a.x", { fn: { get: [2, 0] }, da: { 1: 1, 2: 0 } }), "2.data": bun("web/b.x", { 1: 1, 5: 0 }) + bun("web/c.x", { 1: 0 }) })
  const { missing } = report(root, "--missing")
  assert.deepEqual(missing.functions, [{ file: "src/a.x", line: 2, name: "get" }])
  assert.deepEqual(missing.functionsNotNamed, [{ title: "the web", files: [{ file: "web/b.x", count: 1, lines: "5" }] }])
  assert.match(missingText(root), /functions that never ran \(1\):\n  src\/a\.x:2 get\n\nfunctions that never ran in the web: not known/)
})

test("LCOV: names with commas, two functions of one name, and the FNL form of 2.2", () => {
  const root = one("lcov")
  const text = "SF:src/a.x\nFN:1,8,f(int, int)\nFNDA:1,f(int, int)\nFN:3,get\nFN:5,get\nFNDA:0,get\nFNDA:2,get\nDA:1,1,md5\nend_of_record\nSF:src/b.x\nFNL:0,2,3\nFNA:0,4,late\nFNL:1,7\nFNA:1,0,never\nDA:2,1\nend_of_record\n"
  assert.deepEqual(collect(root, "tests", { "a.data": text }).problems, [])
  const { total, missing } = report(root, "--missing")
  assert.deepEqual(total["platform:code"].sum.functions, { hit: 3, total: 5 })
  assert.deepEqual(missing.functions, [{ file: "src/a.x", line: 3, name: "get" }, { file: "src/b.x", line: 7, name: "never" }])
})

const istanbul = (path, f, s, extra = {}) => ({ [path]: { path, fnMap: { 0: { name: "one", decl: { start: { line: 1 } } }, 1: { name: "two", loc: { start: { line: 1 } } } }, f: { 0: f[0], 1: f[1] }, statementMap: { 0: { start: { line: 2 } }, 1: { start: { line: 2 } }, 2: { start: { line: 3 } } }, s: { 0: s[0], 1: s[1], 2: s[2] }, branchMap: { 0: { loc: { start: { line: 3 } }, locations: [{ start: { line: 3 } }, { start: {} }] } }, b: { 0: [s[2], 0] }, ...extra } })

test("Istanbul: pieces add up, two functions of one line are two, and a line counts once", () => {
  const root = one("istanbul")
  const result = collect(root, "tests", { "1.data": istanbul(join(root, "src/a.x"), [1, 0], [1, 0, 0]), "2.data": istanbul("src/a.x", [0, 0], [0, 0, 4]) })
  assert.deepEqual([result.status, result.problems], [0, []])
  assert.deepEqual(sumOf(root), { functions: { hit: 1, total: 2 }, lines: { hit: 2, total: 2 }, branches: { hit: 1, total: 2 } })
})

test("Istanbul: a piece of another instrumenter is left out, and fails the run", () => {
  const root = one("istanbul")
  const result = collect(root, "tests", { "1.data": istanbul("src/a.x", [1, 0], [1, 0, 0]), "2.data": istanbul("src/a.x", [1, 1], [1, 1, 1], { fnMap: { 0: { name: "one", loc: { start: { line: 9 } } }, 1: { name: "two", loc: { start: { line: 9 } } } } }) })
  assert.equal(result.status, 1)
  assert.match(result.problems.join(), /2\.data: src\/a\.x was counted by another instrumenter/)
  assert.deepEqual(sumOf(root).functions, { hit: 1, total: 2 })
})

test("Go profile: blocks of two test binaries add up, and the functions come from the source", () => {
  const source = "package a\n\nfunc One() int {\n\treturn 1\n}\n\nfunc (s *Set[T]) Two() int {\n\treturn 2\n}\n\nfunc Empty() {}\n"
  const root = project({ "src/a.go": source, "src/doc.go": "// Package a.\npackage a\n", "coverage.config.json": configOf("go", { paths: { "example.com/m/": "" } }) })
  const block = (one, two) => `mode: set\nexample.com/m/src/a.go:3.16,5.2 1 ${one}\nexample.com/m/src/a.go:7.28,9.2 3 ${two}\n`
  assert.deepEqual(collect(root, "tests", { "1.data": block(1, 0), "2.data": block(0, 0) }).problems, [])
  assert.deepEqual(sumOf(root), { functions: { hit: 1, total: 2 }, statements: { hit: 1, total: 4 } })
  assert.deepEqual(report(root, "--missing").missing.functions, [{ file: "src/a.go", line: 7, name: "Two" }])
  // One profile has the block once for each test binary.
  collect(root, "tests", { "1.data": block(0, 0) + block(0, 1).replace("mode: set\n", "") })
  assert.deepEqual(sumOf(root), { functions: { hit: 2, total: 2 }, statements: { hit: 4, total: 4 } })
})

const jacoco = (ci, cb) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN" "report.dtd"><report name="app"><sessioninfo id="x" start="1" dump="2"/><group name="g"><package name="com/x"><class name="com/x/A" sourcefilename="A.java"><method name="&lt;init&gt;" desc="()V" line="3"><counter type="INSTRUCTION" missed="0" covered="${ci}"/><counter type="METHOD" missed="${ci ? 0 : 1}" covered="${ci ? 1 : 0}"/></method><method name="run" desc="()V" line="5"><counter type="METHOD" missed="1" covered="0"/></method><counter type="METHOD" missed="1" covered="1"/></class><sourcefile name="A.java"><line nr="3" mi="0" ci="${ci}" mb="0" cb="0"/><line nr="5" mi="1" ci="${cb}" mb="${4 - cb}" cb="${cb}"/></sourcefile></package></group></report>`

test("JaCoCo: methods, lines and branches add up, in the first source folder that has the file", () => {
  const root = project({ "src/main/kotlin/com/x/A.java": lines(9), "coverage.config.json": configOf("jacoco", { paths: { "": ["src/main/java/", "src/main/kotlin/"] } }) })
  assert.deepEqual(collect(root, "tests", { "1.data": jacoco(3, 0), "2.data": jacoco(0, 2) }).problems, [])
  assert.deepEqual(sumOf(root), { functions: { hit: 1, total: 2 }, lines: { hit: 2, total: 2 }, branches: { hit: 2, total: 4 } })
  assert.deepEqual(report(root, "--missing").missing.functions, [{ file: "src/main/kotlin/com/x/A.java", line: 5, name: "run" }])
})

// The Go tool is on every runner of this repository; without it here, these say so.
const noGo = spawnSync("go", ["version"]).error && !process.env.CI ? "Go is not installed" : false
const goCache = noGo ? {} : { env: { GOCACHE: spawnSync("go", ["env", "GOCACHE"], { encoding: "utf8" }).stdout.trim(), GOTOOLCHAIN: "local" } }
const program = 'package main\n\nimport "os"\n\nfunc main() {\n\tif len(os.Args) > 1 {\n\t\tone()\n\t\treturn\n\t}\n\ttwo()\n}\n\nfunc one() {\n\tprintln("one")\n}\n\nfunc two() {\n\tos.Exit(3)\n}\n'

test("GOCOVERDIR: short processes in several folders add up, and a broken folder is named", { skip: noGo }, () => {
  const suite = 'import { spawnSync } from "node:child_process"\nimport { cpSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"\nconst dir = process.env.COVERAGE_DIR\nfor (const [name, args] of [["go-1", ["x"]], ["go-2", []]]) {\n  mkdirSync(`${dir}/${name}`)\n  spawnSync(process.env.PROGRAM, args, { env: { ...process.env, GOCOVERDIR: `${dir}/${name}` } })\n}\nif (process.argv[2]) {\n  cpSync(`${dir}/go-1`, `${dir}/go-3`, { recursive: true })\n  for (const file of readdirSync(`${dir}/go-3`)) if (file.startsWith("covcounters")) writeFileSync(`${dir}/go-3/${file}`, "half")\n  mkdirSync(`${dir}/go-4`)\n  for (const file of readdirSync(`${dir}/go-1`)) if (file.startsWith("covmeta")) cpSync(`${dir}/go-1/${file}`, `${dir}/go-4/${file}`)\n}\n'
  const root = project({
    "go.mod": "module example.com/tool\n\ngo 1.21\n",
    "cmd/main.go": program,
    "suite.mjs": suite,
    "coverage.config.json": {
      version: 1,
      platforms: { cli: { format: "go", files: ["cmd/*.go"], paths: { "example.com/tool/": "" } } },
      sources: { suite: { command: ["node", "tools/coverage/go-cover.mjs", "--package", "./cmd", "--variable", "PROGRAM", "--", "node", "suite.mjs"], inputs: [{ platform: "cli", format: "gocoverdir", files: "go-*" }] } },
    },
  })
  const result = coverage(root, ["run"], goCache)
  assert.equal(result.status, 0, result.all)
  assert.deepEqual(report(root).total["platform:cli"].sum, { functions: { hit: 3, total: 3 }, statements: { hit: 6, total: 6 } })
  const second = coverage(root, ["run", "--only", "suite", "--", "broken"], goCache)
  assert.equal(second.status, 1)
  assert.match(second.stderr, /go-3 cannot be read, and is left out/)
  assert.match(second.stdout, /WARN suite: go-4: a program ended before it wrote its counters/)
})
