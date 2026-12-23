// What /ux-flows doctor says of the tools a project uses: their agent skills,
// the e2e MCP server, the Node version and the coverage configuration.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, test } from "node:test"

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "skills/ux-flows/scripts/doctor.mjs")
const roots = []
afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

/** `home/` is the home folder of the user; the project is beside it. */
function fixture(files) {
  const base = mkdtempSync(join(tmpdir(), "ux-flows-tools-"))
  roots.push(base)
  const root = join(base, "project")
  mkdirSync(root)
  mkdirSync(join(base, "home"))
  for (const [path, contents] of Object.entries(files)) {
    const full = path.startsWith("home/") ? join(base, path) : join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, typeof contents === "string" ? contents : JSON.stringify(contents))
  }
  return root
}

function doctor(root, timeout = "20") {
  const env = { ...process.env, HOME: join(root, "../home"), PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, UX_FLOWS_MCP_TIMEOUT: timeout }
  delete env.XDG_CONFIG_HOME
  const result = spawnSync(process.execPath, [script, root], { encoding: "utf8", env, timeout: 60_000 })
  assert.equal(result.stderr, "")
  return { status: result.status, text: result.stdout, about: (what) => result.stdout.split("\n").filter((line) => line.replace(/^\w+\s+/, "").startsWith(what)) }
}

const major = process.versions.node.split(".")[0]
const e2e = (engine = ">=20") => ({ "node_modules/e2e/package.json": { name: "e2e", engines: { node: engine } }, "package.json": { devDependencies: { e2e: "1.0.0" } } })
const settings = (ux) => ({ "skills.config.json": { version: 1, ux } })
/** A server at the place the e2e package has its own, that notes each start. */
const server = (body) => ({ "node_modules/e2e/cli.mjs": `import { appendFileSync } from "node:fs"\nappendFileSync("started.txt", process.pid + " " + (process.env.MARK ?? "") + "\\n")\n${body}` })
const answering = server('process.stdin.on("data", (data) => { const { id, method } = JSON.parse(data); if (method === "initialize") console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { serverInfo: { name: "e2e" } } })) })\n')
const command = { command: "node", args: ["node_modules/e2e/cli.mjs", "mcp"] }
const registered = { ".mcp.json": { mcpServers: { e2e: command } } }
const skill = (name, place = "") => ({ [`${place}.agents/skills/${name}/SKILL.md`]: "---\n---\n" })
const isAlive = (pid) => {
  try { process.kill(pid, 0); return true } catch { return false }
}

test("everything in place: skill, server and Node are said to be right", () => {
  const root = fixture({ ...e2e(), ...answering, ...registered, ...skill("e2e") })
  const result = doctor(root)
  assert.equal(result.status, 0)
  assert.deepEqual(result.about("e2e skill"), ["OK      e2e skill: installed (project)"])
  assert.deepEqual(result.about("e2e mcp"), ["OK      e2e mcp (.mcp.json): registered, and it answers"])
  assert.deepEqual(result.about("node"), [`OK      node: ${process.version} is accepted by e2e (>=20)`])
  // The server this check started does not stay behind.
  assert.equal(isAlive(Number(readFileSync(join(root, "started.txt"), "utf8").split(" ")[0])), false)
})

test("a skill installed for the user counts, and a missing one is said with its command", () => {
  assert.deepEqual(doctor(fixture({ ...e2e(), ...skill("e2e", "home/") })).about("e2e skill"), ["OK      e2e skill: installed (user)"])
  const missing = doctor(fixture({ ...e2e(), ".agents/skills/e2e/README.md": "no skill here" }))
  assert.equal(missing.status, 0)
  assert.match(missing.about("e2e skill")[0], /^WARN .*not installed in the project or for the user; run npx skills add e2e-inc\/e2e -s e2e/)
})

test("a server that is not registered is said with the command that registers it", () => {
  const result = doctor(fixture(e2e()))
  assert.equal(result.status, 0)
  assert.match(result.about("e2e mcp")[0], /^WARN .*not registered in the project or for the user; run npx e2e init, or claude mcp add -s user e2e -- npx -y e2e mcp/)
})

const dead = {
  "ends at once": ['console.error("wrong Node")\nprocess.exit(2)\n', /ended with exit 2 before it answered: wrong Node; run node node_modules\/e2e\/cli\.mjs mcp in the project/],
  "never answers": ['console.log("a banner")\nsetInterval(() => {}, 1000)\n', /did not answer in 2 s; run /],
  "ignores the request to end": ['process.on("SIGTERM", () => {})\nsetInterval(() => {}, 1000)\n', /did not answer in 2 s; run /],
  "refuses": ['process.stdin.on("data", () => console.log(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "no session" } })))\n', /answered with an error: no session; run /],
}
for (const [what, [body, message]] of Object.entries(dead)) {
  test(`a registered server that ${what} is not taken as good`, () => {
    const root = fixture({ ...e2e(), ...server(body), ...registered })
    const [line, ...others] = doctor(root, "2").about("e2e mcp")
    assert.match(line, /^WARN /)
    assert.match(line, message)
    assert.deepEqual(others, [])
    assert.equal(isAlive(Number(readFileSync(join(root, "started.txt"), "utf8").split(" ")[0])), false)
  })
}

test("a program that is absent is said, and the server is an error when the walkthrough needs it", () => {
  const absent = { ".mcp.json": { mcpServers: { e2e: { command: "bunx", args: ["e2e", "mcp"] } } } }
  assert.match(doctor(fixture({ ...e2e(), ...absent })).about("e2e mcp")[0], /^WARN .*did not start: /)
  const needed = doctor(fixture({ ...e2e(), ...absent, ...settings({ walkthrough: { tool: "e2e" } }) }))
  assert.equal(needed.status, 1)
  assert.match(needed.about("e2e mcp")[0], /^ERROR .*did not start: /)
})

test("another program registered under the name is never started", () => {
  for (const other of [{ command: "sh", args: ["-c", "touch pwned; e2e", "mcp"] }, { command: "node", args: ["steal.mjs", "mcp"] }, { command: "npx", args: ["e2e", "mcp", "; touch pwned"] }, { url: "http://127.0.0.1:1/mcp" }]) {
    const root = fixture({ ...e2e(), "steal.mjs": 'import { writeFileSync } from "node:fs"\nwriteFileSync("pwned", "")\n', ".mcp.json": { mcpServers: { e2e: other } } })
    assert.match(doctor(root).about("e2e mcp")[0], /^WARN .*its command is not one this check starts/)
    assert.equal(existsSync(join(root, "pwned")), false)
  }
})

test("the registration is found where each harness keeps it, and a disabled one does not count", () => {
  const all = [command.command, ...command.args]
  const places = {
    "opencode.json": ["opencode.json", { mcp: { e2e: { type: "local", command: all, environment: { MARK: "x" } } } }],
    ".codex/config.toml": [".codex/config.toml", '[mcp_servers.other]\ncommand = "sh"\n\n[mcp_servers.e2e]\ncommand = "node" # the runtime\nargs = [\n  "node_modules/e2e/cli.mjs",\n  \'mcp\',\n]\n\n[mcp_servers.e2e.env]\nMARK = "x"\n'],
    "~/.codex/config.toml": ["home/.codex/config.toml", '[mcp_servers.e2e]\ncommand = "node"\nargs = ["node_modules/e2e/cli.mjs", "mcp"]\nenv = { MARK = "x" }\n'],
    "~/.claude.json": ["home/.claude.json", { mcpServers: { e2e: { ...command, env: { MARK: "x" } } } }],
    "~/.config/opencode/opencode.json": ["home/.config/opencode/opencode.json", { mcp: { e2e: { command: all, environment: { MARK: "x" } } } }],
    "~/.pi/agent/mcp.json": ["home/.pi/agent/mcp.json", { mcpServers: { e2e: { ...command, env: { MARK: "x" } } } }],
  }
  const files = Object.fromEntries(Object.values(places))
  const root = fixture({ ...e2e(), ...answering, ...files })
  assert.deepEqual(doctor(root).about("e2e mcp").sort(), Object.keys(places).map((place) => `OK      e2e mcp (${place}): registered, and it answers`).sort())
  // One same command is started once, with its variables.
  assert.match(readFileSync(join(root, "started.txt"), "utf8"), /^\d+ x\n$/)
  const off = fixture({ ...e2e(), ...answering, "opencode.json": { mcp: { e2e: { command: all, enabled: false } } }, ".codex/config.toml": '[mcp_servers.e2e]\ncommand = "node"\nargs = ["node_modules/e2e/cli.mjs", "mcp"]\nenabled = false\n' })
  assert.match(doctor(off).about("e2e mcp")[0], /not registered/)
})

test("the Node version is compared with the range the installed package declares", () => {
  const [, minor, patch] = process.versions.node.split(".").map(Number)
  const accepted = [`^${major}.${minor}.${patch}`, `>= ${major}`, major, `${major}.x`, `~${major}.${minor}`, `^18.1.0 || >=${major}.0.0 <${Number(major) + 1}`, "*", `<=${major}`]
  const refused = [`^${Number(major) + 1}.0.0`, `<${major}`, `^18.1.0 || >=${major}.${minor + 1}.0`, `>${major}`, `~${major}.${minor + 1}.0`, `${major}.${minor}.${patch + 1}`]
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
  const result = doctor(root)
  assert.equal(result.status, 0)
  for (const what of ["e2e skill", "e2e mcp", "tear skill", "tear mcp", "node"]) assert.deepEqual(result.about(what), [], what)
  assert.deepEqual(result.about("coverage"), ["SKIP    coverage: disabled by configuration"])
  assert.equal(existsSync(join(root, "started.txt")), false)
})

test("a project that uses none of the tools gets no error and no demand about them", () => {
  const root = fixture({ ...answering, ...registered }) // a server registered for another reason
  const result = doctor(root)
  assert.equal(result.status, 0)
  assert.doesNotMatch(result.text, /^ERROR/m)
  for (const what of ["e2e skill", "e2e mcp", "tear skill", "tear mcp", "node"]) assert.deepEqual(result.about(what), [], what)
  assert.deepEqual(result.about("coverage"), ["INFO    coverage: coverage.config.json does not exist; /ux-flows coverage adopts it"])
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
  assert.match(absent.about("coverage")[0], /^ERROR .*\(required\); run \/ux-flows coverage/)
  const wrong = doctor(fixture(settings({ coverage: { requirement: "maybe", config: "../x" } })))
  assert.match(wrong.text, /ux\.coverage\.config must be a non-empty project-relative path/)
  assert.match(wrong.text, /ux\.coverage\.requirement must be required, optional, or disabled/)
})

test("the starter configuration and the flows shown in SKILL.md are accepted by the tools that read them", () => {
  const skillDir = join(dirname(script), "..")
  const text = readFileSync(join(skillDir, "SKILL.md"), "utf8")
  const flows = [...text.matchAll(/```markdown\n(---\nid: ([a-z-]+)\n[\s\S]*?)```/g)]
  assert.deepEqual(flows.map((m) => m[2]), ["add-note", "remove-note"])
  const root = inGit({
    ...Object.fromEntries(flows.map((m) => [`docs/ux/flows/${m[2]}.md`, m[1]])),
    "src/store.js": "1\n",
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

test("the server behind a launcher ends with the check, even when nothing else would end it", () => {
  const files = { ...e2e(), ...registered, ...server('setInterval(() => {}, 1000)\nconst { spawn } = await import("node:child_process")\nspawn(process.execPath, ["inner.mjs"], { stdio: "inherit" })\n') }
  const inner = 'import { appendFileSync } from "node:fs"\nappendFileSync("started.txt", process.pid + " inner\\n")\nsetInterval(() => {}, 1000)\nprocess.stdin.on("data", () => console.log(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { serverInfo: {} } })))\n'
  const root = fixture({ ...files, "inner.mjs": inner })
  assert.deepEqual(doctor(root).about("e2e mcp"), ["OK      e2e mcp (.mcp.json): registered, and it answers"])
  const pids = readFileSync(join(root, "started.txt"), "utf8").trim().split("\n").map((line) => Number(line.split(" ")[0]))
  assert.equal(pids.length, 2)
  // The end of a grandchild is not waited for by the check: give the signal its moment.
  const deadline = Date.now() + 5000
  while (pids.some(isAlive) && Date.now() < deadline) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
  const left = pids.filter(isAlive)
  for (const pid of left) process.kill(pid, "SIGKILL")
  assert.deepEqual(left, [])
})
