# Convert mode: moving the documentation between AsciiDoc and Markdown

`--mode=convert` rewrites an existing documentation tree in the other accepted
format. It is a formatting move, not a rewrite: every sentence, every number,
every citation must survive identically — and the claim is not trusted, it is
proven with the same checkers that guard the tree every day. The mode runs on
two approvals: first the plan, then the proof run in the staging areas while
the originals are untouched; replacing the originals and deleting the old
format is the second approval's job. A run that cannot ask (delegated,
non-interactive) delivers the plan — or the staging proof, if it got that far
— and stops: conversion is the stated exception to the recommended-option
default, precisely because it replaces documents.

## The two staging areas

Convert into copies, never into the tree being proved, and keep the working
copy separate from the tree that carries the proof:

```sh
WORK=$(mktemp -d)/work      # expanded inputs land here, the conversion runs here
PROOF=$(mktemp -d)/proof    # the proof tree: only the target-format documents
cp -R . "$WORK" && cp -R . "$PROOF"
ln -s "$PWD/../sibling" "$WORK/../sibling"     # sibling repositories resolve
ln -s "$PWD/../sibling" "$PROOF/../sibling"    # the same way in both copies
```

Both copies stay siblings of the project root's parent, so every `../other-repo`
attribute resolves exactly as it does in place. The proof tree starts as a copy
of the project — that keeps the conf and the cited code reachable at the same
relative paths — and you make it hold only the destination: delete the
source-format documents from its `docs/`, and write every converted document
into it. Adjust its `docs/tools/docs-workflow.conf` to the tree it now holds
(a Markdown-only proof tree drops `REQUIRE_RENDER`; see the last section).
Why target-only is non-negotiable: the selection reads every `.adoc` and `.md`
under `DOCS_DIR` (`EXT` decides what a *citation path* may look like, not which
chapter extensions get picked), so a proof tree that keeps the chapter in both
formats counts every citation twice — `verify` says `count changed: 2 -> 4` —
and a green gate no longer describes the tree that will ship.

## The invariant

Snapshot the original tree, convert through the work area into the proof tree,
prove the proof tree:

```sh
python3 scripts/dwconvert.py snapshot --root . --out /tmp/before.json
# ... expand and convert into $WORK, write the target documents into $PROOF ...
python3 scripts/dwconvert.py verify   --root "$PROOF" --snapshot /tmp/before.json
sh scripts/verificar.sh --root "$PROOF" --require-mermaid --require-render   # the same gate by hand
```

`verify` proves exactly two things and claims nothing else (exit 0 only for
both, exit 1 for either):

* the citation count and the **resolved** set of `path:line` pairs reported by
  `check-cites.py --json` are identical — resolved, so `{src}` shortcuts and
  short `:NNN` forms are compared at what they name, not at their spelling;
  a lost, added or redirected citation fails the proof;
* the strict gate is green over the proof tree — `verify` runs `verificar.sh`
  itself with `--require-mermaid --require-render`, the policy the CI
  templates of `templates/ci/` publish, so the structure lint (indexes,
  references, Markdown anchors), the citation checker, the Mermaid parser and
  the render step decide the destination's coherence under the same verdict
  CI will render every day. A missing Mermaid parser or a missing Asciidoctor
  FAILS `verify` with the install instruction, not a warning: a green local
  proof on a machine that CI would fail is exactly the false green this mode
  exists to avoid.

Everything else is **inventory**: the explicit anchors and the internal links
(`file#anchor`, keyed by the WRITING document without the extension and the
normalized destination — `(origin -> destination)` — and counted, read
through `check-lint.mjs --inventory` — the lint's own reader, so a link the
index and a chapter both write keeps one entry per origin and removing one
origin's copy cannot hide behind the other), the **title of every document
that has one** — the AsciiDoc `= doctitle` from the lint's reader; a Markdown
title is the `meta.title` pandoc itself produces with the same shipped filter
(`pandoc -f gfm -t json --lua-filter templates/pandoc-md-title.lua`, read by
`dwconvert.py`), so the inventory cannot disagree with the conversion about
what a title is — a GFM heading shape the title filter reads (a Setext H1, an
ATX indented 1-3 spaces) is the title it shows; without `pandoc` on PATH the
inventory says `titles: not inventoried (pandoc missing)` instead of faking a
zero — and the Mermaid block contents (through `check-mermaid.mjs --dump` —
the checker's own extraction).
`verify` prints them before and after side by side and every difference is a
review item: `anchors: 3 -> 2; removed: docs/guide#install-step` says the
toolchain dropped an anchor, `titles: 2 -> 1; removed: docs/README (Policy
manual)` says it dropped a document title, and `diagrams: 1 -> 0` says a
block stopped being a fence the grammar reads. Repair them (the anchor
recipes below) or state them in the delivery as a change you accept — but do
not read the inventory as a proof the old tree's navigation survived intact:
it is a diff for a human, not a certification, and a fence variant the
checker's grammar does not read (informational or otherwise) is invisible to
the inventory exactly as it is invisible to the gate.

A conversion that fails the proof is not "close enough": the run fixes the
staged file and re-runs, or the mode degrades to manual-guided conversion
below. During a manual, chapter-by-chapter conversion the running diagnostic
is `snapshot` over the work area compared with the recorded one (the mixed
work area is mid-move by definition: links written with the old extension are
accepted by that diagnostic, not by the proof — the lint gate refuses them in
the final tree); only after the proof and the full gate are green over the
proof tree does the second approval happen: the originals are replaced, and
the old files are deleted like every other deletion — confirmed.

## Short forms first

Markdown footnotes have no note-scoped path inheritance: a short `` `:125` ``
there resolves against the last path cited anywhere earlier in the file, not
in the note. So converting AsciiDoc to Markdown expands short forms first,
mechanically, keeping attribute spellings (the target resolves them from the
same conf):

```sh
python3 scripts/dwconvert.py expand --file docs/business/01-x.adoc \
  --out "$WORK/docs/business/01-x.adoc"
```

The inheritance is the checker's, imported from `check-cites.py` as one
implementation: the same antecedents qualify — a line-less path only when it
names an existing file or a `ROOT_FILES` name, never a word like `status` in
`status:200` — and the document's own spelling is what gets written back.
`--out` is never the input file in this mode: the originals stay untouched.

The expansion is itself checked: `snapshot` before and after the `expand`
must still verify, because the inherited path it wrote is exactly the one the
checker would have resolved.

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
so `{src}` resolves to the same path here as in every checker — nothing is
retyped, and the conf stays the only configuration.

Notes on the pipeline, all of them visible in the proof rather than assumed:

* **The document title travels in both directions, and the toolchain above is
  what carries it.** A bare `pandoc -t gfm` drops the DocBook document title
  into the metadata and prints no `# Title` — `= Policy manual` vanished from
  the converted README, `== Review order` became `# Review order` and the
  document silently lost its title. The one-line template writes the title
  as `# Title` and `--shift-heading-level-by=1` keeps every section at its
  own level, so `= T` / `== S` becomes `# T` / `## S`. Back, the shipped Lua
  filter (`templates/pandoc-md-title.lua`, passed with `--lua-filter`) makes
  pandoc decide what is a title over the AST pandoc's own GFM reader built:
  a leading, unique `# T` becomes the metadata title — `-s` emits it as the
  `= T` doctitle, with emphasis, code and links preserved — the block leaves
  the body and every other heading moves up one level, so no section can
  collapse to level 0. The decision is the reader's, not a line pattern's: a
  document with another H1 anywhere (a later `#`, a Setext heading, an ATX
  indented 1-3 spaces, a heading after a fence whose content a line reader
  mistakes for a fence end), prose before the first heading, or no heading
  is not promoted and converts with no shift — byte for byte what
  `pandoc -f gfm -t asciidoc` without the filter emits, every heading a
  section at its own level (`#` becomes `==`, `##` becomes `===`) — and the
  `titles:` inventory agrees with the conversion: nothing was promoted, so
  no title is recorded on either side and no titles line appears (the
  inventory reads pandoc's own `meta.title`, never a line regex that would
  fake one). No heading
  syntax is parsed by the recipe or by any script of ours, so a valid GFM
  heading can never be lost to prose and a closing `#` sequence can never be
  published as title text. A
  title-less AsciiDoc document picks up its first section title as the
  Markdown title (that is what DocBook does to the metadata, not what the
  recipe hides): the inventory shows it as `added` — accept the now-explicit
  title or drop the line; for a document an `include::` assembles into the
  master there is only one choice, because a level-0 section inside the
  master fails the render gate (`level 0 sections can only be used when
  doctype is book`). A document title the toolchain drops is not a
  section the reviewer might miss: it shows as
  `removed: docs/README (Policy manual)` in the `titles:` inventory line.
* `[mermaid]` reaches Markdown as an indented code block, which the Mermaid
  gate then does not see; rewriting it to `[source,mermaid]` first yields a
  fenced block instead. The trailing `sed 's/^``` mermaid/```mermaid/'` only
  normalizes pandoc's spacing: the gate's grammar is CommonMark's (fences of
  3+ backticks or tildes, indented 0–3 spaces, content of a longer fence is
  data) and reads both spellings — but a fence indented 4 spaces is indented
  code, and a diagram the gate cannot see is a lost diagram: the gate will
  not fail on "no diagrams", so the inventory line `diagrams: N -> M` is
  where a lost one surfaces, before you approve the move.
* Written link extensions move with the format: the converted document links
  `chapter.md`, not `chapter.adoc` (the `sed` above, or the editor, does the
  rewrite). The proof tree has no `.adoc` chapter to point at — the lint
  gate refuses the stale spelling there — so a link left on the old extension
  is a failed gate, not a resolved sibling.
* `include::` has no Markdown equivalent: the converted master (`README.md`)
  links the parts, and each part index links its chapters — the layout
  `templates/md/` ships. Anchors that includes assembled do not exist in
  Markdown either: cross-references re-point at the owning chapter
  (`chapter.md#anchor`), with the anchor ids preserved (`<a id=...>`).
* **Fix anchors by hand in BOTH directions** — this is the step no toolchain
  does for you, and the inventory exists to show you where: pandoc drops
  `<a id=…>` heading-to-heading and `[[id]]`/`[#id]` alike, so after the
  conversion every anchor the old tree defined must be re-created in the new
  one: AsciiDoc `[[id]]` (or the inline `[#id]`) above the section becoming
  Markdown `<a id="id"></a>` above the heading, and the reverse when moving
  back. An anchor above the sole `#` heading does not block its promotion:
  the title filter reads the leading `<a id=…></a>` (or comment) as a
  transparent prefix — raw HTML, no prose — and the heading under it is still
  the document's title. A reference whose anchor no longer resolves fails the
  gate outright
  (`anchor does not resolve`); an anchor that the old tree defined, nothing
  in the new tree references yet, and the inventory shows as `removed` is
  navigation you dropped — repair it, or deliver it as a stated, accepted
  change. The proof's own claim is the citation set and the gate, never
  "anchors preserved".
* Markdown -> AsciiDoc is the simpler direction: pandoc emits
  `footnote:[...]` macros and `[source,mermaid]` listings — and that listing
  style is exactly what the structure lint forbids in an AsciiDoc tree (it
  would slip past the diagram gate, which reads `[mermaid]`), hence the
  `sed` back to `[mermaid]`. The master gains
  `include::` lines again by hand, one line per part.

No pandoc, or one construct it mangles (complex tables, nested includes)?
Manual-guided conversion: the chapters move one at a time, by hand, into the
proof tree, following the notes above; the `snapshot` diagnostic rides along
after every chapter, and the `snapshot`/`verify` pair plus the gate run on the
finished proof tree. The proof is the contract and the *converter* is
optional — the strict gate is not: `verify` requires the Mermaid parser and,
over an AsciiDoc destination, Asciidoctor, and says how to install what is
missing (an AsciiDoc tree you converted by hand cannot render its own proof
without the renderer, so install it rather than downgrade the verdict).

## What each direction changes in the conf

Both formats read the same conf — in the proof tree adjusted to what that
tree holds. On Markdown-only trees the render step
disappears: `REQUIRE_RENDER` — and the `--require-render` flag `verify`
always passes — passes vacuously with a warning (`verificar.sh`
says so and exits 0 — there is no AsciiDoc to render, and the shared CI
invocation must not fail on the tree that has nothing to render), and the CI
examples in `templates/ci/` keep running unmodified — they call
`verificar.sh`, which adapts to the selected tree. Drop `REQUIRE_RENDER` from
a Markdown-only conf anyway: a requirement that certifies nothing should not
sit in the configuration. Over an AsciiDoc destination the same flag is what
makes Asciidoctor part of the proof: convert mode installs it, it does not
skip the render it is about to certify.
