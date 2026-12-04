import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "skills/docs-workflow/scripts/check-cites.py")
const roots = []

// A tiny repository: five lines of "code" plus the document that cites it.
const APP = "line one\nline two\nline three\nline four\nline five\n"
const UTIL = "alpha\nbeta\ngamma\n"

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-cites-"))
  roots.push(root)
  for (const [relative, contents] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  return root
}

function run(root, extraArgs = []) {
  const result = spawnSync("python3", [script, "--root", root, ...extraArgs], { encoding: "utf8" })
  return { exit: result.status, out: result.stdout + result.stderr }
}

function doc(root, body, extraArgs = []) {
  const result = run(fixture({ "docs/chapter.adoc": body, "src/App.java": APP, "src/util.java": UTIL, "docker/env.dev_local": "a\nb\nc\n", ...extraArgs[0] }), extraArgs[1])
  return result
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

test("a citation to a line that exists passes and is counted", () => {
  const root = fixture({ "docs/chapter.adoc": "Text.footnote:[`src/App.java:2`]More.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /chapter\.adoc: 1 ok, 0 problems/)
})

test("a range is checked end to end", () => {
  const root = fixture({ "docs/chapter.adoc": "See `src/App.java:4-5`.", "src/App.java": APP })
  assert.equal(run(root).exit, 0)
})

test("a line beyond the end of the file fails with the file and its size", () => {
  const root = fixture({ "docs/chapter.adoc": "See `src/App.java:999`.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/App\.java:999-999 \(has 5 lines\)/)
})

test("a citation to a file that does not exist fails as missing, not silent", () => {
  const root = fixture({ "docs/chapter.adoc": "See `src/Gone.java:1`.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /missing file src\/Gone\.java/)
})

test("a short form inherits the path cited before it in the same note", () => {
  const root = fixture({
    "docs/chapter.adoc": "Hold.footnote:[`src/App.java:1-2` and `:4`]Text.",
    "src/App.java": APP,
  })
  const ok = run(root)
  assert.equal(ok.exit, 0, ok.out)
  assert.match(ok.out, /chapter\.adoc: 2 ok, 0 problems/)
})

test("an out-of-range short form is checked against the inherited file, not skipped", () => {
  const root = fixture({
    "docs/chapter.adoc": "Hold.footnote:[`src/App.java:1-2` and `:999`]Text.",
    "src/App.java": APP,
  })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/App\.java:999-999/)
})

test("inside a note, the short form inherits the last path of the note, not of the file", () => {
  // The note switches from App.java (5 lines) to util.java (3 lines). `:4` must
  // resolve against util.java, where line 4 does not exist. This is the class of
  // finding where a note returns to an earlier source and the short form
  // silently points at the wrong file.
  const root = fixture({
    "docs/chapter.adoc": "Two.footnote:[`src/App.java:1-2` then `src/util.java:1` and `:4`]Text.",
    "src/App.java": APP,
    "src/util.java": UTIL,
  })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/util\.java:4-4 \(has 3 lines\)/)
})

test("a short form with no earlier path fails instead of being dropped", () => {
  const root = fixture({ "docs/chapter.adoc": "Orphan `:12` here.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /short form with no earlier path :12/)
})

test("prose 'line N' resolves through the same inheritance", () => {
  const good = fixture({ "docs/chapter.adoc": "See `src/App.java:1`; line 3 agrees.", "src/App.java": APP })
  assert.equal(run(good).exit, 0)
  const bad = fixture({ "docs/chapter.adoc": "See `src/App.java:1`; line 999 does not.", "src/App.java": APP })
  const r = run(bad)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/App\.java:999-999/)
})

test("a word that merely contains src followed by a number is not a citation", () => {
  // Acceptance is what excludes these: the token has no extension, is not a
  // declared root file and does not exist, so it is prose, not a citation.
  const root = fixture({ "docs/chapter.adoc": "The ordersrc:12 batch and resources:8080 are ports, not paths.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /chapter\.adoc: 0 ok, 0 problems/)
})

test("a path inside a URL or after host:port is not read as a citation", () => {
  // The safety net masks `http(s)://…` and cannot start a match after `:` or
  // `/`, so neither the scheme URL nor the bare host:port path feeds it a
  // citation. Without either guard the net reads a path out of the URL and
  // reports a missing file the document never cites.
  const root = fixture({
    "docs/chapter.adoc": "Call GET http://localhost:8080/api/src/Health.java:1, or 127.0.0.1:8080/api/src/Health.java:1, first.",
    "src/App.java": APP,
  })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /0 ok, 0 problems/)
})

test("an extension with an underscore is a path and gets checked", () => {
  const root = fixture({
    "docs/chapter.adoc": "Set it in `docker/env.dev_local:1` and `docker/env.dev_local:99`.",
    "src/App.java": APP,
    "docker/env.dev_local": "a\nb\nc\n",
  })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file docker\/env\.dev_local:99-99 \(has 3 lines\)/)
})

test("an underscore-extension path that does not exist fails as missing, not dropped", () => {
  // The narrow-extension failure mode: a path the checker does not read as a
  // path is dropped in silence, and the short form after it inherits some other
  // file. A missing underscore path must report, like any other path.
  const root = fixture({
    "docs/chapter.adoc": "Set it in `docker/env.other_local:1` and `:2`.",
    "src/App.java": APP,
    "docker/env.dev_local": "a\nb\nc\n",
  })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /missing file docker\/env\.other_local/)
})

test("a stray backtick on a line does not hide the citations after it", () => {
  // The odd backtick shifts the span pairing; the safety net still reads the
  // citation on that line as a long form.
  const bad = fixture({ "docs/chapter.adoc": "See `src/App.java:2 and `src/util.java:99` plus text.", "src/App.java": APP, "src/util.java": UTIL })
  const r = run(bad)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/util\.java:99-99/)
  const control = fixture({ "docs/chapter.adoc": "See `src/App.java:2` and `src/util.java:1` plus text.", "src/App.java": APP, "src/util.java": UTIL })
  const ok = run(control)
  assert.equal(ok.exit, 0, ok.out)
  assert.match(ok.out, /2 ok, 0 problems/)
})

test("a machine-local path in the text fails the check", () => {
  const root = fixture({ "docs/chapter.adoc": "Copy it from /Users/dev/project/src/App.java:1 which cites `src/App.java:1`.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /machine-local path/)
})

test("a numbered internal rule list fails the check", () => {
  const root = fixture({ "docs/chapter.adoc": "Rule BR-REQ-042 covers this, see `src/App.java:1`.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 1)
  assert.match(r.out, /numbered internal rule list/)
})

test("a citation into an absent sibling repository is skipped with a count", () => {
  const root = fixture({ "docs/chapter.adoc": "Sibling.footnote:[`../sister/src/Other.java:1`]Text.", "src/App.java": APP })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /warning: 1 citations not checked \(sibling repository absent\)/)
})

test("a declared attribute (conf ATTRS) resolves before the paths are checked", () => {
  const root = fixture({
    "docs/tools/docs-workflow.conf": 'ATTRS="src=src"\n',
    "docs/chapter.adoc": "Runs.footnote:[`{src}/App.java:2`]Text.",
    "src/App.java": APP,
  })
  assert.equal(run(root).exit, 0)
  const stale = fixture({
    "docs/tools/docs-workflow.conf": 'ATTRS="src=src"\n',
    "docs/chapter.adoc": "Runs.footnote:[`{src}/App.java:999`]Text.",
    "src/App.java": APP,
  })
  assert.match(run(stale).out, /outside file src\/App\.java:999-999/)
})

test("the removed selector flags and positional files are refused, never dropped", () => {
  // The checker arguments moved into the one conf; a flag from an older
  // command line must stop the run instead of silently widening the tree.
  const root = fixture({ "docs/chapter.adoc": "See `src/App.java:1`.", "src/App.java": APP })
  for (const gone of [["--attr", "a=b"], ["--docs", "docs"], ["--skip", "x"], ["--ext", ".*"], ["--root-file", "x"], ["docs/chapter.adoc"]]) {
    const r = run(root, gone)
    assert.equal(r.exit, 2, `${gone.join(" ")}: ${r.out}`)
    assert.match(r.out, /unrecognized arguments/)
  }
})

// --- F6: prose "line N" is a citation only in an unambiguous context ---------

test("prose 'line N' outside a citation context is text, not a citation", () => {
  const root = fixture({
    "docs/chapter.adoc": "The error message mentions line 999 in passing, see `src/App.java:1`.",
    "src/App.java": APP,
  })
  const r = run(root)
  assert.equal(r.exit, 0, r.out) // 999 is beyond the file: counting it would fail
})

test("prose 'line N' before any path on its line is not a citation", () => {
  const root = fixture({
    "docs/chapter.adoc": "It first says line 999, then cites `src/App.java:1`.",
    "src/App.java": APP,
  })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
})

test("a code span between the path and 'line N' breaks the citation context", () => {
  const root = fixture({
    "docs/chapter.adoc": "See `src/App.java:1` then `code` line 999 here.",
    "src/App.java": APP,
  })
  assert.equal(run(root).exit, 0)
})

test("prose 'line N' inside a footnote is checked through inheritance", () => {
  const ok = fixture({
    "docs/chapter.adoc": "See `src/App.java:1`. Note.footnote:[line 3 agrees.]More.",
    "src/App.java": APP,
  })
  assert.equal(run(ok).exit, 0)
  const bad = fixture({
    "docs/chapter.adoc": "See `src/App.java:1`. Note.footnote:[line 999 does not.]More.",
    "src/App.java": APP,
  })
  const r = run(bad)
  assert.equal(r.exit, 1)
  assert.match(r.out, /outside file src\/App\.java:999-999/)
})

test("'line N' inside inline code or a listing block is never a citation", () => {
  const root = fixture({
    "docs/chapter.adoc":
      "Write `line 999` literally.\n\n----\nThe listing says line 998 too.\n----\n\nSee `src/App.java:1`.\n",
    "src/App.java": APP,
  })
  assert.equal(run(root).exit, 0)
  const md = fixture({
    "docs/chapter.md": "```\nthe fence says line 998\n```\n\nSee `src/App.java:1`.\n",
    "src/App.java": APP,
  })
  assert.equal(run(md).exit, 0)
})

test("--json carries the original path spelling", () => {
  const root = fixture({
    "docs/tools/docs-workflow.conf": 'ATTRS="src=src"\n',
    "docs/chapter.adoc": "Runs.footnote:[`{src}/App.java:2`]Text.",
    "src/App.java": APP,
  })
  const r = run(root, ["--json"])
  const json = JSON.parse(r.out)
  assert.equal(json.citations.length, 1)
  const cite = json.citations[0]
  assert.equal(cite.path, "src/App.java")
  assert.equal(cite.written, "{src}/App.java") // the spelling the document wrote
  assert.equal(json.docs, 1)
})
