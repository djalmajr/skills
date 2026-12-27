// The collector templates, over stand-ins of the tools they hook into. The
// stand-ins have only the calls the templates use. go-cover.mjs runs over the
// real Go in qa-workflow-coverage-formats.test.mjs.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"
import { cleanUp, coverage, project, report } from "./qa-workflow-coverage-fixture.test.mjs"

afterEach(cleanUp)

const counters = (hits) => ({ "src/page.js": { path: "src/page.js", fnMap: { 0: { name: "a", decl: { start: { line: 1 } } }, 1: { name: "b", decl: { start: { line: 2 } } } }, f: { 0: hits[0], 1: hits[1] }, statementMap: {}, s: {}, branchMap: {}, b: {} } })
const module = (name, source) => ({ [`node_modules/${name}/package.json`]: { name, main: "index.js", type: "commonjs" }, [`node_modules/${name}/index.js`]: source })

const playwright = `
class Page {
  constructor(context) { this.context = context; this.handlers = []; this.address = "about:blank"; this.closed = false }
  on(name, handler) { this.handlers.push(handler) }
  mainFrame() { return this.frame ??= { url: () => this.address } }
  url() { return this.address }
  isClosed() { return this.closed }
  async goto(address, counters) { this.address = address; this.counters = counters; for (const handler of this.handlers) { handler(this.mainFrame()); handler({ url: () => "http://frame/inner" }) } }
  async evaluate(read) {
    if (this.closed || this.counters === "crash") throw new Error("the page is gone")
    globalThis.__coverage__ = this.counters
    try { return structuredClone(read()) } finally { delete globalThis.__coverage__ }
  }
  async close() { this.closed = true }
}
class Context {
  constructor() { this.all = []; this.handlers = [] }
  pages() { return this.all.filter((page) => !page.closed) }
  on(name, handler) { this.handlers.push(handler) }
  async newPage() { const page = new Page(this); this.all.push(page); for (const handler of this.handlers) handler(page); return page }
  async close() { for (const page of this.all) page.closed = true }
}
class Browser {
  constructor() { this.all = [] }
  contexts() { return this.all }
  async newContext() { const context = new Context(); this.all.push(context); return context }
  async close() { for (const context of this.all) for (const page of context.all) page.closed = true }
}
const type = () => ({ launch: async () => new Browser(), launchPersistentContext: async () => { const context = new Context(); context.all.push(new Page(context)); return context } })
module.exports = { chromium: type(), firefox: type(), webkit: type() }
`
const browserProject = (suite, env = {}) => project({
  ".gitignore": "node_modules\n",
  "package.json": { type: "module" },
  "src/page.js": "1\n2\n",
  "suite.mjs": `import { createRequire } from "node:module"\nconst { chromium, webkit } = createRequire(import.meta.url)("playwright-core")\nconst counters = ${JSON.stringify([counters([1, 0]), counters([0, 1])])}\n${suite}`,
  "coverage.config.json": {
    version: 1,
    platforms: { page: { format: "istanbul", files: ["src/*.js"] } },
    surfaces: { screen: { list: { items: ["/one", "/two"] } } },
    sources: { browser: { command: ["node", "--import", "./tools/coverage/browser-hook.mjs", "suite.mjs"], env: { COVERAGE_SCREENS: "screen", ...env }, inputs: [{ platform: "page", files: "browser-*.json" }], surfaces: ["screen"] } },
  },
  ...module("playwright-core", playwright),
})

test("the browser hook adds up every page, however it closes, and reports the screens", () => {
  const root = browserProject(`
const browser = await chromium.launch()
const context = await browser.newContext()
const page = await context.newPage()
await page.goto("http://site/one?token=x", counters[0])
await page.close()
const other = await context.newPage()
await other.goto("http://site/two", counters[1])
await browser.close()
`)
  const run = coverage(root, ["run"])
  assert.deepEqual([run.status, run.stderr], [0, ""])
  const { total, status } = report(root)
  assert.equal(status, 0)
  assert.deepEqual(total["platform:page"].sum.functions, { hit: 2, total: 2 })
  assert.deepEqual(total["surface:screen"].sum.used, { hit: 2, total: 2 })
})

test("the browser hook reads a context that closes and a persistent one, and keeps to one origin", () => {
  const root = browserProject(`
const context = await (await webkit.launch()).newContext()
await (await context.newPage()).goto("http://site/one", counters[0])
await context.close()
const own = await chromium.launchPersistentContext("x")
await own.pages()[0].goto("http://elsewhere/two", counters[1])
await own.close()
`, { COVERAGE_ORIGIN: "http://site" })
  assert.equal(coverage(root, ["run"]).status, 0)
  const { total } = report(root)
  assert.deepEqual(total["platform:page"].sum.functions, { hit: 2, total: 2 })
  assert.deepEqual(total["surface:screen"].sum.used, { hit: 1, total: 2 })
})

test("a page that closes without counters is said by the run and by the report", () => {
  const root = browserProject(`
const context = await (await chromium.launch()).newContext()
await (await context.newPage()).goto("http://site/one", counters[0])
await (await context.newPage()).goto("http://site/one", undefined)
await (await context.newPage()).goto("http://site/one", "crash")
await context.newPage() // about:blank has nothing to count
await context.close()
`)
  const run = coverage(root, ["run"])
  assert.equal(run.status, 0)
  assert.match(run.stdout, /WARN browser: 2 page\(s\) of one process closed without counters/)
  const result = report(root)
  assert.equal(result.status, 3)
  assert.match(result.warnings.join(), /2 page\(s\) of one process closed without counters/)
})

test("the Vitest setup and the Vite plugin leave the counters of what a test file ran", () => {
  const root = project({
    ".gitignore": "node_modules\n",
    "package.json": { type: "module" },
    "src/page.js": "1\n2\n",
    "suite.mjs": `
import { countCoverage } from "./tools/coverage/vite-istanbul.mjs"
import { finish } from "vitest"
const plugin = countCoverage()
await plugin.buildStart()
for (const file of ["src/page.js?v=1", "src/page.test.js", "src/types.d.ts", "other/page.js"]) {
  const out = await plugin.transform("source", process.cwd() + "/" + file)
  console.log(file, out === null ? "left as it is" : out.code)
}
await import("./tools/coverage/vitest.setup.mjs")
globalThis.__coverage__ = ${JSON.stringify(counters([1, 0]))}
finish()
`,
    "coverage.config.json": { version: 1, platforms: { page: { format: "istanbul", files: ["src/*.js"] } }, sources: { unit: { command: ["node", "suite.mjs"], inputs: [{ platform: "page", files: "vitest-*.json" }] } } },
    ...module("istanbul-lib-instrument", 'exports.createInstrumenter = (options) => ({ instrumentSync: (code, file) => `counted ${options.coverageGlobalScope} ${options.coverageGlobalScopeFunc} ${file.endsWith("/src/page.js")}`, lastSourceMap: () => null })'),
    ...module("vitest", "const all = []; exports.afterAll = (f) => { all.push(f) }; exports.finish = () => all.forEach((f) => f())"),
  })
  const run = coverage(root, ["run"])
  assert.equal(run.status, 0, run.all)
  assert.match(run.stdout, /src\/page\.js\?v=1 counted globalThis false true\nsrc\/page\.test\.js left as it is\nsrc\/types\.d\.ts left as it is\nother\/page\.js left as it is\n/)
  assert.deepEqual(report(root).total["platform:page"].sum.functions, { hit: 1, total: 2 })
})

// Runs the plugin in a project of its own, with a stand-in that writes the
// counters of a branch as istanbul-lib-instrument does.
const instrumented = (steps) => {
  const root = project({
    "package.json": { type: "module" },
    "suite.mjs": `
import { countCoverage } from "./tools/coverage/vite-istanbul.mjs"
const plugin = countCoverage()
const transform = (file, code = "") => plugin.transform(code, process.cwd() + "/" + file)
${steps}
`,
    ...module("istanbul-lib-instrument", `exports.createInstrumenter = () => ({ lastSourceMap: () => null, instrumentSync: (code) =>
  "function cov_1a() { return globalThis.counters }\\nexport const pick = (on) => on ? (cov_1a().b[12][0]++, 'yes') : (cov_1a().b[12][1]++, 'no');" + code })`),
  })
  const run = spawnSync(process.execPath, ["suite.mjs"], { cwd: root, encoding: "utf8", timeout: 60_000 })
  assert.equal(run.status, 0, run.stderr)
  return JSON.parse(run.stdout)
}

test("the counter of a branch in a JSX file is not a call, and adds to the same place", () => {
  const seen = instrumented(`
const seen = {}
for (const file of ["src/page.tsx", "src/page.jsx?v=1", "src/page.ts"]) {
  // A file can hold text that looks like a counter, and end in a comment.
  const { code } = await transform(file, "\\nexport const text = 'cov_2b().b[1][0]++'\\n// the end")
  globalThis.counters = { b: { 12: [0, 0] } }
  const { pick, text } = await import("data:text/javascript," + encodeURIComponent(code))
  const said = [pick(true), pick(false), pick(false)]
  seen[file] = { calls: code.split("export const pick")[1].split("\\n")[0].includes("cov_1a()"), said, text, counted: globalThis.counters.b[12] }
}
console.log(JSON.stringify(seen))
`)
  const same = { said: ["yes", "no", "no"], text: "cov_2b().b[1][0]++", counted: [1, 2] }
  assert.deepEqual(seen, { "src/page.tsx": { calls: false, ...same }, "src/page.jsx?v=1": { calls: false, ...same }, "src/page.ts": { calls: true, ...same } })
})

test("a module that Vite writes about a file is not counted as the file", () => {
  const counted = instrumented(`
const counted = {}
for (const query of ["", "?v=1", "?worker_file&type=module", "?url=1", "?worker", "?worker&url", "?worker&inline", "?sharedworker", "?import&raw", "?raw", "?url"]) counted[query] = (await transform("src/job.ts" + query)) !== null
console.log(JSON.stringify(counted))
`)
  assert.deepEqual(counted, { "": true, "?v=1": true, "?worker_file&type=module": true, "?url=1": true, "?worker": false, "?worker&url": false, "?worker&inline": false, "?sharedworker": false, "?import&raw": false, "?raw": false, "?url": false })
})
