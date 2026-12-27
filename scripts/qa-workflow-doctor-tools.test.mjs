// What /qa-workflow doctor says of the tools a project uses: their agent skills,
// the Node version, the coverage configuration, and the apps of a monorepo.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, test } from "node:test"
import { DOCTOR as script, SKILL, cleanUp, doctor, e2e, envOf, fixture, settings, skill } from "./qa-workflow-doctor-fixture.test.mjs"

afterEach(cleanUp)

const major = process.versions.node.split(".")[0]
const registered = { ".mcp.json": { mcpServers: { e2e: { command: "npx", args: ["e2e", "mcp"] } } } }
const answering = { "node_modules/e2e/cli.mjs": 'import { writeFileSync } from "node:fs"\nwriteFileSync("started.txt", "")\n' }

test("a skill installed for the user counts, and a missing one is said with its command", () => {
  assert.deepEqual(doctor(fixture({ ...e2e(), ...skill("e2e", "home/") })).about("e2e skill"), ["OK      e2e skill: installed (user)"])
  const missing = doctor(fixture({ ...e2e(), ".agents/skills/e2e/README.md": "no skill here" }))
  assert.equal(missing.status, 0)
  assert.match(missing.about("e2e skill")[0], /^WARN .*not installed in the project or for the user; run npx skills add e2e-inc\/e2e -s e2e/)
})

test("the Node version is compared with the range the installed package declares", () => {
  const [, minor, patch] = process.versions.node.split(".").map(Number)
  const accepted = [`^${major}.${minor}.${patch}`, `>= ${major}`, major, `${major}.x`, `~${major}.${minor}`, `^18.1.0 || >=${major}.0.0 <${Number(major) + 1}`, `18 - ${major}`, `${major}.0.0 - ${Number(major) + 1}.1.0`, "*", `<=${major}`]
  const refused = [`^${Number(major) + 1}.0.0`, `<${major}`, `^18.1.0 || >=${major}.${minor + 1}.0`, `>${major}`, `~${major}.${minor + 1}.0`, `${major}.${minor}.${patch + 1}`, `16 - ${Number(major) - 1}`, `${Number(major) + 1} - ${Number(major) + 2}`]
  for (const range of accepted) assert.match(doctor(fixture(e2e(range))).about("node")[0], /^OK .* is accepted by e2e/, range)
  for (const range of refused) assert.match(doctor(fixture(e2e(range))).about("node")[0], /^WARN .* is refused by e2e, which asks for .*; run nvm install --lts/, range)
  assert.match(doctor(fixture(e2e("lts/*"))).about("node")[0], /^INFO .*asks for Node lts\/\*/)
})

test("a refused Node is an error when the tool is required", () => {
  const files = { "node_modules/@anomaly/tear/package.json": { name: "@anomaly/tear", engines: { node: "<18" } }, "node_modules/@anomaly/tear-browser/package.json": {} }
  assert.equal(doctor(fixture(files)).status, 0)
  const result = doctor(fixture({ ...files, ...settings({ races: { requirement: "required" } }) }))
  assert.equal(result.status, 1)
  assert.match(result.about("node")[0], /^ERROR .* is refused by tear/)
})

test("Tear: its skill is checked, and no MCP server is asked for", () => {
  const files = { "node_modules/@anomaly/tear/package.json": { name: "@anomaly/tear" }, "node_modules/@anomaly/tear-browser/package.json": {} }
  const missing = doctor(fixture(files))
  assert.equal(missing.status, 0)
  assert.match(missing.about("tear skill")[0], /^WARN .*run npx skills add anomalyco\/tear -s tear/)
  assert.deepEqual(missing.about("tear mcp"), ["INFO    tear mcp: the Tear CLI has no MCP server; there is none to register"])
  assert.deepEqual(missing.about("e2e skill"), [])
  assert.deepEqual(doctor(fixture({ ...files, ...skill("tear") })).about("tear skill"), ["OK      tear skill: installed (project)"])
})

test("a disabled mode is not checked, and its server is not started", () => {
  const root = fixture({ ...e2e("<18"), ...answering, ...registered, "node_modules/@anomaly/tear/package.json": {}, "coverage.config.json": "{", ...settings({ exploration: { requirement: "disabled" }, races: { requirement: "disabled" }, coverage: { requirement: "disabled" } }) })
  const result = doctor(root, { start: true })
  assert.equal(result.status, 0)
  for (const what of ["e2e skill", "e2e mcp", "tear skill", "tear mcp", "node"]) assert.deepEqual(result.about(what), [], what)
  assert.deepEqual(result.about("coverage"), ["SKIP    coverage: disabled by configuration"])
  assert.equal(existsSync(join(root, "started.txt")), false)
})

test("a project that uses none of the tools gets no error and no demand about them", () => {
  const root = fixture({ ...answering, ...registered }) // a server registered for another reason
  const result = doctor(root, { start: true })
  assert.equal(result.status, 0)
  assert.doesNotMatch(result.text, /^ERROR/m)
  for (const what of ["e2e skill", "e2e mcp", "tear skill", "tear mcp", "node"]) assert.deepEqual(result.about(what), [], what)
  assert.deepEqual(result.about("coverage"), ["INFO    coverage: coverage.config.json does not exist; /qa-workflow coverage adopts it"])
  assert.equal(existsSync(join(root, "started.txt")), false)
})

const coverage = { version: 1, surfaces: { command: { list: { items: ["one"] } } }, sources: { tests: { command: ["x"], surfaces: ["command"] } } }
const inGit = (files) => {
  const root = fixture(files)
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0)
  return root
}

test("the coverage configuration is checked when it exists, one line for each wrong field", () => {
  const good = doctor(inGit({ "coverage.config.json": coverage }))
  assert.equal(good.status, 0)
  assert.deepEqual(good.about("coverage"), ["OK      coverage: coverage.config.json is valid (1 sources)"])
  assert.match(good.about("node")[0], /accepted by the coverage scripts \(>=22\)/)
  const bad = doctor(inGit({ "quality/cov.json": { ...coverage, version: 3, extra: 1 }, ...settings({ coverage: { config: "quality/cov.json" } }) }))
  assert.equal(bad.status, 1)
  assert.deepEqual(bad.about("coverage").map((line) => line.split(": ").slice(0, 3).join(": ")).sort(), ["ERROR   coverage: quality/cov.json: extra", "ERROR   coverage: quality/cov.json: version"])
  assert.match(bad.about("coverage")[0], /; correct /)
  const half = doctor(inGit({ "coverage.config.json": "{" }))
  assert.equal(half.status, 1)
  assert.match(half.about("coverage")[0], /invalid JSON/)
})

test("a required coverage that is absent, and wrong settings of it, are errors", () => {
  const absent = doctor(fixture(settings({ coverage: { requirement: "required" } })))
  assert.equal(absent.status, 1)
  assert.match(absent.about("coverage")[0], /^ERROR .*\(required\); run \/qa-workflow coverage/)
  const wrong = doctor(fixture(settings({ coverage: { requirement: "maybe", config: "../x" } })))
  assert.match(wrong.text, /ux\.coverage\.config must be a non-empty project-relative path/)
  assert.match(wrong.text, /ux\.coverage\.requirement must be required, optional, or disabled/)
})

test("the starter configuration and the flows shown in SKILL.md are accepted by the tools that read them", () => {
  const skillDir = SKILL
  const text = readFileSync(join(skillDir, "SKILL.md"), "utf8")
  const flows = [...text.matchAll(/```markdown\n(---\nid: ([a-z-]+)\n[\s\S]*?)```/g)]
  assert.deepEqual(flows.map((m) => m[2]), ["add-note", "remove-note"])
  const root = inGit({
    ...Object.fromEntries(flows.map((m) => [`docs/ux/flows/${m[2]}.md`, m[1]])),
    "src/store.mjs": "1\n",
    "skills.config.json": readFileSync(join(skillDir, "templates/skills.config.json"), "utf8"),
    "coverage.config.json": {
      version: 1,
      surfaces: { command: { list: { items: ["add", "list"] } }, operation: { list: { items: ["DELETE /notes/{id}", "GET /notes"] } } },
      sources: { tests: { command: ["x"], surfaces: ["command", "operation"] } },
      journeys: { path: "docs/ux/flows" },
    },
  })
  const result = doctor(root)
  assert.equal(result.status, 0, result.text)
  assert.deepEqual(result.about("catalog"), ["INFO    catalog: docs/ux/flows (2 flows)"])
  const report = spawnSync(process.execPath, [join(skillDir, "scripts/coverage/coverage.mjs"), "report", "--json"], { cwd: root, encoding: "utf8" })
  assert.deepEqual(JSON.parse(report.stdout).journeys.map((j) => [j.id, j.explorations]), [["add-note"], ["remove-note"]].map(([id]) => [id, [{ persona: null, status: "never", date: null, changed: [], unrecorded: false }]]))
})


test("a skill is found where each harness reads it", () => {
  const file = "skills/e2e/SKILL.md"
  for (const place of [".agents", ".claude", ".codex", ".opencode", ".cursor", ".pi"]) assert.deepEqual(doctor(fixture({ ...e2e(), [`${place}/${file}`]: "x" })).about("e2e skill"), ["OK      e2e skill: installed (project)"], place)
  for (const place of [".claude", ".codex", ".config/opencode", ".cursor", ".pi/agent"]) assert.deepEqual(doctor(fixture({ ...e2e(), [`home/${place}/${file}`]: "x" })).about("e2e skill"), ["OK      e2e skill: installed (user)"], place)
  for (const name of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "OPENCODE_CONFIG_DIR", "PI_CODING_AGENT_DIR"]) {
    const root = fixture({ ...e2e(), [`home/moved/${file}`]: "x" })
    assert.match(doctor(root).about("e2e skill")[0], /^WARN .*not installed/)
    assert.deepEqual(doctor(root, { env: { [name]: join(root, "../home/moved") } }).about("e2e skill"), ["OK      e2e skill: installed (user)"], name)
  }
})

// ---- a program named e2e that is not the package ----

test("another program named e2e is not taken as the package, and asks for no skill or server", () => {
  for (const files of [{ "bin/e2e": "#!/bin/sh\ntouch ran\n" }, { "node_modules/.bin/e2e": "#!/bin/sh\ntouch ran\n" }, { "node_modules/e2e/package.json": { name: "another" }, "node_modules/.bin/e2e": "#!/bin/sh\n" }]) {
    const result = doctor(fixture(files))
    assert.equal(result.status, 0)
    assert.match(result.about("exploration")[0], /^WARN .*e2e not checked: the program of that name that was found is not known to be the e2e package; to install the package, in \. run npm install --save-dev e2e/)
    for (const what of ["e2e skill", "e2e mcp", "node"]) assert.deepEqual(result.about(what), [], what)
  }
})

test("the e2e package installed for the user, on the PATH, counts", () => {
  const root = fixture({ "home/lib/e2e/package.json": { name: "e2e", engines: { node: "<18" } }, "home/lib/e2e/bin/e2e": "#!/bin/sh\n" })
  const result = doctor(root, { env: { PATH: `${join(root, "../home/lib/e2e/bin")}:/usr/bin:/bin` } })
  assert.match(result.about("exploration")[0], /^OK /)
  assert.match(result.about("node")[0], /^WARN .* is refused by e2e/)
})

// ---- a monorepo ----

const app = (place) => ({ [`${place}/package.json`]: { devDependencies: { e2e: "1.2.3" } }, [`${place}/node_modules/e2e/package.json`]: { name: "e2e", version: "1.2.3", engines: { node: ">=20" } } })

test("the tool of an app of a monorepo is found with nothing configured", () => {
  const root = fixture({ "package.json": { workspaces: ["apps/*"] }, ...app("apps/web"), ...skill("e2e", "apps/web/"), "apps/web/.mcp.json": registered[".mcp.json"], "apps/broken/package.json": "{" })
  const result = doctor(root)
  assert.equal(result.status, 0)
  assert.deepEqual(result.about("exploration"), ["OK      exploration: e2e in apps/web is available"])
  assert.deepEqual(result.about("e2e skill"), ["OK      e2e skill: installed (project)"])
  assert.match(result.about("e2e mcp")[0], /^INFO .*\(apps\/web\/\.mcp\.json\): registered; not started/)
  assert.match(result.about("node")[0], /^OK /)
})

test("an app that declares the tool and has it not installed gets the command for its folder", () => {
  const result = doctor(fixture({ "pnpm-lock.yaml": "", "apps/web/package.json": { devDependencies: { e2e: "1" } } }))
  assert.match(result.about("exploration")[0], /^WARN .*e2e is missing \(optional\); declared in package\.json; in apps\/web run pnpm install/)
})

test("the doctor in an app sees what is at the top of its repository, and nothing above it", () => {
  const files = { ...e2e(), ...skill("e2e"), ...registered, "apps/web/package.json": {} }
  const root = fixture(files)
  const app = join(root, "apps/web")
  const inApp = () => spawnSync(process.execPath, [script, app], { encoding: "utf8", env: envOf(root) }).stdout
  assert.match(inApp(), /exploration: e2e is missing/) // without a repository nothing joins them
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0)
  assert.match(inApp(), /OK +exploration: e2e is available/)
  assert.match(inApp(), /OK +e2e skill: installed \(project\)/)
  assert.match(inApp(), /e2e mcp \(\.\.\/\.\.\/\.mcp\.json\): registered; not started/)
  assert.equal(spawnSync("git", ["init", "-q", app]).status, 0)
  assert.match(inApp(), /exploration: e2e is missing/)
})

// ---- the exploration of a command line program ----

test("the commands of the reference record a whole exploration, as written", () => {
  const reference = readFileSync(join(SKILL, "references/e2e-exploration.md"), "utf8")
  const commands = reference.match(/```bash\n(node tools\/coverage\/coverage\.mjs run --only explore --journey add-note [^`]*)```/)[1]
  const root = fixture({})
  cpSync(join(SKILL, "templates/coverage/examples/cli"), root, { recursive: true })
  mkdirSync(join(root, "tools"))
  cpSync(join(SKILL, "scripts/coverage"), join(root, "tools/coverage"), { recursive: true })
  cpSync(join(SKILL, "templates/coverage/report-surface.mjs"), join(root, "tools/coverage/report-surface.mjs"))
  const git = (...args) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd: root }).status, 0)
  git("init", "-q")
  git("add", "-A")
  git("commit", "-qm", "start")
  const done = spawnSync("sh", ["-ec", commands], { cwd: root, encoding: "utf8", env: envOf(root) })
  assert.equal(done.status, 0, done.stdout + done.stderr)
  const record = JSON.parse(readFileSync(join(root, "coverage-records/journeys/add-note.json"), "utf8"))
  assert.deepEqual(Object.keys(record.explorations[0].surfaces.command), ["add", "list"])
})

test("when two modes use a tool, the strongest requirement decides", () => {
  const modes = (exploration, regression) => settings({ exploration: { requirement: exploration }, regression: { tool: "e2e", requirement: regression } })
  assert.equal(doctor(fixture({ ...e2e("<18"), ...modes("required", "optional") })).status, 1)
  assert.equal(doctor(fixture({ ...e2e("<18"), ...modes("optional", "required") })).status, 1)
  assert.equal(doctor(fixture({ ...e2e("<18"), ...modes("optional", "optional") })).status, 0)
})

// ---- Tear and its adapter for the browser are two packages ----

const tearIn = (place = "") => ({ [`${place}node_modules/@anomaly/tear/package.json`]: { name: "@anomaly/tear", version: "0.4.0" } })
const page = { "index.html": "" }
const races = (result) => result.about("races: @anomaly").concat(result.about("races: tear"))

test("U1.1: Tear installed, a page, and tear-browser declared and not installed: a suggestion to install", () => {
  const result = doctor(fixture({ ...page, ...tearIn(), "bun.lock": "", "package.json": { devDependencies: { "@anomaly/tear": "0.4.0", "@anomaly/tear-browser": "0.4.0" } } }))
  assert.equal(result.status, 0)
  assert.deepEqual(result.about("races: tear"), ["OK      races: tear is available"])
  assert.equal(result.about("races: @anomaly/tear-browser").length, 1)
  assert.match(result.about("races: @anomaly/tear-browser")[0], /^INFO .* is not installed; it is optional.*: declared in package\.json; in \. run bun install; then install the headless Chromium/)
  assert.doesNotMatch(result.text, /tear is missing/)
})

test("tear-browser not declared is added, not only installed", () => {
  const result = doctor(fixture({ ...page, ...tearIn(), "bun.lock": "", "package.json": { devDependencies: { "@anomaly/tear": "0.4.0" } } }))
  assert.match(result.about("races: @anomaly/tear-browser")[0], /^INFO .*: in \. run bun add -d @anomaly\/tear-browser;/)
  const app = doctor(fixture({ "package.json": {}, ...page, "apps/a/package.json": { devDependencies: { "@anomaly/tear": "0.4.0" } }, ...tearIn("apps/a/") }))
  assert.match(app.about("races: @anomaly/tear-browser")[0], /: in apps\/a run npm install --save-dev @anomaly\/tear-browser;/)
})

test("U1.2: Tear absent and declared is still missing, by the name of its package", () => {
  const files = { ...page, "package.json": { devDependencies: { "@anomaly/tear": "0.4.0" } } }
  const result = doctor(fixture(files))
  assert.equal(result.status, 0)
  assert.deepEqual(result.about("races: @anomaly/tear is"), ["WARN    races: @anomaly/tear is missing (optional); declared in package.json; in . run npm install"])
  const required = doctor(fixture({ ...files, ...settings({ races: { requirement: "required" } }) }))
  assert.equal(required.status, 1)
  assert.match(required.about("races: @anomaly/tear is")[0], /^ERROR /)
  // Only its adapter installed is not Tear.
  assert.match(doctor(fixture({ ...page, "node_modules/@anomaly/tear-browser/package.json": {} })).about("races: @anomaly/tear is")[0], /^WARN .* is missing/)
})

test("a page without tear-browser does not fail a project where Tear is required", () => {
  const result = doctor(fixture({ ...page, ...tearIn(), ...settings({ races: { requirement: "required" } }) }))
  assert.equal(result.status, 0, result.text)
  assert.match(result.about("races: @anomaly/tear-browser")[0], /^INFO /)
})

test("tear-browser is suggested for the page of an app, and not without a page", () => {
  assert.match(doctor(fixture({ ...page, "package.json": {}, "src-tauri/tauri.conf.json": {}, ...tearIn() })).about("races: @anomaly/tear-browser")[0], /^INFO /)
  assert.deepEqual(races(doctor(fixture({ "openapi.json": {}, ...tearIn() }))), ["OK      races: tear is available"])
  assert.deepEqual(races(doctor(fixture({ ...page, ...settings({ races: { requirement: "disabled" } }) }))), [])
})

test("the message of a runner names its package too", () => {
  assert.match(doctor(fixture(page)).about("regression")[0], /^WARN +regression: @playwright\/test is missing \(optional\)/)
})
