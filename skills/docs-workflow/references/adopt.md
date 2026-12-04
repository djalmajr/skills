# Adopt mode: auditing documentation that already exists

The existing documentation is the subject of the audit, not the plan. Audit
first, deliver the report and the slice plan, and move files only after the
requester confirms (SKILL.md, Prompting). A run that cannot pause delivers the
plan and stops.

## 1. Inventory

List every documentation artifact, whatever its format or organization: wiki
exports, loose Markdown, AsciiDoc, one README that grew into a book, converted
Word or PDF, diagrams checked in as images. For each entry record: path,
format, last-touched date (the commit that touched it; for a wiki export, the
date the export claims, else "unknown"), and the audience it reads like it
serves. Anything that is generated from code (API references, changelogs) is
listed and left out of the migration: it stays generated.

## 2. Map what exists onto the structure

One row per existing artifact: destination part and chapter, or `merge into`,
or `split into`, or `drop (reason)`. The target structure is SKILL.md's
"Output structure"; where the project's existing shape already fits it, keep
the files where they are — adoption is a mapping, not a rename. The map is the
contract of the migration: after it is approved, every file move must be
traceable to a row.

## 3. Gaps per audience

Use the chapter model as the checklist and ask, per audience, what a newcomer
must learn and no artifact answers: the business part (why the system exists,
the flows, the rules), the developer part (architecture, surface, how to test
a rule), the operations part (environments, configuration, what to read when
it fails), plus ADRs for decisions the code makes silently. Each gap becomes a
planned chapter with the source paths that will prove it.

## 4. Contradictions with the code, by sampling

Reading every line of an old wiki is how audits stall. Sample, claim by claim:

- Always: every number (counts, limits, durations), every default value, every
  route, every named permission or status — the claims someone will act on.
- Otherwise: the most load-bearing claim of each section, at least ten claims
  per area.

For each sampled claim, open the code. A contradiction is reported as a pair:
the text quoted with its location, and the `path:line` that disproves or
replaces it. A claim the code confirms gets marked confirmed and travels to
the migration with the citation you just found — the audit's by-product is a
citation ledger, and the migration spends it.

## 5. Obsolete text

A claim whose subject no longer exists in the code: report it with the scoped
absence that proves it (what you searched, the pattern, the tree) — the same
rule as in a written chapter. Drop-list items carry these absences so nobody
re-adds the paragraph from memory.

## 6. The report and the slice plan

The deliverable is one document:

- the map (step 2), the gaps (step 3), the contradictions (step 4), the drop
  list (step 5);
- a slice plan: what to migrate first, in chunks one slice each, highest-wrong
  audience first (a wrong operations chapter hurts more than a missing FAQ);
  each slice names the artifacts it consumes, the chapters it produces, and
  the ledger rows it spends;
- the expected end state: the lint green over the migrated tree, with a stamp
  set only after review.

## 7. Migration discipline (after confirmation)

- Every claim that travels gets a citation that resolves at the migration
  commit; text that cannot be cited is rewritten or cut, never kept "for now".
- Existing citations and references are re-expressed in the accepted forms
  (SKILL.md, Citation discipline); Mermaid is re-expressed in the allowed
  forms (writing guide, Diagrams).
- Indexes and includes are written in the same slice as the chapter: an index
  entry with no file is `pending`, never a wish.
- End each slice with the lint green. The review round (write mode, steps 5–6)
  runs on migrated chapters exactly as on written ones: an old claim nobody
  dares question is exactly the class of P1 the review exists to find.
