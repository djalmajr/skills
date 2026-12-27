import assert from "node:assert/strict"
import { existsSync, readFileSync, symlinkSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, coverage, project, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const minimal = (extra = {}, source = {}) => ({
  version: 1,
  surfaces: { command: { list: { items: ["one", "two"] } } },
  sources: { tests: { command: ["node", "suite.mjs"], surfaces: ["command"], ...source } },
  ...extra,
})
const suite = 'import { used } from "./tools/coverage/report-surface.mjs"\nused("command", "one")\n'
const errorsOf = (root) => {
  const result = coverage(root, ["report", "--json"])
  assert.equal(result.status, 1)
  return Object.fromEntries(JSON.parse(result.stdout).errors.map((e) => [e.field, e.message]))
}

test("every wrong field has one message, all at once", () => {
  const root = project({
    "coverage.config.json": {
      version: 2,
      extra: 1,
      data: "../out",
      records: "/etc",
      roots: { app: { path: "." }, gone: { path: "../nowhere" }, project: { path: "." } },
      platforms: {
        Web: { format: "lcov", files: ["src/**"] },
        web: { format: "cobertura", files: ["../src/**"], root: "other", paths: { "/x/": "../../etc" } },
        dark: { format: "none", files: ["firmware/**"] },
      },
      surfaces: {
        a: { list: { items: [], command: ["x"] }, outcomes: [], match: "regex" },
        b: { list: { command: "list; rm -rf /" } },
        c: { list: { files: ["x"], pattern: "(no group)" }, report: { files: "x.log", pattern: "(" } },
      },
      notMeasured: [{ platform: "web" }, { platform: "web", surface: "a", reason: "both" }, { surface: "nothing", reason: "x" }],
      sources: {
        both: { command: ["x"], manual: "y", surfaces: ["a"] },
        shell: { command: "npm test && curl x", surfaces: ["a"], cwd: "../..", env: { "BAD NAME": "x", N: 1 }, requires: ["/abs"], optional: "yes" },
        mixed: { command: ["x"], inputs: [{ platform: "web", format: "go", files: "../../x" }, { platform: "none", files: "x" }] },
        nothing: { command: ["x"] },
      },
      journeys: { path: "../flows", roles: ["admin"] },
    },
  })
  const fields = Object.keys(errorsOf(root))
  for (const field of [
    "version", "extra", "data", "records", "roots.gone.path", "roots.project", "platforms.Web", "platforms.web.format", "platforms.web.files[0]", "platforms.web.root", "platforms.web.paths./x/", "platforms.dark.format",
    "surfaces.a.list", "surfaces.a.outcomes", "surfaces.a.match", "surfaces.b.list.command", "surfaces.c.list.pattern", "surfaces.c.report.pattern",
    "notMeasured[0].reason", "notMeasured[1]", "notMeasured[2].surface",
    "sources.both", "sources.shell.command", "sources.shell.cwd", "sources.shell.env.BAD NAME", "sources.shell.env.N", "sources.shell.requires", "sources.shell.optional", "sources.mixed.inputs[0].files", "sources.mixed.inputs[0].format", "sources.mixed.inputs[1].platform", "sources.nothing",
    "journeys.path", "journeys.roles",
  ]) assert.ok(fields.includes(field), `${field} is not said; said: ${fields.join(", ")}`)
  const { stderr, status } = coverage(root, ["run"])
  assert.equal(status, 1)
  assert.equal(stderr.trim().split("\n").length, fields.length)
})

test("no shell reads a command: its characters reach the program as they are", () => {
  const args = ["a; touch pwned", "$(touch pwned)", "`touch pwned`", "&& touch pwned", "*", "é ü"]
  const root = project({ "suite.mjs": `${suite}import { writeFileSync } from "node:fs"\nwriteFileSync("args.json", JSON.stringify(process.argv.slice(2)))\n`, "coverage.config.json": minimal({}, { command: ["node", "suite.mjs", ...args] }) })
  const result = coverage(root, ["run"])
  assert.equal(result.status, 0, result.all)
  assert.deepEqual(JSON.parse(readFileSync(join(root, "args.json"), "utf8")), args)
  assert.equal(existsSync(join(root, "pwned")), false)
})

test("a folder that is a link out of the project is refused", () => {
  const root = project({ "suite.mjs": suite, "coverage.config.json": minimal({ data: "runs" }) })
  mkdirSync(join(root, "../outside"))
  symlinkSync(join(root, "../outside"), join(root, "runs"))
  assert.match(errorsOf(root).data, /inside the folder of the configuration/)
})

test("a source that collected nothing fails, and is named by the run and by the report", () => {
  const root = project({ "suite.mjs": "", "coverage.config.json": minimal() })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /^FAIL tests: it recorded nothing of command$/m)
  const result = report(root)
  assert.equal(result.status, 3)
  assert.match(result.warnings.join(), /tests: run .* it recorded nothing of command/)
  assert.deepEqual(result.total["surface:command"].sources.tests.numbers.used, { hit: null, total: null, why: "it collected nothing" })
})

test("counters that are all zero are nothing collected, and not 0%", () => {
  const root = project({
    "src/a.x": "one\ntwo\n",
    "suite.mjs": 'import { writeFileSync } from "node:fs"\nwriteFileSync(`${process.env.COVERAGE_DIR}/a.lcov`, "SF:src/a.x\\nDA:1,0\\nend_of_record\\n")\n',
    "coverage.config.json": { version: 1, platforms: { code: { format: "lcov", files: ["src/**"] } }, sources: { tests: { command: ["node", "suite.mjs"], inputs: [{ platform: "code", files: "*.lcov" }] } } },
  })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /FAIL tests: it collected nothing of code: every counter in \*\.lcov is zero/)
})

test("an absent program fails a required source, and only says it of an optional one", () => {
  const two = { tests: { command: ["node", "suite.mjs"], surfaces: ["command"] }, gone: { command: ["no-such-program"], surfaces: ["command"], optional: true } }
  const root = project({ "suite.mjs": `${suite}console.log("the output of the suite")\n`, "coverage.config.json": minimal({ sources: two }) })
  const run = coverage(root, ["run", "--json"])
  assert.equal(run.status, 0)
  const { sources } = JSON.parse(run.stdout) // the suite printed on the other output
  assert.match(run.stderr, /the output of the suite/)
  assert.deepEqual(sources.map((s) => [s.source, s.state]), [["tests", "measured"], ["gone", "absent"]])
  const result = report(root)
  assert.equal(result.status, 0)
  assert.deepEqual(result.sources.map((s) => [s.name, s.here]), [["tests", true], ["gone", false]])
  assert.match(coverage(root, ["report"]).stdout, /gone \(optional\): never measured/)
  write(root, "coverage.config.json", minimal({ sources: { ...two, gone: { ...two.gone, optional: false } } }))
  const required = coverage(root, ["run"])
  assert.equal(required.status, 1)
  assert.match(required.stderr, /FAIL gone: no-such-program is not here/)
  assert.equal(report(root).status, 3)
})

test("an optional source that is present and collects nothing is still a failure", () => {
  const root = project({ "suite.mjs": "", "coverage.config.json": minimal({}, { optional: true }) })
  assert.equal(coverage(root, ["run"]).status, 1)
})

test("a command that fails keeps what it measured, and the run is a failure", () => {
  const root = project({ "suite.mjs": `${suite}process.exitCode = 7\n`, "coverage.config.json": minimal() })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /FAIL tests: its command exited with 7/)
  const result = report(root)
  assert.deepEqual(result.total["surface:command"].sum.used, { hit: 1, total: 2 })
  assert.equal(result.status, 3)
})

test("everything measured is exit 0; wrong usage is 2; a run that cannot be read is 1", () => {
  const root = project({ "suite.mjs": suite, "coverage.config.json": minimal() })
  assert.equal(coverage(root, ["run"]).status, 0)
  assert.equal(report(root).status, 0)
  assert.equal(coverage(root, ["nothing"]).status, 2)
  assert.equal(coverage(root, ["report", "--only", "x"]).status, 2)
  assert.equal(coverage(root, ["run", "--only", "x"]).status, 2)
  assert.equal(coverage(root, ["record"]).status, 2)
  write(root, ".coverage-runs/tests/old/run.json", { version: 2 })
  write(root, ".coverage-runs/tests/half/run.json", '{"version":1,')
  const result = report(root)
  assert.equal(result.status, 1)
  assert.equal(result.errors.length, 2)
  assert.deepEqual(result.total["surface:command"].sum.used, { hit: 1, total: 2 })
})

test("a file edited while it is measured is said, and not counted", () => {
  const root = project({
    "src/a.x": "one\ntwo\n",
    "src/b.x": "one\ntwo\n",
    "suite.mjs": 'import { appendFileSync, writeFileSync } from "node:fs"\nappendFileSync("src/a.x", "three\\n")\nwriteFileSync(`${process.env.COVERAGE_DIR}/a.lcov`, "SF:src/a.x\\nDA:1,1\\nend_of_record\\nSF:src/b.x\\nDA:1,1\\nend_of_record\\n")\n',
    "coverage.config.json": { version: 1, platforms: { code: { format: "lcov", files: ["src/**"] } }, sources: { tests: { command: ["node", "suite.mjs"], inputs: [{ platform: "code", files: "*.lcov" }] } } },
  })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /1 file\(s\) changed while it ran, and are left out: src\/a\.x/)
  const { total } = report(root, "--missing")
  assert.deepEqual([total["platform:code"].filesNotMeasured, total["platform:code"].sum.lines], [1, { hit: 1, total: 1 }])
})

test("a surface that is not on the list, half a line and an unknown outcome are said", () => {
  const lines = ['{"surface":"command","id":"one","outcome":0}', '{"surface":"command","id":"three","outcome":0}', '{"surface":"command","id":"two","outcome":9}', '{"surface":"com']
  const root = project({ "suite.mjs": `import { writeFileSync } from "node:fs"\nwriteFileSync(process.env.COVERAGE_DIR + "/surface-1.jsonl", ${JSON.stringify(lines.join("\n"))})\n`, "coverage.config.json": minimal({ surfaces: { command: { outcomes: ["0"], list: { items: ["one", "two"] } } } }) })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 1)
  assert.match(run.stdout, /WARN tests: surface-1\.jsonl: command has no "three"/)
  assert.match(run.stderr, /two has outcome 9, and surfaces\.command\.outcomes has 0/)
  assert.match(run.stderr, /surface-1\.jsonl:4 cannot be read/)
  assert.deepEqual(report(root).total["surface:command"].sum.outcomes, { hit: 1, total: 2 })
})

test("a list that cannot be read is an error of the report, and not a smaller total", () => {
  const root = project({ "suite.mjs": suite, "coverage.config.json": minimal({ surfaces: { command: { list: { command: ["node", "-e", "console.log('[')"] } } } }) })
  const result = report(root)
  assert.equal(result.status, 1)
  assert.match(result.errors[0].message, /the list cannot be read: the command did not print JSON/)
})

test("what is declared as not measured and was measured, or no longer exists, is said", () => {
  const root = project({ "suite.mjs": suite, "coverage.config.json": minimal({ notMeasured: [{ surface: "command", ids: ["one", "nine"], reason: "no way" }] }) })
  coverage(root, ["run"])
  const result = report(root)
  assert.equal(result.status, 3)
  assert.match(result.warnings.join("\n"), /command one is declared as not measured, but tests used it/)
  assert.match(result.warnings.join("\n"), /command has no "nine"/)
  assert.deepEqual(result.total["surface:command"].sum.used, { hit: 0, total: 1 })
})

test("a use expires with the file of its item, and only with it", () => {
  const items = [{ id: "one", files: ["one.txt"] }, { id: "two", files: ["two.txt"] }]
  const root = project({ "one.txt": "1", "two.txt": "2", "suite.mjs": `${suite}used("command", "two")\n`, "coverage.config.json": minimal({ surfaces: { command: { list: { items } } } }) })
  assert.equal(coverage(root, ["run"]).status, 0)
  write(root, "one.txt", "changed")
  const result = report(root, "--missing")
  assert.deepEqual(result.total["surface:command"].sum.used, { hit: 1, total: 2 })
  assert.deepEqual(result.expired.tests.surfaces, [{ surface: "command", id: "one" }])
  assert.deepEqual(result.missing.surfaces.map((s) => s.id), ["one"])
  assert.equal(result.status, 3)
})

const onlyCriteria = (criteria = {}, extra = {}) => ({ version: 1, journeys: { path: "journeys" }, criteria: { map: "map", layers: { unit: "logic" }, ...criteria }, ...extra })
const criteriaErrors = (config) => {
  const result = coverage(project({ "coverage.config.json": config }), ["criteria", "--json"])
  return { status: result.status, fields: JSON.parse(result.stdout).errors?.map((e) => e.field) ?? [] }
}

test("every wrong field of the criteria has one message", () => {
  const { status, fields } = criteriaErrors({
    version: 1,
    criteria: {
      map: "../map",
      extra: 1,
      layers: { Unit: "x", empty: "", number: 3, half: { alone: false }, text: { title: "x", alone: "no" }, more: { title: "x", other: 1 } },
      tests: [{ files: "../x", pattern: "(?<name>x)" }, { files: [], pattern: "no group" }, { files: "other:x", pattern: "(" }, 5],
    },
  })
  assert.equal(status, 1)
  assert.deepEqual(fields.sort(), [
    "criteria", "criteria.extra", "criteria.layers.Unit", "criteria.layers.empty", "criteria.layers.half.title", "criteria.layers.more.other", "criteria.layers.number", "criteria.layers.text.alone", "criteria.map",
    "criteria.tests[0].files[0]", "criteria.tests[1].files", "criteria.tests[1].pattern", "criteria.tests[2].files[0]", "criteria.tests[2].pattern", "criteria.tests[3]",
  ])
  assert.deepEqual(criteriaErrors(onlyCriteria({ map: undefined, layers: {} })).fields.sort(), ["criteria.layers", "criteria.map"])
  assert.deepEqual(criteriaErrors(onlyCriteria({ layers: undefined, tests: {} })).fields.sort(), ["criteria.layers", "criteria.tests"])
  assert.deepEqual(criteriaErrors({ version: 1, journeys: { path: "journeys" }, criteria: "map" }).fields, ["criteria"])
})

test("a configuration may have only criteria; one of the three other fields, even empty, brings the present rules", () => {
  assert.deepEqual(criteriaErrors(onlyCriteria()), { status: 0, fields: [] })
  assert.deepEqual(criteriaErrors(onlyCriteria({}, { sources: {} })), { status: 1, fields: ["platforms", "sources"] })
  assert.deepEqual(criteriaErrors(onlyCriteria({}, { surfaces: { command: { list: { items: ["one"] } } } })), { status: 1, fields: ["sources"] })
  assert.deepEqual(criteriaErrors({ version: 1, journeys: { path: "journeys" } }), { status: 1, fields: ["platforms", "sources"] })
  // Beside a measurement, both work.
  const root = project({ "suite.mjs": suite, "coverage.config.json": minimal({ journeys: { path: "journeys" }, criteria: onlyCriteria().criteria }) })
  assert.equal(coverage(root, ["run"]).status, 0)
  assert.equal(report(root).status, 0)
  assert.equal(coverage(root, ["criteria"]).status, 0)
})
