# Update mode: keeping the docs in day-to-day contact with the code

## The stamp

`docs/.verified-at` holds one line: the SHA of the commit at which the lint
last passed — and nothing else. There is no policy hash to keep in sync: the
conf is versioned with the repository, so changing the checker configuration
is a code change that shows up in the diff like any other, and the stamp
certifies one thing only — "the citations matched the code at this commit",
not "under this gate". The `--require-mermaid` and `--require-render` flags
(and the `REQUIRE_*` conf keys) decide what a run accepts and never touch the
stamp's content. Adding, renaming or removing a chapter is normal flow, never
invalidates the stamp and never hides the drift report.
`sh docs/tools/verificar.sh --stamp` writes it after a green run, and
`check-drift.py` always answers against the SHA the stamp holds, whatever the
current configuration is: flipping a policy never refuses the stamp, never
hides or erases a pending report, and never sends you to restamp over
unreviewed drift — and a committed change to the conf itself is reported for
review, not treated as a silent re-reading of the tree (see `config changed`
below). It is a baseline, not a lock: the
later green run legitimately overwrites the earlier one, and nothing outside
the file depends on it. A repository with no stamp runs the lint normally; the
first `--stamp` after a green lint starts the update cycle. If the stamp names
a commit the branch history no longer contains (a rewritten branch),
`check-drift.py` exits 2: re-run the lint and re-stamp by hand.

## What the detector reports

`check-drift.py` compares the stamp with `HEAD` and classifies each citation.
It only reports — it never edits a document, because the number written in
the text may already be the right number for HEAD (a citation added or already
renumbered in the very change that moved the code), and only the reviewer can
tell. Every entry is grouped by the citing chapter, and `changed`, `moved?`
and `renamed` entries quote the cited lines **as they read at the stamp**, the
lines at HEAD under the number **written** in the document (`at head
written`) and, for `moved?`, the lines at HEAD under the mapped candidate
numbers (`at head candidate`) — each up to 120 characters.

- **changed** — the cited file was modified and the citation's own lines were
  touched: the cited range overlaps a changed hunk of `git diff -U0`, or new
  lines were inserted inside it. The text must be read against the new code:
  the two quoted texts show what the sentence was verified against and what
  stands at the written place now.
- **removed / renamed** — the cited file was deleted, or `git -M` pairs it to
  a new path (the report shows the new path and the lines there now).
- **moved?** — the cited content survived intact at different line numbers:
  the mapping to the probable new numbers is a **hypothesis from the diff,
  not a verdict**. Before touching anything, read the claim and the code at
  HEAD at the written number: the stamp and candidate texts reading the same
  only shows the content shifted — it does NOT prove the written number is
  wrong (the author may have fixed the number in the same PR; the `at head
  written` text is what that number holds now). Renumber only the citations
  whose written line no longer holds the claim. The block still blocks the
  stamp: the report says `possible stale numbers` and exits 1, never `no
  drift`, because restamping over an unreviewed moved citation may leave the
  text pointing at other content.
- **broken** — the citation resolves to no file at all, in the stamp tree or
  at HEAD: the lint would already have failed it; it is listed so the drift
  report is a complete work list.
- **config changed** — the configuration file itself (`docs/tools/`
  `docs-workflow.conf`) changed between the stamp and HEAD. The conf resolves
  what file every citation names (`ATTRS`, `EXT`, `ROOT_FILES`), so it counts
  as cited by every citation: when the diff touches it, every citation is
  listed once more under this kind, with the cited lines as they read at HEAD
  under the current configuration. Reviewing all of them is mandatory before
  the stamp moves: a redirected citation (`ATTRS src=a` -> `src=b` between two
  existing trees) shows no code diff at all, and without this kind the report
  would say `no drift` while the sentence now describes a different file.
  A `skipped` citation (its sibling repository is absent, so the checker
  could not open it) is listed under this kind too, with the skip reason
  stated: the conf is exactly what decides whether that citation is checked
  and against which file, so a conf change must not let it hide behind
  `no drift`. Skipped citations are also listed with their reason on every
  run (`skipped: N citations not checked`); they alone do not fail the
  report, because the file they name is simply not in this checkout.

A file modified outside every cited range produces nothing for its citations;
a file added after the stamp produces nothing (the docs are already newer
there). Exit codes: 0 no drift, 1 drift listed (moved counts), 2 setup error
(no stamp, no git, stamp not a commit).

## The loop

1. `python3 docs/tools/check-drift.py` — read the report; it groups by
   chapter, so the work unit is one chapter, not one file.
2. For each listed chapter: open the code behind the drifted citation — the
   claim, the code at HEAD, and the text at the written number — before
   editing. Fix the sentence to what the code does now (this is the review
   discipline, at miniature: the line sustains the sentence, or the claim is
   cut); for the `moved?` entries, renumber the ones whose written line no
   longer holds the claim — by hand, in the editor, like any other text fix.
   When the report ends in `possible stale numbers` only, the whole list is
   judgment against the written texts, not blind renumbering.
3. `sh docs/tools/verificar.sh --stamp` — the lint must be green; the stamp
   moves to the commit you just verified against. Do **not** rerun the
   detector between step 2 and this step: the report is relative to the stamp,
   and your edits were written against it; it is the stamp that must move.
4. The update is one change, one commit: doc edits and stamp together, so
   "the stamp is old" always means "drift exists", never "drift is unknown".

When the drift is months wide (a stalled stamp), each touched chapter is
really a mini write-slice: run it with the chapter model and a review pass,
not as a citation fix; past some point, re-running `--mode=adopt` is the
honest answer.

## Frequency

- `lint`: every PR that touches the docs or cited code, in CI
  (`templates/ci/`). It needs no stamp and writes nothing.
- `update`: at least once per release, and on a period the team sets for
  low-release-pace systems. A nonempty drift report is the ticket: it lists
  chapters, not a vague "docs are stale".
- Scheduling: the drift step of the CI example runs on a schedule (weekly
  suits most teams); the same call fits the harness's own scheduler ("run
  docs-workflow --mode=update"), which additionally lets the agent fix the
  listed chapters and propose the commit in the same session where CI only
  reports.
