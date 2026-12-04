// Unit tests for check-drift.py: the report-only drift detector. Every entry
// carries its kind and, for changed/moved?/renamed, the cited lines as they
// read at the stamp, the lines at HEAD under the WRITTEN number, and the
// candidate lines at HEAD for a moved? mapping (the review needs all three to
// judge whether a written number is stale; the mapping itself is a hypothesis).
// The tool never edits a document, the stamp is the verified commit alone (the
// current configuration never refuses it, so a policy flip cannot hide the
// report), and the removed rewriting/options (--fix-moved and friends) are
// refused, not ignored.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const skillScripts = join(here, "..", "skills/docs-workflow/scripts")
const script = join(skillScripts, "check-drift.py")
const verificar = join(skillScripts, "verificar.sh")
const roots = []

function git(root, ...args) {
  const r = spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", HOME: root },
  })
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`)
  return r.stdout.trim()
}

// A repository: one module whose cited lines later change, one file that is
// deleted, one that is renamed. The docs cite one line per situation, plus
// one line that stays intact while lines are inserted above it.
function repo() {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs"), { recursive: true })
  mkdirSync(join(root, "code"), { recursive: true })
  writeFileSync(join(root, "code", "App.java"), "a1\na2\na3\na4\na5\na6\na7\na8\na9\na10\n")
  writeFileSync(join(root, "code", "Old.java"), "x1\nx2\n")
  writeFileSync(join(root, "code", "Ren.java"), "r1\n")
  writeFileSync(join(root, "docs", "README.adoc"), "= Master\n\nlink:chapter.adoc[Chapter].\n")
  writeFileSync(
    join(root, "docs", "chapter.adoc"),
    "See `code/App.java:5-6`, intact `code/App.java:9-10`, old `code/Old.java:1-2`, renamed `code/Ren.java:1`.\n",
  )
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const stamp = git(root, "rev-parse", "HEAD")
  return { root, stamp }
}

// The stamp is the verified commit alone: one line, the SHA. (A stamp written
// by an older verificar.sh carries an inert second line; a dedicated test
// below covers that legacy shape.)
function stamp(root, sha, docsDir = "docs") {
  writeFileSync(join(root, docsDir, ".verified-at"), `${sha}\n`)
}

function mutate(root) {
  // Replace cited line 5, insert two lines above everything cited, delete
  // Old.java, rename Ren.java. Nothing touches old lines 9-10.
  writeFileSync(join(root, "code", "App.java"), "a1\ni1\ni2\na2\na3\na4\nMOD\na6\na7\na8\na9\na10\n")
  rmSync(join(root, "code", "Old.java"))
  rmSync(join(root, "code", "Ren.java"))
  writeFileSync(join(root, "code", "New.java"), "r1\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
}

function run(root, extraArgs = []) {
  const r = spawnSync("python3", [script, "--root", root, ...extraArgs], { encoding: "utf8" })
  return { exit: r.status, out: r.stdout + r.stderr }
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

test("a citation whose cited lines changed appears with its kind and both texts", () => {
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /docs\/chapter\.adoc:\n {2}changed {2}code\/App\.java:5-6/)
  // The texts the review needs: the lines as verified at the stamp, and the
  // lines at HEAD under the written number.
  assert.match(r.out, /changed {2}code\/App\.java:5-6\n {6}at stamp: a5 \| a6\n {6}at head written: a3 \| a4/)
  assert.match(r.out, /drift: \d+ citations? in 1 chapters?/)
})

test("a citation in an intact range of the same file shows the hypothesis AND the text at the written number", () => {
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  const r = run(root)
  assert.doesNotMatch(r.out, /^ {2}(changed|removed|renamed|broken) {2}code\/App\.java:9/m)
  assert.match(r.out, / {2}moved\? {3}code\/App\.java:9-10 -> 11-12 \(hypothesis\)/)
  // The content survived at the candidate numbers, but at the WRITTEN numbers
  // HEAD holds different lines: the reviewer sees the mapping is only a
  // hypothesis and can check the written place before renumbering.
  assert.match(
    r.out,
    /code\/App\.java:9-10 -> 11-12 \(hypothesis\)\n {6}at stamp: a9 \| a10\n {6}at head written: a7 \| a8\n {6}at head candidate: a9 \| a10/,
  )
  // The control beside it proves the same file and report do fire for changed lines.
  assert.match(r.out, /changed {2}code\/App\.java:5-6/)
})

test("a renamed cited file appears with its new path and the lines there now", () => {
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  const r = run(root)
  assert.match(r.out, /renamed {2}code\/Ren\.java:1 -> code\/New\.java/)
  assert.match(r.out, /-> code\/New\.java\n {6}at stamp: r1\n {6}at head written: r1/)
})

test("a deleted cited file appears as removed with the lines as they read at the stamp", () => {
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  const r = run(root)
  assert.match(r.out, /removed {2}code\/Old\.java:1-2 \(file deleted\)/)
  assert.match(r.out, /\(file deleted\)\n {6}at stamp: x1 \| x2/)
})

test("no changes since the stamp: no drift, exit 0", () => {
  const { root, stamp: base } = repo()
  stamp(root, base)
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /no drift/)
})

test("a commit that touches nothing cited produces no drift", () => {
  const { root, stamp: base } = repo()
  writeFileSync(join(root, "code", "Unrelated.java"), "u1\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  stamp(root, base)
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
})

test("no stamp file: exit 2 naming the path and the cure", () => {
  const { root } = repo()
  const r = run(root)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /no stamp at .*verified-at/)
})

test("a stamp that is not a commit: exit 2", () => {
  const { root } = repo()
  stamp(root, "0000000000000000000000000000000000000000")
  const r = run(root)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /git cat-file/)
})

test("verificar.sh --stamp records HEAD and nothing else; without the flag nothing is written", () => {
  const { root } = repo()
  let r = spawnSync("sh", [verificar, "--root", root], { encoding: "utf8" })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(!r.stdout.includes(".verified-at"))
  assert.throws(() => readFileSync(join(root, "docs", ".verified-at")))
  r = spawnSync("sh", [verificar, "--root", root, "--stamp"], { encoding: "utf8" })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const content = readFileSync(join(root, "docs", ".verified-at"), "utf8")
  assert.equal(content, `${git(root, "rev-parse", "HEAD")}\n`, "the stamp is the SHA and one line only")
})

// --- F2 (third review): moved citations are reported, never rewritten --------

// Lines inserted above every cited range: all content survives at new numbers.
function shiftOnly(root) {
  writeFileSync(join(root, "code", "App.java"), "n1\nn2\na1\na2\na3\na4\na5\na6\na7\na8\na9\na10\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
}

test("moved citations alone are not 'no drift': possible stale numbers listed with all texts, exit 1", () => {
  const { root, stamp: base } = repo()
  shiftOnly(root)
  stamp(root, base)
  const before = readFileSync(join(root, "docs", "chapter.adoc"), "utf8")
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /possible stale numbers: 2 citations/)
  assert.doesNotMatch(r.out, /no drift/)
  // The report shows the probable numbers (hypothesis) AND, for each entry,
  // the stamp text, the text at the WRITTEN number and the candidate text.
  assert.match(
    r.out,
    / {2}moved\? {3}code\/App\.java:5-6 -> 7-8 \(hypothesis\)\n {6}at stamp: a5 \| a6\n {6}at head written: a3 \| a4\n {6}at head candidate: a5 \| a6/,
  )
  assert.match(r.out, / {2}moved\? {3}code\/App\.java:9-10 -> 11-12/)
  // Report-only: the detector never touches the document.
  assert.equal(readFileSync(join(root, "docs", "chapter.adoc"), "utf8"), before)
})

test("the F2 scenario (citation written for HEAD in the same PR that inserted lines) changes no file and shows the written number already holds the claim", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-f2-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs"), { recursive: true })
  mkdirSync(join(root, "code"), { recursive: true })
  writeFileSync(join(root, "code", "App.java"), "line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10\n")
  writeFileSync(join(root, "docs", "README.adoc"), "= Guide\n\nNo citations yet.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const base = git(root, "rev-parse", "HEAD")
  stamp(root, base)
  // The PR: one line inserted at the top of the code AND a citation written
  // directly for HEAD (:6 is line 5 and :10 is line 9 at HEAD, which is what
  // the author intended). The stamp-based mapping alone would renumber these
  // to :7/:11 — the detector must only report, and the `at head written` text
  // is what lets the reviewer SEE that the written number already cites the
  // right line: stamp text ("line 6") equals candidate text ("line 6"), which
  // alone does NOT prove the written number is wrong.
  writeFileSync(join(root, "code", "App.java"), "inserted\nline 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10\n")
  writeFileSync(join(root, "docs", "README.adoc"), "= Guide\n\nSee `code/App.java:6` and `:10`.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "insert source line, cite for HEAD")
  const before = readFileSync(join(root, "docs", "README.adoc"), "utf8")
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.equal(readFileSync(join(root, "docs", "README.adoc"), "utf8"), before, "the detector never edits the document")
  assert.match(
    r.out,
    / {2}moved\? {3}code\/App\.java:6 -> 7 \(hypothesis\)\n {6}at stamp: line 6\n {6}at head written: line 5\n {6}at head candidate: line 6/,
  )
  assert.match(
    r.out,
    / {2}moved\? {3}code\/App\.java:10 -> 11 \(hypothesis\)\n {6}at stamp: line 10\n {6}at head written: line 9\n {6}at head candidate: line 10/,
  )
  assert.match(r.out, /possible stale numbers: 2 citations/)
})

// --- F1 (round 4): both directions of the review probe, as fixtures ------------

// The review's behavior probe: insert lines before a citation, once leaving it
// stale and once already corrected in the same PR. The report must show the
// text at the WRITTEN number for both, so the two directions are told apart.
function probeRepo(stale) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-probe-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs"), { recursive: true })
  writeFileSync(join(root, "code.js"), "header\nold rule A\ncorrect rule B\nrule C\n")
  // stale: the doc still cites :3 (the stamp line); corrected: the doc cites
  // :4, the number for HEAD that the same PR already fixed.
  writeFileSync(join(root, "docs", "README.adoc"), `# Guide\n\nRule B: \`code.js:${stale ? 3 : 4}\`.\n`)
  git(root, "add", "-A")
  git(root, "commit", "-qm", "baseline")
  const base = git(root, "rev-parse", "HEAD")
  stamp(root, base)
  writeFileSync(join(root, "code.js"), "new first line\nheader\nold rule A\ncorrect rule B\nrule C\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "insert before a citation")
  return { root, stampBytes: readFileSync(join(root, "docs", ".verified-at")) }
}

test("F1 probe direction 'stale': the written number holds a different line at HEAD, so it is shown and renumbering is the review's call", () => {
  const { root, stampBytes } = probeRepo(true)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.match(
    r.out,
    / {2}moved\? {3}code\.js:3 -> 4 \(hypothesis\)\n {6}at stamp: correct rule B\n {6}at head written: old rule A\n {6}at head candidate: correct rule B/,
  )
  // The report tells the reviewer to read the claim and the written-number
  // text before editing: identical stamp/candidate texts are not a verdict.
  assert.match(r.out, /do NOT prove the written number is wrong/)
  assert.deepEqual(readFileSync(join(root, "docs", ".verified-at")), stampBytes, "the detector leaves the stamp alone")
})

test("F1 probe direction 'already corrected': the written number holds the claim at HEAD and the report shows it without rewriting anything", () => {
  const { root, stampBytes } = probeRepo(false)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  // The stamp text ("rule C") equals the candidate text — under the old report
  // this pair invited shifting :4 to :5, which would replace a correct
  // citation of 'correct rule B' with one of 'rule C'. The written-number text
  // shown here is what stops that.
  assert.match(
    r.out,
    / {2}moved\? {3}code\.js:4 -> 5 \(hypothesis\)\n {6}at stamp: rule C\n {6}at head written: correct rule B\n {6}at head candidate: rule C/,
  )
  assert.deepEqual(readFileSync(join(root, "docs", ".verified-at")), stampBytes, "the detector leaves the stamp alone")
})

test("a './' spelling of a cited path drifts like the plain spelling and is quoted as written", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-dot-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs"), { recursive: true })
  mkdirSync(join(root, "code"), { recursive: true })
  writeFileSync(join(root, "code", "App.java"), "a1\na2\na3\na4\na5\na6\na7\na8\na9\na10\n")
  writeFileSync(join(root, "docs", "README.adoc"), "= Master\n\nlink:chapter.adoc[Chapter].\n")
  writeFileSync(
    join(root, "docs", "chapter.adoc"),
    "See `code/App.java:5-6` and `./code/App.java:5-6`, intact `./code/App.java:9-10`.\n",
  )
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const base = git(root, "rev-parse", "HEAD")
  writeFileSync(join(root, "code", "App.java"), "a1\na2\na3\na4\nMOD\na6\na7\na8\na9\na10\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  stamp(root, base)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.equal(r.out.match(/changed {2}code\/App\.java:5-6/g).length, 2)
  assert.match(r.out, /changed {2}code\/App\.java:5-6 \(written as '\.\/code\/App\.java:5-6'\)/)
})

// --- F1 (third review): one configuration, options removed --------------------

test("the removed rewriting and selector options are refused (exit 2), never half-applied", () => {
  // The --fix-moved rewriter caused the stale-rewrite class; the selector
  // flags caused the config-drift class. All are gone and must fail loudly.
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  const before = readFileSync(join(root, "docs", "chapter.adoc"), "utf8")
  for (const gone of ["--fix-moved", "--report-moved", "--conf", "--docs", "--attr", "--ext", "--skip", "--root-file"]) {
    const r = run(root, [gone, "x"])
    assert.equal(r.exit, 2, `${gone}: ${r.out}`)
    assert.match(r.out, /unrecognized arguments/)
  }
  assert.equal(readFileSync(join(root, "docs", "chapter.adoc"), "utf8"), before)
})

// --- F1 (this round): the stamp is the commit alone; policy flips never hide the report ---

test("a legacy two-line stamp still drives the report: only the first line is the commit", () => {
  // Migration control: a stamp written by an older verificar.sh carries an
  // inert `selection <hash>` second line. The detector must read the SHA and
  // report, not refuse.
  const { root, stamp: base } = repo()
  mutate(root)
  writeFileSync(join(root, "docs", ".verified-at"), `${base}\nselection ${"0".repeat(64)}\n`)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /changed {2}code\/App\.java:5-6/)
})

test("a conf policy flip never hides the drift report (the stamp is the commit, not the configuration)", () => {
  // The F1 class: the old digest guard turned a policy change into exit 2 and
  // sent the user to restamp, absorbing unreviewed drift. Now the report runs
  // against the stamped SHA whatever the conf says.
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  assert.equal(run(root).exit, 1) // drift pending
  mkdirSync(join(root, "docs", "tools"), { recursive: true })
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "REQUIRE_RENDER=1\n")
  const flip = run(root)
  assert.equal(flip.exit, 1, `a policy flip must not hide the report:\n${flip.out}`)
  assert.match(flip.out, /changed {2}code\/App\.java:5-6/)
  // Same after the flip changes shape (attributes): still the report, never
  // a "different checker policy" refusal.
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "REQUIRE_RENDER=1\nATTRS=\"src=code\"\n")
  const flip2 = run(root)
  assert.equal(flip2.exit, 1, flip2.out)
  assert.doesNotMatch(flip2.out, /checker policy/)
  // Control: removing the conf again changes nothing.
  rmSync(join(root, "docs", "tools", "docs-workflow.conf"))
  assert.equal(run(root).exit, 1)
})

test("the F1 probe scenario: pending drift stays a report with REQUIRE_MERMAID=1 and the wrong citation is listed", () => {
  // The review's probe, as a fixture: doc cites `code.js:2`; a line is
  // inserted so the written number now reads 'rule A'; turning the Mermaid
  // gate mandatory must NOT produce a re-stamp order — the report keeps
  // exit 1 and shows the wrong written line, leaving the review in charge.
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-f1conf-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs"), { recursive: true })
  writeFileSync(join(root, "code.js"), "rule A\nrule B\nrule C\n")
  writeFileSync(join(root, "docs", "README.md"), "# Guide\n\nRule B: `code.js:2`.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "baseline")
  const base = git(root, "rev-parse", "HEAD")
  stamp(root, base)
  writeFileSync(join(root, "code.js"), "inserted line\nrule A\nrule B\nrule C\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "shift source")
  const first = run(root)
  assert.equal(first.exit, 1, first.out)
  assert.match(first.out, /at head written: rule A/)
  const stampBytes = readFileSync(join(root, "docs", ".verified-at"))
  mkdirSync(join(root, "docs", "tools"), { recursive: true })
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "REQUIRE_MERMAID=1\n")
  const second = run(root)
  assert.equal(second.exit, 1, `REQUIRE_MERMAID must not turn the report into a setup error:\n${second.out}`)
  assert.match(second.out, /at head written: rule A/)
  assert.deepEqual(readFileSync(join(root, "docs", ".verified-at")), stampBytes, "the detector leaves the stamp alone")
})

// --- F2 (round 4): the chapter inventory never invalidates the stamp ----------

test("adding or removing a chapter while drift is pending keeps the report (exit 1)", () => {
  const { root, stamp: base } = repo()
  mutate(root)
  stamp(root, base)
  assert.equal(run(root).exit, 1) // drift pending
  // Normal flow: the chapter list grows and shrinks on top of the pending
  // drift. The old digest covered the document list, so this refused the
  // stamp (exit 2, no report) and invited a restamp that absorbed the
  // unreviewed drift; the inventory is not policy anymore.
  writeFileSync(join(root, "docs", "appendix.adoc"), "== Appendix\nExtra.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "add chapter")
  const r = run(root)
  assert.equal(r.exit, 1, `a new chapter must not hide the drift report:\n${r.out}`)
  assert.match(r.out, /changed {2}code\/App\.java:5-6/)
  // Removing it again is inventory too: still a report.
  rmSync(join(root, "docs", "appendix.adoc"))
  git(root, "add", "-A")
  git(root, "commit", "-qm", "remove chapter again")
  assert.equal(run(root).exit, 1)
})

test("conf DOCS_DIR moves the stamp and the tree; conf attrs resolve without manual forwarding", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-conf-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  for (const dir of ["handbook", "code", "docs/tools"]) mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, "code", "App.java"), "a1\na2\na3\na4\na5\n")
  writeFileSync(join(root, "handbook", "README.adoc"), "= Master\n\nlink:chapter.adoc[Chapter].\n")
  writeFileSync(join(root, "handbook", "chapter.adoc"), "Runs.footnote:[`{code}/App.java:5`]Text.\n")
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=handbook\nATTRS=\"code=code\"\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const base = git(root, "rev-parse", "HEAD")
  writeFileSync(join(root, "code", "App.java"), "a1\na2\na3\na4\nMOD\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  writeFileSync(join(root, "handbook", ".verified-at"), `${base}\n`)
  const r = run(root) // no manual attribute forwarding: the one conf carries it to cites through the selection
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /handbook\/chapter\.adoc:\n {2}changed {2}code\/App\.java:5/)
  // The stamp also lives under the configured tree: without DOCS_DIR the
  // resolver looks for docs/.verified-at and the run is a setup error.
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="code=code"\n')
  const noConf = run(root)
  assert.equal(noConf.exit, 2, noConf.out)
  assert.match(noConf.out, /docs\/\.verified-at/)
})

test("a configured tree holding no documents is a setup error, not a clean report", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-empty-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "empty"), { recursive: true })
  mkdirSync(join(root, "docs", "tools"), { recursive: true })
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=empty\n")
  const head = (git(root, "commit", "-q", "--allow-empty", "-m", "one"), git(root, "rev-parse", "HEAD"))
  writeFileSync(join(root, "empty", ".verified-at"), `${head}\n`)
  const r = run(root)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /holds no documents/)
})

// The configuration file is cited by every citation: its ATTRS decide which
// file each citation names. A committed redirect (src=a -> src=b, both trees
// existing) must not report "no drift" — the citation now reads a different
// file and the report has to say so.
function confRepo() {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-redirect-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  for (const dir of ["a", "b", "docs/tools"]) mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, "a", "rule.js"), "line A1\nrule A\n")
  writeFileSync(join(root, "b", "rule.js"), "line B1\ndifferent rule\n")
  writeFileSync(join(root, "docs", "README.adoc"), "= Master\n\nlink:chapter.adoc[Chapter].\n")
  writeFileSync(join(root, "docs", "chapter.adoc"), "Rule.footnote:[`{src}/rule.js:1-2`]Text.\n")
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=a"\n')
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const stamp = git(root, "rev-parse", "HEAD")
  return { root, stamp }
}

test("a committed ATTRS redirect lists every citation as config changed, exit 1, never 'no drift'", () => {
  const { root, stamp: base } = confRepo()
  stamp(root, base)
  // Redirect the citation between two existing directories: only the conf
  // changes, no code moves, and the citation silently starts naming the
  // other file's lines.
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=b"\n')
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.doesNotMatch(r.out, /no drift/)
  assert.match(r.out, /docs\/chapter\.adoc:\n {2}config changed b\/rule\.js:1-2/)
  // The review sees what the citation reads TODAY under the new configuration.
  assert.match(r.out, / {6}at head: line B1 \| different rule/)
  assert.match(r.out, /config changed: 1 citations listed above .*docs\/tools\/docs-workflow\.conf/)
})

// --- F7 (this round): a skipped citation is resolved by the conf too -----------

function siblingCite(root) {
  writeFileSync(
    join(root, "docs", "chapter.adoc"),
    "Rule.footnote:[`{src}/rule.js:1-2`, sibling `../sibling/rule.js:3`]Text.\n",
  )
  git(root, "add", "-A")
  git(root, "commit", "-qm", "cite sibling")
}

test("F7: a conf change lists a skipped (sibling-absent) citation too — never 'no drift'", () => {
  const { root } = confRepo()
  siblingCite(root)
  const stampSha = git(root, "rev-parse", "HEAD")
  stamp(root, stampSha)
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=b"\n') // conf-only change: no code moves
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.doesNotMatch(r.out, /no drift/)
  // The skipped citation joins the review with its skip reason: the conf is
  // what decides whether it is checked and against which file.
  assert.match(r.out, /config changed \.\.\/sibling\/rule\.js:3 \(skipped: sibling repository absent/)
  assert.match(r.out, /skipped: 1 citations not checked \(sibling repository absent/)
})

test("F7: a skipped citation alone is listed with its reason and does not fail the report", () => {
  const { root } = confRepo()
  siblingCite(root)
  const stampSha = git(root, "rev-parse", "HEAD")
  stamp(root, stampSha)
  writeFileSync(join(root, "b", "rule.js"), "line B1\ndifferent rule\nB3\n") // the conf points at a/, untouched
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /no drift/)
  assert.match(r.out, /skipped: 1 citations not checked \(sibling repository absent/)
})

// --- F5 (round 2): conf-change status comes from the conf's diff, never from
// today's citation count: a tree whose citations are all gone must not report
// "no drift" over a committed configuration change.

test("F5: a conf change with zero cited targets is still listed (0 affected) and still exits 1", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-zero-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  mkdirSync(join(root, "docs", "tools"), { recursive: true })
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=code"\n')
  writeFileSync(join(root, "docs", "README.md"), "# Project guide\n\nThis guide is an introduction.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "intro without citations")
  const base = git(root, "rev-parse", "HEAD")
  stamp(root, base)
  // A committed, policy-only conf change with NOTHING citing anywhere: there
  // is no citation to mark `config changed` — and nothing to review either,
  // which is exactly why the conf change must speak for itself (the old
  // status was `no drift`, exit 0: a gutted configuration restamped clean).
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=code"\nREQUIRE_RENDER=0\n')
  git(root, "add", "-A")
  git(root, "commit", "-qm", "change render policy")
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.doesNotMatch(r.out, /no drift/)
  assert.match(r.out, /config changed: 0 citations affected .*docs\/tools\/docs-workflow\.conf/)
  // Once a citation exists again, the same conf change surfaces it as before.
  mkdirSync(join(root, "code"))
  writeFileSync(join(root, "code", "rule.js"), "const rule = true;\n")
  writeFileSync(join(root, "docs", "README.md"), "# Project guide\n\nThe rule is on: `{src}/rule.js:1`.\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "add a citation")
  const again = run(root)
  assert.equal(again.exit, 1, again.out)
  assert.match(again.out, /config changed: 1 citations listed above/)
})

test("an uncommitted configuration change is invisible to the diff-based report (no drift, exit 0)", () => {
  const { root, stamp: base } = confRepo()
  stamp(root, base)
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=b"\n')
  const r = run(root)
  // The report is relative to committed history: an unstaged conf edit has
  // not happened yet as far as the stamp can see.
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /no drift/)
})

test("an insertion at a cited range's end line is not drift; inside a wider range it is", () => {
  const { root, stamp: base } = repo()
  writeFileSync(join(root, "docs", "chapter.adoc"), "End `code/App.java:1-2`, wider `code/App.java:1-3`.\n")
  // One line inserted after old line 2 (git's -U0 hunk starts at the line
  // before an insertion, so the hunk reads -2,0): the hunk lands exactly on
  // the end line of the first citation and strictly inside the second.
  writeFileSync(join(root, "code", "App.java"), "a1\na2\nNEW\na3\na4\na5\na6\na7\na8\na9\na10\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "two")
  stamp(root, base)
  const r = run(root)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, / {2}changed {2}code\/App\.java:1-3/)
  // The control above proves the same file and report fire for an inside
  // insertion; the boundary citation must stay clean.
  assert.doesNotMatch(r.out, /^ {2}changed {2}code\/App\.java:1-2$/m)
})

// --- the selection handoff -----------------------------------------------------

test("a run handed the wrapper's selection JSON reads exactly that tree (no second conf read)", () => {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-drift-sel-"))
  roots.push(root)
  git(root, "init", "-q", "-b", "main")
  for (const dir of ["handbook", "code", "docs/tools"]) mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=handbook\n")
  writeFileSync(join(root, "handbook", "README.adoc"), "= Guide\n\nSee `code/App.java:2`.\n")
  writeFileSync(join(root, "code", "App.java"), "a1\na2\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "one")
  const base = git(root, "rev-parse", "HEAD")
  writeFileSync(join(root, "code", "App.java"), "insert\na1\na2\n")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "shift")
  // Freeze the selection, then move DOCS_DIR away: a detector that re-read the
  // conf would lose the handbook tree and the handbook stamp; handed the JSON,
  // it still reports the drift on the frozen selection.
  const selFile = join(root, "sel.json")
  const resolved = spawnSync("python3", [join(skillScripts, "dwconf.py"), "resolve", "--root", root, "--json"], { encoding: "utf8" })
  writeFileSync(selFile, resolved.stdout)
  writeFileSync(join(root, "handbook", ".verified-at"), `${base}\n`)
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=docs\n")
  const r = run(root, ["--selection", selFile])
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /handbook\/README\.adoc:\n {2}moved\? {3}code\/App\.java:2 -> 3/)
})
