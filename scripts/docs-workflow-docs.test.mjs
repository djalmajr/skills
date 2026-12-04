// Text-level tests over the skill's own documentation surface: the CI examples
// must carry the fixes they preach (full history, real gates, no swallowed
// exit codes), the template chapters must state what the sample code actually
// does, SKILL.md must document the root-confirmation stop, and nothing in the
// skill may leak the repository a finding was discovered in.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const skill = join(here, "..", "skills/docs-workflow")
const read = (...p) => readFileSync(join(skill, ...p), "utf8")

// --- F4: the CI examples gate the checks and can see the stamped commit -------

test("the GitHub example checks out full history and installs the gate dependencies", () => {
  const yml = read("templates/ci/github-actions-lint.yml")
  assert.match(yml, /fetch-depth: 0/)
  assert.match(yml, /npm install[^\n]*--prefix docs\/tools/)
  assert.match(yml, /--require-mermaid/)
  assert.match(yml, /--require-render/)
  assert.doesNotMatch(yml, /\|\| true|continue-on-error/)
})

test("the GitLab example fetches full history for the drift job", () => {
  const yml = read("templates/ci/gitlab-ci-lint.yml")
  assert.match(yml, /GIT_DEPTH: 0/)
  assert.match(yml, /--require-mermaid/)
  assert.doesNotMatch(yml, /\|\| true|continue-on-error/)
})

// --- F3 (round 2): the drift step survives errexit with every checker status ----

// Extract the drift idiom (the block from `status=0` to the review note),
// dedented, and run it under `bash -e` with a python3 stub exiting with each
// checker status: exit 1 (drift listed) must leave the step green — the report
// is the product — while exit 2 (setup error) must fail it.
function driftStepBody(ymlPath) {
  const m = /status=0\b[\s\S]*?restamp"; fi/.exec(read(ymlPath))
  assert.ok(m, `${ymlPath}: the status=0; … || status=$? idiom is missing`)
  return m[0]
    .split("\n")
    .map((l) => l.replace(/^ +/, ""))
    .join("\n")
}

for (const [name, file] of [
  ["GitLab", "templates/ci/gitlab-ci-lint.yml"],
  ["GitHub", "templates/ci/github-actions-lint.yml"],
]) {
  test(`the ${name} drift step exits 0/0/2 for checker status 0/1/2 under errexit`, () => {
    const body = driftStepBody(file)
    const dir = mkdtempSync(join(tmpdir(), "docs-workflow-ci-body-"))
    mkdirSync(join(dir, "bin"), { recursive: true })
    writeFileSync(join(dir, "bin", "python3"), '#!/bin/sh\nexit "${STUB_EXIT:-0}"\n')
    chmodSync(join(dir, "bin", "python3"), 0o755)
    for (const [stub, expected] of [["0", 0], ["1", 0], ["2", 2]]) {
      const r = spawnSync("bash", ["-e", "-c", body], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, STUB_EXIT: stub },
      })
      assert.equal(r.status, expected, `${name} with checker exit ${stub}: ${r.stdout}${r.stderr}`)
      assert.ok(existsSync(join(dir, "docs-drift-report.txt")), `${name}: the report file the job publishes must exist on every outcome`)
    }
    rmSync(dir, { recursive: true, force: true })
  })
}

test("both drift jobs publish the report on every outcome", () => {
  assert.match(read("templates/ci/gitlab-ci-lint.yml"), /artifacts:[\s\S]*when: always[\s\S]*docs-drift-report\.txt/)
  const gh = read("templates/ci/github-actions-lint.yml")
  assert.match(gh, /upload-artifact/)
  assert.match(gh, /if: always\(\) && github\.event_name == 'schedule'/)
})

// --- F8 (round 2): the docs promise exactly what each layer catches --------------

test("the docs say the render fails on renderer warnings and the lint catches leaked footnotes", () => {
  // Asciidoctor leaves an unclosed footnote:[ literal WITHOUT a warning, so a
  // doc claiming the render gate catches leaked footnotes would be a lie.
  const promises = {
    "templates/README.md": read("templates/README.md"),
    "SKILL.md": read("SKILL.md"),
    "references/review-checklist.md": read("references/review-checklist.md"),
  }
  for (const [file, text] of Object.entries(promises)) {
    assert.match(text, /footnote:\[`?[ ][^\n]*literal/, `${file}: must say the renderer leaves a leaked footnote literal`)
    assert.match(text, /unclosed-footnote detector/, `${file}: must point at the lint's dedicated detector`)
    assert.doesNotMatch(text, /fails? on\s+leaked footnotes/i)
  }
})

// --- F9: the template chapters say what the sample code does -------------------

// --- F8 (this round): conversion is gated by two approvals, over staging -------

test("F8: SKILL.md and convert.md gate conversion: plan, staging proof, second approval", () => {
  const skillDoc = read("SKILL.md")
  assert.match(skillDoc, /TWO separate\s+approvals/, "the mode states both approvals")
  assert.match(skillDoc, /staging tree/)
  assert.match(skillDoc, /\*\*stops\*\*/, "a non-pausing convert run stops; replacing documents never rides the recommended-option shortcut")
  const conv = read("references/convert.md")
  assert.match(conv, /two approvals/)
  assert.match(conv, /second approval/)
  assert.match(conv, /A run that cannot ask/, "convert.md states the non-interactive stop too")
  assert.match(skillDoc, /Conversion never writes\s+into the tree it is proving/)
})

test("F1: the vacuous render pass is told consistently, 'configuration error' is gone", () => {
  assert.match(read("SKILL.md"), /passes\nvacuously/)
  assert.match(read("templates/README.md"), /passes\nvacuously/)
  assert.match(read("references/convert.md"), /passes vacuously/)
  assert.doesNotMatch(read("scripts/verificar.sh"), /configuration error on a Markdown-only tree/)
  assert.doesNotMatch(read("templates/md/docs/tools/docs-workflow.conf"), /configuration error/)
})

test("the business chapter puts the limits in the code, not with the operator", () => {
  const adoc = read("templates/adoc/docs/business/00-why-this-system-exists.adoc")
  assert.doesNotMatch(adoc, /Operator::\n {2}Sets the limits/)
  assert.match(adoc, /limits belong to the\s+deployed code/)
  // The fixed-clock claim the reviewer flagged: replay preserves the timestamp,
  // the number follows the store — and the footnote cites the range for it.
  assert.match(adoc, /replaying the same request/)
  assert.match(adoc, /:37-38/)
  // The Markdown skeleton carries the same claims and the same citation.
  const md = read("templates/md/docs/business/00-why-this-system-exists.md")
  assert.match(md, /limits\s*\n?belong to the deployed code/)
  assert.match(md, /replaying the same request/)
  assert.match(md, /:37-38/)
})

test("the architecture chapter agrees about where the limits live", () => {
  const adoc = read("templates/adoc/docs/developers/01-architecture.adoc")
  assert.doesNotMatch(adoc, /Operator::\n {2}Sets the limits/)
  assert.match(adoc, /Changing a limit is a deployment/)
  const md = read("templates/md/docs/developers/01-architecture.md")
  assert.match(md, /Changing a limit is a deployment/)
})

// --- F11: an ambiguous root stops the run instead of guessing ------------------

test("SKILL.md documents the root precedence and the stop-before-writing rule", () => {
  const skillmd = read("SKILL.md")
  assert.match(skillmd, /## Project root/)
  assert.match(skillmd, /explicit repository path[\s\S]*wins over/)
  assert.match(skillmd, /stops? before writing/)
  assert.match(skillmd, /never picks a checkout/)
})

test("the skill page tells the same root story", () => {
  const page = readFileSync(join(here, "..", "docs/skills/docs-workflow.md"), "utf8")
  assert.match(page, /stops before writing/)
})

// --- leak scan: the skill must stay free of the repository it was born in ------

// The identifiers themselves are private, so they never live in this public
// repository: the scan reads one regex from SKILLS_LEAK_PATTERNS or from the
// git-ignored `.leak-patterns` file at the repository root, and skips when
// neither is present.
const LEAK_SOURCE = process.env.SKILLS_LEAK_PATTERNS
  || (existsSync(join(here, "..", ".leak-patterns")) ? readFileSync(join(here, "..", ".leak-patterns"), "utf8").trim() : "")
const LEAK = LEAK_SOURCE ? new RegExp(LEAK_SOURCE, "i") : null

// The simplification removed these knobs entirely: any occurrence left in the
// skill's own surface (docs, scripts, templates) would teach an option that no
// longer works. Proofs that the options are REJECTED live only in the test
// files, never here.
const REMOVED = /fix-moved|DOCS_WORKFLOW_CONF|CHECK_CITES_ARGS|MERMAID_FROM|--conf\b|DOCS_WORKFLOW_MERMAID_DIR|\bdigest/

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (entry === "node_modules" || entry === "__pycache__") continue
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

test("no client or project identifiers leak into the skill or its page", (t) => {
  if (!LEAK) {
    t.skip("no private leak patterns configured (SKILLS_LEAK_PATTERNS or .leak-patterns)")
    return
  }
  const files = [...walk(skill), join(here, "..", "docs/skills/docs-workflow.md")]
  for (const file of files) {
    const text = readFileSync(file, "utf8")
    for (const [i, line] of text.split("\n").entries()) {
      const m = LEAK.exec(line)
      if (m) assert.fail(`${relative(join(here, ".."), file)}:${i + 1}: leaks '${m[0]}'`)
    }
  }
})

test("the removed configuration knobs are gone from the skill's own surface", () => {
  const files = [...walk(skill), join(here, "..", "docs/skills/docs-workflow.md")]
  for (const file of files) {
    const text = readFileSync(file, "utf8")
    for (const [i, line] of text.split("\n").entries()) {
      const m = REMOVED.exec(line)
      if (m) assert.fail(`${relative(join(here, ".."), file)}:${i + 1}: still references removed option '${m[0]}'`)
    }
  }
})
