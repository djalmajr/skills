# Update mode: keeping the docs in day-to-day contact with the code

## The stamp

`docs/.verified-at`: one line, the SHA of the commit at which lint last
passed — nothing else. No policy hash to sync: the conf is versioned, so
checker-config changes are code changes in the diff, and the stamp certifies
only "citations matched the code at this commit", not "under this gate".
`--require-mermaid`/`--require-render` (and `REQUIRE_*` keys) decide what a
run accepts, never the stamp's content. Adding/renaming/removing a chapter
never invalidates it nor hides drift. `sh docs/tools/check.sh --stamp`
writes it after a green run; `check-drift.py` always answers against the
stamped SHA whatever the current conf — flipping policy never refuses the
stamp, never hides or erases a pending report, and never sends you to restamp over unreviewed drift
(a committed conf change is reported for review: `config changed`, below).
Baseline, not lock: a later green run overwrites it; nothing outside depends
on it. No stamp → lint normally; first green `--stamp` starts the cycle.
Stamp naming a commit rewritten out of branch history → `check-drift.py`
exit 2: re-run lint, re-stamp by hand.

The gate script used to be called `verificar.sh`. A project that still has
`docs/tools/verificar.sh` keeps working as it is. When you next copy the
checkers from this skill, remove the old file and point the project's CI and
docs to `check.sh`, so two gates never coexist. Leave a comment in
`docs-workflow.conf` that names the old script alone until the conf changes
for another reason: any edit there lists every citation as `config changed`.

## What the detector reports

`check-drift.py` (stamp vs `HEAD`) classifies each citation. Report-only —
never edits, because the written number may already suit HEAD (citation
added/already renumbered in the moving change); only the reviewer can tell.
Grouped by citing chapter. `changed`/`moved?`/`renamed` quote cited lines
**as at the stamp**, lines at HEAD under the **written** number (`at head written`), and for `moved?` lines at mapped candidate
numbers (`at head candidate`) — each ≤120 chars.

- **changed** — file modified and the citation's own lines touched: range
  overlaps a `git diff -U0` hunk, or new lines inserted inside it. Read text
  against new code: the two quotes show what was verified and what stands at
  the written place now.
- **removed / renamed** — file deleted, or `git -M` pairs it to a new path
  (report shows new path + lines there).
- **moved?** — content intact at different numbers: the mapping is a
  **hypothesis from the diff, not a verdict**. Before touching anything, read
  claim + code at HEAD at the written number: identical stamp/candidate texts
  only show a shift — they do NOT prove the written number wrong (author may
  have fixed it in the same PR; `at head written` shows what it holds now).
  Renumber only citations whose written line no longer holds the claim. The
  block still blocks the stamp: report says `possible stale numbers`, exit 1,
  never `no drift` — restamping over unreviewed `moved?` may point text at
  other content.
- **broken** — resolves to no file at stamp or HEAD: lint already failed it;
  listed so the report is a complete work list.
- **config changed** — `docs/tools/docs-workflow.conf` changed stamp→HEAD.
  The conf resolves what file every citation names (`ATTRS`, `EXT`,
  `ROOT_FILES`), so it counts as cited by every citation: a touching diff
  lists each citation once more under this kind, lines as at HEAD under the
  current conf. Reviewing all is mandatory before the stamp moves: a
  redirected citation (`ATTRS src=a` → `src=b`, both trees exist) shows no
  code diff, and without this kind the report would say `no drift` while the
  sentence describes another file. `skipped` citations (sibling absent,
  checker could not open them) are listed here too, with the skip reason: the
  conf decides whether/how they are checked, so a conf change must not hide
  them behind `no drift`. Skipped citations also appear every run (`skipped:
  N citations not checked`); alone they do not fail the report — the file is
  simply not in this checkout.

File modified outside every cited range, or added after the stamp: nothing
(docs already newer there). Exits: 0 no drift, 1 drift listed (`moved?`
counts), 2 setup error (no stamp, no git, stamp not a commit).

## The loop

1. `python3 docs/tools/check-drift.py` — grouped by chapter: the work unit
   is one chapter, not one file.
2. Per listed chapter: open the code behind each drifted citation — claim,
   code at HEAD, text at the written number — before editing. Fix the sentence
   to current code (miniature review discipline: line sustains sentence, or
   cut the claim). `moved?`: renumber only claims the written line no longer
   holds, by hand in the editor. Report ending only in `possible stale
   numbers`: the whole list is judgment against written texts, not blind
   renumbering.
3. `sh docs/tools/check.sh --stamp` — lint green; stamp moves to the
   verified commit. Do **not** rerun the detector between steps 2–3: the
   report is relative to the stamp (your edits were written against it); the
   stamp moves, not the report.
4. One change, one commit: doc edits + stamp together, so "stamp is old"
   always means "drift exists", never "drift unknown".

Months of drift (stalled stamp): each touched chapter is a mini write-slice
— chapter model + review pass, not a citation fix; past some point,
`--mode=adopt` again is the honest answer.

## Frequency

- `lint`: every PR touching docs/cited code, CI (`templates/ci/`). No stamp
  needed; writes nothing.
- `update`: ≥ once per release; team-set period for low-release-pace systems.
  Nonempty drift report = the ticket (chapters listed, not vague "stale").
- Scheduling: CI example's drift step weekly suits most teams; the harness
  scheduler ("run docs-workflow --mode=update") additionally fixes listed
  chapters and proposes the commit in-session, where CI only reports.
