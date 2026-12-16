# Convert mode: moving the documentation between AsciiDoc and Markdown

`--mode=convert` rewrites a tree in the other format: a formatting move, not
a rewrite — every sentence, number, citation survives identically, and the
claim is proven by the daily checkers, not trusted. Runs on two approvals:
the plan, then the proof in staging areas (originals untouched); replacing
originals and deleting the old format is the second approval's job with its
confirmation. A run that cannot ask (delegated, non-interactive) delivers the
plan — or the staging proof, if reached — and stops: conversion is the stated
exception to the recommended-option default, precisely because it replaces
documents.

## The two staging areas

Convert into copies, never the tree being proved; keep work copy separate
from proof tree:

```sh
WORK=$(mktemp -d)/work      # expanded inputs land here, the conversion runs here
PROOF=$(mktemp -d)/proof    # the proof tree: only the target-format documents
cp -R . "$WORK" && cp -R . "$PROOF"
ln -s "$PWD/../sibling" "$WORK/../sibling"     # sibling repositories resolve
ln -s "$PWD/../sibling" "$PROOF/../sibling"    # the same way in both copies
```

Both copies are siblings of the project root's parent, so `../other-repo`
attributes resolve as in place. The proof tree starts as a project copy
(conf + cited code reachable at the same relative paths) and is made to hold
only the destination: delete source-format docs from its `docs/`, write every
converted doc into it. Adjust its `docs/tools/docs-workflow.conf` to what it
holds (a Markdown-only proof tree drops `REQUIRE_RENDER`; last section).
Target-only is non-negotiable: selection reads every `.adoc`/`.md` under
`DOCS_DIR` (`EXT` governs citation-path shape, not chapter pickup), so a
both-formats proof counts citations twice — `verify` says `count changed: 2 -> 4` — and a green gate no longer describes the shipped tree.

## The invariant

Snapshot the original, convert through work into proof, prove proof:

```sh
python3 scripts/dwconvert.py snapshot --root . --out /tmp/before.json
# ... expand and convert into $WORK, write the target documents into $PROOF ...
python3 scripts/dwconvert.py verify   --root "$PROOF" --snapshot /tmp/before.json
sh scripts/verificar.sh --root "$PROOF" --require-mermaid --require-render   # the same gate by hand
```

`verify` proves exactly two things, claims nothing else (exit 0 only for
both, exit 1 for either):

* citation count + **resolved** `path:line` set from `check-cites.py --json`
  identical — resolved, so `{src}` shortcuts and short `:NNN` compare by what
  they name, not spelling; lost/added/redirected citations fail;
* strict gate green over the proof tree — `verify` runs `verificar.sh` with
  `--require-mermaid --require-render`, the `templates/ci/` policy, so
  structure lint (indexes, references, Markdown anchors), citation checker,
  Mermaid parser, and render judge destination coherence under CI's daily
  verdict. Missing Mermaid parser or Asciidoctor FAILS `verify` with its
  install instruction, not a warning: a locally green proof CI would fail is
  the false green this mode exists to avoid.

Everything else is **inventory**: explicit anchors; internal links
(`file#anchor`, keyed by WRITING document without extension + normalized
destination — `(origin -> destination)` — counted, via `check-lint.mjs
--inventory`, the lint's own reader, so index+chapter writing one link keeps
one entry per origin and removing one copy cannot hide behind the other);
**every document title** — AsciiDoc `= doctitle` from that reader; a Markdown
title is pandoc's `meta.title` via the shipped filter (`pandoc -f gfm -t json
--lua-filter templates/pandoc-md-title.lua`, read by `dwconvert.py`), so the
inventory cannot disagree with the conversion about titles — a GFM shape the
filter reads (Setext H1, ATX indented 1–3 spaces) is the title shown; no
`pandoc` → `titles: not inventoried (pandoc missing)`, never a faked zero —
and Mermaid contents (via `check-mermaid.mjs --dump`, the checker's own
extraction). `verify` prints before/after side by side; every difference is a
review item: `anchors: 3 -> 2; removed: docs/guide#install-step` (toolchain
dropped an anchor), `titles: 2 -> 1; removed: docs/README (Policy manual)`
(dropped title), `diagrams: 1 -> 0` (block stopped being a fence the grammar
reads). Repair (anchor recipes below) or state as accepted change in delivery
— never read the inventory as proof navigation survived: it is a human diff,
not a certification, and a fence variant the checker's grammar does not read
is invisible to inventory exactly as to the gate.

Failed proof ≠ "close enough": fix the staged file, re-run, or degrade to
manual-guided conversion below. During manual chapter-by-chapter conversion
the diagnostic is `snapshot` over the work area vs the recorded one (the
mixed work area is mid-move by definition: old-extension links pass that
diagnostic, not the proof — the lint gate refuses them in the final tree).
Only after proof + full gate are green over the proof tree does the second
approval happen: originals replaced, old files deleted like every deletion —
confirmed.

## Short forms first

Markdown footnotes have no note-scoped inheritance: short `` `:125` ``
resolves against the last path cited anywhere earlier in the file, not the
note. So AsciiDoc→Markdown expands short forms first, mechanically, keeping
attribute spellings (target resolves them from the same conf):

```sh
python3 scripts/dwconvert.py expand --file docs/business/01-x.adoc \
  --out "$WORK/docs/business/01-x.adoc"
```

Inheritance is the checker's, imported from `check-cites.py` as one
implementation: same antecedents qualify — a line-less path only when it names
an existing file or a `ROOT_FILES` name, never a word like `status` in
`status:200` — and the document's own spelling is written back. `--out` is
never the input file here: originals stay untouched. Expansion is checked:
`snapshot` before/after `expand` must still verify, since the inherited path
written is exactly what the checker resolved.

## The toolchain

`pandoc` is the converter; AsciiDoc goes through its DocBook output because
pandoc does not read Asciidoc directly:

```sh
# AsciiDoc -> Markdown, per chapter (the loop is over the selected tree),
# writing into $PROOF (from the expanded $WORK inputs). The template is the
# one the skill ships (templates/pandoc-gfm-title.md); the paths are skill-
# relative, run from the skill directory:
sed 's/^\[mermaid\]$/[source,mermaid]/' "$WORK/FILE.adoc" \
  | asciidoctor -b docbook5 $(python3 scripts/dwconvert.py attrs --root "$WORK") -o - - \
  | pandoc -f docbook -t gfm --template=templates/pandoc-gfm-title.md --shift-heading-level-by=1 --wrap=none \
  | sed -e 's/^``` mermaid/```mermaid/' -e 's/\.adoc)/.md)/' > "$PROOF/FILE.md"

# Markdown -> AsciiDoc. The shipped Lua filter (templates/pandoc-md-title.lua)
# decides the document title over the AST pandoc's own GFM reader built — a
# leading, unique `# T` becomes the `= T` doctitle and the other headings move
# up one level; with another H1 anywhere, prose before the first heading, or
# no heading it changes nothing, so every `#` becomes `==`, every `##` becomes
# `===`, and no heading is demoted to a paragraph. One line, no conditional,
# no heading shift of our own. A leading anchor `<a id=…></a>` or comment is a
# transparent prefix — raw HTML with no prose: it does not block the promotion
# and stays where it is. (--wrap=none keeps the doctitle on one line, both
# directions: without it the GFM writer reflows a long `# Title` into a title
# line plus prose, and the return keeps only the prefix.)
pandoc -f gfm -t asciidoc -s --lua-filter=templates/pandoc-md-title.lua --wrap=none "$WORK/FILE.md" | sed 's/^\[source,mermaid\]$/[mermaid]/' > "$PROOF/FILE.adoc"
```

`dwconvert.py attrs` prints the conf's document attributes as `-a` arguments,
so `{src}` resolves here as in every checker — nothing retyped, conf remains
the only configuration.

Notes on the pipeline, all visible in the proof rather than assumed:

* **The toolchain carries the document title both ways.** Bare
  `pandoc -t gfm` drops the DocBook title into metadata, prints no `# Title` —
  `= Policy manual` vanished from the converted README, `== Review order`
  became `# Review order`, the title silently lost. The one-line template
  writes `# Title`; `--shift-heading-level-by=1` keeps section levels, so
  `= T`/`== S` → `# T`/`## S`. Back, the shipped Lua filter
  (`templates/pandoc-md-title.lua`, `--lua-filter`) makes pandoc decide titles
  over its GFM reader's AST: a leading unique `# T` becomes metadata title —
  `-s` emits `= T` doctitle, emphasis/code/links preserved — the block leaves
  the body, other headings move up one level, no section collapses to level
  0. Reader-decided, not line-pattern: another H1 anywhere (later `#`, Setext,
  ATX indented 1–3 spaces, heading after a fence whose content a line reader
  mistakes for a fence end), prose before the first heading, or no heading →
  no promotion, no shift — byte-for-byte `pandoc -f gfm -t asciidoc` without
  the filter (`#`→`==`, `##`→`===`). The `titles:` inventory agrees: nothing
  promoted, no title recorded either side, no titles line (it reads pandoc's
  `meta.title`, never a line regex faking one). No heading syntax is parsed by
  recipe or our scripts, so no valid GFM heading is lost to prose and no
  closing `#` sequence publishes as title text. Title-less AsciiDoc picks up
  its first section title as the Markdown title (DocBook metadata behavior,
  not recipe-hidden): inventory shows `added` — accept the explicit title or
  drop the line; for an `include::`-assembled doc only dropping works, a
  level-0 section in the master fails render (`level 0 sections can only be
  used when doctype is book`). A toolchain-dropped title shows as `removed:
  docs/README (Policy manual)` in `titles:`.
* `[mermaid]` reaches Markdown as an indented code block the Mermaid gate
  cannot see; rewriting to `[source,mermaid]` first yields a fence. The
  trailing `sed 's/^``` mermaid/```mermaid/'` only normalizes pandoc spacing:
  the gate's grammar is CommonMark's (fences 3+ backticks/tildes, indent 0–3
  spaces, longer-fence content is data), reading both spellings — but
  4-space-indented is indented code, and an unseen diagram is a lost diagram:
  the gate will not fail on "no diagrams", so `diagrams: N -> M` is where the
  loss surfaces, before approval.
* Link extensions move with format: `chapter.md`, not `chapter.adoc` (the
  `sed` above, or the editor). The proof tree has no `.adoc` chapter to point
  at — lint refuses the stale spelling — so an old-extension link is a failed
  gate, not a resolved sibling.
* `include::` has no Markdown equivalent: converted master (`README.md`)
  links parts, each part index links chapters — the `templates/md/` layout.
  Include-assembled anchors do not exist in Markdown either: re-point
  cross-references at the owning chapter (`chapter.md#anchor`), anchor ids
  preserved (`<a id=...>`).
* **Fix anchors by hand in BOTH directions** — the step no toolchain does, the
  inventory shows where: pandoc drops `<a id=…>` heading-to-heading and
  `[[id]]`/`[#id]` alike, so every old anchor must be re-created: AsciiDoc
  `[[id]]` (or inline `[#id]`) above the section ↔ Markdown `<a id="id"></a>`
  above the heading. An anchor above the sole `#` does not block promotion:
  the title filter reads leading `<a id=…></a>` (or comment) as a transparent
  prefix — raw HTML, no prose — heading under it still the title. A reference
  whose anchor no longer resolves fails the gate (`anchor does not resolve`);
  an old-tree-defined, new-tree-unreferenced anchor showing `removed` is
  dropped navigation — repair it or deliver it as a stated accepted change.
  The proof claims the citation set + gate, never "anchors preserved".
* Markdown→AsciiDoc is simpler: pandoc emits `footnote:[...]` macros and
  `[source,mermaid]` listings — exactly what structure lint forbids in
  AsciiDoc (it would slip past the diagram gate, which reads `[mermaid]`) —
  hence the `sed` back to `[mermaid]`. Master regains `include::` lines by
  hand, one per part.

No pandoc, or one construct it mangles (complex tables, nested includes)?
Manual-guided conversion: chapters move one at a time, by hand, into the
proof tree per the notes above; the `snapshot` diagnostic rides along after
every chapter; `snapshot`/`verify` + gate run on the finished proof tree.
The proof is the contract, the *converter* optional — the strict gate is not:
`verify` requires the Mermaid parser and, over an AsciiDoc destination,
Asciidoctor, saying how to install missing pieces (a hand-converted AsciiDoc
tree cannot render its own proof without the renderer — install it, don't
downgrade the verdict).

## What each direction changes in the conf

Both formats read the same conf — in the proof tree adjusted to its contents.
Markdown-only: the render step disappears: `REQUIRE_RENDER` — and the
`--require-render` flag `verify` always passes — passes vacuously with a
warning (`verificar.sh` says so, exits 0 — no AsciiDoc to render; shared CI
must not fail on the tree with nothing to render), and `templates/ci/`
examples keep running unmodified — they call `verificar.sh`, which adapts to
the selected tree. Drop `REQUIRE_RENDER` from a Markdown-only conf anyway: a
requirement certifying nothing should not sit in configuration. Over an
AsciiDoc destination the flag makes Asciidoctor part of the proof: convert
mode installs it, never skips the render it certifies.
