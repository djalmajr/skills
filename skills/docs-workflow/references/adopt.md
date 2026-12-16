# Adopt mode: auditing documentation that already exists

Existing docs are the audit's subject, not the plan. Audit first, deliver
report + slice plan, move files only after the requester confirms (SKILL.md,
Prompting). A non-pausing run delivers the plan and stops.

## 1. Inventory

Every artifact, any format/organization: wiki exports, loose Markdown,
AsciiDoc, one-README-turned-book, converted Word/PDF, diagrams as images.
Per entry: path, format, last-touched date (touching commit; wiki exports:
claimed export date, else "unknown"), audience it seems to serve. Generated
docs (API references, changelogs) are listed and left out of the migration:
they stay generated.

## 2. Map what exists onto the structure

One row per artifact: destination part/chapter, `merge into`, `split into`,
or `drop (reason)`. Target: SKILL.md's "Output structure". Where the existing
shape already fits, keep files in place — adoption is a mapping, not a
rename. The approved map is the migration contract: every move traces to a row.

## 3. Gaps per audience

Chapter model as checklist; per audience, what a newcomer must learn that
nothing answers: business (why the system exists, flows, rules), developers
(architecture, surface, how to test a rule), operations (environments,
configuration, what to read on failure), plus ADRs for decisions the code
makes silently. Each gap → planned chapter + its proving source paths.

## 4. Contradictions with the code, by sampling

Reading every line of an old wiki stalls audits. Sample claim by claim:

- Always: every number (counts, limits, durations), default, route, named
  permission/status — claims someone will act on.
- Otherwise: each section's most load-bearing claim, ≥10 claims per area.

Open the code per sampled claim. Contradiction = pair: quoted text + location,
and the `path:line` disproving/replacing it. Confirmed claims are marked
confirmed and travel with the citation found — the audit's by-product is a
citation ledger the migration spends.

## 5. Obsolete text

Subject gone from the code: report with the scoped absence proving it (what
searched, pattern, tree) — same rule as a written chapter. Drop-list items
carry these absences so nobody re-adds the paragraph from memory.

## 6. The report and the slice plan

One document: the map (§2), gaps (§3), contradictions (§4), drop list (§5);
a slice plan — migrate first in one-slice chunks, highest-wrong audience
first (wrong operations hurts more than a missing FAQ), each slice naming
artifacts consumed, chapters produced, ledger rows spent; and the end state:
lint green over the migrated tree, stamp only after review.

## 7. Migration discipline (after confirmation)

- Traveling claims get citations resolving at the migration commit; uncitable
  text is rewritten or cut, never kept "for now".
- Existing citations/references re-expressed in SKILL.md's accepted forms
  (Citation discipline); Mermaid in the writing guide's allowed forms
  (Diagrams).
- Indexes/includes written in the chapter's slice: an index entry with no
  file is `pending`, never a wish.
- Lint green at each slice's end. The review round (write steps 5–6) runs on
  migrated chapters exactly as written ones: an unquestioned old claim is
  exactly the P1 class review exists to find.
