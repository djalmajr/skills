// Unit tests for dwconf.py, the one resolver every docs-workflow consumer
// runs on: the conf is the single configuration source (a fixed path, no
// environment, no command-line override), it is data (a shell line in it never
// executes), the selection is one sorted, skip-filtered list with no policy
// hash anywhere (the stamp records only the verified commit, so a configuration
// change is an ordinary diff), and a malformed, unsupported or duplicated conf
// entry is a setup error instead of a silently ignored line.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const script = join(here, "..", "skills/docs-workflow/scripts/dwconf.py")
const roots = []

// A tree: docs/ with two documents, handbook/ with one, AGENTS.md at the root.
function fixture(conf) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-conf-"))
  roots.push(root)
  mkdirSync(join(root, "docs", "sub"), { recursive: true })
  mkdirSync(join(root, "handbook"), { recursive: true })
  writeFileSync(join(root, "docs", "README.adoc"), "= Master\n")
  writeFileSync(join(root, "docs", "sub", "01-a.adoc"), "== One\n")
  writeFileSync(join(root, "handbook", "README.adoc"), "= Handbook\n")
  writeFileSync(join(root, "AGENTS.md"), "agent notes\n")
  if (conf !== undefined) {
    mkdirSync(join(root, "docs", "tools"), { recursive: true })
    writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), conf)
  }
  return root
}

function resolve(root, args = [], { cwd, env } = {}) {
  const r = spawnSync("python3", [script, "resolve", "--root", root, ...args, "--json"], {
    encoding: "utf8",
    cwd,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...env },
  })
  return { exit: r.status, out: r.stdout + r.stderr, json: r.status === 0 ? JSON.parse(r.stdout) : null }
}

function printView(args, { cwd } = {}) {
  const r = spawnSync("python3", [script, ...args], {
    encoding: "utf8",
    cwd,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  })
  return { exit: r.status, out: r.stdout + r.stderr }
}

function selJson(root) {
  const r = spawnSync("python3", [script, "resolve", "--root", root, "--json"], {
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout)
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

// --- the default selection -----------------------------------------------------

test("no conf: walks docs/, sorted and root-relative, base skips applied", () => {
  const root = fixture()
  const sel = resolve(root).json
  assert.deepEqual(sel.files, ["docs/README.adoc", "docs/sub/01-a.adoc"])
  assert.ok(!sel.files.includes("AGENTS.md"), "AGENTS.md is a base skip")
  assert.equal(sel.docsDir, "docs")
  assert.equal(sel.master, join("docs", "README.adoc"))
  assert.equal(sel.requireMermaid, "0")
  assert.equal(sel.requireRender, "0")
})

test("the selection publishes no policy hash: no digest key, --print digest refused", () => {
  // The stamp records only the verified commit; a configuration change is a
  // diff like any other. The resolver therefore carries no policy identity:
  // not in the JSON, and not as a view. (The DIGEST-line check of the `all`
  // view lives in the --print all test below.)
  const root = fixture("DOCS_DIR=handbook\n")
  const sel = resolve(root).json
  assert.ok(!("digest" in sel), "the selection JSON holds no digest field")
  const selFile = join(root, "sel.json")
  writeFileSync(selFile, JSON.stringify(sel))
  const view = printView(["show", "--file", selFile, "--print", "digest"])
  assert.equal(view.exit, 2, view.out)
  assert.match(view.out, /--print expects all/)
})

// --- the conf configures, as data ----------------------------------------------

test("DOCS_DIR from the conf moves the selection and the master", () => {
  const sel = resolve(fixture("DOCS_DIR=handbook\n")).json
  assert.deepEqual(sel.files, ["handbook/README.adoc"])
  assert.equal(sel.docsDir, "handbook")
  assert.equal(sel.master, join("handbook", "README.adoc"))
})

test("a selected tree without a README.adoc master selects docs with master null", () => {
  const root = fixture("DOCS_DIR=handbook\n")
  rmSync(join(root, "handbook", "README.adoc"))
  writeFileSync(join(root, "handbook", "guide.adoc"), "== Guide\n")
  const sel = resolve(root).json
  assert.equal(sel.master, null)
})

test("SKIPS filters the walk; a skip that excludes everything selects no document", () => {
  const sel = resolve(fixture("SKIPS=sub\n")).json
  assert.deepEqual(sel.files, ["docs/README.adoc"])
  const empty = resolve(fixture("SKIPS=docs/\n")).json
  assert.deepEqual(empty.files, [])
})

test("ATTRS, ROOT_FILES and EXT reach the selection; a malformed ATTRS entry is refused", () => {
  const sel = resolve(fixture('ATTRS="src=code doc=docs/sub"\nROOT_FILES="pom.xml"\nEXT=.*[.](adoc|md)\n')).json
  assert.deepEqual(sel.attrs, { src: "code", doc: "docs/sub" })
  assert.deepEqual(sel.rootFiles, ["pom.xml"])
  assert.equal(sel.ext, ".*[.](adoc|md)")
  const bad = resolve(fixture("ATTRS=broken\n"))
  assert.equal(bad.exit, 2, bad.out)
  assert.match(bad.out, /ATTRS: 'broken' is not a NAME=PATH pair/)
})

test("a duplicate ATTRS name is a setup error in either order (no last-value-wins)", () => {
  // The citator resolved one name to one path; reordering two entries of the
  // same name used to silently switch the cited file while every view stayed
  // the same — a configuration error now, in both orders.
  for (const conf of ['ATTRS="src=code src=other"\n', 'ATTRS="src=other src=code"\n']) {
    const r = resolve(fixture(conf))
    assert.equal(r.exit, 2, `${conf}: ${r.out}`)
    assert.match(r.out, /ATTRS: attribute name 'src' declared twice/)
  }
  // Control: distinct names, any order, resolve fine.
  for (const conf of ['ATTRS="src=code other=docs"\n', 'ATTRS="other=docs src=code"\n']) {
    const r = resolve(fixture(conf))
    assert.equal(r.exit, 0, `${conf}: ${r.out}`)
  }
})

test("REQUIRE_* gate flags surface", () => {
  const sel = resolve(fixture("REQUIRE_MERMAID=1\n")).json
  assert.equal(sel.requireMermaid, "1")
  assert.equal(sel.requireRender, "0")
})

// --- the conf is the one source: no path, no environment ------------------------

test("a conf elsewhere is never consulted: the path is decided by the root alone", () => {
  const root = fixture()
  const elsewhere = mkdtempSync(join(tmpdir(), "docs-workflow-conf-cwd-"))
  roots.push(elsewhere)
  writeFileSync(join(elsewhere, "my.conf"), "DOCS_DIR=handbook\n")
  const sel = resolve(root, [], { cwd: elsewhere }).json
  assert.deepEqual(sel.files, ["docs/README.adoc", "docs/sub/01-a.adoc"])
})

test("DOCS_WORKFLOW_CONF is gone: the environment variable no longer points the conf (rejected source)", () => {
  // The variable was a removed override. Setting it next to a fixture whose
  // default conf says nothing must change nothing: the selection still walks
  // docs/, not the file the variable names.
  const root = fixture("DOCS_DIR=docs\n")
  const elsewhere = mkdtempSync(join(tmpdir(), "docs-workflow-conf-env-"))
  roots.push(elsewhere)
  writeFileSync(join(elsewhere, "env.conf"), "DOCS_DIR=handbook\n")
  const sel = resolve(root, [], { cwd: elsewhere, env: { DOCS_WORKFLOW_CONF: "env.conf" } }).json
  assert.deepEqual(sel.files, ["docs/README.adoc", "docs/sub/01-a.adoc"])
})

// --- the conf is data, never code -----------------------------------------------

test("a shell assignment in the conf is an unsupported key, not an executed line", () => {
  const root = fixture("EVIL=$(touch PWNED)\n")
  const r = resolve(root)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /unsupported key: EVIL/)
  assert.ok(!existsSync(join(root, "PWNED")), "the conf must never reach the shell")
})

test("the removed CHECK_CITES_ARGS key is now an unsupported key (rejected source)", () => {
  // CHECK_CITES_ARGS bundled the checker arguments; the bag is gone, so the
  // key names nothing and must fail loudly instead of being ignored.
  const r = resolve(fixture('CHECK_CITES_ARGS="--docs docs"\n'))
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /unsupported key: CHECK_CITES_ARGS/)
})

test("the removed MERMAID_FROM key is now an unsupported key (rejected source)", () => {
  // Diagram dependencies now load from the checker installation only, so the
  // conf no longer has a way to redirect them — the key must fail, not work.
  const r = resolve(fixture("MERMAID_FROM=vendor/mm\n"))
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /unsupported key: MERMAID_FROM/)
})

test("a malformed conf line is a setup error, with the offending line named", () => {
  const r = resolve(fixture("# ok\nnot an assignment\n"))
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /docs-workflow\.conf:2: not a KEY=value assignment/)
})

test("a CRLF conf is data like any other", () => {
  const sel = resolve(fixture("DOCS_DIR=handbook\r\nREQUIRE_RENDER=1\r\n")).json
  assert.deepEqual(sel.files, ["handbook/README.adoc"])
  assert.equal(sel.requireRender, "1")
})

// --- the resolver CLI selects nothing -------------------------------------------

for (const flag of ["--conf", "--docs", "--attr", "--skip", "--ext"]) {
  test(`the removed command-line override ${flag} is refused by the resolver, never dropped`, () => {
    const r = resolve(fixture(), [flag, "x"])
    assert.equal(r.exit, 2, r.out)
    assert.match(r.out, new RegExp(`unsupported argument: ${flag}`))
  })
}

test("a selected path containing a newline is a setup error", () => {
  // One path per argument is the contract with the shell wrapper; the resolver
  // refuses to produce a selection it cannot print line by line.
  const root = fixture()
  writeFileSync(join(root, "docs", "first\nsecond.adoc"), "x\n")
  const r = resolve(root)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /newline/)
})

// --- the selection handoff -------------------------------------------------------

test("--print all gives the wrapper scalars, a FILES marker and absolute paths, one per line", () => {
  const root = fixture("DOCS_DIR=handbook\n")
  const selFile = join(root, "sel.json")
  writeFileSync(selFile, JSON.stringify(selJson(root)))
  const r = printView(["show", "--file", selFile, "--print", "all"])
  assert.equal(r.exit, 0, r.out)
  const lines = r.out.trimEnd().split("\n")
  const scalars = Object.fromEntries(lines.slice(0, lines.indexOf("FILES")).map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1)]))
  assert.equal(scalars.DOCS_DIR, join(root, "handbook"))
  assert.equal(scalars.MASTER, join(root, "handbook", "README.adoc"))
  assert.equal(scalars.ADOCS, "1")
  assert.equal(scalars.REQUIRE_MERMAID, "0")
  assert.equal(scalars.REQUIRE_RENDER, "0")
  assert.equal(scalars.COUNT, "1")
  assert.ok(!("DIGEST" in scalars), "the scalar view carries no policy hash line")
  assert.deepEqual(lines.slice(lines.indexOf("FILES") + 1), [join(root, "handbook", "README.adoc")])
})

test("show reads only the selection JSON: after the conf changes, the frozen view is unchanged", () => {
  const root = fixture("DOCS_DIR=docs\n")
  const selFile = join(root, "sel.json")
  writeFileSync(selFile, JSON.stringify(selJson(root)))
  writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=handbook\n")
  const view = printView(["show", "--file", selFile, "--print", "all"]).out
  assert.match(view, new RegExp(`DOCS_DIR=${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/docs`))
  assert.ok(readFileSync(selFile, "utf8").includes("docs/README.adoc"))
})

test("a file that is not a selection JSON is refused by show", () => {
  const root = fixture()
  const r = printView(["show", "--file", join(root, "AGENTS.md"), "--print", "all"])
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /not a selection JSON/)
})
