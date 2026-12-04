#!/usr/bin/env node
// Deterministic structure, index, and link check for a documentation tree.
//
//   node check-lint.mjs [--selection FILE] [--inventory]   (or --root DIR standalone)
//
// The document tree comes from the one resolved selection: pass the JSON file
// verificar.sh resolves once (`--selection`), or run standalone with `--root`
// and the script resolves once itself through the shared resolver (dwconf.py
// next to this script, needs python3, no network). The conf is the one
// configuration source, read as data by the resolver; this command line selects
// nothing — citations, structure, diagrams and stamp all run on the same
// selection or it is a setup error.
//
// Checks (the mechanical half of the writing guide; the review round covers
// the judgmental half):
//
// * Index coverage. Every doc file ("chapter") is referenced from an index of
//   its own directory: a file named `_index.*`, `INDEX.*` or `README.*` in
//   that directory, through `include::`, `xref:`, `link:` or a Markdown link.
//   A directory holding chapters without such an index fails.
// * Index entries resolve. Every document referenced from an index (or from
//   any chapter) exists, unless the reference sits in a "Pending" section of
//   an index or is an `include::[opts=optional]`. A path listed as pending
//   whose file exists fails too: the index is stale.
// * Anchors resolve — in Markdown. Markdown `](file#anchor)` and `](#anchor)`
//   resolve inside the target file: ids are explicit `<a id=…>` or generated
//   from section titles GitHub-style (lowercase, spaces to `-`), where the `#`
//   title does carry a slug. AsciiDoc anchors are NOT resolved by this lint
//   (review F5): an id is the renderer's to mint — generated ids depend on the
//   assembled document (the same title in two included files takes `_2`), on
//   book parts (`= Part One` under `:doctype: book` carries one), and on
//   custom idprefix/idseparator, and a hand-rolled model of that produced
//   false positives. The lint checks AsciiDoc FILES and reference shape; the
//   assembled document decides anchors, and the gate's render step (Asciidoctor
//   with `--verbose --failure-level WARN`) fails structural warnings — an
//   unclosed block, a missing include. Asciidoctor 2.x does not warn for an
//   unresolved xref target (proved with the real binary in the test suite), so
//   a dead AsciiDoc anchor is caught by the review round, never silently by a
//   second id model.
// * Cross-references carry an anchor. A cross-file `xref:` to a document
//   without `#anchor` fails: links to file names rot on renumbering.
//   (`link:` is a plain hyperlink and stays exempt.)
// * Chapters are numbered. A chapter in a part directory starts with a
//   number and a `-` (the reading order lives in the file name).
// * No `[source,mermaid]`. Mermaid lives in `[mermaid]` blocks and ```
//   fences, which check-mermaid.mjs parses; `[source,mermaid]` would slip
//   past that gate unnoticed.
// * No unclosed `footnote:[` macro. The renderer leaves such a macro literal
//   (no warning for the render gate to catch), so the lint reads the bracket
//   balance and rejects it.
//
// One problem per line as `path:line: message`; exit 1 when any, 0 otherwise;
// exit 2 on a malformed conf file. Listing blocks (`----`, `....`) and
// Markdown fences are skipped: a quoted model is data, not a link. AsciiDoc
// comments (line `//` and block `////`) and Markdown HTML comments are skipped
// too: the reader never renders them. Inline backtick spans are skipped for
// links and anchors (the renderer does not expand macros there — a backslash
// before `xref:`/`link:` escapes the macro the same way), but a backticked
// path inside a Pending section is still read as a pending entry. Markdown
// reference links (`[text][label]` resolved through `[label]: target`
// definitions in the same file) are checked like inline links; a label with
// no definition is literal text, not a link.
//
// `--inventory` prints the navigation facts this reader already parsed as one
// JSON object — `{"anchors": [...], "links": {...}, "titles": {...}}`, each
// entry keyed by a document key (root-relative path, final extension dropped,
// so the same document in either format keys alike): anchors are the ids a
// document DEFINES (`doc#id` — explicit `<a id=…>`, AsciiDoc `[[id]]`/`[#id]`,
// Markdown heading slugs with GitHub-style `-1` dedup), links are the internal
// destinations each document WRITES, keyed by the WRITING document and the
// normalized destination (`"writer -> dest#anchor"`) with the occurrences of
// that pair as the count — a shared destination keeps one entry per origin, so
// dropping one document's copy of the link is visible and not masked by
// another document still pointing there (a same-document fragment is keyed by
// the document itself; externals, assets and `include::` are not navigation
// between documents), and titles map each document that HAS an AsciiDoc title
// (the first heading is level 1: the `= doctitle`) to its title. Markdown
// titles are NOT this reader's to decide: the GFM heading shapes the title
// filter promotes reach beyond this line regex (a Setext H1, an ATX indented
// 1-3 spaces), so the conversion proof (dwconvert.py) reads each `.md` title
// from pandoc itself — the same filter the recipe runs. `--inventory` exits 0
// with the JSON alone: the view of the facts, never a
// verdict — the verdict is the lint run itself. The conversion proof
// (dwconvert.py) reads this instead of growing a link/anchor parser of its
// own: one reader decides what a document links and anchors, here.
import { existsSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const argv = process.argv.slice(2)
let rootArg = null
let selectionArg = null
let inventoryMode = false
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--root" && argv[i + 1]) rootArg = argv[++i]
  else if (argv[i] === "--selection" && argv[i + 1]) selectionArg = argv[++i]
  else if (argv[i] === "--inventory") inventoryMode = true
  else {
    // The selection comes from the conf or from --selection; selector flags
    // (--docs, --skip, positional files…) are gone and refused here, never
    // silently dropped: a checker that read a different tree than the stamp
    // certifies is a setup error.
    console.error(`check-lint: unsupported argument: ${argv[i]} (pass --selection FILE, or --root DIR for a standalone run)`)
    process.exit(2)
  }
}

// The one resolved selection: the JSON the wrapper resolved once, or, run
// alone, one pass of the shared resolver (dwconf.py, same directory), which
// reads the conf as data. No conf parser of our own; a conf error is a setup
// error here too (exit 2).
const SEL = (() => {
  if (selectionArg) {
    try {
      return JSON.parse(readFileSync(selectionArg, "utf8"))
    } catch (e) {
      console.error(`check-lint: cannot read the selection file ${selectionArg}: ${e.message}`)
      process.exit(2)
    }
  }
  const r = spawnSync("python3", [join(dirname(fileURLToPath(import.meta.url)), "dwconf.py"), "resolve", "--root", rootArg ?? ".", "--json"], {
    encoding: "utf8",
  })
  if (r.status !== 0) {
    for (const line of (r.stderr || "check-lint: the configuration resolver failed to run").trimEnd().split("\n")) console.error(line)
    process.exit(2)
  }
  return JSON.parse(r.stdout)
})()
const ROOT = SEL.root
const DOCS_DIRS = [resolve(ROOT, SEL.docsDir)]
let files = SEL.files.map((f) => resolve(ROOT, f))

const DOCEXT = /\.(adoc|md)$/i
const INDEX_BASE = /^(_index|INDEX|README)\.(adoc|md)$/
const problems = []
const err = (file, line, msg) => problems.push({ file, line, msg })
const rel = (p) => relative(ROOT, p) || p

// ---- parse -----------------------------------------------------------------

const docs = new Map() // abs -> { path, adoc, ids, refs, pendingLines, pending, title }
for (const path of files) {
  if (!existsSync(path)) {
    err(path, 0, "in the resolved selection but does not exist")
    continue
  }
  const adoc = path.endsWith(".adoc")
  const lines = readFileSync(path, "utf8").replace(/\r\n/g, "\n").split("\n")
  const doc = { path, adoc, ids: new Set(), refs: [], pendingLines: [], pending: new Set(), mdDefs: new Map(), mdLabelRefs: [], title: undefined }
  let listing = false
  let fence = false
  let blockComment = false // AsciiDoc //// block comment
  let inHtml = false // Markdown <!-- --> block comment
  let fnOpen = null // open footnote:[ macro: { line, depth }, footnotes may span lines
  let pendingUntil = null // level of the open Pending section, null outside
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const n = i + 1
    let inert = false // comment: the reader never sees macros or anchors here
    if (!blockComment && !inHtml) {
      if (/^(-{4,}|\.{4,})$/.test(line)) listing = !listing
      if (/^\s*(```|~~~)/.test(line)) fence = !fence
    }
    if (!listing && !fence) {
      if (adoc && line.trim() === "////") {
        blockComment = !blockComment
        inert = true
      } else if (adoc && blockComment) inert = true
      else if (adoc && /^\s*\/\//.test(line)) inert = true // line comment
      else if (!adoc) {
        if (inHtml) {
          if (line.includes("-->")) inHtml = false
          inert = true
        } else if (/^\s*<!--/.test(line)) {
          inHtml = !line.includes("-->")
          inert = true
        }
      }
    } else if (blockComment || inHtml) inert = true
    if (inert) continue
    if (listing || fence) continue // the block opened here (or contains this line)
    const heading = (adoc ? /^(={1,5})\s+(.+)$/ : /^(#{1,6})\s+(.+)$/).exec(line)
    if (heading) {
      const level = heading[1].length
      const title = heading[2].trim()
      // The document title is the first heading when that heading is level 1:
      // the AsciiDoc `= doctitle`. A document whose first heading is a section
      // (`==`) has no title — exactly what the source says. Markdown titles
      // are NOT decided here: this line regex cannot see the GFM heading
      // shapes the title filter promotes (a Setext H1, an ATX indented 1-3
      // spaces), and the one reader that decides them is pandoc's — the
      // conversion proof (dwconvert.py) takes each `.md` title from the same
      // filter the recipe runs, so the inventory can never disagree with the
      // conversion about what a title is.
      if (adoc && doc.title === undefined) doc.title = level === 1 ? title : null
      if (pendingUntil !== null && level <= pendingUntil) pendingUntil = null
      if (/pending/i.test(title)) pendingUntil = level
      if (!adoc) claimId(doc, mdSlug(title)) // Markdown heading slugs; AsciiDoc ids belong to the renderer
      continue
    }
    if (pendingUntil !== null) doc.pendingLines.push(n)
    if (adoc) {
      parseAdoc(doc, line, n)
      // An unclosed `footnote:[` renders literally and the renderer does not
      // warn about it, so the render gate would let it through: the bracket
      // balance (footnotes may span lines) is checked here instead. A macro
      // explicitly escaped (`\footnote:[`) renders literal too — as an example
      // of the macro, not as a note — so it does not open the count.
      const t = line
        .replace(/`[^`]*`/g, (m) => " ".repeat(m.length))
        .replace(/\\footnote:\[/g, (m) => " ".repeat(m.length))
      fnOpen = advanceFootnote(fnOpen, t, n)
    } else parseMd(doc, line, n)
    if (pendingUntil !== null)
      for (const m of line.matchAll(/`([\w./+-]+\.(?:adoc|md))`/g)) {
        const abs = resolve(dirname(path), m[1])
        doc.pending.add(abs)
        if (existsSync(abs)) err(path, n, `listed as pending but the file exists: ${m[1]}`)
      }
  }
  if (fnOpen) err(path, fnOpen.line, "unclosed footnote:[] macro: the renderer leaves it literal without a warning")
  docs.set(path, doc)
}

// Bracket balance of the footnote macro across lines: st is null outside a
// footnote or {line, depth} inside one; the state returns whatever is open at
// the end of the chunk (a footnote spanning lines stays open).
function advanceFootnote(st, text, line) {
  let i = 0
  while (i < text.length) {
    if (st) {
      while (i < text.length && st.depth) {
        if (text[i] === "[") st.depth++
        else if (text[i] === "]") st.depth--
        i++
      }
      if (st.depth) return st // still open at the end of the line
      st = null
    }
    const j = text.indexOf("footnote:[", i)
    if (j < 0) return null
    st = { line, depth: 1 }
    i = j + "footnote:[".length
  }
  return st
}

function parseAdoc(doc, raw, n) {
  if (/^\[source,mermaid\b/.test(raw)) err(doc.path, n, "Mermaid block uses [source,mermaid]; use a [mermaid] block with ---- delimiters")
  const inc = /^include::([^\[]+)\[([^\]]*)\]/.exec(raw)
  if (inc) {
    const opts = inc[2].split(",")
    const optional = opts.some((o) => /^\s*opts=\S*\boptional\b/.test(o) || /^\s*optional\s*$/.test(o))
    doc.refs.push({ line: n, kind: "include", target: inc[1], optional })
  }
  // Macros are inert in backticks, and a backslash escapes xref:/link: the way
  // the renderer reads it.
  const text = raw
    .replace(/`[^`]*`/g, (m) => " ".repeat(m.length))
    .replace(/\\(xref:|link:)/g, (m) => " ".repeat(m.length))
  // Written AsciiDoc anchors — block `[[id]]` and inline `[#id]`. The lint
  // does not RESOLVE AsciiDoc ids (the renderer mints them), but the
  // inventory records what the document wrote.
  for (const m of text.matchAll(/\[\[([\w:.-]+)\]\]/g)) doc.ids.add(m[1])
  for (const m of text.matchAll(/\[#([\w:.-]+)\]/g)) doc.ids.add(m[1])
  for (const m of text.matchAll(/xref:([^\s[\]]+)\[[^\]]*\]/g)) doc.refs.push({ line: n, kind: "xref", target: m[1] })
  for (const m of text.matchAll(/<<([^,<>]+)(?:,[^<>]*)?>>/g)) doc.refs.push({ line: n, kind: "xref", target: m[1] })
  for (const m of text.matchAll(/(?:^|[^:\w])link:([^\s[\]]+)\[/g)) doc.refs.push({ line: n, kind: "link", target: m[1] })
}

function parseMd(doc, rawIn, n) {
  const def = /^ {0,3}\[([^\]]+)\]:\s*(\S+)/.exec(rawIn)
  if (def) {
    doc.mdDefs.set(def[1].toLowerCase(), def[2])
    return
  }
  const raw = rawIn.replace(/`[^`]*`/g, (m) => " ".repeat(m.length)) // a link inside code is not a link
  for (const m of raw.matchAll(/(?<!!)\[[^\]]*\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g))
    doc.refs.push({ line: n, kind: "md", target: m[1] })
  for (const m of raw.matchAll(/(?<!!)\[[^\]]*\]\[([^\]]+)\]/g)) doc.mdLabelRefs.push({ line: n, label: m[1].toLowerCase() })
  for (const m of raw.matchAll(/(?<!!)\[([^\]]+)\]\[\]/g)) doc.mdLabelRefs.push({ line: n, label: m[1].toLowerCase() })
  for (const m of raw.matchAll(/<a\s+(?:id|name)=["']([^"']+)["']/g)) doc.ids.add(m[1])
}

// Reference-style labels resolve after the whole file is read: the definition
// may sit after the link. An undefined label renders as literal text.
for (const doc of docs.values())
  for (const ref of doc.mdLabelRefs) {
    const t = doc.mdDefs.get(ref.label)
    if (t) doc.refs.push({ line: ref.line, kind: "md", target: t })
  }

// The inventory view (--inventory): the ids every document defines, the
// internal destinations every document writes (keyed by the WRITING document
// and the destination, counted), and the AsciiDoc `= doctitle` of every
// document that has one (Markdown titles are pandoc's to decide — dwconvert
// reads them from the same filter the recipe runs) — all keyed without the
// extension (the same document across formats keys
// alike). Facts, not verdicts: exit 0 with the JSON, whatever the checks below
// would have said — the verdict is a plain lint run's.
if (inventoryMode) {
  const key = (p) => rel(p).replace(/\.[^./]*$/, "")
  const anchors = new Set()
  const links = new Map() // "writer -> destination" -> occurrences of that pair
  const titles = {}
  for (const doc of docs.values()) {
    for (const id of doc.ids) anchors.add(`${key(doc.path)}#${id}`)
    if (doc.title) titles[key(doc.path)] = doc.title
    for (const ref of doc.refs) {
      if (ref.kind === "include") continue
      const t = docRefTarget(doc, ref)
      if (!t) continue
      const dest = t.file ? `${key(t.file)}#${t.anchor ?? ""}` : `${key(doc.path)}#${t.anchor}`
      const pair = `${key(doc.path)} -> ${dest}`
      links.set(pair, (links.get(pair) ?? 0) + 1)
    }
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort((x, y) => (x[0] < y[0] ? -1 : 1)))
  console.log(JSON.stringify({ anchors: [...anchors].sort(), links: sorted(Object.fromEntries(links)), titles: sorted(titles) }))
  process.exit(0)
}

// GitHub-style slug deduplication for Markdown headings: the second section
// with one title takes a `-1` suffix, the third `-2`, so the `#slug-1` link
// GitHub actually renders resolves. (The AsciiDoc renderer disambiguates with
// `_2`; those ids belong to the renderer and are not claimed here.)
function claimId(doc, base) {
  let id = base
  for (let n = 1; doc.ids.has(id); n++) id = `${base}-${n}`
  doc.ids.add(id)
}

function mdSlug(title) {
  // GitHub's convention, which GitLab follows for the anchors that matter:
  // lowercase, keep letters, digits, underscores and hyphens, spaces to `-`.
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
}

// ---- resolve helpers ---------------------------------------------------------

const inPending = (doc, line) => doc.pendingLines.includes(line)

function docRefTarget(doc, ref) {
  let t = ref.target.replace(/\?.*$/, "")
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) || t.startsWith("mailto:")) return null
  const hash = t.indexOf("#")
  const filePart = hash < 0 ? t : t.slice(0, hash)
  const anchor = hash < 0 ? null : t.slice(hash + 1)
  if (!filePart) return { anchor }
  if (DOCEXT.test(filePart)) return { file: resolve(dirname(doc.path), filePart), anchor }
  // An AsciiDoc xref to a bare word addresses an anchor in the assembled
  // document; anything else without a document extension is a plain
  // hyperlink (an image, an asset, an external file) and none of our business.
  if (ref.kind === "xref" && !filePart.includes("/") && !filePart.includes(".")) return { anchor: filePart }
  return null
}

// ---- check references --------------------------------------------------------

// AsciiDoc anchor parts are delegated to the renderer (see the header): files
// and reference shape are checked here, ids are the renderer's to mint.
// Markdown anchor parts resolve against the target file's own ids.
for (const doc of docs.values()) {
  for (const ref of doc.refs) {
    if (ref.kind === "include") {
      const abs = resolve(dirname(doc.path), ref.target)
      if (!existsSync(abs)) {
        if (!ref.optional && !inPending(doc, ref.line)) err(doc.path, ref.line, `include has no file: ${ref.target}`)
      } else if (inPending(doc, ref.line)) err(doc.path, ref.line, `listed as pending but the file exists: ${ref.target}`)
      continue
    }
    const t = docRefTarget(doc, ref)
    if (!t) continue
    if (t.file) {
      if (!existsSync(t.file)) {
        if (!inPending(doc, ref.line)) err(doc.path, ref.line, `reference has no file: ${ref.target}`)
        continue
      }
      if (t.anchor) {
        const target = docs.get(t.file)
        if (!doc.adoc && target && !target.adoc && !target.ids.has(t.anchor))
          err(doc.path, ref.line, `anchor does not resolve: ${t.anchor} in ${rel(t.file)}`)
      } else if (ref.kind === "xref") err(doc.path, ref.line, `cross-reference to a file has no anchor: ${ref.target}`)
    } else if (!doc.adoc && !doc.ids.has(t.anchor)) {
      err(doc.path, ref.line, `anchor does not resolve: ${t.anchor} in ${rel(doc.path)}`)
    }
  }
}

// ---- check coverage and numbering ---------------------------------------------

const byDir = new Map() // dir -> { candidates: [abs], chapters: [abs] }
for (const path of docs.keys()) {
  const dir = dirname(path)
  if (!byDir.has(dir)) byDir.set(dir, { candidates: [], chapters: [] })
  const bucket = byDir.get(dir)
  ;(INDEX_BASE.test(path.slice(dir.length + 1)) ? bucket.candidates : bucket.chapters).push(path)
}

function coveredFrom(dir, chapter) {
  const bucket = byDir.get(dir)
  if (!bucket) return false
  for (const c of bucket.candidates) {
    const d = docs.get(c)
    if (!d) continue
    for (const ref of d.refs) {
      if (ref.kind === "include") {
        if (resolve(dirname(c), ref.target) === chapter) return true
        continue
      }
      const t = docRefTarget(d, ref)
      if (t?.file && resolve(t.file) === chapter) return true
    }
    for (const p of d.pending) if (p === chapter) return true
  }
  return false
}

for (const [dir, { candidates, chapters }] of byDir) {
  if (!chapters.length) continue
  if (!candidates.length) {
    for (const ch of chapters) err(ch, 1, "directory holds chapters but has no index (_index.*, INDEX.* or README.*)")
    continue
  }
  for (const ch of chapters) {
    if (!coveredFrom(dir, ch))
      err(ch, 1, `chapter is not listed in any index of its directory (${candidates.map(rel).join(", ")})`)
    const base = ch.slice(dir.length + 1)
    const underDocs = DOCS_DIRS.some((d) => {
      const rootDir = resolve(ROOT, d)
      return dir.startsWith(rootDir + sep) // a part directory, not the docs root itself
    })
    if (underDocs && !/^\d+-/.test(base)) err(ch, 1, `chapter file name has no number prefix: ${base}`)
  }
}

// ---- report -----------------------------------------------------------------

problems.sort((a, b) => (rel(a.file) === rel(b.file) ? a.line - b.line : rel(a.file) < rel(b.file) ? -1 : 1))
for (const p of problems) console.error(`${rel(p.file)}:${p.line}: ${p.msg}`)
console.log(`lint: ${docs.size} docs, ${problems.length} problems`)
process.exit(problems.length ? 1 : 0)
