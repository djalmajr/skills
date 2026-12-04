import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const script = join(here, "..", "skills/docs-workflow/scripts/check-lint.mjs")
const templates = join(here, "..", "skills/docs-workflow/templates")
const roots = []

// The control tree: a master including one part, an index with a pending
// entry, a guide linked from the master. Every other fixture is this tree
// with exactly one mechanism broken.
const MASTER = [
  "= Master",
  "include::business/_index.adoc[]",
  "link:guide.adoc[Guide] and link:INDEX.adoc[Index].",
  "<<biz-intro,The business part>>.",
].join("\n")
const INDEX = [
  "= Index",
  "* link:business/01-a.adoc[Chapter one]",
  "== Pending",
  "* `business/02-b.adoc`",
].join("\n")
const PART = ["[#biz-intro]", "== Business", "include::01-a.adoc[]", "include::02-b.adoc[opts=optional]"].join("\n")
const CHAPTER = "== Architecture\nText.\n"
const GUIDE = "= Guide\nRules.\n"

function fixture(extra = {}, drop = []) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-lint-"))
  roots.push(root)
  const files = {
    "docs/README.adoc": MASTER,
    "docs/INDEX.adoc": INDEX,
    "docs/guide.adoc": GUIDE,
    "docs/business/_index.adoc": PART,
    "docs/business/01-a.adoc": CHAPTER,
    ...extra,
  }
  for (const f of drop) delete files[f]
  for (const [relative, contents] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  return root
}

function run(root, extraArgs = []) {
  const r = spawnSync("node", [script, "--root", root, ...extraArgs], { encoding: "utf8" })
  return { exit: r.status, out: r.stdout + r.stderr }
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

test("a coherent tree passes: coverage, optional pending, includes, cross-file xref", () => {
  const r = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nSee link:../INDEX.adoc[the index].\n" }))
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /0 problems/)
})

test("a chapter no index of its directory mentions fails", () => {
  const r = run(fixture({ "docs/business/03-c.adoc": "== More\nText.\n" }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /03-c\.adoc:1: chapter is not listed in any index/)
})

test("an index item with no file fails; inside a Pending section it is fine", () => {
  const missing = run(
    fixture({
      "docs/INDEX.adoc": "= Index\n* link:business/01-a.adoc[Chapter one]\n* link:adr/README.adoc[ADRs]\n== Pending\n* `business/02-b.adoc`\n",
    }),
  )
  assert.equal(missing.exit, 1)
  assert.match(missing.out, /INDEX\.adoc:3: reference has no file: adr\/README\.adoc/)
})

test("an include with no file fails unless opts=optional", () => {
  const r = run(fixture({ "docs/business/_index.adoc": PART.replace("opts=optional", "") }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /_index\.adoc:4: include has no file/)
})

test("AsciiDoc anchors are delegated to the renderer: a dead <<anchor>> passes the lint, a dead FILE fails it", () => {
  // F5 (round 4): re-deriving Asciidoctor ids in the lint produced false
  // positives (duplicated titles across includes take `_2`, book parts carry
  // ids), so the lint resolves only files and shapes for AsciiDoc.
  const dead = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nSee <<no-such-id,x>> and xref:01-a.adoc#nope[y].\n" }))
  assert.equal(dead.exit, 0, dead.out)
  const missingFile = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nSee xref:gone.adoc[no file] and <<no-such-id,y>>.\n" }))
  assert.equal(missingFile.exit, 1)
  assert.match(missingFile.out, /reference has no file: gone\.adoc/)
})

test("an anchor reaches an in-file xref through the includes of the master (file part checked, id delegated)", () => {
  // biz-intro lives in business/_index.adoc; README reaches it only via the include chain.
  const r = run(
    fixture({
      "docs/business/_index.adoc": PART.replace("[#biz-intro]", "[#other]"),
      "docs/README.adoc": MASTER.replace("biz-intro", "other"),
    }),
  )
  assert.equal(r.exit, 0, r.out)
})

test("a cross-file xref without an anchor fails; a link may stay bare", () => {
  const r = run(fixture({ "docs/INDEX.adoc": INDEX.replace("link:business/01-a.adoc[Chapter one]", "xref:business/01-a.adoc[Chapter one]") }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /cross-reference to a file has no anchor/)
})

test("a cross-file xref anchor resolves through the target's own includes", () => {
  const ok = run(fixture({ "docs/INDEX.adoc": INDEX.replace("link:business/01-a.adoc[Chapter one]", "xref:business/01-a.adoc#_architecture[Chapter one]") }))
  assert.equal(ok.exit, 0, ok.out)
})

test("a chapter in a directory without any index fails", () => {
  const r = run(fixture({ "docs/ops/01-x.adoc": "== Ops\nText.\n" }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /no index \(_index/)
})

test("a pending path whose file exists fails as a stale index", () => {
  const r = run(fixture({ "docs/business/02-b.adoc": "== Second\nText.\n" }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /listed as pending but the file exists: business\/02-b\.adoc/)
})

test("a chapter in a part directory needs a number prefix", () => {
  const r = run(
    fixture({
      "docs/business/_index.adoc": PART.replace("include::01-a.adoc[]", "include::notes.adoc[]"),
      "docs/INDEX.adoc": INDEX.replace("business/01-a.adoc", "business/notes.adoc"),
      "docs/business/notes.adoc": "== Notes\nText.\n",
    }),
  )
  assert.equal(r.exit, 1)
  assert.match(r.out, /no number prefix: notes\.adoc/)
})

test("[source,mermaid] is flagged: it would slip past the diagram gate", () => {
  const r = run(fixture({ "docs/business/01-a.adoc": "== Architecture\n[source,mermaid]\n----\nflowchart LR\n----\n" }))
  assert.equal(r.exit, 1)
  assert.match(r.out, /\[source,mermaid\]/)
})

test("Markdown links resolve against heading slugs and <a id>", () => {
  const files = {
    "docs/README.md": "# Master\n\n<a id=\"rules\"></a>\n\n[Rules](#rules).\n",
    "docs/INDEX.md": "# Index\n\n[Chapter one](business/01-a.md#getting-started).\n",
    "docs/business/_index.md": "[Chapter one](01-a.md#getting-started).\n",
    "docs/business/01-a.md": "## Getting Started\n\nSee [the index](../INDEX.md#index).\n",
  }
  const root = fixture(files)
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  writeFileSync(join(root, "docs/business/01-a.md"), "## Getting Started\n\nSee [the index](../INDEX.md#nope).\n")
  const bad = run(root)
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /anchor does not resolve: nope/)
})

// GitHub renders the second section of one title with a `-1` suffix (the
// AsciiDoc renderer's `_2` is a different convention, not claimed here).
test("repeated Markdown titles take GitHub -1/-2 suffixes: the real anchor resolves, _2 does not", () => {
  const root = fixture({
    "docs/README.md":
      "# Master\n\n[Setup one](business/01-a.md#setup), [two](business/01-a.md#setup-1), [three](business/01-a.md#setup-2).\n",
    "docs/INDEX.md": "# Index\n\n[Chapter one](business/01-a.md#setup).\n",
    "docs/business/_index.md": "[Chapter one](01-a.md#setup).\n",
    "docs/business/01-a.md": "## Setup\nA.\n## Setup\nB.\n## Setup\nC.\n",
  })
  const r = run(root)
  assert.equal(r.exit, 0, r.out)
  writeFileSync(
    join(root, "docs/business/01-a.md"),
    "## Setup\nA.\n## Setup\nB.\n## Setup\nC.\n\nSee [what GitHub would not render](#setup_2).\n",
  )
  const bad = run(root)
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /anchor does not resolve: setup_2/)
})

test("both template skeletons pass the lint", () => {
  for (const variant of ["adoc", "md"]) {
    const r = spawnSync("node", [script, "--root", join(templates, variant)], { encoding: "utf8" })
    assert.equal(r.status, 0, `${variant}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout, /lint: 11 docs, 0 problems/)
  }
})

// --- F5: comments, escaped macros, paragraph anchors -------------------------

const INERT_COMMENT =
  "== Architecture\n// xref:gone.adoc[missing] and link:gone.adoc[x] stay out of the lint.\nText.\n"
const LIVE_COMMENT =
  "== Architecture\nxref:gone.adoc[missing] and link:gone.adoc[x] are checked here.\nText.\n"

test("macros inside an AsciiDoc line comment are inert", () => {
  const ok = run(fixture({ "docs/business/01-a.adoc": INERT_COMMENT }))
  assert.equal(ok.exit, 0, ok.out)
  const bad = run(fixture({ "docs/business/01-a.adoc": LIVE_COMMENT }))
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /reference has no file: gone\.adoc/)
})

test("macros inside an AsciiDoc //// block comment are inert", () => {
  const ok = run(
    fixture({
      "docs/business/01-a.adoc":
        "== Architecture\n////\nxref:gone.adoc[missing]\nlink:gone.adoc[x]\n////\nText.\n",
    }),
  )
  assert.equal(ok.exit, 0, ok.out)
})

test("a backslash-escaped macro is literal text, not a reference", () => {
  const ok = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nEscaped \\xref:gone.adoc[x] and \\link:gone.adoc[y].\nText.\n" }))
  assert.equal(ok.exit, 0, ok.out)
})

// --- F5 (round 4): AsciiDoc anchor bookkeeping is the renderer's ---------------

// The old suite here proved the lint's own id model ([[id]] before comments,
// paragraphs and block metadata, dedup suffixes, doctitles). That model is
// gone: every fixture below keeps the lint silent on anchor ids whatever the
// binding Asciidoctor will choose — shapes (files, Pending, index) stay
// checked, and "AsciiDoc anchors are decided by the renderer" at the end of
// this file proves the render step's real behavior with the real binary.
const anchoredDoc = (meta, between) =>
  `== Architecture\n${meta}\n${between}== Next Section\nCited: <<chapter,this>> and <<_next_section,generated>>.\n`

test("explicit anchors, comments and generated-id guesses are all inert for the lint", () => {
  for (const between of ["// just a note\n", "////\na note\n////\n", "[discrete]\n\n", "", "A paragraph owns this anchor.\n"]) {
    for (const meta of ["[[chapter]]", "[#chapter]", "anchor:chapter[]\n\n"]) {
      const r = run(fixture({ "docs/business/01-a.adoc": anchoredDoc(meta, between) }))
      assert.equal(r.exit, 0, `${JSON.stringify(meta)} + ${JSON.stringify(between)}:\n${r.out}`)
    }
  }
})

// --- F8: an unclosed footnote macro is the lint's problem, not the renderer's --

test("F5 (round 3): an escaped \\footnote:[ is a literal example, not an opened note", () => {
  // Asciidoctor renders `\footnote:[` literally (as an example of the macro)
  // and exits 0; the lint must not call it an unclosed macro.
  const ok = run(
    fixture({ "docs/business/01-a.adoc": "== Architecture\nType \\footnote:[ to start the macro. Text.\n" }),
  )
  assert.equal(ok.exit, 0, ok.out)
  // The unescaped, unclosed macro stays the error it was (control).
  const bad = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nClaim.footnote:[An explanation.\n" }))
  assert.equal(bad.exit, 1, bad.out)
  assert.match(bad.out, /unclosed footnote:\[\] macro/)
})

// --- F4 (round 3, superseded by F5 round 4): the id model is gone ---------------

test("repeated titles, doctitles and custom idprefix are the renderer's: the lint stays silent", () => {
  // These fixtures used to prove the lint's re-derivation of generated ids;
  // now they prove the opposite: no AsciiDoc id is re-derived, so no
  // generated-id guess — right or wrong — can fail the lint.
  const repeat = run(
    fixture({
      "docs/business/01-a.adoc":
        "== Architecture\n== Next Section\nOne.\n== Next Section\nTwo, citing <<_next_section,a>>, <<_next_section_2,b>> and <<_next_section_9,anything>>.\n",
    }),
  )
  assert.equal(repeat.exit, 0, repeat.out)
  const doctitle = run(fixture({ "docs/business/01-a.adoc": "== Architecture\n= Guide\nSee <<_guide,x>>.\n" }))
  assert.equal(doctitle.exit, 0, doctitle.out)
  const prefix = run(fixture({ "docs/business/01-a.adoc": "== Architecture\n:idprefix: @\n\nText.\n" }))
  assert.equal(prefix.exit, 0, prefix.out)
})

// --- anchors through the target's includes -----------------------------------

test("an unclosed footnote:[] fails the lint; a closed one passes", () => {
  // Asciidoctor 2.0.26 leaves `Claim.footnote:[An explanation.` literal in the
  // HTML without a warning, so the render gate cannot be the only net.
  const bad = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nClaim.footnote:[An explanation.\n" }))
  assert.equal(bad.exit, 1, bad.out)
  assert.match(bad.out, /unclosed footnote:\[\] macro/)
  const ok = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nClaim.footnote:[An explanation.]\n" }))
  assert.equal(ok.exit, 0, ok.out)
})

test("footnotes spanning paragraph lines close; brackets inside balance; listings, comments and code spans are inert", () => {
  const spanning = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nClaim.footnote:[A long\nexplanation that wraps.]\n" }))
  assert.equal(spanning.exit, 0, spanning.out)
  const nested = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nClaim.footnote:[see link:../guide.adoc[the guide], and [a] bracket.]\n" }))
  assert.equal(nested.exit, 0, nested.out)
  const quoted = run(fixture({ "docs/business/01-a.adoc": "== Architecture\nWrite `footnote:[text` with care.\n" }))
  assert.equal(quoted.exit, 0, quoted.out)
  const listing = run(fixture({ "docs/business/01-a.adoc": "== Architecture\n----\nfootnote:[quoted data\n----\n" }))
  assert.equal(listing.exit, 0, listing.out)
  const comment = run(fixture({ "docs/business/01-a.adoc": "== Architecture\n// footnote:[a note that never closes\nText.\n" }))
  assert.equal(comment.exit, 0, comment.out)
})

// --- F7 / F5 (round 4): cross-file anchors — delegated for AsciiDoc, checked for Markdown ---

test("a cross-file xref through the target's include is inert on its anchor, and a Markdown cross-file anchor still resolves by the target's own ids", () => {
  // AsciiDoc: the xref's FILE resolves (01-a.adoc exists) and the anchor part
  // is the renderer's to judge — present or absent, the lint says nothing.
  const adocFiles = {
    "docs/INDEX.adoc":
      "= Index\n* xref:business/01-a.adoc#arch-deep[Chapter one]\n* link:business/02-b.adoc[Chapter two]\n",
    "docs/business/01-a.adoc": "== Architecture\ninclude::02-b.adoc[]\n",
    "docs/business/02-b.adoc": "[[arch-deep]]\n=== Deep\nText.\n",
  }
  assert.equal(run(fixture(adocFiles)).exit, 0)
  assert.equal(
    run(
      fixture({
        ...adocFiles,
        "docs/business/02-b.adoc": "== Deep\nText.\n",
      }),
    ).exit,
    0,
    "a dead AsciiDoc anchor is the render round's finding, not the lint's",
  )
  // Markdown: the check stays, against the target file's own ids.
  const mdFiles = {
    "docs/README.md": "# Master\n\nRules.\n",
    "docs/INDEX.md": "# Index\n\n[Chapter one](business/01-a.md#arch-deep).\n",
    "docs/business/_index.md": "[Chapter one](01-a.md#arch-deep).\n",
    "docs/business/01-a.md": '## Architecture\n\n<a id="arch-deep"></a>\n\nText.\n',
  }
  assert.equal(run(fixture(mdFiles)).exit, 0)
  const mdDead = run(
    fixture({
      ...mdFiles,
      "docs/business/01-a.md": "## Architecture\n\nText.\n",
    }),
  )
  assert.equal(mdDead.exit, 1)
  assert.match(mdDead.out, /anchor does not resolve: arch-deep/)
})

// --- F5: Markdown reference links, code spans, slugs, comments ----------------

const MD_TREE = {
  "docs/README.md": "# Master\n\nRules in [the chapter](business/01-a.md#getting_started).\n",
  "docs/INDEX.md": "# Index\n\n[Chapter one](business/01-a.md#getting_started).\n",
  "docs/business/_index.md": "[Chapter one](01-a.md#getting_started).\n",
  "docs/business/01-a.md": "## Getting_Started\n\nText.\n",
}

test("a Markdown heading slug keeps underscores", () => {
  const ok = run(fixture(MD_TREE))
  assert.equal(ok.exit, 0, ok.out)
  const bad = run(
    fixture({ ...MD_TREE, "docs/INDEX.md": "# Index\n\n[Chapter one](business/01-a.md#gettingstarted).\n" }),
  )
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /anchor does not resolve: gettingstarted/)
})

test("a Markdown link inside an inline code span is not a link", () => {
  const ok = run(
    fixture({
      ...MD_TREE,
      "docs/README.md":
        "# Master\n\nRules in [the chapter](business/01-a.md#getting_started) and `[not a link](gone.md)`.\n",
    }),
  )
  assert.equal(ok.exit, 0, ok.out)
  const bad = run(
    fixture({
      ...MD_TREE,
      "docs/README.md":
        "# Master\n\nRules in [the chapter](business/01-a.md#getting_started) and [a link](gone.md).\n",
    }),
  )
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /reference has no file: gone\.md/)
})

test("a Markdown reference link is checked like an inline link", () => {
  const ok = run(
    fixture({
      "docs/README.md":
        "# Master\n\nInstall: [the steps][install].\n\n[install]: install.md\n",
      "docs/install.md": "# Install\n\nText.\n",
    }),
  )
  assert.equal(ok.exit, 0, ok.out)
  const bad = run(
    fixture({
      "docs/README.md":
        "# Master\n\nInstall: [the steps][install].\n\n[install]: install.md\n",
    }),
  )
  assert.equal(bad.exit, 1)
  assert.match(bad.out, /reference has no file: install\.md/)
})

test("a collapsed reference link and an undefined label behave per spec", () => {
  // [label][] resolves through the definition; a label with no definition
  // renders as literal text, so it must not fail the lint.
  const ok = run(
    fixture({
      "docs/README.md":
        "# Master\n\nSee [install][] and [nothing][no-def].\n\n[install]: install.md\n",
      "docs/install.md": "# Install\n\nText.\n",
    }),
  )
  assert.equal(ok.exit, 0, ok.out)
})

test("a link inside a Markdown HTML comment is inert", () => {
  const ok = run(
    fixture({
      ...MD_TREE,
      "docs/README.md":
        "# Master\n\n<!-- [draft](gone.md) -->\nRules in [the chapter](business/01-a.md#getting_started).\n",
    }),
  )
  assert.equal(ok.exit, 0, ok.out)
})

// --- F5 (round 4): AsciiDoc anchors are decided by the renderer (real binary) --

// What the render step of the gate (verificar.sh runs `asciidoctor --verbose
// --failure-level WARN` over the master) really does, proved with the real
// Asciidoctor when installed; the block skips with a visible note otherwise.
// The review's two probe cases must render clean (the removed lint model used
// to reject them), the recorded limitation (an unresolved internal xref does
// not warn) is pinned too, and the structural warning the gate does catch
// stays caught.
const ASCIIDOCTOR = (() => {
  const r = spawnSync("sh", ["-c", "command -v asciidoctor"], { encoding: "utf8" })
  return r.status === 0 ? r.stdout.trim() : null
})()

function renderCase(files) {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-render-"))
  roots.push(root)
  for (const [relative, contents] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  const lint = run(root)
  const render = spawnSync(ASCIIDOCTOR, ["--verbose", "--failure-level", "WARN", "-o", "/dev/null", join(root, "docs", "README.adoc")], { encoding: "utf8" })
  return { lint, render }
}

test("the probe cases render clean and pass the lint: _setup_2 across includes, and a book part title", (t) => {
  if (!ASCIIDOCTOR) return t.skip("asciidoctor is not installed")
  const dupAcrossIncludes = renderCase({
    "docs/README.adoc": "= Guide\n\ninclude::one.adoc[]\n\ninclude::two.adoc[]\n\nSee <<_setup_2>>.\n",
    "docs/one.adoc": "== Setup\n\nFirst.\n",
    "docs/two.adoc": "== Setup\n\nSecond.\n",
  })
  assert.equal(dupAcrossIncludes.lint.exit, 0, dupAcrossIncludes.lint.out)
  assert.equal(dupAcrossIncludes.render.status, 0, dupAcrossIncludes.render.stdout + dupAcrossIncludes.render.stderr)
  const bookPart = renderCase({
    "docs/README.adoc": "= Guide\n:doctype: book\n\n= Part One\n\n== Setup\n\nSee <<_part_one>>.\n",
  })
  assert.equal(bookPart.lint.exit, 0, bookPart.lint.out)
  assert.equal(bookPart.render.status, 0, bookPart.render.stdout + bookPart.render.stderr)
})

test("recorded limitation: an unresolved internal xref does not warn (so the review round owns it, not this gate)", (t) => {
  if (!ASCIIDOCTOR) return t.skip("asciidoctor is not installed")
  // Pinned so an Asciidoctor upgrade that starts warning about dead xrefs
  // (moving this class into the gate) fails here loudly instead of silently
  // making the docs wrong.
  const c = renderCase({
    "docs/README.adoc": "= Guide\n\ninclude::one.adoc[]\n\nSee <<_nope>>, xref:_nope2[] and xref:one.adoc#zz[].\n",
    "docs/one.adoc": "== Setup\n\nText.\n",
  })
  assert.equal(c.lint.exit, 0, c.lint.out)
  assert.equal(c.render.status, 0, "unexpectedly, this Asciidoctor version flags dead internal xrefs: " + c.render.stderr)
})

test("the render step still fails the gate on a missing include (structural warnings are caught)", (t) => {
  if (!ASCIIDOCTOR) return t.skip("asciidoctor is not installed")
  const c = renderCase({
    "docs/README.adoc": "= Guide\n\ninclude::gone.adoc[]\n",
  })
  assert.equal(c.render.status, 1, c.render.stdout + c.render.stderr)
})

// --- --inventory: the one reader's navigation facts (used by dwconvert) --------

function inv(root) {
  const r = spawnSync("node", [script, "--root", root, "--inventory"], { encoding: "utf8" })
  assert.equal(r.status, 0, r.out ?? r.stdout + r.stderr)
  return JSON.parse(r.stdout)
}

test("--inventory reports the ids a document defines, the internal links it writes (by origin) and its title", () => {
  const root = fixture({
    "docs/guide.adoc":
      "= Guide\n\n[[setup]]\n== Setup\n\n[#tip]\n=== Tip\n\nSee xref:01-a.adoc#arch[a] and xref:_nope[] and https://x/y[e].\n\n----\n[[in-listing]]\n----\n\n// [[in-comment]]\n",
  })
  const out = inv(root)
  // Explicit AsciiDoc anchors are recorded (block and inline form), listing
  // and comment innards are not — the same skips the lint itself makes.
  assert.ok(out.anchors.includes("docs/guide#setup"), JSON.stringify(out.anchors))
  assert.ok(out.anchors.includes("docs/guide#tip"), JSON.stringify(out.anchors))
  assert.ok(!out.anchors.some((a) => a.includes("in-listing") || a.includes("in-comment")), JSON.stringify(out.anchors))
  assert.ok(!out.anchors.some((a) => a.includes("_nope")), JSON.stringify(out.anchors))
  // Internal destinations, keyed by the WRITING document plus the destination
  // without the extension, so both formats match and both origins of one
  // shared destination stay distinguishable; externals are not links between
  // documents. The bare `xref:_nope[]` is a same-document destination.
  const links = Object.keys(out.links)
  assert.ok(links.includes("docs/guide -> docs/01-a#arch"), JSON.stringify(links)) // xref from docs/guide.adoc
  assert.ok(links.includes("docs/guide -> docs/guide#_nope"), JSON.stringify(links))
  assert.ok(links.includes("docs/README -> docs/guide#"), JSON.stringify(links)) // link:guide.adoc[Guide] from the master
  assert.ok(links.includes("docs/README -> docs/README#biz-intro"), JSON.stringify(links)) // the master's <<biz-intro,...>>
  assert.ok(!links.some((l) => l.includes("x/y")), JSON.stringify(links))
  // include:: is structure, not navigation between documents.
  assert.ok(!links.some((l) => l.includes("docs/business/02-b")), JSON.stringify(links))
  // The count on each pair is the number of times THAT document writes THAT
  // destination: the master writes docs/guide once here.
  assert.equal(out.links["docs/README -> docs/guide#"], 1, JSON.stringify(out.links))
  // Titles: a document's title is its first heading when that heading is
  // level 1 — the AsciiDoc doctitle. The part index (`== Business`) and the
  // chapter (`== Architecture`) have no title and are absent.
  assert.equal(out.titles["docs/guide"], "Guide", JSON.stringify(out.titles))
  assert.equal(out.titles["docs/README"], "Master", JSON.stringify(out.titles))
  assert.ok(!("docs/business/_index" in out.titles) && !("docs/business/01-a" in out.titles), JSON.stringify(out.titles))
})

test("--inventory keys a document without its extension, so the same content in either format keys alike", () => {
  const root = fixture()
  inv(root) // the AsciiDoc shape parses clean too
  // The same tree with the master as Markdown: its links key onto the same
  // (origin, destination) pairs the AsciiDoc master wrote, whatever the
  // written extension.
  rmSync(join(root, "docs", "README.adoc"))
  writeFileSync(
    join(root, "docs", "README.md"),
    '# Master\n\n<a id="biz-intro"></a>\nSee [the part](business/_index.md#biz-intro) and [guide](guide.md).\n',
  )
  const md = inv(root)
  assert.ok(md.anchors.includes("docs/README#biz-intro"), JSON.stringify(md.anchors))
  // The Markdown `# Title` is NOT this reader's to decide: the GFM heading
  // shapes the title filter promotes reach beyond a line regex (a Setext H1,
  // an ATX indented 1-3 spaces), so the conversion proof (dwconvert.py) reads
  // each `.md` title from pandoc itself — the same filter the recipe runs.
  assert.ok(!("docs/README" in md.titles), JSON.stringify(md.titles))
  const links = Object.keys(md.links)
  assert.ok(links.includes("docs/README -> docs/business/_index#biz-intro"), JSON.stringify(links))
  assert.ok(links.includes("docs/README -> docs/guide#"), JSON.stringify(links))
})

test("--inventory records Markdown heading slugs with the lint's deduplication, not a second slug rule", () => {
  const root = fixture({
    "docs/guide.md": "# Guide\n\n## Setup\n\na\n\n## Setup\n\nb\n\n## Setup\n\nc\n\n[1](#setup) [2](#setup-1) [3](#setup-2)\n",
    "docs/README.adoc":
      "= Master\ninclude::business/_index.adoc[]\n\nlink:guide.md[Guide] and link:INDEX.adoc[Index].\n<<biz-intro,The business part>>.",
  })
  rmSync(join(root, "docs", "guide.adoc"))
  const out = inv(root)
  for (const id of ["setup", "setup-1", "setup-2"])
    assert.ok(out.anchors.includes(`docs/guide#${id}`), `missing ${id}: ${JSON.stringify(out.anchors)}`)
  // The three fragment links all resolve against those ids (they are the same
  // reader the lint's anchor check uses, so lint and inventory cannot differ).
  const lint = run(root, [])
  assert.equal(lint.exit, 0, lint.out)
})
