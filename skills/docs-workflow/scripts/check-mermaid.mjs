// Validate the Mermaid blocks in the documentation.
// Usage: node check-mermaid.mjs [--root DIR] [--list] file.adoc file.md ...
//
// Reads `[mermaid]` blocks (delimited by ---- or .... in AsciiDoc) and
// CommonMark mermaid fences in Markdown (backticks or tildes, 3+ characters,
// indented 0-3 spaces; see the extraction section for the exact grammar). This
// file holds the ONE implementation of that grammar: --dump prints the blocks
// as JSON for the conversion snapshot (dwconvert.py), which never grows a
// regex of its own. Line terminators (CRLF, lone CR) are normalized before
// blocks are extracted, so a diagram is found in a CRLF document exactly as
// in an LF one, and reported line numbers keep counting physical lines.
// --list reports the blocks without parsing them, which needs no dependencies.
// The default mode parses every block with mermaid.
//
// The executable dependencies (mermaid, jsdom) load ONLY from the `node_modules`
// directory beside this script — the checker installation — resolved by explicit
// path with require.resolve(name, { paths: [that node_modules] }), never by an
// operator override: those modules run code at load, and a checkout the lint
// merely inspects must not get to run it. The realpath of every resolved module
// is checked to sit inside that node_modules directory; anything else (a
// symlink out, a directory the search sneaked in) is refused (exit 3). The
// checker trusts the directory it is installed in; running it vendored inside
// the very checkout it inspects means trusting that checkout's tree — a choice
// made once at install time, never by the inspected content.
// A package entry that lstat proves ABSENT (ENOENT on the package directory)
// is the one proven absence: exit 2, and the wrapper decides whether that warns
// or fails. Every other shape of a present-but-broken installation is exit 3
// with the error, never a silent pass and never anything the wrapper may treat
// as "parser absent": a file in the package's place, a broken install link, a
// permission error while inspecting the entry, an unreadable or invalid
// manifest, an unloadable module, a resolution outside the installation. A
// rejected diagram is exit 1.
import fs from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const args = process.argv.slice(2);
let listOnly = false;
let dump = false;
let rootDir = null; // --root is accepted (the wrapper passes it); dependency resolution never consults it
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--list") listOnly = true;
  else if (args[i] === "--dump") dump = true;
  else if (args[i] === "--root") rootDir = resolve(args[++i]);
  else if (args[i].startsWith("-")) {
    console.log(`check-mermaid: unsupported argument: ${args[i]}`);
    process.exit(3);
  } else files.push(args[i]);
}

// --- extraction: ONE implementation of the block grammar -----------------------
// A line-based scan, shared by every mode and by the conversion snapshot
// (--dump, read by dwconvert.py), so no second copy of the grammar can drift.
// AsciiDoc: a `[mermaid...]` attribute line at column 0 followed by a `----`
// or `....` delimiter line; the block ends at the identical delimiter line.
// Markdown: a CommonMark fenced code block — indented 0-3 spaces, a run of 3+
// backticks or 3+ tildes, an info string holding no further fence character;
// the block ends at a line of the same fence character, at least as long as
// the opener, followed only by blanks. A fence line that cannot open a block
// (4+ spaces of indent, a stray character in the info) is ordinary content,
// and anything inside a closed block is data: a fence nested inside a longer
// fence does not open a block. Only the `mermaid` language produces diagrams;
// other fences still swallow their content so their innards are never read
// as blocks of their own.
function extract(doc, text) {
  const found = [];
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (/^\[mermaid[^\]]*\]$/.test(ln) && i + 1 < lines.length && /^(----|\.\.\.\.)$/.test(lines[i + 1])) {
      const delim = lines[i + 1];
      const body = [];
      let j = i + 2;
      while (j < lines.length && lines[j] !== delim) body.push(lines[j++]);
      if (j < lines.length) found.push({ doc, line: i + 1, lang: "mermaid", code: body.join("\n") });
      i = j + 1;
      continue;
    }
    const open = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(ln);
    if (open) {
      const fence = open[2];
      const info = open[3];
      const clean = fence[0] === "`" ? !info.includes("`") : !info.includes("~"); // CommonMark: the info string holds no fence character
      if (clean) {
        const close = new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
        const body = [];
        let j = i + 1;
        let end = -1;
        while (j < lines.length) {
          if (close.test(lines[j])) { end = j; break; }
          body.push(lines[j++]);
        }
        if (end >= 0) {
          const lang = info.trim().split(/\s/)[0] || "";
          if (lang === "mermaid") found.push({ doc, line: i + 1, lang, code: body.join("\n") });
          i = end + 1; // content inside the fence is data, whatever the language
          continue;
        }
      }
    }
    i++;
  }
  return found;
}

const blocks = [];
for (const f of files) {
  const t = fs.readFileSync(f, "utf8").replace(/\r\n?/g, "\n"); // numbering keeps counting physical lines
  blocks.push(...extract(f, t));
}

if (dump) {
  // The conversion snapshot's view: every mermaid block the grammar above
  // found, no dependency, no render — the checker's own extraction, reused.
  console.log(JSON.stringify(blocks.map((b) => ({ doc: b.doc, lang: b.lang, body: b.code, start: b.line }))));
  process.exit(0);
}

if (listOnly) {
  for (const b of blocks) console.log(`${b.doc}:${b.line}`);
  console.log(`mermaid: ${blocks.length} diagrams listed (no parse)`);
  process.exit(0);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const inside = (p, dir) => p === dir || p.startsWith(dir + sep);
const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};
const depFail = (msg) => {
  console.log(`mermaid: FAILED — ${msg}`);
  process.exit(3);
};

// No dependency directory but this script's own installation: there is no
// environment override or other path, so what loads is exactly what was
// installed beside the checker.
const NODE_MODULES = join(HERE, "node_modules");
// Inspect the dependency directory itself before trusting any package-level
// ENOENT: when node_modules is a broken link or not a directory, the package
// entries under it lstat as ENOENT too, and a broken installation would be
// misreported as a proven absence (exit-2 skip) instead of a failure.
let nm_broken = null;
let nm_present = true;
try {
  fs.lstatSync(NODE_MODULES);
} catch (e) {
  if (e.code === "ENOENT") nm_present = false;
  else nm_broken = `not inspectable (${e.code || "error"})`;
}
if (nm_present && !nm_broken) {
  try {
    if (!fs.statSync(NODE_MODULES).isDirectory()) nm_broken = "not a directory";
  } catch (e) {
    nm_broken = e.code === "ENOENT" ? "a broken link" : `not readable (${e.code || "error"})`;
  }
}
if (nm_broken)
  depFail(`the checker's own dependency directory ${NODE_MODULES} is ${nm_broken}: a broken installation is not a missing parser`);
const NM_REAL = real(NODE_MODULES);
const require_ = createRequire(import.meta.url);

// One dependency, resolved by explicit path against this installation only (no
// ancestor walk, so an inspected checkout's own node_modules can never enter
// the search) and contained to it by realpath. Returns {absent} only for a
// package entry that lstat proves is not there (ENOENT); every other failure —
// a file in the package's place, a broken link, a permission error, a
// resolution failure — is a broken installation, never an absence.
function locate(name) {
  const pkg = join(NODE_MODULES, name);
  try {
    fs.lstatSync(pkg); // existence without following the entry's own link
  } catch (e) {
    if (e.code === "ENOENT") return { absent: true };
    depFail(`${name}: cannot inspect ${pkg} (${e.code || "error"}): only a proven absence (ENOENT) may skip the check, and this is not one`);
  }
  let st;
  try {
    st = fs.statSync(pkg); // follows the entry: a dangling install link is broken, not absent
  } catch (e) {
    depFail(`${name}: ${pkg} cannot be opened (${e.code === "ENOENT" ? "broken link" : e.code || "error"}): a broken installation is not a missing parser`);
  }
  if (!st.isDirectory())
    depFail(`${name}: ${pkg} is not a directory: an entry in the package's place is a broken installation, not a missing parser`);
  let file;
  try {
    file = require_.resolve(name, { paths: [NODE_MODULES] });
  } catch (e) {
    depFail(`${name}: installed under ${NODE_MODULES} but cannot be resolved (${e.code || "error"}: ${e.message}): a broken installation is not a missing parser`);
  }
  const rp = real(file);
  if (rp === null) depFail(`${name}: resolved entry ${file} cannot be opened`);
  if (NM_REAL === null || !inside(rp, NM_REAL))
    depFail(`${name} resolves to ${rp}, outside the checker's own installation ${NM_REAL ?? NODE_MODULES}: dependencies must not come from the tree being inspected`);
  return { file: rp };
}

const located = { jsdom: locate("jsdom"), mermaid: locate("mermaid") };
const missing = Object.entries(located).filter(([, v]) => v.absent).map(([k]) => k);
if (missing.length) {
  console.log(`mermaid: SKIPPED — ${missing.join(" and ")} not installed in ${NODE_MODULES} (run npm install --no-audit --no-fund in the directory holding this script, which carries a package.json)`);
  process.exit(2);
}

let jsdom;
try {
  jsdom = require_(located.jsdom.file); // the createRequire function takes an absolute path
} catch (e) {
  depFail(`jsdom failed to load from ${located.jsdom.file}: ${e.message}`);
}

const { JSDOM } = jsdom;
const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
for (const k of ["DOMParser", "Element", "HTMLElement", "Node", "navigator"]) {
  try {
    globalThis[k] ??= dom.window[k];
  } catch {}
}
// Import mermaid only after the DOM globals exist: it initializes DOMPurify at
// module load and needs a document to hook into.
let mermaid;
try {
  ({ default: mermaid } = await import(pathToFileURL(located.mermaid.file).href));
} catch (e) {
  depFail(`mermaid failed to load from ${located.mermaid.file}: ${e.message}`);
}
mermaid.initialize({ startOnLoad: false });

let bad = 0;
for (const b of blocks) {
  try {
    await mermaid.parse(b.code);
  } catch (e) {
    bad++;
    console.log(`${b.doc}:${b.line}: ${String(e.message || e).split("\n").slice(0, 3).join(" | ")}`);
  }
}
console.log(`mermaid: ${blocks.length} diagrams, ${bad} with errors`);
process.exit(bad ? 1 : 0);
