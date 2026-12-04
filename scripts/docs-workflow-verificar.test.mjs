// Gates around the verificar.sh wrapper itself (the pieces the per-checker
// suites cannot see): exit-code propagation from the Mermaid checker (only
// exit 2 may warn), the conf as the ONE configuration source (no path or
// value override anywhere), the selection JSON handed to every consumer, and
// the render step covering the selected documentation directory. The checker
// scripts are copied into a fixture tree so check-mermaid can be replaced by
// a stub with a controlled exit code, and PATH is built around a fake
// `asciidoctor` that records its argv so the render target is testable.
import assert from "node:assert/strict"
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const scripts = join(here, "..", "skills/docs-workflow/scripts")
const roots = []

const DOC = "= Master\n\nSee `code/App.java:1`.\n"
const CODE = "one\ntwo\nthree\n"

// A repository: tools/ holds a copy of every checker except check-mermaid.mjs,
// which is a stub exiting with STUB_EXIT; docs/ holds the tree; bin/ holds a
// tool PATH (python3, node, git) plus, unless asked otherwise, a fake
// asciidoctor exiting with ASC_EXIT and recording its argv.
function fixture({ conf, docsDir = "docs", asciidoctor = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-verificar-"))
  roots.push(root)
  const tools = join(root, "tools")
  mkdirSync(tools, { recursive: true })
  for (const f of ["verificar.sh", "check-cites.py", "check-lint.mjs", "dwconf.py"])
    copyFileSync(join(scripts, f), join(tools, f))
  writeFileSync(join(tools, "check-mermaid.mjs"), 'process.exit(Number(process.env.STUB_EXIT ?? "0"))\n')
  const docs = join(root, docsDir)
  mkdirSync(docs, { recursive: true })
  writeFileSync(join(docs, "README.adoc"), DOC)
  mkdirSync(join(root, "code"), { recursive: true })
  writeFileSync(join(root, "code", "App.java"), CODE)
  if (conf !== undefined) {
    mkdirSync(join(root, "docs", "tools"), { recursive: true })
    writeFileSync(join(root, "docs", "tools", "docs-workflow.conf"), conf)
  }
  const bin = join(root, "bin")
  mkdirSync(bin, { recursive: true })
  // Link the real executables, not version-manager shims (asdf, pyenv, nvm):
  // a shim re-resolves through the user's PATH, which this test replaces.
  const real = {
    python3: spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim(),
    node: process.execPath,
    git: spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim(),
  }
  for (const [tool, path] of Object.entries(real)) symlinkSync(path, join(bin, tool))
  if (asciidoctor) {
    writeFileSync(
      join(bin, "asciidoctor"),
      `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(join(root, "asciidoctor.argv"))}\nexit "\${ASC_EXIT:-0}"\n`,
    )
    chmodSync(join(bin, "asciidoctor"), 0o755)
  }
  // --stamp needs a commit to record.
  const git = (...a) =>
    spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...a], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PATH: `${bin}:/usr/bin:/bin`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", HOME: root },
    })
  git("init", "-q", "-b", "main")
  git("add", "-A")
  git("commit", "-qm", "one")
  return { root, tools, bin }
}

function run({ root, tools, bin }, args = [], env = {}, cwd) {
  const r = spawnSync("sh", [join(tools, "verificar.sh"), "--root", root, ...args], {
    encoding: "utf8",
    cwd,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PATH: `${bin}:/usr/bin:/bin`, ...env },
  })
  return { exit: r.status, out: r.stdout + r.stderr }
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

const stampPath = (root, docsDir = "docs") => join(root, docsDir, ".verified-at")
const stamped = (root, docsDir = "docs") => existsSync(stampPath(root, docsDir))

// --- F1 (round 3) / F7: the Mermaid exit code decides the gate ----------------

test("a rejected diagram (checker exit 1) fails the gate and blocks the stamp", () => {
  const f = fixture()
  const r = run(f, ["--stamp"], { STUB_EXIT: "1" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /mermaid check failed/)
  assert.ok(!stamped(f.root), `stamp must not be written over a failed gate:\n${r.out}`)
})

test("a missing parser (exit 2) warns but passes, and the stamp is written", () => {
  const f = fixture()
  const r = run(f, ["--stamp"], { STUB_EXIT: "2" })
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /mermaid check skipped/)
  assert.ok(stamped(f.root))
})

test("--require-mermaid turns the missing parser into a gate failure", () => {
  const f = fixture()
  const r = run(f, ["--require-mermaid"], { STUB_EXIT: "2" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /required/)
})

test("F7: any status beyond 1 and 2 fails the gate in both modes (only the missing parser may warn)", () => {
  const f = fixture()
  const plain = run(f, ["--stamp"], { STUB_EXIT: "3" })
  assert.equal(plain.exit, 1, `an unexpected status must not certify unchecked diagrams:\n${plain.out}`)
  assert.match(plain.out, /failed with status 3/)
  assert.ok(!stamped(f.root), "the stamp must not move over a checker that failed")
  const required = run(f, ["--require-mermaid", "--stamp"], { STUB_EXIT: "3" })
  assert.equal(required.exit, 1, required.out)
  assert.ok(!stamped(f.root))
  const signal = run(f, ["--stamp"], { STUB_EXIT: "154" }) // 128 + 26: killed by a signal
  assert.equal(signal.exit, 1, signal.out)
  assert.ok(!stamped(f.root))
})

test("a parsing checker (exit 0) keeps the gate green", () => {
  const f = fixture()
  assert.equal(run(f, [], { STUB_EXIT: "0" }).exit, 0)
})

// --- F1 (round 3): one configuration source, and an unread tree never passes --

test("DOCS_DIR from the conf moves the whole gate; a broken cite there fails it", () => {
  const f = fixture({
    conf: "DOCS_DIR=handbook\n",
    docsDir: "handbook",
  })
  writeFileSync(join(f.root, "handbook", "README.adoc"), "= Master\n\nSee `code/Gone.java:1`.\n")
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /missing file code\/Gone\.java/)
  assert.ok(!stamped(f.root, "handbook"))
})

test("ATTRS in the conf resolves attributes without manual forwarding", () => {
  const f = fixture({ conf: 'ATTRS="code=code"\n' })
  writeFileSync(join(f.root, "docs", "README.adoc"), "= Master\n\nSee `{code}/App.java:2`.\n")
  const r = run(f, [], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
})

test("a configured documentation tree holding no documents fails the gate", () => {
  const f = fixture({ conf: "DOCS_DIR=nowhere\n" })
  mkdirSync(join(f.root, "nowhere"), { recursive: true })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /refusing to certify/)
  assert.ok(!stamped(f.root, "nowhere"))
})

test("a malformed conf line is a setup error", () => {
  const f = fixture({ conf: "not an assignment\n" })
  const r = run(f, [], { STUB_EXIT: "0" })
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /not a KEY=value assignment/)
})

test("a shell assignment in the conf is an unsupported key, never an executed line", () => {
  // The lint can run against a checkout one only wants to inspect: the conf's
  // bytes must never reach the shell.
  const f = fixture({ conf: "EVIL=$(touch PWNED)\n" })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /unsupported key: EVIL/)
  assert.ok(!existsSync(join(f.root, "PWNED")), "the conf must be read as data")
})

test("the removed CHECK_CITES_ARGS key in a project conf is a setup error naming the supported keys (rejected source)", () => {
  // A project that still carries the old bundle must be told, not silently
  // reinterpreted: the key no longer exists.
  const f = fixture({ conf: 'CHECK_CITES_ARGS="--attr code=code"\n' })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /unsupported key: CHECK_CITES_ARGS/)
  assert.match(r.out, /supported: DOCS_DIR, ATTRS/)
})

test("the removed --conf path override is refused by the wrapper (rejected option), and DOCS_WORKFLOW_CONF is ignored", () => {
  const f = fixture({ conf: "DOCS_DIR=handbook\n", docsDir: "handbook" })
  const r = run(f, ["--conf", "other.conf"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /usage: sh verificar\.sh/)
  // The environment no longer points the conf anywhere: with the variable set
  // to a nonexistent file, the run on the tree's own conf still passes.
  const env = run(f, [], { STUB_EXIT: "0", DOCS_WORKFLOW_CONF: "nowhere.conf" })
  assert.equal(env.exit, 0, env.out)
})

test("a CRLF conf configures every consumer, the wrapper included", () => {
  const f = fixture({ conf: "DOCS_DIR=handbook\r\n", docsDir: "handbook" })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  assert.ok(stamped(f.root, "handbook"))
})

test("the conf's SKIPS policy decides what the gate reads and stamps", () => {
  const f = fixture({ docsDir: "handbook", conf: "DOCS_DIR=handbook\nSKIPS=draft\n" })
  writeFileSync(join(f.root, "handbook", "draft.adoc"), "= Draft\n\nSee `code/Gone.java:1`.\n")
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  assert.ok(stamped(f.root, "handbook"))
})

test("a skip policy that excludes every document fails the gate", () => {
  const f = fixture({ conf: "SKIPS=docs/\n" })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /refusing to certify/)
  assert.ok(!stamped(f.root))
})

test("the stamp holds the verified commit and nothing else: flags and conf changes never change its bytes", () => {
  // Decision: the stamp certifies "the citations matched the code at this
  // commit", not "under this gate". `--require-mermaid`/`--require-render`
  // and the conf decide what a run accepts; the stamp's bytes are HEAD alone.
  const f = fixture({ conf: 'ATTRS="code=code"\n' })
  writeFileSync(join(f.root, "docs", "README.adoc"), "= Master\n\nSee `{code}/App.java:2`.\n")
  const head = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: f.root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${f.bin}:/usr/bin:/bin` },
  }).stdout.trim()
  const first = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(first.exit, 0, first.out)
  const stamp1 = readFileSync(stampPath(f.root), "utf8")
  assert.equal(stamp1, `${head}\n`, "the stamp is the SHA and one line only")
  // The optional gates ON: the same bytes, because the stamp records no policy.
  const second = run(f, ["--stamp", "--require-mermaid", "--require-render"], { STUB_EXIT: "0" })
  assert.equal(second.exit, 0, second.out)
  assert.equal(readFileSync(stampPath(f.root), "utf8"), stamp1, "gates must not change what the stamp records")
  // A conf policy change (attributes, with the cited tree moved along so the
  // lint stays green) rewrites the same bytes.
  writeFileSync(join(f.root, "docs", "tools", "docs-workflow.conf"), 'ATTRS="code=other"\n')
  mkdirSync(join(f.root, "other"), { recursive: true })
  writeFileSync(join(f.root, "other", "App.java"), CODE)
  const third = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(third.exit, 0, third.out)
  assert.equal(readFileSync(stampPath(f.root), "utf8"), stamp1, "a conf change must not change the stamp's content")
  // And the inventory is noise too: a new chapter leaves the same one line.
  writeFileSync(join(f.root, "docs", "appendix.adoc"), "= Appendix\n\nSee `code/App.java:1`.\n")
  writeFileSync(join(f.root, "docs", "README.adoc"), "= Master\n\nSee `{code}/App.java:2`. link:appendix.adoc[Appendix].\n")
  const fourth = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(fourth.exit, 0, fourth.out)
  assert.equal(readFileSync(stampPath(f.root), "utf8"), stamp1, "a new chapter must not change the stamp")
})

// --- F6: one selected path per argument, components intact ---------------------

test("a documentation directory with a space reaches the Mermaid checker whole", () => {
  const f = fixture({ docsDir: "team docs", conf: "DOCS_DIR=team docs\n" })
  // The stub records its argv instead of exiting blindly: the gate must hand
  // it one argument per path, not a scalar the shell word-split.
  writeFileSync(
    join(f.tools, "check-mermaid.mjs"),
    `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(join(f.root, "argv.json"))}, JSON.stringify(process.argv.slice(4)))\n`,
  )
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  const argv = JSON.parse(readFileSync(join(f.root, "argv.json"), "utf8"))
  assert.deepEqual(argv, [join(f.root, "team docs", "README.adoc")])
})

// --- F10: the render step is a real gate, on the selected tree ----------------

test("a render failure fails the gate and blocks the stamp", () => {
  const f = fixture()
  const r = run(f, ["--stamp"], { STUB_EXIT: "0", ASC_EXIT: "1" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /asciidoctor render failed/)
  assert.ok(!stamped(f.root))
})

test("the render runs on the master with --verbose --failure-level WARN", () => {
  // The selection is one docs directory and the gate renders its master: no
  // verified directory is left unrendered; --verbose surfaces the renderer's
  // INFO records (F5) and --failure-level WARN turns warnings into failures.
  const f = fixture({ conf: "DOCS_DIR=handbook\n", docsDir: "handbook" })
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  const argv = readFileSync(join(f.root, "asciidoctor.argv"), "utf8").trimEnd().split("\n")
  assert.ok(argv.includes("--failure-level"), r.out)
  assert.ok(argv.includes("--verbose"), `${r.out}: the render step must run with --verbose`)
  assert.equal(argv[argv.length - 1], join(f.root, "handbook", "README.adoc"))
})

test("a Markdown-only tree says render does not apply", () => {
  const f = fixture({ conf: "DOCS_DIR=md\n" })
  rmSync(join(f.root, "docs", "README.adoc"))
  mkdirSync(join(f.root, "md"), { recursive: true })
  writeFileSync(join(f.root, "md", "README.md"), "# Master\n\nSee `code/App.java:1`.\n")
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /render does not apply: the selected tree holds no AsciiDoc/)
  assert.ok(stamped(f.root, "md"))
})

// --- F4 (round 4): required render over a tree that cannot render -------------

test("F4: an AsciiDoc tree without the README.adoc master fails when render is required", () => {
  // The review's probe: docs/README.md + book.adoc indexed, REQUIRE_RENDER on.
  // The old gate printed "render skipped: no AsciiDoc master" and stamped —
  // the announced render certified nothing.
  const f = fixture({ conf: "DOCS_DIR=md\nREQUIRE_RENDER=1\n" })
  rmSync(join(f.root, "docs", "README.adoc"))
  mkdirSync(join(f.root, "md"), { recursive: true })
  writeFileSync(join(f.root, "md", "README.md"), "# Master\n\n[Book](book.adoc)\n")
  writeFileSync(join(f.root, "md", "book.adoc"), "= Book\n\nSome content.\n")
  const r = run(f, ["--stamp", "--require-render"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /no master at .*README\.adoc/)
  assert.ok(!stamped(f.root, "md"), "the stamp must not certify an unrenderable required render")
})

test("F4: the same AsciiDoc-without-master tree only warns when render is not required", () => {
  const f = fixture({ conf: "DOCS_DIR=md\n" })
  rmSync(join(f.root, "docs", "README.adoc"))
  mkdirSync(join(f.root, "md"), { recursive: true })
  writeFileSync(join(f.root, "md", "README.md"), "# Master\n\n[Book](book.adoc)\n")
  writeFileSync(join(f.root, "md", "book.adoc"), "= Book\n\nSome content.\n")
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /render skipped: no AsciiDoc master/)
})

test("F1: REQUIRE_RENDER on a Markdown-only tree vacuously passes with a warning (exit 0)", () => {
  // A CI setup shared between a Markdown tree and an AsciiDoc one passes the
  // same invocation to both: the Markdown tree has nothing to render, so the
  // requirement passes vacuously and the stamp is still written.
  const f = fixture({ conf: "DOCS_DIR=md\nREQUIRE_RENDER=1\n" })
  rmSync(join(f.root, "docs", "README.adoc"))
  mkdirSync(join(f.root, "md"), { recursive: true })
  writeFileSync(join(f.root, "md", "README.md"), "# Master\n\nSee `code/App.java:1`.\n")
  const r = run(f, ["--stamp"], { STUB_EXIT: "0" })
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /render does not apply: the selected tree holds no AsciiDoc/)
  assert.match(r.out, /warning: REQUIRE_RENDER set on a Markdown-only tree/)
  assert.ok(stamped(f.root, "md"), "the vacuous render must not block the stamp")
})

test("F1: the published CI invocation passes over both shipped skeletons", () => {
  const hasDeps = existsSync(join(scripts, "node_modules", "mermaid", "package.json")) && existsSync(join(scripts, "node_modules", "jsdom", "package.json"))
  const hasAsciidoctor = spawnSync("sh", ["-c", "command -v asciidoctor"], { encoding: "utf8" }).status === 0
  const templates = join(here, "..", "skills/docs-workflow/templates")
  for (const variant of ["adoc", "md"]) {
    if (variant === "adoc" && !hasAsciidoctor) continue // the render step itself needs the renderer
    const a = hasDeps ? ["--require-mermaid", "--require-render"] : ["--require-render"]
    const r = spawnSync("sh", [join(scripts, "verificar.sh"), "--root", join(templates, variant), ...a], { encoding: "utf8" })
    assert.equal(r.status, 0, `${variant}: ${r.stdout}${r.stderr}`)
    if (variant === "md") assert.match(r.stdout + r.stderr, /render does not apply/) // the vacuous pass, not exit 2
  }
})

test("a missing Asciidoctor warns; --require-render makes it a failure", () => {
  const f = fixture({ asciidoctor: false })
  const warn = run(f, [], { STUB_EXIT: "0" })
  assert.equal(warn.exit, 0, warn.out)
  assert.match(warn.out, /render skipped/)
  const strict = run(f, ["--require-render"], { STUB_EXIT: "0" })
  assert.equal(strict.exit, 1, strict.out)
  assert.match(strict.out, /required/)
})

// The shipped skeletons are the contract: each variant is a self-contained
// checker root and the whole gate must pass over it. The Markdown root proves
// the no-render path (its conf sets no REQUIRE_RENDER) and prints the honest
// "does not apply" instead of pretending to render.
test("both shipped skeletons pass the whole gate over their own root", () => {
  for (const variant of ["adoc", "md"]) {
    const r = spawnSync("sh", [join(scripts, "verificar.sh"), "--root", join(here, "..", "skills/docs-workflow/templates", variant)], { encoding: "utf8" })
    assert.equal(r.status, 0, `${variant}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout, /documentation ok/)
    if (variant === "md") assert.match(r.stdout + r.stderr, /render does not apply/)
  }
})

// The format question is a presentation choice: the two shipped skeletons make
// the same claims, proven by the same resolved citation set (document stem,
// cited path, ranges, status) from the one citator.
test("the two shipped skeletons share the resolved citation set", () => {
  const cites = (fmt) => {
    const root = join(here, "..", "skills/docs-workflow/templates", fmt)
    const r = spawnSync("python3", [join(here, "..", "skills/docs-workflow/scripts/check-cites.py"), "--root", root, "--json"], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const d = JSON.parse(r.stdout)
    assert.equal(d.problems, 0, r.stdout)
    return d.citations.map((c) => [c.doc.replace(/\.(adoc|md)$/, ""), c.path, c.ranges, c.status].join(" | ")).sort()
  }
  const adoc = cites("adoc")
  assert.ok(adoc.length > 0, "the AsciiDoc skeleton cites nothing")
  assert.deepEqual(cites("md"), adoc)
})
