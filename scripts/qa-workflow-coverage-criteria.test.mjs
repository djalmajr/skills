// The criteria of the journeys and the map that names their tests: every
// problem the command says, the readers of tests, and hostile text.
import assert from "node:assert/strict"
import { renameSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, coverage, project, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const HEAD = "| Criterion | State | Layer | File | Test | Note |\n| --- | --- | --- | --- | --- | --- |\n"
const GOOD = "| C1 | test | unit | `test/a.test.mjs` | `one` |  |"
const settings = (criteria = {}, extra = {}) => ({ version: 1, journeys: { path: "journeys" }, criteria: { map: "map", layers: { unit: "logic", contract: { title: "reads the source", alone: false } }, ...criteria }, ...extra })
const journey = (id, body = "") => `---\nid: ${id}\ngoal: a goal\nstart: a start\nresult: a result\n---\n${body}\n`
const base = {
  "coverage.config.json": settings(),
  "journeys/use.md": journey("use", "- **C1** The first."),
  "test/a.test.mjs": 'test("one", () => {})\ntest("two", () => {})\ntest("again", () => {})\ntest("again", () => {})\ntest.skip("off", () => {})\n',
  "map/use.md": `## use\n\n${HEAD}${GOOD}\n`,
}
const rows = (...lines) => `## use\n\n${HEAD}${lines.join("\n")}\n`
const run = (root, ...args) => {
  const result = coverage(root, ["criteria", "--json", ...args])
  const json = JSON.parse(result.stdout)
  assert.equal(json.exit, result.status)
  return { ...json, status: result.status, said: json.errors.map((e) => `${e.file}:${e.line ?? "-"}: ${e.field}: ${e.message}`) }
}
const states = (result) => Object.fromEntries(result.journeys.flatMap((j) => j.criteria.map((c) => [`${j.id} ${c.id}`, c.state])))

test("a right map is exit 0; gaps and journeys without criteria do not change it", () => {
  const root = project({
    ...base,
    "journeys/use.md": journey("use", "- **C1** The first.\n- **C2** The second.\n- **C3** The third."),
    "journeys/bare.md": journey("bare"),
    "map/use.md": rows(GOOD, "| C2 | test | unit | `test/a.test.mjs` | `two` |  |", "| C2 | gap | unit |  |  | Try it twice. |", "| C3 | gap | contract |  |  | Read the third. |"),
  })
  const result = run(root)
  assert.deepEqual([result.status, result.version, result.said], [0, 1, []])
  assert.deepEqual(result.total, { journeys: 2, criteria: 3, tested: 1, partly: 1, without: 1 })
  assert.deepEqual(states(result), { "use C1": "tested", "use C2": "partly", "use C3": "without" })
  assert.deepEqual(result.journeys[0].criteria[0], { id: "C1", text: "The first.", line: 7, state: "tested", tests: [{ layer: "unit", file: "test/a.test.mjs", test: "one", note: "" }], gaps: [] })
  assert.deepEqual(result.withoutCriteria, ["bare"])
  assert.deepEqual(coverage(root, ["criteria"]).all.trimEnd().split("\n"), [
    "2 journeys, 3 criteria: 1 tested, 1 partly tested, 1 without a test",
    "  use: 3 criteria: 1 tested, 1 partly tested, 1 without a test",
    "journeys without criteria: bare",
  ])
  // Only the gaps, with what each one needs to be closed.
  assert.deepEqual(run(root, "--missing").gaps, [
    { journey: "use", criterion: "C2", text: "The second.", layer: "unit", note: "Try it twice." },
    { journey: "use", criterion: "C3", text: "The third.", layer: "contract", note: "Read the third." },
  ])
  const text = coverage(root, ["criteria", "--missing"]).stdout
  assert.equal(text, "use C2 [unit] The second.\n  missing: Try it twice.\nuse C3 [contract] The third.\n  missing: Read the third.\n")
  const one = run(root, "--journey", "bare")
  assert.deepEqual([one.total.journeys, one.total.criteria, one.withoutCriteria], [1, 0, ["bare"]])
  assert.deepEqual(run(root, "--journey", "bare", "--missing").gaps, [])
})

// One problem in each map or journey, with the place it is said at.
const FIRST = 5 // the line of the first row
const problems = {
  "a heading of a journey that does not exist": [{ "map/other.md": `## ghost\n\n${HEAD}${GOOD}\n` }, "map/other.md:1: ghost: there is no journey with this id"],
  "rows under no heading": [{ "map/other.md": `# use\n\n${HEAD}${GOOD}\n` }, "map/other.md:5: map: these rows are under no heading of a journey"],
  "a criterion the journey does not have": [{ "map/use.md": rows(GOOD, "| C9 | gap | unit |  |  | Later. |") }, `map/use.md:${FIRST + 1}: use C9: the journey use has no criterion "C9"`],
  "a criterion with no line in the map": [{ "journeys/use.md": journey("use", "- **C1** The first.\n- **C2** The second.") }, "journeys/use.md:8: use C2: has no line in map"],
  "a repeated criterion": [{ "journeys/use.md": journey("use", "- **C1** The first.\n\n- **C1** The same number.") }, "journeys/use.md:9: use C1: is already the criterion of line 7"],
  "a line that is almost a criterion": [{ "journeys/use.md": journey("use", "- **C1** The first.\n- **C2:** The second.") }, 'journeys/use.md:8: use: "- **C2:** The second." cannot be read as a criterion'],
  "an unknown state": [{ "map/use.md": rows(GOOD, "| C1 | done | unit | `test/a.test.mjs` | `two` |  |") }, `map/use.md:${FIRST + 1}: use C1: the state is "done"`],
  "an undeclared layer": [{ "map/use.md": rows(GOOD, "| C1 | gap | moon |  |  | Later. |") }, `map/use.md:${FIRST + 1}: use C1: the layer "moon" is not declared`],
  "a gap without a note": [{ "map/use.md": rows(GOOD, "| C1 | gap | unit |  |  |  |") }, `map/use.md:${FIRST + 1}: use C1: a gap needs a note`],
  "a test row without a file": [{ "map/use.md": rows(GOOD, "| C1 | test | unit |  | `two` |  |") }, `map/use.md:${FIRST + 1}: use C1: a row with the state test needs a file`],
  "a test row without a test": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.test.mjs` |  |  |") }, `map/use.md:${FIRST + 1}: use C1: a row with the state test needs a test`],
  "a name that is not a code span": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.test.mjs` | two |  |") }, `map/use.md:${FIRST + 1}: use C1: the test "two" is not a code span`],
  "a file that is not in the project": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/gone.mjs` | `two` |  |") }, `map/use.md:${FIRST + 1}: use C1: the file "test/gone.mjs" is not in the project`],
  "a test that is not in the file": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.test.mjs` | `three` |  |") }, `map/use.md:${FIRST + 1}: use C1: there is no test "three" in test/a.test.mjs`],
  "a test that is there twice": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.test.mjs` | `again` |  |") }, `map/use.md:${FIRST + 1}: use C1: the test "again" is 2 times in test/a.test.mjs`],
  "a test that is skipped": [{ "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.test.mjs` | `off` |  |") }, `map/use.md:${FIRST + 1}: use C1: the test "off" in test/a.test.mjs is skipped`],
  "a file that nothing reads": [{ "test/a.py": "def test_one():\n", "map/use.md": rows(GOOD, "| C1 | test | unit | `test/a.py` | `test_one` |  |") }, `map/use.md:${FIRST + 1}: use C1: test/a.py: nothing here reads the tests of this kind of file`],
  "a row with too few columns": [{ "map/use.md": rows(GOOD, "| C1 | gap | unit | Later. |") }, `map/use.md:${FIRST + 1}: use C1: the row has 4 column(s), and not 6`],
  "a row with a pipe that is not escaped": [{ "map/use.md": rows(GOOD, "| C1 | gap | unit |  |  | this | that |") }, `map/use.md:${FIRST + 1}: use C1: the row has 7 column(s), and not 6`],
  "the same row twice": [{ "map/more.md": rows(GOOD) }, `map/use.md:${FIRST}: use C1: the same row is already in map/more.md:${FIRST}`],
}
for (const [name, [files, said]] of Object.entries(problems)) {
  test(`said, with file and line: ${name}`, () => {
    const root = project({ ...base, ...files })
    const result = run(root)
    assert.equal(result.status, 1)
    assert.equal(result.said.length, 1, result.said.join("\n"))
    assert.ok(result.said[0].startsWith(said), result.said[0])
    assert.notEqual(result.errors[0].fix, "")
    assert.ok(result.total.criteria >= 1) // the counts are still there
    const text = coverage(root, ["criteria"])
    assert.equal(text.status, 1)
    assert.match(text.stdout, /^1 journeys, \d criteria: /)
    assert.ok(text.stderr.startsWith(`FAIL ${said}`), text.stderr)
    assert.match(text.stderr, /\(fix: .+\)\n$/)
  })
}

test("a layer with alone: false needs a gap or a test of another layer", () => {
  const contract = "| C1 | test | contract | `test/a.test.mjs` | `two` |  |"
  const root = project({ ...base, "map/use.md": rows(contract) })
  const only = run(root)
  assert.deepEqual([only.status, only.said, states(only)], [1, [`map/use.md:${FIRST}: use C1: has only tests of contract, and that is not enough alone`], { "use C1": "partly" }])
  write(root, "map/use.md", rows(contract, "| C1 | gap | unit |  |  | Run it. |"))
  assert.deepEqual([run(root).status, states(run(root))], [0, { "use C1": "partly" }])
  write(root, "map/use.md", rows(contract, GOOD))
  assert.deepEqual([run(root).status, states(run(root))], [0, { "use C1": "tested" }])
})

test("a wrong row does not count as a test", () => {
  const root = project({ ...base, "map/use.md": rows("| C1 | test | unit | `test/a.test.mjs` | `three` |  |") })
  assert.deepEqual(states(run(root)), { "use C1": "without" })
})

test("every problem of a journey and of the map is said at once, and the rest is counted", () => {
  const root = project({ ...base, "journeys/broken.md": "---\nid: broken\n---\n- **C1** Something.\n", "map/broken.md": `## broken\n\n${HEAD}| C1 | what | moon |  |  |  |\n` })
  const result = run(root)
  assert.equal(result.status, 1)
  assert.deepEqual(result.said.map((line) => line.split(": ").slice(0, 2).join(": ")), ["journeys/broken.md:-: goal", "journeys/broken.md:-: start", "journeys/broken.md:-: result", "map/broken.md:5: broken C1", "map/broken.md:5: broken C1"])
  assert.deepEqual(states(result), { "broken C1": "without", "use C1": "tested" })
})

test("other tables and code fences are ignored, in the map and in a journey", () => {
  const root = project({
    ...base,
    "journeys/use.md": journey("use", "- **C1** The first.\n\n```markdown\n- **C1** An example.\n- **C7** Another.\n```\n\n1. A step:\n   ~~~\n   - **C8** Inside a list.\n   ~~~"),
    "map/README.md": `# How to write it\n\n## The layers\n\n| Layer | Meaning |\n| --- | --- |\n| unit | logic |\n\n## ghost\n\n\`\`\`markdown\n${HEAD}| C1 | wrong |\n\`\`\`\n\n## notes\n\ntext with a | pipe\n`,
    "map/use.md": `${rows(GOOD)}\n~~~\n| C5 | wrong |\n\`\`\`\n| C6 | wrong |\n~~~\n`,
  })
  assert.deepEqual([run(root).said, states(run(root))], [[], { "use C1": "tested" }])
  // Below the heading of a journey, every table is the map.
  write(root, "map/use.md", `${rows(GOOD)}\n| Layer | Meaning |\n| --- | --- |\n| unit | logic |\n`)
  assert.equal(run(root).said.length, 2)
})

test("a row that cannot be read is said, and never lost", () => {
  const root = project(base)
  const saidOf = (map) => {
    write(root, "map/use.md", map)
    return run(root).said
  }
  // Without the line of dashes, without the first pipe, and after a blank line.
  assert.match(saidOf(`${rows(GOOD)}\n| C1 | gap |\n`).join(), /use\.md:7: use C1: the row has 2 column/)
  assert.match(saidOf(`${rows(GOOD)}\n| one | gap |\n`).join(), /use\.md:7: use one: /)
  assert.match(saidOf(`${rows(GOOD)}C1 | gap\n`).join(), /use\.md:6: use C1: the row has 2 column/)
  assert.deepEqual(saidOf(`## use\n\n${GOOD}\n`), [])
  assert.deepEqual(saidOf(`use\n---\n\n${HEAD}${GOOD}\n`), []) // the other form of the same heading
  assert.match(saidOf(`${rows(GOOD)}\n\`\`\`\n| C1 | gap |\n`).join(), /use\.md:7: map: a code fence opens here and never closes/)
  write(root, "journeys/use.md", journey("use", "- **C1** The first.\n```\n- **C2** The second."))
  assert.match(saidOf(rows(GOOD)).join(), /journeys\/use\.md:8: use: a code fence opens here and never closes/)
})

test("a journey with several levels of headings keeps its table, and the columns have any name", () => {
  const root = project({ ...base, "map/use.md": `## \`use\` ##\n\n### Unidade\n\n| Critério | Estado | Camada | Arquivo | Teste | Nota |\n|:--|---|---|---|---|--:|\n${GOOD}\n` })
  assert.deepEqual([run(root).said, states(run(root))], [[], { "use C1": "tested" }])
})

test("CRLF, a byte order mark, and names with special characters", () => {
  const crlf = (text) => `\uFEFF${text.replaceAll("\n", "\r\n")}`
  const names = ["a | b", "(a+)+$ [x] .* \\\\d", "with `ticks` inside", "$& é \"quoted\""]
  const cell = (name) => (name.includes("`") ? `\`\` ${name} \`\`` : `\`${name}\``).replaceAll("|", "\\|")
  const root = project({
    ...base,
    "journeys/use.md": crlf(journey("use", names.map((_, i) => `- **C${i + 1}** Number ${i + 1}.`).join("\n"))),
    "test/b.test.mjs": crlf(names.map((name) => `test('${name}', () => {})\n`).join("")),
    "map/use.md": crlf(rows(...names.map((name, i) => `| C${i + 1} | test | unit | \`test/b.test.mjs\` | ${cell(name)} |  |`))),
  })
  const result = run(root)
  assert.deepEqual(result.said, [])
  assert.deepEqual(result.journeys[0].criteria.map((c) => c.tests[0].test), names)
  assert.equal(result.journeys[0].criteria[0].line, 7)
})

test("a file of the map never leaves its root", () => {
  const root = project({ ...base, "inner/x.test.mjs": 'test("one", () => {})\n' })
  write(join(root, ".."), "outside/x.test.mjs", 'test("one", () => {})\n')
  const saidOf = (file) => {
    write(root, "map/use.md", rows(`| C1 | test | unit | \`${file}\` | \`one\` |  |`))
    return run(root).said.join("\n")
  }
  assert.equal(saidOf("inner/x.test.mjs"), "")
  for (const file of ["../outside/x.test.mjs", "inner/../../outside/x.test.mjs", join(root, "inner/x.test.mjs"), "app:../outside/x.test.mjs"]) assert.match(saidOf(file), /must be a path relative to its root, without "\.\."/, file)
  assert.match(saidOf("other:inner/x.test.mjs"), /root "other" is not declared in roots/)
  // Git still lists the file, but its folder is now a link to another place.
  renameSync(join(root, "inner"), join(root, "../moved"))
  symlinkSync(join(root, "../outside"), join(root, "inner"))
  assert.match(saidOf("inner/x.test.mjs"), /is not in the project/)
  write(root, ".gitignore", "test\n")
  write(root, "test/ignored.test.mjs", 'test("one", () => {})\n')
  assert.match(saidOf("test/ignored.test.mjs"), /is not in the project/)
})

test("a folder of the map that is a link to another place is not read", () => {
  const root = project({ ...base, "map/more/x.md": `## ghost\n\n${HEAD}${GOOD}\n` })
  assert.match(run(root).said.join(), /^map\/more\/x\.md:1: ghost: /)
  renameSync(join(root, "map/more"), join(root, "../more"))
  symlinkSync(join(root, "../more"), join(root, "map/more"))
  assert.deepEqual(run(root).said, [])
})

test("a file of another root is named with its root", () => {
  const root = project({ ...base, "coverage.config.json": settings({}, { roots: { app: { path: "." }, core: { path: "core" } } }), "core/a.test.ts": 'it("one", () => {})\n', "map/use.md": rows("| C1 | test | unit | `core:a.test.ts` | `one` |  |") })
  assert.deepEqual([run(root).said, states(run(root))], [[], { "use C1": "tested" }])
})

test("very long lines are read in a short time", () => {
  const long = 400_000
  const root = project({
    ...base,
    "journeys/use.md": journey("use", `- **C1** ${"word ".repeat(long / 5)}\n${" ".repeat(long)}x\n${"#".repeat(long)}\n${"- ".repeat(long / 2)}\n${"> ".repeat(long / 2)}\n${"<!-- -->`".repeat(long / 9)}\n${"`".repeat(long)}`),
    "map/notes.md": `${"|".repeat(long)}\n${"-".repeat(long)}x\n## ${"# ".repeat(long / 2)}\n${"`".repeat(long)}a`,
    "test/a.test.mjs": `${"\\'".repeat(long / 2)}\n${"test<".repeat(long / 5)}\n${"(".repeat(long / 2)}${"]".repeat(long / 2)}\n${"/[".repeat(long / 2)}\n${"`${".repeat(long / 3)}\n`,
    "test/b.test.mjs": `const data = "${"x".repeat(long)}"\ntest("one", () => {})\n`,
    "map/use.md": rows("| C1 | test | unit | `test/b.test.mjs` | `one` |  |", "| C1 | test | unit | `test/a.test.mjs` | `one` |  |"),
  })
  const began = Date.now()
  const result = run(root)
  assert.ok(Date.now() - began < 20_000, `it took ${Date.now() - began} ms`)
  assert.match(result.said.join("\n"), /there is no test "one" in test\/a\.test\.mjs/)
  assert.equal(states(result)["use C1"], "partly")
})

test("what is inside a comment is not read, in the map and in a journey", () => {
  const two = "| C2 | test | unit | `test/a.test.mjs` | `two` |  |"
  const root = project({ ...base, "journeys/use.md": journey("use", "- **C1** The <!-- old --> first.\n<!-- - **C7** On one line. -->\n<!--\n- **C8** Below it.\n\n- **C9** After a blank line.\n-->\n- **C2** The `<!--` second.\n- **C3** The \\<!-- third.") })
  const saidOf = (map) => {
    write(root, "map/use.md", map)
    return run(root)
  }
  const gap = "| C3 | gap | unit |  |  | A note with `<!--` in it. |"
  const all = saidOf(rows(GOOD, two, gap))
  assert.deepEqual([all.said, all.journeys[0].criteria.map((c) => [c.id, c.text])], [[], [["C1", "The  first."], ["C2", "The `<!--` second."], ["C3", "The \\<!-- third."]]])
  // A row that is hidden is no row: directly below the mark, after a blank line, and on one line.
  for (const hidden of [`<!--\n${two}\n-->`, `<!--\n\n${two}\n\n-->`, `<!-- ${two} -->`, `<!-- a\n\n## ghost\n\n${HEAD}${two}\n--> <!-- b -->`]) {
    assert.deepEqual(saidOf(`${rows(GOOD, gap)}\n${hidden}\n`).said, ["journeys/use.md:14: use C2: has no line in map"], hidden)
  }
  assert.match(saidOf(rows(GOOD, two, "| C3 | gap | unit |  |  | <!-- later --> |")).said.join(), /use C3: a gap needs a note/)
})

test("a comment that never closes, or that hides less than it seems to, is said", () => {
  const root = project(base)
  const saidOf = (body) => {
    write(root, "journeys/use.md", journey("use", body))
    return run(root).said.join("\n")
  }
  assert.match(saidOf("- **C1** The first.\n\n<!-- old\n\n- **C2** The second."), /^journeys\/use\.md:9: use: a comment opens here and never closes, and there are criteria there$/)
  assert.equal(saidOf("- **C1** The first.\n\n<!-- old\n\nJust a text with C2."), "")
  // After other text it is part of a paragraph, which ends where a list starts.
  assert.match(saidOf("- **C1** The first.\n\nOld: <!--\n- **C2** The second.\n-->"), /^journeys\/use\.md:9: use: a comment opens here after other text, so Markdown still shows/)
  assert.equal(saidOf("- **C1** The first.\n\nOld: <!--\n**C2** The second.\n-->"), "")
  write(root, "journeys/use.md", base["journeys/use.md"])
  write(root, "map/use.md", `${rows(GOOD)}\n<!--\n${GOOD}\n`)
  assert.match(run(root).said.join(), /^map\/use\.md:7: map: a comment opens here and never closes, and there are rows there$/)
})

test("a heading and a code fence also end a comment that opens after other text", () => {
  const root = project({ ...base, "journeys/more.md": journey("more") })
  const inJourney = (body) => {
    write(root, "journeys/use.md", journey("use", `- **C1** The first.\n\nOld: <!--\n${body}\n-->`))
    return run(root).said
  }
  const visible = "a comment opens here after other text, so Markdown still shows what is below it"
  assert.deepEqual(inJourney("## A title\n**C2** Two."), [`journeys/use.md:9: use: ${visible}, and there are criteria there`])
  // In the fence it is code. Below the fence it is not.
  for (const code of ["```\n- **C2** Two.\n```", "\n~~~ md\n- **C2** Two.\n```\n- **C3** Three.\n~~~", "## A title"]) assert.deepEqual(inJourney(code), [], code)
  assert.deepEqual(inJourney("```\ncode\n```\n**C2** Two."), [`journeys/use.md:9: use: ${visible}, and there are criteria there`])
  write(root, "journeys/use.md", base["journeys/use.md"])
  const inMap = (hidden) => {
    write(root, "map/use.md", `${rows(GOOD)}\n${hidden}\n`)
    return run(root).said
  }
  assert.deepEqual(inMap("Old: <!--\n## more\n-->"), [`map/use.md:7: map: ${visible}, and there is a heading there`])
  for (const nothing of ["<!--\n## more\n-->", "Old: <!--\n#hash\n-->", "Old: <!--\n```\n## more\n```\n-->", "<!--\n## more"]) assert.deepEqual(inMap(nothing), [], nothing)
})

test("another mark at the same level starts another list", () => {
  const root = project(base)
  const saidOf = (body) => {
    write(root, "journeys/use.md", journey("use", body))
    return run(root).said
  }
  const [dash, star, plus, dot, paren] = ["-", "*", "+", "1.", "1)"]
  for (const [one, two] of [[dash, star], [dash, plus], [dash, dot], [star, dash], [plus, paren]]) assert.deepEqual(saidOf(`${one} **C1** The first.\n${two} C2 is opened first.`), [], `${one} ${two}`)
  assert.deepEqual(saidOf("- **C1** The first.\n\n1. C2 is opened first.\n2. C3 is next."), [])
  // The marks of the lists inside an item do not end the list of the item.
  for (const inside of ["  * one\n  + two", "  1. one\n     - deeper\n  1) two", "    * one"]) assert.match(saidOf(`- **C1** The first.\n${inside}\n- C2 Two.`).join(), /^journeys\/use\.md:\d+: use: "- C2 Two\." cannot be read/, inside)
})

test("what a comment leaves on its lines, spaces as code, and ./ after a root", () => {
  const root = project(base)
  const saidOf = (body) => {
    write(root, "journeys/use.md", journey("use", `- **C1** The first.\n${body}`))
    return run(root).said
  }
  const read = (line) => [`journeys/use.md:${line}: use C2: has no line in map`]
  assert.deepEqual(saidOf("<!--\nold\n--> - **C2** Two."), read(10)) // what follows the end of a long comment
  assert.deepEqual(saidOf("<!-->\n- **C2** Two.\n<!-- x -->"), read(9)) // <!--> is a whole comment
  assert.deepEqual(saidOf("\nOld: <!--\n\n--> - **C2** Two."), read(11)) // and it is not inside
  for (const [line, body] of [[9, "## Example\n    - **C2** Two."], [11, "\ntext\n\n\t- **C2** Two."], [11, "\ntext\n\n  \t- **C2** Two."]]) assert.deepEqual(saidOf(body), [`journeys/use.md:${line}: use: "- **C2** Two." starts with four spaces or more, and Markdown shows it as code`], body)
  assert.deepEqual(saidOf("\ntext\n\n   - **C2** Two."), read(11)) // three are not enough
  write(root, "journeys/use.md", base["journeys/use.md"])
  write(root, "map/use.md", `${rows(GOOD)}\nOld: <!--\n\nC2 --> a | b\n`) // the pipe is not inside
  assert.deepEqual(run(root).said, [])
  write(root, "map/use.md", rows("| C1 | test | unit | `app:./test/a.test.mjs` | `one` |  |"))
  assert.deepEqual(run(root).said, [`map/use.md:${FIRST}: use C1: the file "app:./test/a.test.mjs" starts with ./`])
})

test("a line that looks like a criterion and is not read as one is said", () => {
  const root = project(base)
  const saidOf = (body) => {
    write(root, "journeys/use.md", journey("use", body))
    return run(root).said
  }
  const line = "- **C1** The first."
  for (const almost of ["> - **C2** Two.", "**C2** Two.", "- **c2** Two.", "1. **C2** Two.", "- [ ] **C2** Two.", "- __C2__ Two.", "• **C2** Two.", "- **C2**", "### **C2** Two.", "### C2: two", "| **C2** | Two. |"]) {
    assert.deepEqual(saidOf(`${line}\n\ntext\n\n${almost}`), [`journeys/use.md:11: use: ${JSON.stringify(almost)} cannot be read as a criterion`], almost)
  }
  // Without the bold marks, only beside a criterion: next to it, above it, or with other items between.
  for (const body of [`${line}\n- C2 Two.`, `- C2 Two.\n${line}`, `${line}\n- another item\n\n- C2 Two.`, `${line}\n  - nested\n- \`C2\` Two.`, `${line}\n<!-- note -->\n - C2 Two.`]) assert.match(saidOf(body).join(), /^journeys\/use\.md:\d+: use: "- .?C2.? Two\." cannot be read as a criterion$/, body)
  // Common sentences, and what is about a criterion that is there.
  for (const prose of ["As C2 says, wait.", "C2 is a cell.", "- C2 is a cell.", "- the cell C2", "**C4ISR** is a system.", "- **Cell C2** is empty.", "## C4 model", "### C1: details", "| C2 | a cell |\n| --- | --- |\n| C3 | another |"]) assert.deepEqual(saidOf(`${line}\n  - C3 is nested, and speaks of the first.\n\ntext\n\n${prose}`), [], prose)
})

test("a row or a heading that Markdown shows in another way is said, or read", () => {
  const root = project({ ...base, "journeys/more.md": journey("more") })
  const saidOf = (map) => {
    write(root, "map/use.md", map)
    return run(root).said
  }
  const quote = (text) => text.replace(/^/gm, "> ")
  assert.deepEqual(saidOf(quote(rows(GOOD))), [])
  assert.deepEqual(saidOf(`## more\n\n${quote(rows(GOOD))}`), []) // the heading in the quote counts
  assert.deepEqual(saidOf(`${rows(GOOD)}\n### more\n\n${HEAD}| C1 | gap | unit |  |  | Later. |\n`), ["map/use.md:7: more: the heading of a journey in the map has two #"])
  const spaces = (text) => text.replace(/^(?=.)/gm, "    ")
  assert.deepEqual(saidOf(`${rows(GOOD)}\n${spaces(HEAD + GOOD)}\n`), ["map/use.md:9: map: this row starts with four spaces or more, and Markdown shows it as code"])
  assert.deepEqual(saidOf(`## use\n\n- a list\n\n${spaces(HEAD + GOOD)}\n`), []) // part of the item
  write(root, "journeys/use.md", journey("use", "- **C1** The first.\n\ntext\n\n    - **C2** An example.\n"))
  assert.match(saidOf(rows(GOOD)).join(), /^journeys\/use\.md:11: use: "- \*\*C2\*\* An example\." starts with four spaces or more/)
})

test("a gap may name a file and a test: both must exist, and the test may be skipped", () => {
  const root = project(base)
  const saidOf = (file, name) => {
    write(root, "map/use.md", rows(GOOD, `| C1 | gap | unit | ${file} | ${name} | Later. |`))
    return run(root).said.join()
  }
  assert.equal(saidOf("`test/a.test.mjs`", "`off`"), "")
  assert.match(saidOf("`test/a.test.mjs`", "`three`"), /there is no test "three"/)
  assert.match(saidOf("`test/gone.mjs`", ""), /is not in the project/)
})

test("--missing on a wrong map is exit 1, with its problems", () => {
  const root = project({ ...base, "map/use.md": rows(GOOD, "| C1 | gap | moon |  |  | Later. |") })
  const result = run(root, "--missing")
  assert.deepEqual([result.status, result.said.length], [1, 1])
  const text = coverage(root, ["criteria", "--missing"])
  assert.equal(text.status, 1)
  assert.match(text.stderr, /^FAIL map\/use\.md:6/)
})

test("an unknown journey is exit 2, with what was found wrong", () => {
  const root = project({ ...base, "journeys/broken.md": "---\nid: Broken\ngoal: g\nstart: s\nresult: r\n---\n" })
  const text = coverage(root, ["criteria", "--journey", "Broken"])
  assert.equal(text.status, 2)
  assert.match(text.stderr, /^FAIL journeys\/broken\.md: id: must be kebab-case .*\nno journey Broken; use one of: use\nUsage: /)
  const json = run(root, "--journey", "Broken")
  assert.deepEqual([json.status, json.errors.map((e) => e.file)], [2, ["(arguments)", "journeys/broken.md"]])
})

test("a path that starts with ./ is refused, and the message says it", () => {
  const root = project({ ...base, "map/use.md": rows("| C1 | test | unit | `./test/a.test.mjs` | `one` |  |") })
  assert.deepEqual(run(root).said, [`map/use.md:${FIRST}: use C1: the file "./test/a.test.mjs" starts with ./`])
})

test("a criterion inside the header is not read", () => {
  const root = project({ ...base, "journeys/use.md": base["journeys/use.md"].replace("goal:", "- **C5** In the header.\ngoal:") })
  assert.deepEqual([run(root).said, states(run(root))], [[], { "use C1": "tested" }])
})

// ---- readers ----

/** What each name says when a row asks for it: "" is a test that runs. */
function answers(file, source, names, criteria = {}) {
  const span = (name) => `\`${name.replaceAll("|", "\\|")}\``
  const root = project({
    ...base,
    "coverage.config.json": settings(criteria),
    [file]: source,
    "journeys/use.md": journey("use", names.map((name, i) => `- **C${i + 1}** ${name}.`).join("\n")),
    "map/use.md": rows(...names.map((name, i) => `| C${i + 1} | test | unit | \`${file}\` | ${span(name)} |  |`)),
  })
  const { errors } = run(root)
  return Object.fromEntries(names.map((name, i) => {
    const said = errors.find((e) => e.field === `use C${i + 1}`)?.message ?? ""
    return [name, said === "" ? "runs" : /is skipped$/.test(said) ? "skipped" : /^there is no test/.test(said) ? "absent" : said]
  }))
}

test("JavaScript and TypeScript: what is a test, what is skipped, and what only looks like one", () => {
  const source = `
// test("commented", () => {})
/* a block
it("in a block", () => {})
*/
const text = 'test("in a text", () => {})'
const template = \`it("in a template") \${/["\`]/.test("a pattern") ? \`it("nested")\` : "}"} it("after the hole")\`
test("double", () => {})
it('single', () => {})
propTest(\`template\`, () => {})
test(
  "next line", // a note
  { timeout: 1 },
  () => {})
test.only("only", () => {})
test.concurrent.each([[1, "(a)"], [2, "b"]])("each %s", () => {})
test.each\`a | b\`("each of a template", () => {})
test.each<{ a: () => void }>([])("typed", () => {})
test.skipIf(slow)("on a condition", () => {})
test("option false", { skip: false }, () => {})
test("option elsewhere", { retry: { skip: true } }, () => {})
test.skip("skip", () => {})
test.todo("todo")
test("option", { skip: true }, () => {})
test("reason", { timeout: 1, skip: "later" }, () => {})
describe("group", () => { it("in a group", () => {}) })
describe.skip("group off", () => { describe("deeper", () => { it("in a skipped group", () => {}) }) })
test.describe("title of a group", () => {})
test.step("a step", () => {})
suite("off by option", { skip: true }, () => { it("in a group off by option", () => {}) })
const link = <p>Don't <a href="x">stop</a> / </p>
it("after markup", () => {})
helper.test("a method", () => {})
test("made of " + "pieces", () => {})
`
  assert.deepEqual(answers("test/shapes.test.tsx", source, ["double", "single", "template", "next line", "only", "each %s", "each of a template", "typed", "on a condition", "option false", "option elsewhere", "in a group", "after markup", "skip", "todo", "option", "reason", "in a skipped group", "in a group off by option", "commented", "in a block", "in a text", "in a template", "nested", "after the hole", "a pattern", "title of a group", "a step", "a method", "made of "]), {
    double: "runs", single: "runs", template: "runs", "next line": "runs", only: "runs", "each %s": "runs", "each of a template": "runs", typed: "runs", "on a condition": "runs", "option false": "runs", "option elsewhere": "runs", "in a group": "runs", "after markup": "runs",
    skip: "skipped", todo: "skipped", option: "skipped", reason: "skipped", "in a skipped group": "skipped", "in a group off by option": "skipped",
    commented: "absent", "in a block": "absent", "in a text": "absent", "in a template": "absent", nested: "absent", "after the hole": "absent", "a pattern": "absent", "title of a group": "absent", "a step": "absent", "a method": "absent", "made of ": "absent",
  })
})

test("Tear: the id of the test, and no other id", () => {
  const source = `import { test } from "@anomaly/tear"
// export default test({ id: "commented" })
const other = { id: "of an object" }
export default test<{ kind: "a" }, State, { store: typeof storeHost }>({
  name: "a name",
  id: "late-answer",
  actions: () => [{ id: "of an action" }],
})
`
  const expected = { "late-answer": "runs", commented: "absent", "of an object": "absent", "of an action": "absent", "a name": "absent" }
  for (const file of ["races/late.tear.ts", "races/late.tear.tsx", "races/late.system.ts"]) assert.deepEqual(answers(file, source, Object.keys(expected)), expected, file)
})

test("Rust: the functions below #[test] and #[tokio::test]", () => {
  const source = `/* outer /* #[test] fn nested() {} */ #[test] fn commented() {} */
const RAW: &str = r#"a " #[test] fn in_raw() {}"#;
struct Life<'a>(&'a str);
#[test]
fn plain() { let quote = '"'; }
#[tokio::test(flavor = "multi_thread")]
async fn with_runtime() {}
#[test]
#[ignore = "slow ]"]
fn ignored() {}
#[ignore]
#[test]
pub(crate) fn ignored_first() {}
#[inline]
fn helper() {}
mod inner { #[test] fn deep() {} }
`
  assert.deepEqual(answers("src/lib.rs", source, ["plain", "with_runtime", "deep", "ignored", "ignored_first", "helper", "nested", "commented", "in_raw"]), { plain: "runs", with_runtime: "runs", deep: "runs", ignored: "skipped", ignored_first: "skipped", helper: "absent", nested: "absent", commented: "absent", in_raw: "absent" })
})

test("Go: the functions that go test runs", () => {
  const source = `package sample

const raw = \`
func TestInRaw(t *testing.T) {}
\`
// func TestCommented(t *testing.T) {}
func TestPlain(t *testing.T) { _ = '"' }
func FuzzIt(f *testing.F) {}
func Testify(t *testing.T) {}
func TestHelper(a int) {}
func TestMain(m *testing.M) {}
func (box) TestMethod(t *testing.T) {}
func ExampleShown() {
	fmt.Println("a")
	// Output: a
}
func ExampleSilent() {
	fmt.Println("a")
}
func ExampleLater() {
	// a note
	// Output: a
}
`
  assert.deepEqual(answers("a_test.go", source, ["TestPlain", "FuzzIt", "ExampleShown", "ExampleSilent", "ExampleLater", "TestInRaw", "TestCommented", "Testify", "TestHelper", "TestMain", "TestMethod"]), { TestPlain: "runs", FuzzIt: "runs", ExampleShown: "runs", ExampleSilent: "skipped", ExampleLater: "skipped", TestInRaw: "absent", TestCommented: "absent", Testify: "absent", TestHelper: "absent", TestMain: "absent", TestMethod: "absent" })
  assert.match(answers("a.go", source, ["TestPlain"]).TestPlain, /nothing here reads/) // go test does not read it
})

test("a reader of the project reads other files, and wins over a built-in one", () => {
  const python = { files: "**/*.py", pattern: "^(?<skip>@skip\\s+)?def (?<name>test_\\w+)" }
  assert.deepEqual(answers("test/a.py", "def test_one():\n  pass\n@skip\ndef test_two():\n", ["test_one", "test_two", "test_three"], { tests: [python] }), { test_one: "runs", test_two: "skipped", test_three: "absent" })
  const mine = { files: ["lib/**", "test/*.mjs"], pattern: "^check (?<name>.+)$" }
  assert.deepEqual(answers("test/c.mjs", 'check mine\r\ntest("theirs", () => {})\r\n', ["mine", "theirs"], { tests: [python, mine] }), { mine: "runs", theirs: "absent" })
})

test("a pattern that matches an empty text ends, and one that takes too long is a problem", () => {
  assert.deepEqual(answers("test/a.py", "abc\n", ["abc"], { tests: [{ files: "**/*.py", pattern: "(?<name>[a-z]*)" }] }), { abc: "runs" })
  const began = Date.now()
  const slow = answers("test/a.py", `${"a".repeat(60)}!\n`, ["abc"], { tests: [{ files: "**/*.py", pattern: "^(?<name>(a+)+)$" }] })
  assert.match(slow.abc, /the pattern of criteria\.tests\[0\] took more than 2 seconds on this file/)
  assert.ok(Date.now() - began < 20_000)
})

test("a source where something never closes: the problem of a test that is not found says the line", () => {
  const cases = [
    ["test/a.test.tsx", 'test("above", () => {})\nconst a = <p>src/*.ts</p>\ntest("below", () => {})\n', "comment"],
    ["test/a.test.tsx", 'test("above", () => {})\nconst a = <p>use `cmd</p>\ntest("below", () => {})\n', "template"],
    ["test/a.test.ts", 'test("above", () => {})\nconst a = `x ${ {\ntest("below", () => {})\n', "template"],
    ["src/lib.rs", '#[test] fn above() {}\nconst A: &str = "x;\n#[test] fn below() {}\n', "text"],
    ["src/lib.rs", '#[test] fn above() {}\nconst A: &str = r#"x";\n#[test] fn below() {}\n', "text"],
    ["a_test.go", "func TestAbove(t *testing.T) {}\nconst a = `x\nfunc TestBelow(t *testing.T) {}\n", "text"],
  ]
  for (const [file, source, what] of cases) {
    const [above, below] = file.endsWith(".go") ? ["TestAbove", "TestBelow"] : ["above", "below"]
    const root = project({ ...base, [file]: source, "map/use.md": rows(GOOD, ...[above, below].map((name) => `| C1 | test | unit | \`${file}\` | \`${name}\` |  |`)) })
    assert.deepEqual(run(root).said, [`map/use.md:7: use C1: there is no test "${below}" in ${file}: a ${what} opens on line 2 and never closes, so nothing below it was read`], source)
  }
})

test("a slash inside [] does not end a regular expression, and test.skip of Tear is skipped", () => {
  assert.deepEqual(answers("test/a.test.mjs", 'const a = /[/`]/\ntest("after", () => {})\n', ["after"]), { after: "runs" })
  assert.deepEqual(answers("a.tear.ts", 'export default test.skip({ id: "off" })\n', ["off"]), { off: "skipped" })
})

test("the files of a reader have a time limit too", () => {
  const name = `${"a".repeat(120)}.x`
  const began = Date.now()
  const slow = answers(`test/${name}`, "check one\n", ["one"], { tests: [{ files: `test/${"*a".repeat(13)}*.y`, pattern: "(?<name>one)" }] })
  assert.ok(Date.now() - began < 20_000)
  assert.match(slow.one, /the files of criteria\.tests\[0\] took more than 2 seconds on this file/)
})

test("wrong usage is exit 2: no criteria in the configuration, an unknown journey, an unknown option", () => {
  const root = project(base)
  const wrong = (...args) => {
    const result = coverage(root, args)
    assert.equal(result.status, 2, result.all)
    return result.stderr
  }
  assert.match(wrong("criteria", "--journey", "nope"), /no journey nope; use one of: use/)
  assert.match(wrong("criteria", "--persona", "x"), /unknown argument of criteria: --persona/)
  for (const name of ["run", "report", "record"]) assert.match(wrong(name), new RegExp(`coverage\\.config\\.json only has criteria, so there is nothing to ${name}`))
  write(root, "coverage.config.json", { version: 1, surfaces: { command: { list: { items: ["one"] } } }, sources: { tests: { command: ["node"], surfaces: ["command"] } }, journeys: { path: "journeys" } })
  assert.match(wrong("criteria"), /coverage\.config\.json has no criteria/)
})

test("a journey that names surfaces is right when the configuration only has criteria", () => {
  const root = project({ ...base, "journeys/use.md": "---\nid: use\ngoal: g\nstart: s\nresult: r\nsurfaces: [command:add]\nno_surfaces: [screen]\n---\n- **C1** The first.\n" })
  assert.deepEqual(run(root).said, [])
  write(root, "coverage.config.json", settings({}, { surfaces: { command: { list: { items: ["add"] } } }, sources: { tests: { command: ["node"], surfaces: ["command"] } } }))
  assert.match(run(root).said.join(), /no_surfaces: surface "screen" is not declared/)
})
