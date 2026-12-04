# Documenting a codebase with `docs-workflow`

Use `/docs-workflow` when a system exists but its documentation does not, when
the docs someone left no longer match the code, or when you want the docs gated
in CI like the code is. The skill writes documentation by reading the code, and
it never lets a claim stand without a `file:line` citation that a script can
verify.

## Modes

- `--mode=write` (default): create the documentation from the code.
- `--mode=adopt`: documentation already exists (wiki export, loose Markdown,
  one giant README)? Audit it against the standard first — map, gaps,
  contradictions sampled against the code, obsolete text — and migrate only
  after you approve the plan.
- `--mode=lint`: the deterministic gate for CI — citations, structure,
  indexes, anchors, diagrams — exit 0 or 1, no judgment calls.
- `--mode=update`: list the citations whose cited lines changed since the
  verified commit (`docs/.verified-at`), fix those chapters, re-stamp. The
  drift report only reports: for every affected citation it names the kind
  (`changed`, `moved?`, `renamed`, `removed`, `broken`, and `config changed`
  when the committed checker configuration changed — the conf resolves every
  citation, so a committed `ATTRS` redirect puts every citation on the review
  list rather than reporting `no drift`) and quotes the cited lines as
  they read at the stamp, the lines at HEAD under the number written in the
  document, and the mapped candidate lines — the move is a hypothesis, so you
  read the claim and the written-number text before touching it. Renumbering
  and content review are done by hand, in one pass, and the loop ends with
  `sh docs/tools/verificar.sh --stamp` (no detector rerun in between).
  Example CI jobs, including the scheduled drift report, ship in
  `templates/ci/`.
- `--mode=convert`: move the documentation between AsciiDoc and Markdown
  (`pandoc` does the prose, the checkers prove the move, a shipped one-line
  template and a Lua filter that lets pandoc's own AST decide the document
  title carry the title across) in staging trees:
  the originals stay untouched while the proof runs. The proof is exactly two
  claims: the resolved citation count and `path:line` set are identical before
  and after, and the strict gate (`verificar.sh --require-mermaid
  --require-render`, the policy the CI jobs publish) is green over the
  **proof tree** — the staging area that holds only the target-format
  documents, so what CI would fail also fails the proof. Anchors, internal
  links (keyed by the writing document, so a shared destination does not
  hide one document's removal), document titles and Mermaid blocks are
  snapshotted and printed side by side as review items
  — a difference there (an anchor the toolchain dropped, a diagram that
  stopped being a fence) is repaired or explicitly accepted, never claimed as
  "preserved"; replacing the originals and
  deleting the old format happens only after the gate is green over the
  staged copy and you approve that second step.

## What you get

A `docs/` tree shaped like a book, not an index of files:

- **Part I — business:** why the system exists, each flow with one worked
  example, the rules that hold.
- **Part II — developers:** architecture, the API surface, persistence,
  integrations, how to test a rule.
- **Part III — operations:** environments, configuration, what to read first
  when something fails.
- **ADRs:** architecture decisions observed in the code, dated from the commit
  that introduced each main file, with citations inline.
- **A writing guide** for the project, so the next contributor (human or agent)
  follows the same rules.
- **Checkers** in `docs/tools/`: the citation verifier, the structure and link
  checker, the Mermaid parser, the drift reporter — ready to wire into CI.

Every claim about behavior, every number, every route, every default carries a
citation. The checker proves the citation resolves — the review round proves the
line supports the sentence. That two-step is the whole method.

## Typical use

```text
/docs-workflow Survey the repo at /path/to/app and propose the chapter plan
/docs-workflow Write business/00 and the first developers chapter for this repo
/docs-workflow --mode=adopt Audit docs/ and the wiki export, propose the migration
/docs-workflow --mode=lint Gate this PR's docs changes
/docs-workflow --mode=update What drifted since the stamp; fix those chapters
/docs-workflow --mode=convert Move docs/ from AsciiDoc to Markdown, prove it
```

The skill asks for the document format first (AsciiDoc or Markdown: the
format your existing docs use wins the recommendation; a tree already in the
other format is converted by `--mode=convert`, never silently rewritten on the
format answer alone), then the output language and the chapter scope when
several slices compete. In a
non-interactive run it takes the recommended option and records the choice;
`adopt` delivers its plan and stops rather than moving files unseen. The
project root is the exception: with more than one candidate repository and no
explicit target, a non-interactive run stops before writing `docs/` anywhere
and reports the ambiguity instead of guessing a checkout.

## Why the discipline

The method comes from documenting four production systems end to end. The
review rounds logged 224 findings; most were one of a handful of recurring
classes: a short citation inheriting the wrong file after a source switch, a
number that disagreed between two chapters, an "the system never does X" that
the code contradicted one method later. The review checklist in
`references/review-checklist.md` encodes each class as a check, and the citation
checker is the tool those rounds produced: it reads long forms, ranges, lists,
short forms that inherit the last cited path, tolerates a stray backtick, and
refuses to read `sources:12` as a path.

Run the checkers over the skill's own templates and both skeletons pass: the
templates ship the book twice, in AsciiDoc and in Markdown, each with its own
conf and a small fictional source tree, so the citations inside them are real
and the two resolve to the identical citation set.

## Checks

From the target project root, after copying the scripts into `docs/tools/`:

```sh
sh docs/tools/verificar.sh            # the whole lint: citations, structure, diagrams, render
sh docs/tools/verificar.sh --stamp    # ...and record the verified commit for --mode=update
python3 docs/tools/check-drift.py     # what drifted since that commit
python3 docs/tools/check-cites.py --root .
```

Exit 1 names every problem with its file. The conf
(`docs/tools/docs-workflow.conf`) is the one configuration source, read as
data by one shared resolver (`dwconf.py`) that resolves the selection once and
hands it to every consumer, the CI job and the stamp — so every check covers
the same tree. The stamp is the verified commit alone: it certifies that the
citations matched the code at that commit, not which gates ran. The conf is
versioned, so a policy change is a diff like any other, and the drift step
always reports against the stamped commit whatever the current configuration
is — changing policy never hides a pending report and never forces a restamp.
The conf is also treated as cited by every citation: a committed change to it
appears in the drift report as `config changed` on every citation, because
otherwise a redirected citation would report `no drift` — and the report reads
the conf's own diff, so the change is still listed (`0 citations affected`,
exit 1) even when no citation resolves under the new configuration.
The package's own CI runs the
checkers' unit suite with `npm test`.
