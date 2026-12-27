// A build is right when it is of the present source, whatever the times say.
import assert from "node:assert/strict"
import { existsSync, readFileSync, utimesSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { cleanUp, coverage, git, project, readJson, report, write } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

/** A builder that compares content: it writes nothing when the output is the same. */
const builder = `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
const text = readFileSync("src/a.x", "utf8").replace(/#.*/g, "")
if (!existsSync("dist/a.js") || readFileSync("dist/a.js", "utf8") !== text) {
  mkdirSync("dist", { recursive: true })
  writeFileSync("dist/a.js", text)
}
`
/** One that remembers what it built, and does not look at the output. */
const forgetful = `import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
const text = readFileSync("src/a.x", "utf8")
if (!existsSync("cache.txt") || readFileSync("cache.txt", "utf8") !== text) {
  mkdirSync("dist", { recursive: true })
  writeFileSync("dist/a.js", text)
  writeFileSync("cache.txt", text)
}
`
const suite = 'import { appendFileSync } from "node:fs"\nif (process.argv[2] !== "none") await import("./build.mjs")\nappendFileSync(`${process.env.COVERAGE_DIR}/a.lcov`, "SF:src/a.x\\nDA:1,1\\nend_of_record\\n")\nif (process.argv[2] === "fail") process.exitCode = 1\n'
const make = (build = builder) => project({
  ".gitignore": "dist\ncache.txt\n",
  "src/a.x": "one\n",
  "build.mjs": build,
  "suite.mjs": suite,
  "coverage.config.json": { version: 1, platforms: { page: { format: "lcov", files: ["src/**"] } }, sources: { suite: { command: ["node", "suite.mjs"], inputs: [{ platform: "page", files: "*.lcov" }], built: { page: ["dist/**/*.js"] } } } },
})
const run = (root, ...args) => coverage(root, ["run", "--only", "suite", "--", ...args])
const age = (root, path, seconds) => {
  const when = Date.now() / 1000 - seconds
  utimesSync(join(root, path), when, when)
}
const isAccepted = (root, ...args) => {
  const result = run(root, ...args)
  assert.equal(result.status, 0, result.all)
  assert.deepEqual(report(root).total["platform:page"].sum.lines, { hit: 1, total: 1 })
}
const isRefused = (root, reason, ...args) => {
  const result = run(root, ...args)
  assert.equal(result.status, 1)
  assert.match(result.stderr, new RegExp(`FAIL suite: the build of page \\(dist/\\*\\*/\\*\\.js\\) ${reason}, and nothing measured over it counts: build it in the command of the source`))
  const last = readJson(root, `.coverage-runs/suite/${result.all.match(/run (\S+)/)[1]}/run.json`)
  assert.deepEqual(last.files, {})
}

test("a right build is accepted after a change of branch and back", () => {
  const root = make()
  isAccepted(root)
  const branch = git(root, "branch", "--show-current")
  git(root, "checkout", "-q", "-b", "other")
  write(root, "src/a.x", "two\n")
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qam", "two")
  git(root, "checkout", "-q", branch)
  age(root, "dist/a.js", 100)
  assert.equal(readFileSync(join(root, "src/a.x"), "utf8"), "one\n")
  isAccepted(root)
  isAccepted(root)
  // Measured on both branches, both builds are known.
  git(root, "checkout", "-q", "other")
  isAccepted(root)
  git(root, "checkout", "-q", branch)
  isAccepted(root)
  git(root, "checkout", "-q", "other")
  isAccepted(root)
  // A cache puts the first build back, with the time it had.
  git(root, "checkout", "-q", branch)
  write(root, "dist/a.js", "one\n")
  age(root, "dist/a.js", 100)
  isAccepted(root)
})

test("a really old build is still refused, before and after one was accepted", () => {
  const root = make()
  write(root, "dist/a.js", "one\n")
  age(root, "dist/a.js", 100)
  isRefused(root, "is older than its source", "none")
  isAccepted(make())
  const known = make()
  isAccepted(known)
  write(known, "src/a.x", "two\n")
  age(known, "dist/a.js", 100)
  isRefused(known, "is older than its source", "none")
  isRefused(known, "is older than its source", "none") // the refusal is not remembered as good
})

test("a build accepted before and then edited by hand is refused, whatever its time", () => {
  for (const seconds of [0, 100]) {
    const root = make(forgetful)
    isAccepted(root)
    write(root, "dist/a.js", "by hand\n")
    age(root, "dist/a.js", seconds)
    age(root, "src/a.x", 50)
    isRefused(root, seconds === 0 ? "was changed by something else than the command" : "is older than its source")
    isRefused(root, seconds === 0 ? "was changed by something else than the command" : "is older than its source")
  }
})

test("the command may make another build of the same source", () => {
  const root = make('import { mkdirSync, writeFileSync } from "node:fs"\nmkdirSync("dist", { recursive: true })\nwriteFileSync("dist/a.js", String(Math.random()))\n')
  isAccepted(root)
  isAccepted(root)
})

test("a file added to or taken from a build makes it another one", () => {
  const root = make(forgetful)
  isAccepted(root)
  write(root, "dist/more.js", "x")
  isRefused(root, "was changed by something else than the command")
})

test("the build of a command that failed is not remembered", () => {
  const root = make()
  run(root, "fail")
  assert.equal(existsSync(join(root, ".coverage-runs/suite.builds.json")), false)
  age(root, "dist/a.js", 100)
  isRefused(root, "is older than its source")
})

test("without what was remembered, or with a broken file of it, only the times speak", () => {
  const root = make()
  isAccepted(root)
  write(root, ".coverage-runs/suite.builds.json", "{")
  isAccepted(root)
  write(root, ".coverage-runs/suite.builds.json", "{")
  age(root, "dist/a.js", 100)
  isRefused(root, "is older than its source")
})

test("a changed source with the same output: refused as the reference says, and its way out works", () => {
  const root = make()
  isAccepted(root)
  age(root, "dist/a.js", 100)
  write(root, "src/a.x", "one# a comment\n")
  isRefused(root, "is older than its source")
  write(root, "build.mjs", `${builder}writeFileSync("dist/built.js", String(Date.now()))\n`)
  isAccepted(root)
})
