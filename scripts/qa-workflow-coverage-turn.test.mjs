// What this tool writes: one record at a time, whoever died before, and folders
// that are never counted as files of the project.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, readFileSync, readdirSync, rmSync, utimesSync } from "node:fs"
import { hostname } from "node:os"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, collect, coverage, git, project, readJson, report, start, write } from "./qa-workflow-coverage-fixture.test.mjs"
import { takeAway } from "../skills/qa-workflow/scripts/coverage/turn.mjs"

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
  write(root, ".coverage-runs/record.lock", { pid: process.pid, host: hostname() })
  const second = start(root, ["record", "--journey", "use"])
  const first = await Promise.race([second.then(() => "written"), new Promise((done) => setTimeout(done, 4000, "waiting"))])
  assert.equal(first, "waiting")
  assert.equal(existsSync(join(root, "coverage-records")), false)
  rmSync(join(root, ".coverage-runs/record.lock"))
  assert.equal((await second).status, 0)
  assert.equal(readJson(root, "coverage-records/journeys/use.json").explorations.length, 1)
})

test("a command that fails leaves the data of its tools, and one that ends well does not", () => {
  for (const status of [1, 0]) {
    const root = project({ ...files, "suite.mjs": `${suite}process.exit(${status})\n` })
    assert.equal(coverage(root, ["run", "--only", "tests"]).status, status)
    const [id] = readdirSync(join(root, ".coverage-runs/tests"))
    assert.equal(existsSync(join(root, ".coverage-runs/tests", id, "raw/a.lcov")), status === 1, `the command exited with ${status}`)
  }
})

// ---- the turn to write a record ----

const LOCK = ".coverage-runs/record.lock"
const explored = () => {
  const root = project(files)
  assert.equal(coverage(root, ["run", "--only", "tests", "--journey", "use"]).status, 0)
  return root
}
const lockAge = (root, seconds) => {
  const when = Date.now() / 1000 - seconds
  utimesSync(join(root, LOCK), when, when)
}
/** Whether a record is written within some seconds; the one that waits is ended. */
async function writesSoon(root) {
  const child = spawn(process.execPath, [join(root, "tools/coverage/coverage.mjs"), "record", "--journey", "use"], { cwd: root, stdio: "ignore" })
  const ended = new Promise((done) => child.on("close", (status) => done(status)))
  const timer = setTimeout(() => child.kill("SIGKILL"), 6000)
  const status = await ended
  clearTimeout(timer)
  return status === 0
}

test("a record that died or was interrupted leaves its turn to the next one", async () => {
  const root = explored()
  for (const signal of ["SIGINT", "SIGTERM", "SIGKILL"]) {
    // A writer that is ended while it has the turn.
    const script = `import { withTurn } from ${JSON.stringify(join(root, "tools/coverage/turn.mjs"))}\nwithTurn(${JSON.stringify(join(root, LOCK))}, () => { console.log("in"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000) })\n`
    const writer = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "ignore"] })
    const ended = new Promise((done) => writer.on("close", done))
    await new Promise((done) => writer.stdout.once("data", done))
    writer.kill(signal)
    await ended
    assert.equal(existsSync(join(root, LOCK)), true, signal)
    rmSync(join(root, "coverage-records"), { recursive: true, force: true })
    assert.equal(await writesSoon(root), true, signal)
    assert.deepEqual(readdirSync(join(root, ".coverage-runs")).filter((name) => name.startsWith("record.lock")), [], signal)
  }
})

test("a live process keeps its turn, however old it is", async () => {
  const root = explored()
  write(root, LOCK, { pid: process.pid, host: hostname() }) // this process is alive
  assert.equal(await writesSoon(root), false)
  assert.equal(existsSync(join(root, "coverage-records")), false)
  assert.equal(existsSync(join(root, LOCK)), true)
})

test("only the file of the process that is gone is removed", () => {
  const root = project({ "a.lock": "of a live process" })
  const file = join(root, "a.lock")
  takeAway(file, "of the one that died")
  assert.equal(readFileSync(file, "utf8"), "of a live process")
  takeAway(file, "of a live process")
  assert.deepEqual(readdirSync(root).filter((name) => name.startsWith("a.lock")), [])
})

test("a process number that another program has now does not keep the turn", async () => {
  const root = explored()
  write(root, LOCK, { pid: process.pid, host: hostname() })
  lockAge(root, 24 * 3600) // this process started long after the file
  assert.equal(await writesSoon(root), true)
})

test("the turn of another machine is not taken, and a file cut before its first word is", async () => {
  const root = explored()
  write(root, LOCK, { pid: 999_999_999, host: "another-machine" })
  lockAge(root, 24 * 3600)
  assert.equal(await writesSoon(root), false)
  write(root, LOCK, "")
  lockAge(root, 60)
  assert.equal(await writesSoon(root), true)
})

// ---- the folders of this tool ----

test("the folder of the runs and the one of the records are never files of the project", () => {
  // No platform and no files in the item: a use depends on every file.
  const base = { version: 1, surfaces: { command: { list: { items: ["one"] } } }, sources: { tests: { command: ["node", "suite.mjs"], surfaces: ["command"], machine: "one" } } }
  const text = 'import { used } from "./tools/coverage/report-surface.mjs"\nused("command", "one")\n'
  for (const names of [{}, { data: "build/measured runs", records: "quality/records" }]) {
    const root = project({ "suite.mjs": text, "coverage.config.json": { ...base, ...names } })
    const data = names.data ?? ".coverage-runs"
    assert.equal(coverage(root, ["run"]).status, 0)
    assert.equal(coverage(root, ["record", "--source", "tests"]).status, 0)
    // A download in a CI brings the runs and not the .gitignore beside them.
    rmSync(join(root, data, ".gitignore"))
    write(root, `${data}/tests/note.txt`, "x")
    assert.match(git(root, "status", "--porcelain", "-uall"), /run\.json/)
    const result = report(root)
    assert.deepEqual([result.status, result.total["surface:command"].sum.used], [0, { hit: 1, total: 1 }], data)
    assert.equal(result.roots.app.uncommitted, 1, data) // the record, which goes to Git
    write(root, "other.txt", "a file of the project")
    assert.equal(report(root).total["surface:command"].sum.used.hit, null, data)
  }
})

test("a pattern that takes everything does not take the runs, also in a root above the configuration", () => {
  const root = project({
    "../lib/a.x": "1\n2\n",
    "coverage.config.json": { version: 1, roots: { all: { path: ".." } }, platforms: { code: { format: "lcov", files: ["**"], ignore: ["app/**/*.mjs", "app/coverage.config.json"] } }, sources: { tests: { manual: "by hand", inputs: [{ platform: "code", files: "*.data" }] } } },
  }, { within: "app" })
  collect(root, "tests", { "a.data": lcov("lib/a.x") })
  rmSync(join(root, ".coverage-runs/.gitignore"))
  const files = report(root, "--missing").missing.filesNotMeasured.map((entry) => entry.file ?? entry)
  assert.deepEqual(files.filter((file) => /coverage-runs/.test(file)), [])
  assert.equal(report(root).total["platform:code"].sum.lines.hit, 1)
})
