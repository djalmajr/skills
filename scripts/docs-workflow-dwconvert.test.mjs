// Unit tests for dwconvert.py: the proof layer of --mode=convert. The proof
// is exactly two claims — the RESOLVED citation set (count + path:ranges
// pairs from check-cites.py --json) is identical, and the STRICT gate
// (verificar.sh --require-mermaid --require-render, the CI policy) is green
// over the destination tree. Anchors, internal links (keyed by the writing
// document), document titles and Mermaid blocks are an INVENTORY printed
// side by side: differences are review items (exit 0), never preservation
// claims. expand rewrites the short `:NNN` forms inside AsciiDoc footnotes to
// the path inherited at that point of the note, because Markdown footnotes
// have no note-scoped inheritance. The pipeline tests (real asciidoctor +
// pandoc, the recipe of references/convert.md) skip with a visible warning
// when a tool or the checker's node_modules is absent: the strict verify gate
// requires them, and a skipped run states what it could not prove.
import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { afterEach, test } from "node:test"

const here = dirname(fileURLToPath(import.meta.url))
const skillScripts = join(here, "..", "skills/docs-workflow/scripts")
const templates = join(here, "..", "skills/docs-workflow/templates")
const script = join(skillScripts, "dwconvert.py")
const roots = []

function which(cmd) {
  const r = spawnSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" })
  return r.status === 0 ? r.stdout.trim() : null
}
const ASCIIDOCTOR = which("asciidoctor")
const PANDOC = which("pandoc")
// The strict gate (verify passes --require-mermaid) needs the Mermaid parser
// installed beside the checker; resolved exactly as the checker resolves it.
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

function run(args, cwd) {
  const r = spawnSync("python3", [script, ...args], { encoding: "utf8", cwd })
  return { exit: r.status, out: r.stdout + r.stderr }
}

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "docs-workflow-convert-"))
  roots.push(root)
  return root
}

afterEach(() => {
  while (roots.length) rmSync(roots.pop(), { recursive: true, force: true })
})

test("attrs prints the conf's document attributes as asciidoctor arguments", () => {
  const r = run(["attrs", "--root", join(templates, "adoc")])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /-a src=sample-src\/main\/java\/com\/example\/orders/)
  assert.match(r.out, /-a res=sample-src\/main\/resources/)
})

// The two shipped skeletons are the first-class pair the format question
// promises: same chapters, same claims — the proof is the resolved citation
// set and the gate; the two formats navigate differently (generated AsciiDoc
// anchors versus explicit Markdown ids), so the inventory differs and the
// run says so as a review item, exit 0.
test("the two shipped skeletons share the resolved citation set (verify passes across roots)", (t) => {
  if (!ASCIIDOCTOR || !HAS_DEPS) {
    console.warn(`dwconvert test SKIPPED: ${[!ASCIIDOCTOR && "asciidoctor", !HAS_DEPS && "the checker's node_modules"].filter(Boolean).join(" and ")} absent — the strict gate cannot run over the AsciiDoc tree`)
    t.skip("strict gate toolchain not available")
    return
  }
  const work = tmp()
  const snap = join(work, "adoc.json")
  const s = run(["snapshot", "--root", join(templates, "adoc"), "--out", snap])
  assert.equal(s.exit, 0, s.out)
  assert.match(s.out, /37 citations, 1 diagrams, \d+ anchors, \d+ links, \d+ titles recorded/)
  const v = run(["verify", "--root", join(templates, "md"), "--snapshot", snap])
  assert.equal(v.exit, 0, v.out)
  assert.match(v.out, /same resolved set; strict gate green/)
  const snapMd = join(work, "md.json")
  run(["snapshot", "--root", join(templates, "md"), "--out", snapMd])
  const back = run(["verify", "--root", join(templates, "adoc"), "--snapshot", snapMd])
  assert.equal(back.exit, 0, back.out)
})

test("a lost citation fails the proof (lost, never a note in the delivery text)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  const tree = join(work, "tree")
  spawnSync("cp", ["-R", join(templates, "md"), tree])
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", tree, "--out", snap]).exit, 0)
  const untouched = run(["verify", "--root", tree, "--snapshot", snap])
  assert.equal(untouched.exit, 0, untouched.out) // a copy alone is still the same tree
  const chapter = join(tree, "docs", "business", "00-why-this-system-exists.md")
  writeFileSync(chapter, readFileSync(chapter, "utf8").replace(/^\[\^5\]: .*\n/m, ""))
  const v = run(["verify", "--root", tree, "--snapshot", snap])
  assert.equal(v.exit, 1, v.out)
  assert.match(v.out, /lost citations: .*orders-messages\.properties:2/)
  // A citation that silently moves lines is a redirect: one lost, one new,
  // never "equal" — even when both resolve to files that exist.
  const ops = join(tree, "docs", "operations", "01-environments-and-configuration.md")
  writeFileSync(ops, readFileSync(ops, "utf8").replace("orders-messages.properties:1-2", "orders-messages.properties:1"))
  const r = run(["verify", "--root", tree, "--snapshot", snap])
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /lost citations: .*orders-messages\.properties:1-2/)
  assert.match(r.out, /new citations: .*orders-messages\.properties:1/)
})

test("expand rewrites short forms to the note's own last path (not the first, not a paragraph's)", () => {
  const work = tmp()
  const src = join(work, "c.adoc")
  writeFileSync(
    src,
    "Intro `a/one.js:1` outside notes.\n\n" +
      "Claim one.footnote:[see `a/one.js:10` and `:11` and also `b/two.js:5` and `:6`.] tail `:99`.\n",
  )
  const out = join(work, "out.adoc")
  const r = run(["expand", "--file", src, "--out", out, "--root", work])
  assert.equal(r.exit, 0, r.out)
  const text = readFileSync(out, "utf8")
  assert.match(text, /see `a\/one\.js:10` and `a\/one\.js:11` and also `b\/two\.js:5` and `b\/two\.js:6`/)
  // The inheritance is per note and per position: the first path of the note
  // must not swallow the second one.
  assert.doesNotMatch(text, /`b\/two\.js:5` and `:6`/)
  // Outside any footnote nothing is a candidate: the paragraph short form
  // that inherits from file context stays exactly as written.
  assert.match(text, /Intro `a\/one\.js:1` outside notes/)
  assert.match(text, /tail `:99`/)
})

// F1/F2 (convfix round 2): what decides the document title is pandoc's own
// AST, never a line pattern of ours — the recipe passes templates/
// pandoc-md-title.lua to pandoc, and the filter promotes the leading, unique
// `# Title` (first block a level-1 Header, no other level-1 Header anywhere in
// the document) to the metadata title, inlines preserved. The review's cases
// are the GFM heading shapes the old title-split regex misread and the title
// shapes it corrupted. These tests run the recipe's pandoc line over each.
function recipeMdToAdoc(body, work, name) {
  const root = join(work, name)
  mkdirSync(join(root, "docs"), { recursive: true })
  writeFileSync(join(root, "docs", "README.md"), body)
  const proof = join(work, `${name}-adoc`)
  mkdirSync(join(proof, "docs"), { recursive: true })
  pipelineMdToAdoc(root, proof, ["README"])
  return readFileSync(join(proof, "docs", "README.adoc"), "utf8")
}

function headings(adoc) {
  return adoc.split("\n").filter((ln) => /^=+ /.test(ln))
}

test("the filter promotes only a sole leading H1, inlines and fences untouched (F1/F2)", (t) => {
  if (!PANDOC) {
    console.warn("dwconvert test SKIPPED: pandoc not installed — the Markdown -> AsciiDoc recipe cannot run")
    t.skip("pandoc not available")
    return
  }
  const work = tmp()
  const cases = [
    // promoted: the first block is the only level-1 heading in the document
    { name: "plain", body: "# Manual\n\n## Setup\n\nSteps.\n", expect: ["= Manual", "== Setup"] },
    // the closing `#` sequence is the reader's to strip, not text to publish
    { name: "closing-atx-markers", body: "# Guide ##\n\n## Setup\n\nText.\n", expect: ["= Guide", "== Setup"], refute: [/Guide ##/] },
    // emphasis, code and links travel as structure, not as raw syntax
    { name: "bold-title", body: "# Using **bolts**\n\n## Setup\n\nText.\n", expect: ["= Using *bolts*", "== Setup"], refute: [/\*\*/] },
    { name: "link-and-code-title", body: "# See [docs](guide.md) and `make`\n\n## Setup\n\nText.\n", expect: ["= See link:guide.md[docs] and `make`", "== Setup"] },
    // a `#` inside a fence is code, not a heading: it neither blocks the
    // promotion nor leaves the fence
    { name: "fenced-comment", body: "# Manual\n\n```sh\n# a comment\n```\n", expect: ["= Manual"], keep: ["# a comment"] },
    // the recipe restores navigation anchors ABOVE the heading they anchor,
    // and a comment can open the document: a leading raw-HTML-only block (the
    // anchor — which the GFM reader keeps as inline HTML in a paragraph — or
    // the comment) is a transparent prefix: it does not block the promotion
    // and it stays where it is (the AST assertion below pins that)
    { name: "anchor-above-title", body: '<a id="guide"></a>\n\n# Manual\n\n## Setup\n\nSteps.\n', expect: ["= Manual", "== Setup"] },
    { name: "comment-above-title", body: "<!-- a note -->\n\n# Manual\n\n## Setup\n\nSteps.\n", expect: ["= Manual", "== Setup"] },
    // a raw `<hr>` renders no visible text either — transparent, accepted in
    // the filter's own comment (the review's control)
    { name: "hr-raw", body: "<hr>\n\n# Manual\n\n## Setup\n\nSteps.\n", expect: ["= Manual", "== Setup"] },
  ]
  for (const c of cases) {
    const out = recipeMdToAdoc(c.body, work, c.name)
    for (const line of c.expect) assert.ok(out.split("\n").includes(line), `${c.name}: expected ${JSON.stringify(line)} in ${JSON.stringify(out)}`)
    for (const re of c.refute ?? []) assert.doesNotMatch(out, re, `${c.name}: ${re} must not reach the destination`)
    for (const s of c.keep ?? []) assert.ok(out.includes(s), `${c.name}: ${JSON.stringify(s)} must survive the conversion`)
  }
  // The transparent prefix stays where it is: the filter removes the promoted
  // header from the body, never the anchor — pandoc's own AST, after the
  // filter, still leads with the anchor paragraph, the title is the meta, and
  // the next block is the shifted section (was level 2, now level 1, one up).
  const stay = join(work, "anchor-stay")
  mkdirSync(join(stay, "docs"), { recursive: true })
  const staySrc = join(stay, "docs", "README.md")
  writeFileSync(staySrc, '<a id="guide"></a>\n\n# Manual\n\n## Setup\n\nSteps.\n')
  const j = spawnSync(PANDOC, ["-f", "gfm", "-t", "json", `--lua-filter=${join(templates, "pandoc-md-title.lua")}`, staySrc], { encoding: "utf8" })
  assert.equal(j.status, 0, j.stderr)
  const ast = JSON.parse(j.stdout)
  assert.equal(ast.meta.title.c[0].c, "Manual", "the title is the promoted H1's content")
  assert.equal(ast.blocks[0].t, "Para", "the anchor block stays where it is: the first block")
  assert.equal(ast.blocks[0].c[0].t, "RawInline")
  assert.equal(ast.blocks[1].t, "Header")
  assert.equal(ast.blocks[1].c[0], 1, "the promoted header left the body; the section moved up one level (2 -> 1)")
})

test("the filter changes nothing without a sole leading H1: every heading stays a section (F1)", (t) => {
  if (!PANDOC) {
    console.warn("dwconvert test SKIPPED: pandoc not installed — the Markdown -> AsciiDoc recipe cannot run")
    t.skip("pandoc not available")
    return
  }
  const work = tmp()
  // Each case: another level-1 heading the line reader missed (an ATX
  // indented 1-3 spaces, a Setext H1, a heading after a fence whose content
  // held the other fence character), prose before the first heading, or a
  // section first. Nothing is promoted and nothing is shifted: the
  // destination's section titles are exactly the baseline's — what
  // `pandoc -f gfm -t asciidoc` without the filter emits — and no heading
  // became prose.
  const cases = [
    { name: "indented-atx", body: "# Guide\n\nIntroduction.\n\n  # Extra\n\nText.\n", expect: ["== Guide", "== Extra"] },
    { name: "later-setext", body: "# Guide\n\nIntroduction.\n\nExtra\n=====\n\nText.\n", expect: ["== Guide", "== Extra"] },
    { name: "foreign-fence-inside-fence", body: "# Guide\n\n```text\n~~~\n```\n\n# Extra\n\nText.\n", expect: ["== Guide", "== Extra"] },
    { name: "prose-first", body: "Intro.\n\n# Reference\n\n## Installation\n\nSteps.\n", expect: ["== Reference", "=== Installation"] },
    { name: "section-first", body: "## Section\n\n# Deep\n", expect: ["=== Section", "== Deep"] },
    // a markdown horizontal rule is NOT a transparent prefix: it is a block of
    // its own (not raw HTML), so the H1 under it is not promoted (the review's
    // control: the rule correctly blocks, unlike an anchor or a comment)
    { name: "rule-first", body: "----\n\n# Guide\n\n## Setup\n\nText.\n", expect: ["== Guide", "=== Setup"] },
    // F3 (convfix3): raw HTML with VISIBLE TEXT is prose by another spelling —
    // a `<div>` with prose before the H1 blocks the promotion exactly like
    // markdown prose (the baseline keeps `== Manual` / `=== Setup`; the
    // transparent prefix was raw HTML with no visible text only)
    { name: "div-prose-first", body: "<div>Opening prose.</div>\n\n# Manual\n\n## Setup\n\nSteps.\n", expect: ["== Manual", "=== Setup"] },
  ]
  for (const c of cases) {
    const root = join(work, c.name)
    mkdirSync(join(root, "docs"), { recursive: true })
    const src = join(root, "docs", "README.md")
    writeFileSync(src, c.body)
    const proof = join(work, `${c.name}-adoc`)
    mkdirSync(join(proof, "docs"), { recursive: true })
    pipelineMdToAdoc(root, proof, ["README"])
    const out = readFileSync(join(proof, "docs", "README.adoc"), "utf8")
    const base = spawnSync(PANDOC, ["-f", "gfm", "-t", "asciidoc", "-s", "--wrap=none", src], { encoding: "utf8" })
    assert.equal(base.status, 0, base.stderr)
    assert.deepEqual(headings(out), headings(base.stdout), `${c.name}: the destination must keep every section the unfiltered baseline keeps`)
    for (const line of c.expect) assert.ok(out.split("\n").includes(line), `${c.name}: expected ${JSON.stringify(line)} in ${JSON.stringify(out)}`)
  }
})

// F1 (rconv3): the recipe's anchor restoration puts `<a id=…></a>` ABOVE the
// heading it anchors, and that anchor used to block the promotion of the sole
// H1 under it — the level chain came back one level extra and the render gate
// failed over the official skeleton. The filter now reads a leading
// raw-HTML-only block as a transparent prefix. The fixed test is the official
// skeleton itself, run through the recipe of references/convert.md in both
// directions — the review's probe (rconv3-20261204T163755.probe.rfmt3-
// template.py) as the script: template → anchor re-placed above the headings
// → the shipped Lua filter → the includes re-placed — with the STRICT gate
// (--require-mermaid --require-render) over both destinations.
test("the official skeleton round-trips with the anchors restored above the headings: the strict gate stays green (F1)", (t) => {
  if (skipWithoutTools(t)) return
  const initial = join(templates, "adoc")
  const work = tmp()
  const md = join(work, "target-md")
  const adoc = join(work, "target-adoc")
  for (const p of [md, adoc]) cpSync(initial, p, { recursive: true, filter: (src) => !/\.adoc$/.test(src) })
  const chapters = {
    "business/00-why-this-system-exists": "biz-why-it-exists",
    "developers/01-architecture": "dev-architecture",
    "operations/01-environments-and-configuration": "ops-environments",
  }
  const saved = join(work, "start.json")
  assert.equal(run(["snapshot", "--root", initial, "--out", saved]).exit, 0)
  assert.equal(run(["verify", "--root", initial, "--snapshot", saved]).exit, 0)
  const attrs = run(["attrs", "--root", initial]).out.trim()
  const attrArgs = attrs ? attrs.split(" ") : []
  const relDocs = (base) => readdirSync(join(base, "docs"), { recursive: true, encoding: "utf8" }).sort()
  // AsciiDoc -> Markdown, per the recipe: expand, [mermaid] ->
  // [source,mermaid], DocBook, the shipped template with the shift and
  // --wrap=none; the anchors restored ABOVE the headings (the recipe's manual
  // step) for the three chapters the master includes, and the documented link
  // repairs.
  for (const rel of relDocs(initial)) {
    if (!rel.endsWith(".adoc")) continue
    const file = join(initial, "docs", rel)
    const key = rel.replace(/\.adoc$/, "")
    const expanded = run(["expand", "--file", file, "--root", initial]).out
    const includes = [...expanded.matchAll(/^include::([^\[]+)\[([^\]]*)\]/gm)].map((m) => [m[1], m[2]])
    const stripped = expanded.replace(/^include::.*$/gm, "")
    const doc = spawnSync(ASCIIDOCTOR, ["-b", "docbook5", ...attrArgs, "-o", "-", "-"], { encoding: "utf8", cwd: dirname(file), input: stripped.replace("[mermaid]", "[source,mermaid]") })
    assert.equal(doc.status, 0, doc.stderr)
    let data = spawnSync(PANDOC, ["-f", "docbook", "-t", "gfm", `--template=${join(templates, "pandoc-gfm-title.md")}`, "--shift-heading-level-by=1", "--wrap=none"], { encoding: "utf8", cwd: dirname(file), input: doc.stdout }).stdout
    data = data.replaceAll("``` mermaid", "```mermaid").replaceAll(".adoc)", ".md)")
    if (key in chapters) data = `<a id="${chapters[key]}"></a>\n\n${data}`
    if (key === "README") {
      for (const part of ["business", "developers", "operations"]) data = data.replaceAll(`](#_${part})`, `](${part}/_index.md)`)
    } else if (key === "developers/01-architecture") {
      data = data.replaceAll("](#biz-why-it-exists)", "](../business/00-why-this-system-exists.md#biz-why-it-exists)")
    } else if (includes.length) {
      data += "\n" + includes.filter(([, options]) => !options.includes("optional")).map(([name]) => `\n- [${name}](${name.replace(/\.adoc$/, ".md")})\n`).join("")
    }
    const out = join(md, "docs", rel.replace(/\.adoc$/, ".md"))
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, data)
  }
  const mdConf = join(md, "docs", "tools", "docs-workflow.conf")
  writeFileSync(mdConf, readFileSync(mdConf, "utf8").replace(/^REQUIRE_RENDER=.*\n/m, ""))
  assert.equal(run(["verify", "--root", md, "--snapshot", saved]).exit, 0)
  const mdSnap = join(work, "md.json")
  assert.equal(run(["snapshot", "--root", md, "--out", mdSnap]).exit, 0)
  assert.equal(run(["verify", "--root", md, "--snapshot", mdSnap]).exit, 0)
  // Markdown -> AsciiDoc, per the recipe: the shipped Lua filter carries the
  // titles back; the synthetic doctitle a titleless origin picks up (the
  // DocBook promotion of its first section) is dropped, the chapter anchors
  // and the include:: lines re-placed by hand.
  for (const rel of relDocs(md)) {
    if (!rel.endsWith(".md")) continue
    const key = rel.replace(/\.md$/, "")
    const old = readFileSync(join(initial, "docs", rel.replace(/\.md$/, ".adoc")), "utf8")
    let raw = spawnSync(PANDOC, ["-f", "gfm", "-t", "asciidoc", "-s", "--wrap=none", `--lua-filter=${join(templates, "pandoc-md-title.lua")}`, join(md, "docs", rel)], { encoding: "utf8", cwd: md }).stdout
    raw = raw.replaceAll("[source,mermaid]", "[mermaid]").replaceAll(".md[", ".adoc[").replaceAll(".md#", ".adoc#")
    raw = raw.replace(/link:([\w/.-]*)\+\+_\+\+index\.adoc\+\+\[/g, "link:$1_index.adoc[")
    const originTitle = /^(=+) /m.exec(old)
    if (!(originTitle && originTitle[1].length === 1)) {
      // the origin had no doctitle: the `= Title` pandoc returns is the
      // DocBook promotion of the first section title — drop it (convert.md
      // states the choice: accept the now-explicit title or drop the line)
      const nl = raw.indexOf("\n")
      const head = nl < 0 ? raw : raw.slice(0, nl)
      if (head.startsWith("= ")) raw = raw.slice(nl + 1).replace(/^\n+/, "")
    }
    if (key in chapters) raw = `[[${chapters[key]}]]\n${raw}`
    if (key === "README" || key.endsWith("/_index")) {
      const incs = [...old.matchAll(/^include::.*$/gm)].map((m) => m[0])
      raw += "\n" + incs.join("\n") + "\n"
    }
    const out = join(adoc, "docs", rel.replace(/\.md$/, ".adoc"))
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, raw)
  }
  assert.equal(run(["verify", "--root", adoc, "--snapshot", mdSnap]).exit, 0)
  assert.equal(run(["verify", "--root", adoc, "--snapshot", saved]).exit, 0)
  // The gate itself, by hand, over all three trees.
  for (const treeRoot of [initial, md, adoc]) {
    const g = spawnSync("sh", [join(skillScripts, "verificar.sh"), "--root", treeRoot, "--require-render", "--require-mermaid"], { encoding: "utf8" })
    assert.equal(g.status, 0, g.stdout + g.stderr)
  }
  const back = join(work, "back.json")
  assert.equal(run(["snapshot", "--root", adoc, "--out", back]).exit, 0)
  // The snapshot data: the same resolved citation set, the same Mermaid body,
  // and every document title the origin had, unchanged, in both destinations.
  const ss = [saved, mdSnap, back].map((p) => JSON.parse(readFileSync(p, "utf8")))
  assert.deepEqual(ss[0].set, ss[1].set)
  assert.deepEqual(ss[1].set, ss[2].set)
  assert.equal(ss[0].set.length, 37)
  assert.deepEqual(ss[0].mermaid, ss[1].mermaid)
  assert.equal(ss[0].mermaid.length, 1)
  const lost = ss.slice(1).flatMap((conv) => Object.entries(ss[0].titles).filter(([k, v]) => conv.titles[k] !== v).map(([k, v]) => [k, v, conv.titles[k]]))
  assert.deepEqual(lost, [], `document titles changed: ${JSON.stringify(lost)}`)
})

// --- the recipe of references/convert.md, executed ------------------------------

const FIXTURE = {
  "docs/tools/docs-workflow.conf": 'ATTRS="src=a"\n',
  "a/rule.js": "line A1\nrule A\nrule A2\n",
  "docs/README.adoc": "= Master\n\nlink:chapter.adoc[Chapter].\n",
  "docs/chapter.adoc":
    "== Chapter\n\nA rule.footnote:[`{src}/rule.js:1`, again `:2-3`] inline.\n\n[mermaid]\n----\nflowchart LR\n  A --> B\n----\n",
}

function fixture() {
  const root = tmp()
  for (const [rel, body] of Object.entries(FIXTURE)) {
    const p = join(root, rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, body)
  }
  return root
}

// F4 (convfix3): the pipeline helpers execute the recipe PUBLISHED in
// references/convert.md — the pandoc invocations are extracted from its code
// block, never retyped here — so a flag edited away in the published recipe
// (the review's mutant: --wrap=none removed) drops these tests with it. The
// recipe's own comment runs its pandoc lines from the skill directory (the
// template and filter paths are skill-relative), so the spawns below use that
// directory as cwd and the paths resolve exactly as published. The recipe's
// placeholder paths ($WORK/FILE…) and its pipe stages are the recipe's; the
// tests supply their own input and output.
const CONVERT_MD = join(here, "..", "skills", "docs-workflow", "references", "convert.md")
const SKILL_DIR = join(here, "..", "skills", "docs-workflow")

function recipeToolchainBlock() {
  const doc = readFileSync(CONVERT_MD, "utf8")
  const m = doc.match(/## The toolchain\n[\s\S]*?```sh\n([\s\S]*?)\n```/)
  assert.ok(m, "references/convert.md must publish the toolchain recipe as an sh block")
  return m[1]
}

function recipePandocFlags(direction) {
  const block = recipeToolchainBlock()
  let captured
  if (direction === "adoc-md") {
    const m = block.match(/^[ \t]*\|[ \t]*pandoc[ \t]+([^\n]*)$/m)
    assert.ok(m, "the published recipe must carry the AsciiDoc -> Markdown pandoc line")
    captured = m[1]
  } else {
    const m = block.match(/^pandoc[ \t]+([^\n]*)/m)
    assert.ok(m, "the published recipe must carry the Markdown -> AsciiDoc pandoc line")
    captured = m[1]
  }
  return captured
    .split("|")[0]
    .split(/\s+/)
    .filter((tk) => tk && !tk.includes("$") && !tk.endsWith("\\"))
}

// AsciiDoc -> Markdown for one tree: expand, convert, write the target format
// into PROOF (pass PROOF === root for the in-place shape the short pipeline
// tests use). Written links carry the target extension: the proof tree has no
// `.adoc` sibling and the lint gate refuses the stale spelling. The pandoc
// template, the heading shift and the writer flags are the recipe of
// references/convert.md, read from the file: they carry the document title
// across and keep section levels aligned.
function pipelineAdocToMd(root, proof = root, names = ["README", "chapter"]) {
  const attrs = run(["attrs", "--root", root]).out.trim()
  const attrArgs = attrs ? attrs.split(" ") : []
  for (const name of names) {
    const adoc = join(root, "docs", `${name}.adoc`)
    run(["expand", "--file", adoc, "--out", adoc, "--root", root])
    // The recipe's first sed: [mermaid] must reach the renderer as
    // [source,mermaid] or pandoc emits an indented block the gate loses.
    const pre = readFileSync(adoc, "utf8").replace(/^\[mermaid\]$/gm, "[source,mermaid]")
    const doc = spawnSync(ASCIIDOCTOR, ["-b", "docbook5", ...attrArgs, "-o", "-", "-"], { encoding: "utf8", cwd: root, input: pre })
    assert.equal(doc.status, 0, doc.stderr)
    // --wrap=none is the recipe's: without it the GFM writer reflows a long
    // doctitle into a title line plus prose, and the return keeps only the
    // prefix (the review's F2). The flags come from the published recipe.
    const md = spawnSync(PANDOC, recipePandocFlags("adoc-md"), { encoding: "utf8", cwd: SKILL_DIR, input: doc.stdout })
    assert.equal(md.status, 0, md.stderr)
    const out = md.stdout.replace(/^``` mermaid/gm, "```mermaid").replace(/\.adoc\)/g, ".md)")
    writeFileSync(join(proof, "docs", `${name}.md`), out)
    if (proof === root) rmSync(adoc)
  }
}

// Markdown -> AsciiDoc for one tree: the recipe of references/convert.md —
// the published pandoc line carrying the shipped Lua filter
// (templates/pandoc-md-title.lua), extracted from the recipe's code block.
// Pandoc's own AST decides the title: a sole leading `# Title` becomes the
// `= Title` doctitle and the other headings move up one level; with another
// level-1 heading anywhere, prose before the first heading, or no heading the
// filter changes nothing, so each `#` becomes `==` and each `##` becomes
// `===` — never a paragraph. No conditional branch, no heading shift here.
function pipelineMdToAdoc(root, proof = root, names = ["README", "chapter"]) {
  for (const name of names) {
    const md = join(root, "docs", `${name}.md`)
    const adoc = spawnSync(PANDOC, [...recipePandocFlags("md-adoc"), md], { encoding: "utf8", cwd: SKILL_DIR })
    assert.equal(adoc.status, 0, adoc.stderr)
    const out = adoc.stdout.replace(/^\[source,mermaid\]$/gm, "[mermaid]").replace(/chapter\.md/g, "chapter.adoc")
    writeFileSync(join(proof, "docs", `${name}.adoc`), out)
    if (proof === root) rmSync(md)
  }
}

function skipWithoutTools(t) {
  const missing = [!ASCIIDOCTOR && "asciidoctor", !PANDOC && "pandoc", !HAS_DEPS && "the checker's node_modules"].filter(Boolean)
  if (missing.length) {
    console.warn(`dwconvert test SKIPPED: ${missing.join(" and ")} not installed — the strict gate of verify cannot run`)
    t.skip("toolchain or checker installation not available")
    return true
  }
  return false
}

// Guard for the tests whose gate run needs only the checker installation
// (no conversion is executed): the strict verify passes --require-mermaid,
// so a missing parser fails the gate and a green-expectation would prove
// nothing about the tree.
function skipWithoutGate(t) {
  if (!HAS_DEPS) {
    console.warn("dwconvert test SKIPPED: the checker's node_modules (Mermaid parser) are absent — the strict gate cannot run")
    t.skip("checker installation not available")
    return true
  }
  return false
}

test("the documented pipeline round-trips adoc -> md -> adoc with the citation set, the title and the diagram preserved (skips without the tools)", (t) => {
  if (skipWithoutTools(t)) return
  const root = fixture()
  const snap = join(root, "before.json")
  assert.equal(run(["snapshot", "--root", root, "--out", snap]).exit, 0)
  pipelineAdocToMd(root)
  const md = readFileSync(join(root, "docs", "chapter.md"), "utf8")
  // The short form inherited inside the footnote emerges expanded: the note
  // carries the full path twice, no bare `:NN` survives into Markdown.
  assert.match(md, /a\/rule\.js:2-3/)
  assert.doesNotMatch(md, /`:\d/)
  // The doctitle survives the DocBook hop: the master's `= Master` reaches
  // Markdown as `# Master` (the shipped template), not silently dropped.
  assert.ok(readFileSync(join(root, "docs", "README.md"), "utf8").startsWith("# Master"), "the document title must reach the Markdown destination")
  const there = run(["verify", "--root", root, "--snapshot", snap])
  assert.equal(there.exit, 0, there.out)
  // The titleless chapter picks its first section title up as a Markdown
  // title (DocBook promotion): a review item shown, not hidden.
  assert.match(there.out, /titles: 1 -> 2; added: docs\/chapter \(Chapter\)/)
  pipelineMdToAdoc(root)
  // Back, the `#` becomes the `=` doctitle and the levels do not shift.
  assert.ok(readFileSync(join(root, "docs", "README.adoc"), "utf8").startsWith("= Master"), "the Markdown title must return as the AsciiDoc doctitle")
  const back = run(["verify", "--root", root, "--snapshot", snap])
  assert.equal(back.exit, 0, back.out)
})

// F2 (rconv3): the recipe's GFM writer left the automatic metadata wrap on,
// so a long doctitle was reflowed into a `# …` line plus a prose continuation
// ("… Monitoring Stations, and" / "Maintenance Responsibilities …"), and the
// return kept only the prefix while verify showed `changed: docs/README`.
// --wrap=none in the recipe (and in this mirroring helper) keeps the title
// whole in both directions — the review's long title, plain and emphasized
// (adoc `*x*` -> md `**x**` -> back `= … *x*`).
test("a long doctitle survives the round trip whole, plain and emphasized (F2)", (t) => {
  if (skipWithoutTools(t)) return
  const cases = [
    { name: "long-plain", title: "Field Survey of Seasonal Water Levels, Monitoring Stations, and Maintenance Responsibilities for the Northern Basin" },
    { name: "long-emphasis", title: "Field Survey of Seasonal Water Levels, Monitoring Stations, and *Maintenance Responsibilities for the Northern Basin*" },
  ]
  for (const c of cases) {
    const root = fixture()
    writeFileSync(join(root, "docs", "README.adoc"), `= ${c.title}\n\n== Maintenance\n\n=== Tools\n\nBring a wrench.\n`)
    // adoc -> md: the doctitle is ONE `# …` line — no reflow into a title line
    // plus prose (the review's defect: line two held the title's tail).
    pipelineAdocToMd(root, root, ["README"])
    const md = readFileSync(join(root, "docs", "README.md"), "utf8")
    const expected = "# " + c.title.replaceAll("*", "**")
    assert.equal(md.split("\n")[0], expected, `${c.name}: the title must reach the Markdown destination whole`)
    // md -> adoc: the title comes back whole as the doctitle.
    const proof = join(tmp(), "proof")
    mkdirSync(join(proof, "docs"), { recursive: true })
    pipelineMdToAdoc(root, proof, ["README"])
    const back = readFileSync(join(proof, "docs", "README.adoc"), "utf8")
    assert.equal(back.split("\n")[0], `= ${c.title}`, `${c.name}: the doctitle must return whole`)
  }
})

// F1 (round 4) + convfix round 2 + rconv3 F3: Markdown -> AsciiDoc with the
// shift decided by pandoc's AST, not by a global flag. The Lua filter promotes
// only the sole leading `#`; the two probe cases (a later `#`; prose before the
// first `#`) get no promotion and no shift, so EVERY heading stays a section at
// its own level — a global shift demoted both to paragraphs. The inventory
// agrees with the conversion (rconv3 F3): the filter promotes nothing, so no
// title exists to record or to drop — the old line regex faked one and showed
// the "dropped" title as a review item. The promotable case (unique leading
// `#`) comes back as the `= Title` doctitle with its sections untouched.
test("Markdown -> AsciiDoc keeps every section: promoted title, later `#`, prose before the first heading (F1)", (t) => {
  if (skipWithoutTools(t)) return
  const cases = [
    {
      name: "single-leading",
      body: "# Workshop Manual\n\n## Materials\n\n### Common Stock\n\nBolt: 4.\n\n## Procedure\n\nSecure the bolts.\n",
      expect: ["= Workshop Manual", "== Materials", "=== Common Stock", "== Procedure"],
      titles: null, // the doctitle survived: no titles diff at all
    },
    {
      name: "multiple-h1",
      body: "# Reference\n\nIntro.\n\n# Installation\n\nSteps.\n",
      expect: ["== Reference", "== Installation"],
      titles: null, // nothing promoted: no title on either side, no titles diff (rconv3 F3)
    },
    {
      name: "intro-first",
      body: "Intro.\n\n# Reference\n\n## Installation\n\nSteps.\n",
      expect: ["== Reference", "=== Installation"],
      titles: null, // nothing promoted: no title on either side, no titles diff (rconv3 F3)
    },
  ]
  for (const c of cases) {
    const work = tmp()
    mkdirSync(join(work, "docs/tools"), { recursive: true })
    writeFileSync(join(work, "docs/tools/docs-workflow.conf"), "DOCS_DIR=docs\nEXT=md\n")
    writeFileSync(join(work, "docs/README.md"), c.body)
    const snap = join(work, "before.json")
    assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0, c.name)
    const proof = join(tmp(), "proof")
    mkdirSync(join(proof, "docs/tools"), { recursive: true })
    writeFileSync(join(proof, "docs/tools/docs-workflow.conf"), "DOCS_DIR=docs\nEXT=adoc\n")
    pipelineMdToAdoc(work, proof, ["README"])
    const adoc = readFileSync(join(proof, "docs", "README.adoc"), "utf8")
    for (const line of c.expect) {
      assert.ok(adoc.split("\n").some((ln) => ln === line || ln.startsWith(line + " ")), `${c.name}: expected line ${JSON.stringify(line)} in ${JSON.stringify(adoc)}`)
    }
    const v = run(["verify", "--root", proof, "--snapshot", snap])
    assert.equal(v.exit, 0, `${c.name}: ${v.out}`)
    if (c.titles === null) {
      assert.doesNotMatch(v.out, /titles: /, `${c.name}: the promoted title must not show as a diff`)
    } else {
      assert.match(v.out, c.titles, `${c.name}: the dropped title is a review item`)
    }
  }
})

// --- F2 (round 1) + the narrow proof (round 2): what fails and what is printed --

test("a demoted diagram is an inventory review item, not a second fence parser's verdict (F6/F4)", (t) => {
  if (skipWithoutTools(t)) return
  const root = fixture()
  const snap = join(root, "before.json")
  assert.equal(run(["snapshot", "--root", root, "--out", snap]).exit, 0)
  pipelineAdocToMd(root)
  const chapter = join(root, "docs", "chapter.md")
  // The spacing pandoc itself leaves (` ``` mermaid `) is still a fence under
  // the checker's CommonMark grammar — the inventory reads exactly what the
  // gate reads, no more and no less (one extraction, never two regexes). The
  // one honest cross-format line here: Markdown headings mint slug anchors the
  // AsciiDoc source never recorded, and the reviewer is SHOWN that, not told
  // the inventories matched.
  writeFileSync(chapter, readFileSync(chapter, "utf8").replace(/^```mermaid$/m, "``` mermaid"))
  const kept = run(["verify", "--root", root, "--snapshot", snap])
  assert.equal(kept.exit, 0, kept.out)
  assert.match(kept.out, /gate green/)
  assert.match(kept.out, /added: docs\/chapter#chapter/)
  assert.doesNotMatch(kept.out, /diagrams/, "fence spacing must not lose the diagram")
  // A fence demoted to indented code (4 spaces) is a diagram the gate cannot
  // see anymore: the gate passes (it parses the diagrams that ARE there), the
  // citations are unchanged, so the proof is green — but the inventory line
  // shows `1 -> 0` as a review item the delivery must repair or accept.
  writeFileSync(chapter, readFileSync(chapter, "utf8").replace(/^``` mermaid$/m, "    ```mermaid"))
  const r = run(["verify", "--root", root, "--snapshot", snap])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /inventory differs/)
  assert.match(r.out, /diagrams: 1 -> 0/)
  assert.match(r.out, /removed: 'flowchart LR\\n {2}A --> B'/)
})

// The gate IS one of the two proofs: what lint and render decide, decide the
// conversion — the destination tree that fails the daily gate fails here too,
// with the gate's own diagnosis shown.
test("a dead anchor target and a dangling reference fail the proof through the gate", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(
    join(work, "docs", "README.md"),
    '<a id="a1"></a>\n# Guide\n\nGo [below](#a1). See [Ch](chapter.md#route-anchor).\n',
  )
  writeFileSync(join(work, "docs", "chapter.md"), "## Route anchor\n\nDeep.\n")
  const snap = join(work, "before.json")
  const s = run(["snapshot", "--root", work, "--out", snap])
  assert.equal(s.exit, 0, s.out)
  assert.equal(run(["verify", "--root", work, "--snapshot", snap]).exit, 0, "same tree is same proof")
  // The heading slug resolves the anchor today; without the heading, the
  // destination is dead even though the file is there: the LINT refuses it,
  // and verify inherits that refusal (one reader, never a private one).
  const chapter = join(work, "docs", "chapter.md")
  writeFileSync(chapter, "Deep.\n")
  const gone = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(gone.exit, 1, gone.out)
  assert.match(gone.out, /gate failed: verificar\.sh exited 1/)
  assert.match(gone.out, /gate: docs\/README\.md:.*anchor does not resolve: route-anchor in docs\/chapter\.md/)
  // And when the target file is gone, the reference dangles by file part.
  rmSync(chapter)
  const gone2 = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(gone2.exit, 1, gone2.out)
  assert.match(gone2.out, /reference has no file: chapter\.md#route-anchor/)
})

// F1 (round 2) + F2 (round 3): a link removed or re-pointed is real
// navigation damage, but the old tree's link set is INVENTORY, not proof —
// verify shows the diff for review instead of claiming the links were
// preserved or pretending they can map every intentional re-point. The diff
// names the WRITING document, so one document dropping its copy of a shared
// destination is visible even while another document still links there.
test("a removed or redirected internal link is an inventory review item, not a proof failure (F1)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(join(work, "docs", "README.md"), "# Guide\n\nSee [Ch](chapter.md#route-anchor) and [Home](README.md#guide).\n")
  writeFileSync(join(work, "docs", "chapter.md"), "## Route anchor\n\nDeep.\n\n## Fallback\n\nAlso here.\n")
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0)
  const readme = join(work, "docs", "README.md")
  // Remove the deep link, keep the chapter listed (coverage stays green).
  writeFileSync(readme, "# Guide\n\nSee [Ch](chapter.md) and [Home](README.md#guide).\n")
  const removed = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(removed.exit, 0, removed.out)
  assert.match(removed.out, /inventory differs/)
  assert.match(removed.out, /removed: docs\/README -> docs\/chapter#route-anchor/)
  // Redirect the deep link to another valid anchor: the gate is green and the
  // inventory says WHICH destination of WHICH document moved.
  writeFileSync(readme, "# Guide\n\nSee [Ch](chapter.md#fallback) and [Home](README.md#guide).\n")
  const moved = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(moved.exit, 0, moved.out)
  assert.match(moved.out, /removed: docs\/README -> docs\/chapter#route-anchor/)
  assert.match(moved.out, /added: docs\/README -> docs\/chapter#fallback/)
  // An anchor the tree defined and the conversion lost — with no reference
  // left that would break on it — is the same shape: review, not failure.
  writeFileSync(readme, '<a id="a1"></a>\n# Guide\n\nGo [below](#a1). See [Ch](chapter.md#route-anchor).\n')
  const deep = join(work, "docs", "chapter.md")
  writeFileSync(deep, "## Route anchor\n\nDeep.\n")
  const base = run(["snapshot", "--root", work, "--out", snap])
  assert.equal(base.exit, 0, base.out)
  writeFileSync(readme, "# Guide\n\nSee [Ch](chapter.md#route-anchor).\n")
  const lost = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(lost.exit, 0, lost.out)
  assert.match(lost.out, /inventory differs/)
  assert.match(lost.out, /removed: docs\/README#a1/)
})

// F2 (round 3): the origin of every link. The index and a chapter both point
// at one destination: removing only the CHAPTER's copy must show as removed
// even though the destination itself is still linked from the index — the
// destination-only key hid precisely this repair from the reviewer, and two
// links from one document to one destination are one entry, counted.
test("a link shared by index and chapter reports the chapter's removal; repeats count (F2)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  const readme = join(work, "docs", "README.md")
  const chapter = join(work, "docs", "chapter.md")
  writeFileSync(readme, "# Guide\n\nSee [Ch](chapter.md#route-rule) and [Again](chapter.md#route-rule).\n")
  writeFileSync(chapter, "## Route rule\n\nDeep.\n\nAlso [here](chapter.md#route-rule).\n")
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0)
  // One pair written twice by the README is one entry with count 2; the
  // chapter's copy of the same destination is a second entry.
  const tree = JSON.parse(readFileSync(snap, "utf8"))
  assert.equal(tree.links["docs/README -> docs/chapter#route-rule"], 2, JSON.stringify(tree.links))
  assert.equal(tree.links["docs/chapter -> docs/chapter#route-rule"], 1, JSON.stringify(tree.links))
  // Drop the chapter's copy only: the destination stays (the index still
  // links it) yet the removal is visible, keyed by the writing document.
  writeFileSync(chapter, "## Route rule\n\nDeep.\n")
  const r = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(r.exit, 0, r.out)
  assert.match(r.out, /inventory differs/)
  assert.match(r.out, /removed: docs\/chapter -> docs\/chapter#route-rule/)
  assert.doesNotMatch(r.out, /removed: docs\/README -> docs\/chapter#route-rule/, "the index still links there: its pair is unchanged")
  // Drop one of the README's two identical links: the pair survives, the
  // COUNT change is the review item.
  writeFileSync(chapter, "## Route rule\n\nDeep.\n\nAlso [here](chapter.md#route-rule).\n")
  writeFileSync(readme, "# Guide\n\nSee [Ch](chapter.md#route-rule).\n")
  const c = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(c.exit, 0, c.out)
  assert.match(c.out, /count: docs\/README -> docs\/chapter#route-rule 2 -> 1/)
})

// F1 (round 3): the title of every document is inventory. A conversion that
// drops a document title shows it — the README's title vanishing from the
// converted tree was the green-run defect. The Markdown title is pandoc's to
// decide (the snapshot reads its meta.title), so the test needs pandoc too.
test("a removed document title is an inventory review item naming the title (F1)", (t) => {
  if (!PANDOC || !HAS_DEPS) {
    console.warn("dwconvert test SKIPPED: pandoc and the checker's node_modules must both be present — the title inventory needs pandoc, the strict gate the checker")
    t.skip("pandoc or gate toolchain not available")
    return
  }
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(join(work, "docs", "README.md"), "# Manual\n\nSee [Ch](chapter.md#route).\n")
  writeFileSync(join(work, "docs", "chapter.md"), "## Route\n\nDeep.\n")
  const snap = join(work, "before.json")
  const s = run(["snapshot", "--root", work, "--out", snap])
  assert.equal(s.exit, 0, s.out)
  assert.match(s.out, /1 titles recorded/, "the Markdown `# Manual` is the README's title")
  writeFileSync(join(work, "docs", "README.md"), "See [Ch](chapter.md#route).\n")
  const v = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(v.exit, 0, v.out) // the gate cannot see a dropped title (it was no anchor): the inventory shows it
  assert.match(v.out, /titles: 1 -> 0; removed: docs\/README \(Manual\)/)
})

// F1 (convfix3): the title inventory reads pandoc's inlines in the JSON shapes
// pandoc actually emits — Code and RawInline as [attr, text] pairs, Link and
// Image as [attr, inlines, [url, title]] triples — and the title text comes
// from the visible inlines only. An H1 holding inline code, raw HTML, a link
// and an image used to abort snapshot and verify with a TypeError (or publish
// `[]()` titles that ignored their own targets); now both exit 0 and the
// title stays readable.
test("a title with inline code, raw HTML, a link and an image inventories readable: snapshot and verify exit 0 (F1)", (t) => {
  if (skipWithoutTools(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs", "tools"), { recursive: true })
  writeFileSync(join(work, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=docs\nEXT=md\n")
  writeFileSync(join(work, "docs", "README.md"), "# Survey `code` <span>notes</span> [guide](guide.md) ![fig](fig.png)\n\n## Setup\n\nSteps.\n")
  const snap = join(work, "before.json")
  const s = run(["snapshot", "--root", work, "--out", snap])
  assert.equal(s.exit, 0, s.out)
  const titles = JSON.parse(readFileSync(snap, "utf8")).titles
  assert.equal(titles["docs/README"], "Survey `code` notes [guide](guide.md) ![fig](fig.png)", "the title keeps the visible inlines, the raw tags and nothing else")
  const v = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(v.exit, 0, v.out)
})

// F3 (rconv3): the lint's line regex could not see the GFM heading shapes the
// title filter promotes (a Setext H1, an ATX indented 1-3 spaces), so the
// inventory showed a preserved title as `added` and a dropped one as no change
// at all. The Markdown titles are now pandoc's own meta.title over the AST its
// GFM reader built, with the SAME filter the recipe runs: the inventory cannot
// disagree with the conversion about what a title is. Titles stay out of
// verify's approval criteria — the differences are review items, exit 0.
test("the inventory reads pandoc's titles: Setext and indented ATX recorded, after-hr aligned, a dropped one named (F3)", (t) => {
  if (!PANDOC || !HAS_DEPS) {
    console.warn("dwconvert test SKIPPED: pandoc and the checker's node_modules must both be present — the title inventory needs pandoc, the strict gate the checker")
    t.skip("pandoc or gate toolchain not available")
    return
  }
  const cases = [
    // the two shapes the old regex missed and the filter promotes
    { name: "setext", body: "Guide\n=====\n\n## Setup\n\nText.\n", promoted: true },
    { name: "indented-atx", body: "  # Guide\n\n## Setup\n\nText.\n", promoted: true },
    // the control: a rule is NOT a transparent prefix, the filter does not
    // promote, and the inventory must not record the title either — the old
    // regex faked one here, the conversion would drop it
    { name: "after-hr", body: "----\n\n# Guide\n\n## Setup\n\nText.\n", promoted: false },
  ]
  for (const c of cases) {
    const work = tmp()
    mkdirSync(join(work, "docs", "tools"), { recursive: true })
    writeFileSync(join(work, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=docs\nEXT=md\n")
    writeFileSync(join(work, "docs", "README.md"), c.body)
    const snap = join(work, "before.json")
    const s = run(["snapshot", "--root", work, "--out", snap])
    assert.equal(s.exit, 0, s.out)
    const titles = JSON.parse(readFileSync(snap, "utf8")).titles
    if (c.promoted) {
      assert.equal(titles["docs/README"], "Guide", `${c.name}: pandoc's own meta.title is the inventory's title`)
    } else {
      assert.deepEqual(titles, {}, `${c.name}: the conversion would not promote the H1 under the rule, so the inventory records no title`)
    }
    // The conversion carries the promoted title as the doctitle; the inventory
    // and the conversion agree, so no titles diff. A manual drop of the
    // doctitle is the review item that names it.
    const proof = join(tmp(), "proof")
    mkdirSync(join(proof, "docs", "tools"), { recursive: true })
    writeFileSync(join(proof, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=docs\nEXT=adoc\n")
    pipelineMdToAdoc(work, proof, ["README"])
    const adocPath = join(proof, "docs", "README.adoc")
    const kept = run(["verify", "--root", proof, "--snapshot", snap])
    assert.equal(kept.exit, 0, `${c.name}: ${kept.out}`)
    assert.doesNotMatch(kept.out, /titles: /, `${c.name}: the inventory and the conversion agree — no titles diff`)
    if (c.promoted) {
      const full = readFileSync(adocPath, "utf8")
      assert.ok(full.startsWith("= Guide\n"), `${c.name}: the promoted title is the doctitle`)
      writeFileSync(adocPath, full.replace(/^= Guide\n+/, ""))
      const dropped = run(["verify", "--root", proof, "--snapshot", snap])
      assert.equal(dropped.exit, 0, dropped.out)
      assert.match(dropped.out, /titles: 1 -> 0; removed: docs\/README \(Guide\)/, `${c.name}: the dropped title is a review item naming it`)
    }
  }
})

// F3 (rconv3): without pandoc the Markdown titles are NOT invented — the
// inventory says so. A tree with Markdown and no pandoc on PATH reports the
// marker instead of the zero a regex of ours would fake; the shim PATH makes
// the absence real (python3, node and sh present, pandoc not). F2 (convfix3):
// the same test rides snapshot -> verify — the verify step runs the strict
// gate, so the checker's node_modules must be present for the pair to prove
// anything (the same guard the other gate tests use).
test("a tree with Markdown and no pandoc on PATH reports the titles as not inventoried, never a fake zero (F3)", (t) => {
  if (!PANDOC || !HAS_DEPS) {
    console.warn("dwconvert test SKIPPED: pandoc and the checker's node_modules must both be present — the snapshot proves the marker, the verify step proves it through the strict gate")
    t.skip("pandoc or gate toolchain not available")
    return
  }
  const work = tmp()
  mkdirSync(join(work, "docs", "tools"), { recursive: true })
  writeFileSync(join(work, "docs", "tools", "docs-workflow.conf"), "DOCS_DIR=docs\nEXT=md\n")
  writeFileSync(join(work, "docs", "README.md"), "# Guide\n\n## Setup\n\nText.\n")
  const shim = join(work, "bin")
  mkdirSync(shim)
  // Link the real interpreters, not version-manager shims (an asdf or mise
  // shim is a bash script that needs its own PATH to find the interpreter).
  // The gate of verify needs the shell tools it runs too (dirname, mktemp,
  // rm) — the restriction is pandoc's absence, not an empty system.
  const realPython = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim()
  const real = { python3: realPython, node: process.execPath, sh: realpathSync(which("sh")) }
  for (const tool of ["dirname", "mktemp", "rm"]) {
    const p = which(tool)
    assert.ok(p, `${tool} must be on the test machine's PATH for the gate`)
    real[tool] = p
  }
  for (const [b, p] of Object.entries(real)) symlinkSync(p, join(shim, b))
  const out = join(work, "s.json")
  const r = spawnSync("python3", [script, "snapshot", "--root", work, "--out", out], { encoding: "utf8", env: { ...process.env, PATH: shim } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /titles: not inventoried \(pandoc missing\)/, r.stdout)
  assert.equal(JSON.parse(readFileSync(out, "utf8")).titles, "not inventoried (pandoc missing)")
  // F2 (convfix3): the SAME PATH restriction through snapshot -> verify. The
  // marker is never counted as titles (the old line printed its character
  // count, "32 titles"), and the run says the dimension was not compared
  // instead of claiming an identical inventory over a dimension never
  // inventoried on either side.
  const v = spawnSync("python3", [script, "verify", "--root", work, "--snapshot", out], { encoding: "utf8", env: { ...process.env, PATH: shim } })
  assert.equal(v.status, 0, v.stdout + v.stderr)
  assert.doesNotMatch(v.stdout, /\d+ titles/, "the marker is never counted as titles")
  assert.match(v.stdout, /titles: not inventoried \(pandoc missing\)/, v.stdout)
  assert.match(v.stdout, /not compared/, v.stdout)
})

// F3 (round 3): verify runs the gate with the CI policy, so a checker the
// daily CI would miss fails the local proof instead of warning it green.
// The lean copy below is a clean checkout: same scripts, no node_modules.
test("verify applies the CI gate policy: a missing Mermaid parser fails the proof with the install instruction (F3)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(join(work, "docs", "README.md"), "# Guide\n\nSee [Ch](chapter.md).\n")
  writeFileSync(join(work, "docs", "chapter.md"), "## Route\n\nDeep.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n")
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0)
  const full = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(full.exit, 0, full.out) // control: parser installed, the strict gate is green
  assert.match(full.out, /strict gate green/)
  const lean = join(work, "lean")
  cpSync(skillScripts, lean, { recursive: true, filter: (src) => !/[\\/](node_modules|__pycache__)$/.test(src) })
  // The title filter lives beside the scripts (a real checkout's layout): the
  // lean copy keeps that sibling so the title inventory reads the same filter
  // the recipe does — what is absent here is the checker's node_modules only.
  cpSync(join(skillScripts, "..", "templates"), join(work, "templates"), { recursive: true })
  const bare = join(work, "bare")
  mkdirSync(bare)
  const r = spawnSync("python3", [join(lean, "dwconvert.py"), "verify", "--root", work, "--snapshot", snap], { encoding: "utf8", cwd: bare })
  assert.equal(r.status, 1, r.stdout + r.stderr)
  const out = r.stdout + r.stderr
  assert.match(out, /gate failed: verificar\.sh exited 1/)
  assert.match(out, /mermaid check is required \(--require-mermaid\) but unavailable/)
  assert.match(out, /install/, "the failing proof names the cure")
})

// F2 (round 4): the render requirement proven on its own, not through the
// Mermaid one. An AsciiDoc tree without the master cannot render; with no
// REQUIRE_RENDER in the conf, ONLY the --require-render in verify's argv
// refuses it — drop that flag from the argv and this tree turns the strict
// proof green, so this test is the one that keeps the flag in place.
test("verify requires the render over an AsciiDoc tree with no master: the requirement comes from the flag, not the conf (F2)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs/tools"), { recursive: true })
  writeFileSync(join(work, "docs/tools/docs-workflow.conf"), "DOCS_DIR=docs\nEXT=adoc\n")
  writeFileSync(join(work, "docs/_index.adoc"), "= Index\n\nSome text.\n")
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0)
  const v = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(v.exit, 1, v.out)
  assert.match(v.out, /gate failed: verificar\.sh exited 1/)
  assert.match(v.out, /render is required but the selected tree holds 1 AsciiDoc files with no master/)
  // Control over the same tree and conf: without the flag the same gate is
  // green (the render step skips with a note). The flag alone decides the
  // verdict — a `--require-render` removed from verify's argv fails this test.
  const g = spawnSync("sh", [join(skillScripts, "verificar.sh"), "--root", work, "--require-mermaid"], { encoding: "utf8" })
  assert.equal(g.status, 0, g.stdout + g.stderr)
  assert.match(g.stderr, /render skipped: no AsciiDoc master/)
})

// A broken destination fails the proof even when nothing cited or inventoried
// changed: the gate is the second proof, not decoration.
test("a gate failure fails the proof even with identical citations and inventory", () => {
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(join(work, "docs", "README.md"), "# Guide\n\nSee [Ch](chapter.md).\n")
  writeFileSync(join(work, "docs", "chapter.md"), "Deep prose, no anchors, no links.\n")
  const snap = join(work, "before.json")
  assert.equal(run(["snapshot", "--root", work, "--out", snap]).exit, 0)
  // A new chapter nobody indexed: no citations, no anchors, no links — the
  // inventories stay identical and the citations cannot see it. Only the
  // structure lint can refuse the tree, so the proof fails through the gate.
  writeFileSync(join(work, "docs", "unlisted.md"), "Prose only.\n")
  const r = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(r.exit, 1, r.out)
  assert.match(r.out, /gate failed: verificar\.sh exited 1/)
  assert.match(r.out, /chapter is not listed in any index/)
})

// F3 (round 2): the navigation facts come from the lint's own reader — its
// slug dedup, its comment/code/Pending skips — so Markdown the lint accepts
// never fails the conversion proof. The old private regex reader failed all
// three cases below on an UNCHANGED tree.
test("valid Markdown the lint accepts also verifies: repeated headings, inline code, Pending (F3)", (t) => {
  if (skipWithoutGate(t)) return
  const work = tmp()
  mkdirSync(join(work, "docs"), { recursive: true })
  writeFileSync(
    join(work, "docs", "README.md"),
    "# Guide\n\nSee [Setup](setup.md) and [Ch](chapter.md).\n\n## Pending\n\n[Future](pending.md)\n",
  )
  // Three sections with one title: GitHub renders #setup, #setup-1, #setup-2
  // and the lint's reader claims exactly those ids.
  writeFileSync(join(work, "docs", "setup.md"), "## Setup\n\nOne.\n\n## Setup\n\nTwo.\n\n## Setup\n\nThree.\n\n[First](#setup) [Second](#setup-1) [Third](#setup-2) and plain [#setup].\n")
  // A link inside inline code is not a link; the lint already skips it.
  writeFileSync(join(work, "docs", "chapter.md"), "## Chapter\n\nSyntax: `[Example](no-file.md)`.\n")
  const snap = join(work, "before.json")
  const s = run(["snapshot", "--root", work, "--out", snap])
  assert.equal(s.exit, 0, s.out)
  const v = run(["verify", "--root", work, "--snapshot", snap])
  assert.equal(v.exit, 0, v.out)
  assert.match(v.out, /gate green/)
  assert.match(v.out, /inventory identical/)
})

// F2 (round 2): the published recipe keeps two areas — a work area for the
// expanded inputs and a proof tree holding ONLY the target-format documents,
// conf and cited code at the same relative paths — and proves the proof tree.
test("the two-area staging recipe proves the target-only tree in both directions", (t) => {
  if (skipWithoutTools(t)) return
  const root = fixture()
  const snap = join(root, "before.json")
  assert.equal(run(["snapshot", "--root", root, "--out", snap]).exit, 0)
  const work = join(tmp(), "work")
  const proof = join(tmp(), "proof")
  cpSync(root, work, { recursive: true })
  cpSync(root, proof, { recursive: true })
  rmSync(join(proof, "docs", "README.adoc"))
  rmSync(join(proof, "docs", "chapter.adoc"))
  pipelineAdocToMd(work, proof)
  const there = run(["verify", "--root", proof, "--snapshot", snap])
  assert.equal(there.exit, 0, there.out)
  assert.match(there.out, /gate green/)
  // And back: a second proof tree with only the AsciiDoc destination.
  const proof2 = join(tmp(), "proof2")
  cpSync(work, proof2, { recursive: true })
  rmSync(join(proof2, "docs", "README.adoc"))
  rmSync(join(proof2, "docs", "chapter.adoc"))
  pipelineMdToAdoc(proof, proof2)
  const back = run(["verify", "--root", proof2, "--snapshot", snap])
  assert.equal(back.exit, 0, back.out)
})

// The reason the proof tree must be target-only, shown rather than asserted
// in prose: the selection reads every .adoc and .md under DOCS_DIR, so a tree
// that keeps both variants counts every citation twice.
test("a proof tree left mixed with the source variant reports the wrong count (two-area, F2)", (t) => {
  if (skipWithoutTools(t)) return
  const root = fixture()
  const snap = join(root, "before.json")
  assert.equal(run(["snapshot", "--root", root, "--out", snap]).exit, 0)
  const work = join(tmp(), "work")
  const proof = join(tmp(), "proof")
  cpSync(root, work, { recursive: true })
  cpSync(root, proof, { recursive: true })
  pipelineAdocToMd(work, proof) // writes the .md files but the .adoc originals stay
  const mixed = run(["verify", "--root", proof, "--snapshot", snap])
  assert.equal(mixed.exit, 1, mixed.out)
  assert.match(mixed.out, /count changed: 2 -> 4/)
})

// --- F5 (round 1): the converter inherits what the checker inherits ------------

test("F5: expand inherits like the checker — an existing line-less path is an antecedent, `status:200` is not", () => {
  const work = tmp()
  mkdirSync(join(work, "code"), { recursive: true })
  writeFileSync(join(work, "code", "one.js"), "l1\nl2\nl3\n")
  writeFileSync(join(work, "code", "two.js"), "l1\nl2\nl3\n")
  mkdirSync(join(work, "docs", "tools"), { recursive: true })
  writeFileSync(join(work, "docs", "tools", "docs-workflow.conf"), 'ATTRS="src=code"\n')
  const src = join(work, "docs", "README.adoc")
  writeFileSync(
    src,
    "= G\n\nClaim.footnote:[`{src}/one.js:1`; then `{src}/two.js`, `:2`; status is in `status:200` and `:3`.]\n",
  )
  const out = join(work, "out.adoc")
  const r = run(["expand", "--file", src, "--out", out, "--root", work])
  assert.equal(r.exit, 0, r.out)
  const text = readFileSync(out, "utf8")
  // A line-less path that names an existing file is an antecedent for the
  // CHECKER — so it is one for the converter too, written back exactly as the
  // note spelled it (attribute and all).
  assert.match(text, /`\{src\}\/two\.js`, `\{src\}\/two\.js:2`/)
  // `status:200` is not a path for the checker (no extension match, no file):
  // the short form after it inherits the last real path, not the word "status".
  assert.match(text, /`\{src\}\/two\.js:3`/)
  assert.doesNotMatch(text, /`status:3`/, "the old citator made `status` the antecedent; the checker never does")
})

// --- F4 (round 1): the staging tree, where originals cannot be hurt -------------

test("F4: expanding into a staging tree leaves the originals untouched", () => {
  const root = fixture()
  const staging = join(tmp(), "staging")
  mkdirSync(join(staging, "docs"), { recursive: true })
  const before = readFileSync(join(root, "docs", "chapter.adoc"), "utf8")
  const r = run(["expand", "--file", join(root, "docs", "chapter.adoc"), "--out", join(staging, "docs", "chapter.adoc"), "--root", root])
  assert.equal(r.exit, 0, r.out)
  assert.equal(readFileSync(join(root, "docs", "chapter.adoc"), "utf8"), before, "expand must never write into the tree it is proving")
  // The staged copy carries the expanded short form, in the note's own
  // attribute spelling (the target tree resolves it from the same conf).
  assert.match(readFileSync(join(staging, "docs", "chapter.adoc"), "utf8"), /again `\{src\}\/rule\.js:2-3`/)
})
