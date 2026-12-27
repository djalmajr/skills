import assert from "node:assert/strict"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "skills/qa-workflow/scripts/doctor.mjs")
const roots = []
const loginFlow = "---\nid: login\n---\n"

function fixture(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "qa-workflow-doctor-"))
  roots.push(root)
  for (const [relative, contents] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  return root
}

function run(root, pathEnv) {
  // The skills and servers of whoever runs the tests are not of the fixture.
  const env = { ...process.env, HOME: join(root, "home"), USERPROFILE: join(root, "home") }
  delete env.XDG_CONFIG_HOME
  if (pathEnv !== undefined) env.PATH = pathEnv
  return spawnSync(process.execPath, [script, root], { cwd: existsSync(root) ? root : tmpdir(), encoding: "utf8", env })
}

function output(result) {
  return result.stdout + result.stderr
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

test("discovers a single existing catalog and reports defaults", () => {
  const root = fixture({ "e2e/flows/login.md": loginFlow })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /INFO\s+catalog: e2e\/flows/)
  assert.match(output(result), /INFO\s+walkthrough: session-browser selected/)
  assert.match(output(result), /WARN\s+exploration: e2e is missing \(optional\)/)
})

test("uses docs/ux/flows as the default for a new project", () => {
  const root = fixture()
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /INFO\s+catalog: no existing convention found; new projects use docs\/ux\/flows/)
})

test("asks for configuration when catalogs are ambiguous", () => {
  const root = fixture({
    "e2e/flows/login.md": loginFlow,
    "docs/e2e/flows/login.md": loginFlow,
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /catalog is ambiguous/)
  assert.match(output(result), /ux\.catalogRoot/)
})

test("required e2e and project file requirements fail without executing commands", () => {
  const root = fixture({
    "e2e/flows/login.md": loginFlow,
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: {
        exploration: { tool: "e2e", requirement: "required" },
        requirements: [
          { command: "definitely-missing-command", requirement: "required", hint: "install the fixture tool" },
          { file: "fixtures/seed.json", requirement: "required", hint: "create fixture data" },
        ],
      },
      otherSkill: { command: "ignored" },
    }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /ERROR\s+exploration: e2e is missing \(required\)/)
  assert.match(output(result), /ERROR\s+requirement\[0\]: definitely-missing-command is missing/)
  assert.match(output(result), /ERROR\s+requirement\[1\]: fixtures\/seed\.json is missing/)
  assert.doesNotMatch(output(result), /definitely-missing-command was run/)
})

test("disabled tools and present requirements are reported without warnings", () => {
  const root = fixture({
    "docs/e2e/flows/login.md": loginFlow,
    "fixtures/seed.json": "{}",
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: {
        exploration: { tool: "e2e", requirement: "disabled" },
        regression: { tool: "playwright", requirement: "disabled", root: "e2e" },
        requirements: [
          { file: "fixtures/seed.json", requirement: "required" },
          { command: "sh", requirement: "required" },
        ],
      },
    }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /SKIP\s+exploration: disabled by configuration/)
  assert.match(output(result), /SKIP\s+regression: disabled by configuration/)
  assert.match(output(result), /OK\s+requirement\[0\]: fixtures\/seed\.json is available/)
  assert.match(output(result), /OK\s+requirement\[1\]: sh is available/)
})

test("invalid config fails and rejects absolute or traversal requirements", () => {
  const root = fixture({
    "skills.config.json": JSON.stringify({
      version: 2,
      ux: {
        catalogRoot: "/tmp/flows",
        requirements: [
          { file: "../outside.json", requirement: "maybe" },
          { command: "node --version", requirement: "optional" },
        ],
      },
    }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /version must be 1/)
  assert.match(output(result), /catalogRoot must be a non-empty project-relative path/)
  assert.match(output(result), /requirements\[0\]\.file must be a non-empty project-relative path/)
  assert.match(output(result), /requirements\[0\]\.requirement must be required or optional/)
  assert.match(output(result), /requirements\[1\]\.command must be a bare executable name/)
})

test("installed Playwright test runner satisfies an optional regression requirement", () => {
  const root = fixture({
    "e2e/flows/login.md": loginFlow,
    "e2e/playwright.config.ts": "export default {}",
    "node_modules/@playwright/test/package.json": "{}",
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /OK\s+regression: playwright is available/)
})

test("a declared Playwright config does not satisfy a required missing runner", () => {
  const root = fixture({
    "e2e/playwright.config.ts": "export default {}",
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: { regression: { tool: "playwright", requirement: "required", root: "e2e" } },
    }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /ERROR\s+regression: @playwright\/test is missing \(required\)/)
  assert.match(output(result), /configuration exists under e2e/)
})

test("local command wrapper is discovered without invoking it", () => {
  const root = fixture({
    "e2e/flows/login.md": loginFlow,
    "node_modules/.bin/e2e": "#!/bin/sh\ntouch ran-wrapper\n",
    "node_modules/e2e/package.json": JSON.stringify({ name: "e2e" }),
    "skills.config.json": JSON.stringify({ version: 1, ux: { exploration: { requirement: "required" } } }),
  })
  chmodSync(join(root, "node_modules/.bin/e2e"), 0o755)
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /OK\s+exploration: e2e is available/)
  assert.equal(existsSync(join(root, "ran-wrapper")), false)
})

test("finds e2e in a declared regression root", () => {
  const root = fixture({
    "e2e/node_modules/.bin/e2e": "#!/bin/sh\n",
    "e2e/node_modules/e2e/package.json": JSON.stringify({ name: "e2e" }),
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: { regression: { tool: "e2e", requirement: "required", root: "e2e" } },
    }),
  })
  chmodSync(join(root, "e2e/node_modules/.bin/e2e"), 0o755)
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /OK\s+regression: e2e is available/)
})


test('recursively reports duplicate flow ids with every path', () => {
  const root = fixture({
    'docs/ux/flows/auth/login.md': loginFlow,
    'docs/ux/flows/security/login.md': loginFlow,
  })
  const result = run(root, '/usr/bin:/bin')
  assert.equal(result.status, 1)
  const text = output(result)
  assert.match(text, /duplicate flow id login/)
  assert.ok(text.includes('auth/login.md'))
  assert.ok(text.includes('security/login.md'))
})

test("invalid runner paths do not trigger filesystem checks or healthy output", () => {
  const root = fixture({
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: {
        regression: { tool: "playwright", requirement: "required", root: {} },
        requirements: [null],
      },
    }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /regression\.root must be a non-empty project-relative path/)
  assert.match(output(result), /requirements\[0\] must contain an object/)
  assert.doesNotMatch(output(result), /regression: playwright is available/)
})

test("a project directory named like a required PATH executable does not shadow the executable", () => {
  const root = fixture({
    "sh/note.txt": "",
    "skills.config.json": JSON.stringify({ version: 1, ux: { requirements: [{ command: "sh", requirement: "required" }] } }),
  })
  assert.equal(run(root, "/usr/bin:/bin").status, 0)
})

test("requires a real file for a file requirement", () => {
  const root = fixture({
    "skills.config.json": JSON.stringify({
      version: 1,
      ux: { requirements: [{ file: "fixtures", requirement: "required" }] },
    }),
  })
  mkdirSync(join(root, "fixtures"))
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /requirement\[0\]: fixtures is missing \(required\)/)
})

test("rejects a nonexistent project root", () => {
  const root = join(tmpdir(), "qa-workflow-doctor-does-not-exist")
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /project root is not a directory/)
  assert.doesNotMatch(output(result), /using defaults|catalog:/)
})

test("explicit catalog selects the grouping and ignores ids in the Markdown body", () => {
  const root = fixture({
    "e2e/flows/login.md": loginFlow,
    "docs/ux/flows/accounts/first.md": "---\nname: Sign in\n---\n\nid: login\n",
    "skills.config.json": JSON.stringify({ version: 1, ux: { catalogRoot: "docs/ux" } }),
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /missing or invalid frontmatter id: docs\/ux\/flows\/accounts\/first.md/)
  assert.doesNotMatch(output(result), /ambiguous/)
})

test("uses the runner package's manifest and package manager to suggest restoring dependencies", () => {
  const root = fixture({
    "e2e/package.json": JSON.stringify({ packageManager: "pnpm@10", devDependencies: { "@playwright/test": "1.60.0" } }),
    "e2e/playwright.config.ts": "",
  })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /declared in package.json; in e2e run pnpm install/)
})

test("the exploration install hint lists the runner, engine and AI SDK packages", () => {
  const root = fixture({ "e2e/flows/login.md": loginFlow, "pnpm-lock.yaml": "" })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /WARN\s+exploration: e2e is missing \(optional\)/)
  assert.match(output(result), /pnpm add -D e2e @e2e-dev\/web ai @ai-sdk\/openai-compatible/)

  const npmRoot = fixture({ "e2e/flows/login.md": loginFlow })
  const npm = run(npmRoot, "/usr/bin:/bin")
  assert.equal(npm.status, 0)
  assert.match(output(npm), /WARN\s+exploration: e2e is missing \(optional\)/)
  assert.match(output(npm), /npm install --save-dev e2e @e2e-dev\/web ai @ai-sdk\/openai-compatible/)
})

test("suggests tear for order and timing regressions when it is missing", () => {
  const root = fixture({ "e2e/flows/login.md": loginFlow })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /WARN\s+races: @anomaly\/tear is missing \(optional\); in \. run npm install --save-dev @anomaly\/tear\n/)
  assert.match(output(result), /chromium-headless-shell/)
})

test("reports tear as available with its own package, and tear-browser on a line of its own", () => {
  const tear = { "e2e/flows/login.md": loginFlow, "node_modules/@anomaly/tear/package.json": "{}" }
  const half = run(fixture(tear), "/usr/bin:/bin")
  assert.equal(half.status, 0)
  assert.match(output(half), /OK\s+races: tear is available/)
  assert.match(output(half), /INFO\s+races: @anomaly\/tear-browser is not installed; it is optional, .*npm install --save-dev @anomaly\/tear-browser;/)
  assert.doesNotMatch(output(half), /tear is missing/)
  const both = run(fixture({ ...tear, "node_modules/@anomaly/tear-browser/package.json": "{}" }), "/usr/bin:/bin")
  assert.match(output(both), /OK\s+races: @anomaly\/tear-browser is available/)
  assert.doesNotMatch(output(both), /tear-browser is not installed/)
})

test("fails when tear is required and missing, and skips it when disabled", () => {
  const required = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { races: { requirement: "required" } } }) })
  assert.equal(run(required, "/usr/bin:/bin").status, 1)
  assert.match(output(run(required, "/usr/bin:/bin")), /ERROR\s+races: @anomaly\/tear is missing \(required\)/)
  const disabled = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { races: { requirement: "disabled" } } }) })
  assert.match(output(run(disabled, "/usr/bin:/bin")), /SKIP\s+races: disabled by configuration/)
})

test("reports where heavy runs go: CI by default, local when the project says so", () => {
  const byDefault = fixture({ "e2e/flows/login.md": loginFlow })
  const out = output(run(byDefault, "/usr/bin:/bin"))
  assert.match(out, /INFO\s+races: heavy runs go to CI by default; set ux\.races\.heavyRuns to local if the developer prefers to run them locally/)
  assert.match(out, /INFO\s+regression: heavy runs go to CI by default/)
  const local = fixture({
    "e2e/flows/login.md": loginFlow,
    "skills.config.json": JSON.stringify({ version: 1, ux: { races: { heavyRuns: "local" }, regression: { heavyRuns: "ci" } } }),
  })
  const result = run(local, "/usr/bin:/bin")
  assert.equal(result.status, 0)
  assert.match(output(result), /INFO\s+races: heavy runs stay local \(ux\.races\.heavyRuns\)/)
  assert.match(output(result), /INFO\s+regression: heavy runs go to CI \(ux\.regression\.heavyRuns\)/)
  const disabled = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { races: { requirement: "disabled", heavyRuns: "local" } } }) })
  assert.doesNotMatch(output(run(disabled, "/usr/bin:/bin")), /races: heavy runs/)
})

test("rejects an unknown heavy-run place and heavyRuns on modes without heavy runs", () => {
  const wrong = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { races: { heavyRuns: "nightly" } } }) })
  const result = run(wrong, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /ux\.races\.heavyRuns must be ci or local/)
  const misplaced = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { walkthrough: { heavyRuns: "local" } } }) })
  const other = run(misplaced, "/usr/bin:/bin")
  assert.equal(other.status, 1)
  assert.match(output(other), /ux\.walkthrough\.heavyRuns is only valid for regression and races/)
})

test("tells to install the Chromium for the playwright-core version tear-browser pins", () => {
  const root = fixture({ "e2e/flows/login.md": loginFlow })
  assert.match(output(run(root, "/usr/bin:/bin")), /version that @anomaly\/tear-browser pins in its package\.json: npx playwright-core@<that version> install chromium-headless-shell/)
})

test("rejects another tool for races", () => {
  const root = fixture({ "skills.config.json": JSON.stringify({ version: 1, ux: { races: { tool: "playwright" } } }) })
  const result = run(root, "/usr/bin:/bin")
  assert.equal(result.status, 1)
  assert.match(output(result), /unsupported tool in ux\.races/)
})

test("a coverage configuration says what it has: sources, criteria, or both", () => {
  const criteria = { map: "docs/map", layers: { unit: "logic", contract: "text" } }
  const sources = { surfaces: { command: { list: { items: ["one"] } } }, sources: { tests: { command: ["x"], surfaces: ["command"] } } }
  const about = (config) => {
    const root = fixture({ "docs/ux/flows/login.md": loginFlow, "coverage.config.json": JSON.stringify({ version: 1, ...config }) })
    assert.equal(spawnSync("git", ["init", "-q", root]).status, 0)
    return run(root).stdout.split("\n").filter((line) => line.includes("coverage: "))
  }
  const journeys = { path: "docs/ux/flows" }
  assert.deepEqual(about({ journeys, criteria }), ["OK      coverage: coverage.config.json is valid; it measures nothing and has only criteria with the map in docs/map and 2 layer(s); the command criteria of coverage.mjs compares them"])
  assert.deepEqual(about({ journeys, criteria, ...sources }), ["OK      coverage: coverage.config.json is valid (1 sources, and criteria with the map in docs/map and 2 layer(s); the command criteria of coverage.mjs compares them)"])
  assert.deepEqual(about({ ...sources }), ["OK      coverage: coverage.config.json is valid (1 sources)"])
  assert.match(about({ criteria }).join(), /^ERROR   coverage: coverage\.config\.json: criteria: needs journeys/)
})
