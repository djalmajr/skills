// Pieces add up by what an item is, never by its place, so that no sum passes
// the truth.
import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { cleanUp, collect, project, report } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const lines = "1\n2\n3\n4\n5\n6\n7\n8\n9\n"

const code = (format = "lcov") => project({ "src/a.x": lines, "coverage.config.json": { version: 1, platforms: { code: { format, files: ["src/**"] } }, sources: { one: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] }, two: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] } } } })
const functions = (...list) => `SF:src/a.x\n${list.map(([name, n]) => `FN:1,${name}\nFNDA:${n},${name}\n`).join("")}DA:1,1\nend_of_record\n`
const branches = (...list) => `SF:src/a.x\nFN:1,f\nFNDA:1,f\nDA:1,1\n${list.map((b) => `BRDA:1,${b}\n`).join("")}end_of_record\n`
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

/** One piece: the functions that start on each line, and the branches. */
const piece = (fns, list) => `SF:src/a.x\n${fns.map(([line, name]) => `FN:${line},${name}\nFNDA:1,${name}\n`).join("")}DA:1,1\n${list.map((b) => `BRDA:${b}\n`).join("")}end_of_record\n`
const branchSum = (...pieces) => {
  const root = code()
  collect(root, "one", Object.fromEntries(pieces.map((text, i) => [`${i}.data`, text])))
  const inOneRun = sum(root, "branches")
  // The same in two sources, and in the other order.
  const apart = code()
  pieces.toReversed().forEach((text, i) => collect(apart, ["one", "two"][i], { "1.data": text }))
  assert.deepEqual(sum(apart, "branches"), inOneRun)
  return inOneRun
}

test("branches of two functions on one line never add up above the truth", () => {
  // Each binary has one of the two functions, and its numbers start again: the truth is 2 of 4.
  assert.deepEqual(branchSum(piece([[2, "one"]], ["2,0,0,1", "2,0,1,0"]), piece([[2, "two"]], ["2,0,0,0", "2,0,1,1"])), { hit: 1, total: 2 })
  // The same with functions that nothing names, and with no function at all.
  assert.deepEqual(branchSum(piece([[2, "(anonymous_0)"]], ["2,0,0,1", "2,0,1,0"]), piece([[2, "(anonymous_0)"]], ["2,0,0,0", "2,0,1,1"])), { hit: 1, total: 2 })
  assert.deepEqual(branchSum(piece([], ["2,0,0,1", "2,0,1,0"]), piece([], ["2,0,0,0", "2,0,1,1"])), { hit: 1, total: 2 })
  // One inside the other: only one piece has the inner one, above the branch.
  assert.deepEqual(branchSum(piece([[1, "outer"]], ["3,0,0,1", "3,0,1,0"]), piece([[1, "outer"], [2, "inner"]], ["3,0,0,0", "3,0,1,1"])), { hit: 1, total: 2 })
})

test("branches below two functions of one line never add up above the truth", () => {
  // Each binary has one of the two functions that start on line 2: the truth is 2 of 4.
  assert.deepEqual(branchSum(piece([[2, "one"]], ["3,0,0,1", "3,0,1,0"]), piece([[2, "two"]], ["3,0,0,0", "3,0,1,1"])), { hit: 1, total: 2 })
  assert.deepEqual(branchSum(piece([[2, "one"]], ["3,0,0,1", "3,0,1,0"]), piece([[2, "one"]], ["3,0,0,0", "3,0,1,1"])), { hit: 2, total: 2 })
})

test("branches of one function add up, on its line, below it, and outside every function", () => {
  assert.deepEqual(branchSum(piece([[2, "one"]], ["2,0,0,1", "2,0,1,0"]), piece([[2, "one"]], ["2,0,0,0", "2,0,1,1"])), { hit: 2, total: 2 })
  // Another function elsewhere in the file does not matter.
  assert.deepEqual(branchSum(piece([[1, "other"], [2, "one"]], ["4,0,0,1", "4,0,1,0"]), piece([[2, "one"], [8, "last"], [9, "more"]], ["4,0,0,0", "4,0,1,1"])), { hit: 2, total: 2 })
  assert.deepEqual(branchSum(piece([[5, "one"]], ["1,0,0,1", "1,0,1,0"]), piece([[5, "one"]], ["1,0,0,0", "1,0,1,1"])), { hit: 2, total: 2 })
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
