# Templates

The documentation skeleton the skill creates in the target project, in both
accepted formats, plus a small fictional source tree each skeleton cites so
the whole package is self-checking. Each format directory is a complete
checker root:

```text
templates/
├── adoc/                  # the AsciiDoc skeleton: docs/ + sample-src/
├── md/                    # the Markdown skeleton: docs/ + sample-src/
├── ci/                    # example CI jobs (format independent)
├── pandoc-gfm-title.md    # one-line pandoc template: the document title survives --mode=convert
└── pandoc-md-title.lua    # Lua filter: pandoc's own AST decides the Markdown document title on the way back
```

From this directory, `python3 ../scripts/check-cites.py --root adoc` and
`--root md` each pass (the conf resolves the `{src}` and `{res}` attributes),
and `sh ../scripts/verificar.sh --root adoc` / `--root md` runs the whole lint
(citations, structure and anchors, diagrams, and an Asciidoctor render where
it applies) through each tree's own conf file. Pass `--require-mermaid` /
`--require-render` to turn the two optional checks into mandatory gates; the
CI examples in `ci/` do exactly that after installing the dependencies. The
two skeletons carry the same chapters, the same index, the same guide
half, the same ADRs, and the same resolved citation set — `dwconvert.py
snapshot --root adoc` verifies against the Markdown tree and back — so the
format question is a presentation choice, not two different promises.

```text
adoc/docs/  (md/docs/ mirrors it with .md files, no includes)
├── README.adoc|md     # master: intro, links or includes the three parts
├── INDEX.adoc|md      # chapters and anchors, pending ones marked
├── guide.adoc|md      # project writing rules: skill guide + this project's specifics
├── business/          # _index + 00-why-this-system-exists
├── developers/        # _index + 01-architecture
├── operations/        # _index + 01-environments-and-configuration
├── adr/               # README (index + blank template) + 0001
└── tools/
    └── docs-workflow.conf             # checker args for this tree
```

**What AsciiDoc gives and what it costs** (`.adoc` root): the short `:NNN`
form inherits the last path cited before it *inside the same `footnote:[…]`
region*, so a note can cite two files without repeating roots; the master
document assembles the book with `include::`, and cross-references resolve
through anchors that survive renumbering; and the render step of the gate
(Asciidoctor with `--verbose --failure-level WARN`, run by `verificar.sh` over
the master document) fails on every renderer warning — an unclosed block, a
missing include. A leaked `footnote:[` is *not* one of those warnings (the renderer leaves it literal),
so the structure lint carries a dedicated
unclosed-footnote detector; nor does the renderer warn for an unresolved xref
target, so AsciiDoc anchor validity is the review round's job and the lint
only checks files and reference shape (it does not re-derive ids the renderer
mints from the assembled document). Because the render step needs the master,
`--require-render` over an AsciiDoc tree without `README.adoc` fails the gate.
Prefer this format when the forge or the team already renders AsciiDoc.

**What Markdown gives and what it costs** (`.md` root): every forge renders
it, and footnotes (`[^1]: \`path:line\``) keep the text clean the same way.
It loses the note-scoped inheritance — a short form falls back to the last
path cited earlier in the *file*, so the skeleton writes full paths in notes —
and it loses the include/anchor structure: the master links the parts instead
of assembling one document. There is no AsciiDoc to render, so the gate
reports "render does not apply" and `REQUIRE_RENDER` on this root passes
vacuously with a warning — the same invocation a shared CI sends to both
formats, so the Markdown tree is never failed for lacking a render it cannot
have. When the tree arrives here from the other format, `--mode=convert`
(references/convert.md) proves the move kept every citation.

After the first green `sh ../scripts/verificar.sh --root <variant> --stamp`,
the project also has `docs/.verified-at` (the SHA of the verified commit and
nothing more — the checker configuration lives in the versioned
`docs/tools/docs-workflow.conf`, so a policy change is a normal diff, and a
stamp merely certifies that the citations matched the code at that commit),
the baseline `check-drift.py` reads; nothing here writes it by default, so the
lint leaves the tree clean. The `ci/` directory holds example CI jobs for the
lint gate and the scheduled drift report — GitHub Actions and GitLab CI — to
be copied into the project, not run from here; both call `verificar.sh`, which
adapts to whichever format's tree it is given.

`docs/guide.adoc` and `docs/guide.md` are the thin project half of the writing
rules: the skill's `references/writing-guide.md` holds the project-neutral
half and is where the rules live once. In a real project, extend the copy with
the project's attributes, chapter list, and check command.

`sample-src/` (a copy inside each variant, so each root checks alone) is the
fictional system the chapters cite (an order system: a REST resource, a
service, one message file). When you copy a skeleton into a real project, keep
its `docs/`, rewrite every chapter against the real code, drop `sample-src/`,
and repoint the `{src}` and `{res}` attributes (in the master and in
`docs/tools/docs-workflow.conf`) at the real source roots. Numbers, names, and
flows in the chapters are placeholders sized to show the chapter model, not
facts about your system.
