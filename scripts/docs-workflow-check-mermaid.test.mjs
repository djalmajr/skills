// Unit tests for check-mermaid.mjs: block detection (AsciiDoc and Markdown,
// LF and CRLF), the real parse when the dependencies are installed, and the
// dependency boundary — mermaid and jsdom resolve by explicit path against
// the node_modules beside the checker (never an ancestor walk, never the
// inspected checkout, never the cwd, never an environment override), the
// realpath of each module must sit inside that installation, the ONE absence
// that exits 2 is what lstat proves (ENOENT on the package entry) while every
// other broken-installation shape exits 3.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, copyFileSync, chmodSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const skillScripts = join(here, "..", "skills/docs-workflow/scripts")
const script = join(skillScripts, "check-mermaid.mjs")
const roots = []

// The parse tests run the real parser whenever the optional dev dependencies
// (mermaid, jsdom) are installed beside the script — resolved exactly the way
// the checker resolves them (explicit paths, no ancestor walk). A run that
// merely skipped is a failure of the test, not a pass: otherwise the parse
// layer silently tests nothing. The skip path is covered separately in a
// directory that cannot resolve the dependencies.
const HAS_DEPS = (() => {
  try {
    const req = createRequire(join(skillScripts, "x.js"))
    const paths = [join(skillScripts, "node_modules")]
    req.resolve("mermaid", { paths })
    req.resolve("jsdom", { paths })
    return true
  } catch {
    return false
  }
})()

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-mermaid-"))
  roots.push(root)
  for (const [relative, contents] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  return root
}

function run(root, args, entrypoint = script, env = {}) {
  const r = spawnSync(process.execPath, [entrypoint, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
  })
  return { exit: r.status, out: r.stdout + r.stderr }
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

const ADOC = "Intro line.\n\n[mermaid]\n----\nflowchart LR\n  A[\"one\"] --> B[\"two\"]\n----\n\nMore text.\n"
const BROKEN_ADOC = "Intro.\n\n[mermaid]\n----\nflowchart LR\n  A --> --> B\n----\n"
const MD = "Text.\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: hello\n```\n"
const crlf = (t) => t.replace(/\n/g, "\r\n")

test("--list finds [mermaid] blocks in AsciiDoc with their line", () => {
  const root = fixture({ "docs/a.adoc": ADOC })
  const r = run(root, ["--list", "docs/a.adoc"])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /docs\/a\.adoc:3/)
  assert.match(r.out, /1 diagrams listed/)
})

test("--list finds mermaid fences in Markdown too", () => {
  const root = fixture({ "docs/a.adoc": ADOC, "docs/b.md": MD })
  const r = run(root, ["--list", "docs/a.adoc", "docs/b.md"])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /2 diagrams listed/)
})

// --- F6 (this round): the fence grammar is CommonMark's, and it lives here alone

test("F6: a mermaid fence indented 1-3 spaces is a block; 4 spaces is indented code", () => {
  const root = fixture({
    "docs/i.md":
      "T.\n\n  ```mermaid\n  flowchart LR\n    A --> B\n  ```\n\nX.\n\n    ```mermaid\n    flowchart LR\n      C --> D\n    ```\n",
  })
  const r = run(root, ["--list", "docs/i.md"])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /docs\/i\.md:3/)
  assert.match(r.out, /1 diagrams listed/) // the 4-space one is indented code, not a fence
})

test("F6: tilde fences are mermaid blocks; only a run of equal-or-greater tildes closes", () => {
  const root = fixture({
    "docs/t.md":
      "T.\n\n~~~mermaid\nflowchart LR\n  A --> B\n~~~~\n\nU.\n\n~~~mermaid\nflowchart LR\n  C --> D\n~~\n",
  })
  const r = run(root, ["--list", "docs/t.md"])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /docs\/t\.md:3/)
  assert.match(r.out, /1 diagrams listed/) // the second block never closes: no block, no false diagram
})

test("F6: a fence inside a longer fence is data, not a diagram", () => {
  const root = fixture({
    "docs/n.md":
      "T.\n\n````markdown\n```mermaid\nflowchart LR\n  NO --> DATA\n```\n````\n\nY.\n\n```mermaid\nflowchart LR\n  REAL --> BLOCK\n```\n",
  })
  const r = run(root, ["--list", "docs/n.md"])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /docs\/n\.md:12/)
  assert.match(r.out, /1 diagrams listed/) // the old lazy scan found the inner one and missed the real one's position
})

test("F6: --dump prints the blocks as JSON with no dependency (the snapshot's view)", () => {
  const { bare, copy } = bareCopy(true) // even the throwing checkout fakes must not load
  writeFileSync(join(bare, "docs", "d.md"), MD)
  const r = run(bare, ["--dump", "docs/d.md"], copy)
  assert.equal(r.exit, 0, r.out)
  const blocks = JSON.parse(r.out.trim())
  assert.equal(blocks.length, 1, r.out)
  assert.equal(blocks[0].lang, "mermaid")
  assert.match(blocks[0].body, /sequenceDiagram/)
  assert.equal(blocks[0].start, 3)
})

// --- F3 (third review): CRLF documents are checked like LF ones ---------------

test("F3: an AsciiDoc block with CRLF terminators is detected with the right line number", () => {
  const root = fixture({ "docs/a.adoc": crlf(BROKEN_ADOC) })
  const listed = run(root, ["--list", "docs/a.adoc"])
  assert.equal(listed.exit, 0, listed.out)
  assert.match(listed.out, /docs\/a\.adoc:3/)
  assert.match(listed.out, /1 diagrams listed/)
})

test("F3: a .... delimited AsciiDoc block with CRLF is detected too", () => {
  const root = fixture({ "docs/a.adoc": crlf("Intro.\n\n[mermaid]\n....\nflowchart LR\nA -->\n....\n") })
  const r = run(root, ["--list", "docs/a.adoc"])
  assert.match(r.out, /docs\/a\.adoc:3/)
  assert.match(r.out, /1 diagrams listed/)
})

test("F3: parse mode rejects the CRLF diagram (the required gate cannot skip it)", () => {
  const root = fixture({ "docs/bad.adoc": crlf(BROKEN_ADOC) })
  const r = run(root, ["docs/bad.adoc"])
  if (!HAS_DEPS) return // the skip path is proven deterministically below
  assert.ok(!r.out.includes("SKIPPED"), `expected a real parse, got a skip:\n${r.out}`)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /docs\/bad\.adoc:3/)
  assert.match(r.out, /1 diagrams, 1 with errors/)
})

test("parse mode rejects a broken diagram and passes a valid one", () => {
  const root = fixture({ "docs/a.adoc": ADOC, "docs/bad.adoc": BROKEN_ADOC })
  const r = run(root, ["docs/a.adoc", "docs/bad.adoc"])
  if (!HAS_DEPS) return // the skip path is proven deterministically below
  assert.ok(!r.out.includes("SKIPPED"), `expected a real parse, got a skip:\n${r.out}`)
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /docs\/bad\.adoc:3/)
  assert.match(r.out, /2 diagrams, 1 with errors/)
})

test("parse mode passes a valid diagram", () => {
  const root = fixture({ "docs/a.adoc": ADOC })
  const r = run(root, ["docs/a.adoc"])
  if (!HAS_DEPS) return
  assert.ok(!r.out.includes("SKIPPED"), `expected a real parse, got a skip:\n${r.out}`)
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /1 diagrams, 0 with errors/)
})

// --- F6/F7 (round 4): the boundary is the node_modules beside the checker ----

// A copy of the checker in a directory that cannot resolve mermaid/jsdom: it
// must say so (exit 2) even when the inspected tree carries node_modules —
// those modules run code at load, and the lint must not execute the checkout.
function bareCopy(withCheckoutModules) {
  const bare = mkdtempSync(join(tmpdir(), "docs-workflow-mermaid-bare-"))
  roots.push(bare)
  const tools = join(bare, "docs", "tools")
  mkdirSync(tools, { recursive: true })
  const copy = join(tools, "check-mermaid.mjs")
  copyFileSync(script, copy)
  writeFileSync(join(bare, "docs", "a.adoc"), BROKEN_ADOC)
  if (withCheckoutModules) {
    // Plausible fakes the old resolution order (ancestor walk) would have loaded.
    mkdirSync(join(bare, "node_modules", "mermaid"), { recursive: true })
    writeFileSync(join(bare, "node_modules", "mermaid", "package.json"), '{"name":"mermaid","main":"index.js"}\n')
    writeFileSync(join(bare, "node_modules", "mermaid", "index.js"), "throw new Error('loaded untrusted mermaid from the checkout')\n")
    mkdirSync(join(bare, "node_modules", "jsdom"), { recursive: true })
    writeFileSync(join(bare, "node_modules", "jsdom", "package.json"), '{"name":"jsdom","main":"index.js"}\n')
    writeFileSync(join(bare, "node_modules", "jsdom", "index.js"), "module.exports = {}\n")
  }
  return { bare, copy, tools }
}

test("missing dependencies: exit 2 with the install cure, never a silent pass", () => {
  const { bare, copy } = bareCopy(false)
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /SKIPPED/)
  assert.match(r.out, /npm install/)
})

test("dependencies in an ancestor node_modules of the checker are not loaded (explicit paths, no walk)", () => {
  const { bare, copy, tools } = bareCopy(true)
  // cwd is the inspected root AND the root holds node_modules two levels above
  // the checker: the old createRequire search would have loaded the throwing
  // fakes. The copy points at the real installation instead: the real parse
  // runs (or honestly exits 2 without deps) — never the checkout's modules.
  // A clean checkout has no installation to point at: symlinking a path that
  // does not exist would hand the checker a dangling link — a BROKEN install
  // (exit 3) — where the honest state is no install (exit 2). Point at an
  // empty directory instead; the throwing fakes above stay untouched.
  if (HAS_DEPS) symlinkSync(join(skillScripts, "node_modules"), join(tools, "node_modules"))
  else mkdirSync(join(tools, "node_modules"))
  const r = run(bare, ["docs/a.adoc"], copy)
  if (!HAS_DEPS) {
    assert.equal(r.exit, 2, `${r.out}: a clean checkout must exit 2 (proven absence), not 3 (broken link)`)
    return
  }
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /1 diagrams, 1 with errors/)
  assert.doesNotMatch(r.out, /loaded untrusted mermaid/)
})

test("DOCS_WORKFLOW_MERMAID_DIR names nothing: the checker uses only its own directory", () => {
  // The override is removed: a real install outside the root is NOT used, a
  // fake install inside the root is neither used nor refused, and the absence
  // beside the checker still yields the honest exit 2. The control (the real
  // installation reached the normal way) proves the skip is the env claim.
  const { bare, copy, tools } = bareCopy(false)
  const external = run(bare, ["--root", bare, "docs/a.adoc"], copy, { DOCS_WORKFLOW_MERMAID_DIR: skillScripts })
  assert.equal(external.exit, 2, external.out)
  assert.match(external.out, /SKIPPED/, "the env-named external install must not be consulted")
  const inside = join(bare, "vendor", "mm")
  mkdirSync(join(inside, "node_modules", "mermaid"), { recursive: true })
  writeFileSync(join(inside, "node_modules", "mermaid", "package.json"), '{"name":"mermaid","main":"index.js"}\n')
  writeFileSync(join(inside, "node_modules", "mermaid", "index.js"), "throw new Error('loaded untrusted mermaid from the override')\n")
  mkdirSync(join(inside, "node_modules", "jsdom"), { recursive: true })
  writeFileSync(join(inside, "node_modules", "jsdom", "package.json"), '{"name":"jsdom","main":"index.js"}\n')
  writeFileSync(join(inside, "node_modules", "jsdom", "index.js"), "module.exports = {}\n")
  const refused = run(bare, ["--root", bare, "docs/a.adoc"], copy, { DOCS_WORKFLOW_MERMAID_DIR: inside })
  assert.equal(refused.exit, 2, refused.out)
  assert.doesNotMatch(refused.out, /loaded untrusted mermaid/, "the inside-the-root fake must not load")
  assert.doesNotMatch(refused.out, /inspected root/, "there is no refusal message anymore: the variable is inert")
  // Control: the real installation beside the copy — no env, a symlink of the
  // directory — runs the real parse (or the honest skip without deps). As in
  // the test above: without an installation to link, an empty directory is
  // the honest clean-checkout shape (exit 2), not a dangling link (exit 3).
  if (HAS_DEPS) symlinkSync(join(skillScripts, "node_modules"), join(tools, "node_modules"))
  else mkdirSync(join(tools, "node_modules"))
  const control = run(bare, ["--root", bare, "docs/a.adoc"], copy)
  if (!HAS_DEPS) {
    assert.equal(control.exit, 2, control.out)
    return
  }
  assert.equal(control.exit, 1, control.out)
  assert.match(control.out, /1 diagrams, 1 with errors/)
})

// --- F6 (round 4): realpath containment — a symlink out of the installation ---

test("a dependency whose resolved file leaves the node_modules directory is refused (exit 3)", () => {
  const { bare, copy, tools } = bareCopy(false)
  const outside = mkdtempSync(join(tmpdir(), "docs-workflow-mermaid-outside-pkg-"))
  roots.push(outside)
  mkdirSync(join(outside, "mermaid-pkg"), { recursive: true })
  writeFileSync(join(outside, "mermaid-pkg", "package.json"), '{"name":"mermaid","main":"index.js"}\n')
  writeFileSync(join(outside, "mermaid-pkg", "index.js"), "module.exports = { default: {} }\n")
  const nm = join(tools, "node_modules")
  mkdirSync(nm, { recursive: true })
  symlinkSync(join(outside, "mermaid-pkg"), join(nm, "mermaid")) // the checkout owns this link
  const jsdomDir = join(nm, "jsdom")
  mkdirSync(jsdomDir, { recursive: true })
  writeFileSync(join(jsdomDir, "package.json"), '{"name":"jsdom","main":"index.js"}\n')
  writeFileSync(join(jsdomDir, "index.js"), "module.exports = { JSDOM: class {} }\n")
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /outside the checker's own installation/)
})

// --- F7 (round 4): broken installation is exit 3, proven absence is exit 2 ----

function withToolsDeps(setup) {
  const { bare, copy, tools } = bareCopy(false)
  const nm = join(tools, "node_modules")
  mkdirSync(nm, { recursive: true })
  setup(nm)
  return { bare, copy }
}

const fakeJsdom = (nm) => {
  mkdirSync(join(nm, "jsdom"), { recursive: true })
  writeFileSync(join(nm, "jsdom", "package.json"), '{"name":"jsdom","main":"index.js"}\n')
  writeFileSync(join(nm, "jsdom", "index.js"), "module.exports = { JSDOM: class {} }\n")
}

test("F7: an unreadable manifest is a checker failure (exit 3), not 'parser absent'", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm)
    mkdirSync(join(nm, "mermaid"), { recursive: true })
    writeFileSync(join(nm, "mermaid", "package.json"), "{") // the review's invalid-manifest case
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /mermaid: installed under .*node_modules but cannot be resolved/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

test("F7: a package directory with no manifest at all is a broken install (exit 3), distinct from absence", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm)
    mkdirSync(join(nm, "mermaid"), { recursive: true }) // the review's control case: dir, no manifest
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /cannot be resolved/)
})

test("F7: a dependency that throws at load is a checker failure (exit 3) naming the module", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    mkdirSync(join(nm, "jsdom"), { recursive: true })
    writeFileSync(join(nm, "jsdom", "package.json"), '{"name":"jsdom","main":"index.js"}\n')
    writeFileSync(join(nm, "jsdom", "index.js"), "throw new Error('simulated jsdom loader failure')\n")
    mkdirSync(join(nm, "mermaid"), { recursive: true })
    writeFileSync(join(nm, "mermaid", "package.json"), '{"name":"mermaid","main":"index.js"}\n')
    writeFileSync(join(nm, "mermaid", "index.js"), "module.exports = { default: {} }\n")
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /jsdom failed to load/)
})

// --- F4 (this round): only lstat ENOENT on the package entry is an absence ------

// The three variants of the review's probe: a file in the package's place, a
// dangling install link, and a permission error. None may classify as
// "parser absent" (exit 2) — the wrapper would warn and stamp over a broken
// installation. The control (a genuinely missing entry) keeps exit 2.

test("F4: a file in the package's place is a broken installation (exit 3), never 'parser absent'", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm)
    writeFileSync(join(nm, "mermaid"), "not a directory\n")
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /mermaid: .* is not a directory/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

test("F4: a broken install link is a checker failure (exit 3), not a missing parser", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm)
    symlinkSync(join(nm, "moved-away-target"), join(nm, "mermaid")) // the probe's dangling-link variant
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /broken link/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

// The dependency directory itself is inspected first: with node_modules a
// dangling link (or a file), the package entries under it lstat as ENOENT too,
// and without the self-check the broken install would take the exit-2 skip and
// the wrapper would stamp over it.
test("F3: node_modules itself a dangling link is a checker failure (exit 3), not a proven absence", () => {
  const { bare, copy, tools } = bareCopy(false)
  symlinkSync(join(tools, "moved-away-target"), join(tools, "node_modules"))
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /dependency directory .*node_modules is a broken link/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

test("F3: node_modules itself a plain file is a checker failure (exit 3), not a proven absence", () => {
  const { bare, copy, tools } = bareCopy(false)
  writeFileSync(join(tools, "node_modules"), "not a directory\n")
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /dependency directory .*node_modules is not a directory/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

test("F4: a permission error inspecting the package entry is a checker failure (exit 3), not an absence", () => {
  if (typeof process.getuid === "function" && process.getuid() === 0) return // root ignores mode bits
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm)
    mkdirSync(join(nm, "mermaid"), { recursive: true })
    writeFileSync(join(nm, "mermaid", "package.json"), '{"name":"mermaid","main":"index.js"}\n')
    writeFileSync(join(nm, "mermaid", "index.js"), "module.exports = { default: {} }\n")
  })
  // Reaching the package entries means traversing node_modules: take its
  // permission bits away and lstat answers EACCES, which is neither an
  // absence nor a pass. The mode is restored even when the run (or an
  // assertion) fails, and the fixture removes only its own tree.
  const nm = join(bare, "docs", "tools", "node_modules")
  chmodSync(nm, 0o000)
  let r
  try {
    r = run(bare, ["docs/a.adoc"], copy)
  } finally {
    chmodSync(nm, 0o755)
  }
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /cannot inspect/)
  assert.doesNotMatch(r.out, /SKIPPED/)
})

test("F4 control: a real installation missing exactly one package is a proven absence (exit 2)", () => {
  const { bare, copy } = withToolsDeps((nm) => {
    fakeJsdom(nm) // mermaid has no entry at all: lstat ENOENT
  })
  const r = run(bare, ["docs/a.adoc"], copy)
  assert.equal(r.exit, 2, r.out)
  assert.match(r.out, /SKIPPED/)
  assert.match(r.out, /mermaid not installed/)
  assert.doesNotMatch(r.out, /FAILED/)
})

test("an unsupported flag on the checker is a failure (exit 3), not a parser-absent warning", () => {
  // Exit 3 keeps the wrapper from treating a bad invocation as "parser
  // missing, warn and pass".
  const root = fixture({ "docs/a.adoc": ADOC })
  const r = run(root, ["--from", "x", "docs/a.adoc"])
  assert.equal(r.exit, 3, r.out)
  assert.match(r.out, /unsupported argument: --from/)
})
