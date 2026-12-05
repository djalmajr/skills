# Review checklist

What an independent reviewer checks in documentation written from the code. The
classes below come from documenting four production systems this way: the
review rounds logged 224 findings in 20 review reports, 142 distinct classes
(75 P1, 111 P2, 38 P3). Each class below became a rule here or a line in the
checkers; the count is how often that group of classes appeared. Severity:
**P1** misleads a reader who acts on it, **P2** wrong detail with limited
reach, **P3** style or drift with no wrong claim.

The reviewer reviews against the code, not against the previous draft. Every
finding names the sentence, the file and line that proves it wrong, and the
correction it wants.

## Citation findings (20 tagged)

- **Wrong file after a source switch inside one note (10).** A note cites
  `A.java:10-20`, then `B.xml:5`, then a short `:40-50` that silently inherits
  `B.xml` when the writer meant `A.java`. The checker resolves the range and it
  exists — in the wrong file — so the run looks green. Rule: repeat the path
  whenever a note changes file; the reviewer re-derives each short form by hand
  in any note that cites more than one file.
- **Line outside the file, or the file is gone (3).** Caught by
  `check-cites.py` (`outside file … (has N lines)`, `missing file …`). A green
  run means the citation resolves, not that it is the right line.
- **A citation that does not prove its sentence (3, and much of the long
  tail).** The range exists but covers a class declaration, an import, or a
  related-but-different method. The checker cannot see this. The reviewer opens
  it. Rule: for each kind of claim (numbers, statuses, permissions,
  thresholds), read every citation of that kind, not a sample.
- **The checker itself had a blind spot (4).** A path pattern too narrow (an
  extension with an underscore), an unmatched backtick shifting the span
  pairing, a matcher with no word boundary. All three are fixed in
  `scripts/check-cites.py`: an extension regex that admits `_`, a safety net
  that reads `path.ext:NNN` even outside backticks, and a `(?<![\w./-])`
  boundary so `sources:12` is not read as a citation. When you close a blind
  spot, add the mutant that proves it to the checker's tests.

## Claim findings (126 tagged; the long tail is 61 findings across 42 one-off classes)

- **Two mechanisms described as one (40).** A contract signature and a consent
  record; an authorization check and a feature policy; a scheduled job and the
  manual endpoint that reuse one service; a publish gate and a deploy gate. The
  text merges them and the reader expects the wrong effect from the wrong
  trigger. Rule: when a sentence says "and" about two effects, give each its
  own citation and its own trigger.
- **Scope wider than the guard (12).** "Anyone with the role can edit" where the
  code also requires ownership; "all records" where a filter drops one kind; a
  dispatched path documented while the manual one was not surveyed.
- **Stronger than the evidence: always, all, every, never (17).** An enum with
  17 values becomes "all statuses"; one call site becomes "always retried".
  Rule: a universal claim needs the enumeration or the default branch that
  makes it universal, cited.
- **Contradicts the code or another chapter (16).** The same number, status
  list, or permission table appears twice and the copies disagree. Rule: one
  chapter owns each list, the others link to its anchor. The reviewer greps
  every shared number and list across the tree.
- **Thresholds, boundaries, durations stated wrong (13).** A percentage measured
  against a different base than the text says; "24 hours" where the scheduler
  re-fires inside the day; a rule described as calendar-exact where the code
  uses a lenient date class. Rule: the reviewer recomputes every number from the
  cited code on one worked case.
- **Outside-world claim with no source (10).** Vendor behavior, a legal rule,
  "the platform guarantees X". Rule: official source, URL opened; no source, no
  claim.
- **Behaviour not in the code (9).** A retry, a validation, a cache the code
  does not have. The example flows through a path the platform cannot sustain.
- **Absence or inactivity claimed without its scope (9).** "There is no retry"
  where one exists behind a flag; a branch documented as live while its
  annotation is commented out. Rule: an absence claim names the search (pattern,
  tree) and the reviewer reruns it.
- **Other doc-quality (12).** A test command that does not run what the text
  claims, an undeclared prerequisite, a secret value or a person's name left in
  the text, an encoding rule stated backwards.

## Structure findings (5 tagged)

- **Dangling anchor or cross-reference (5).** A reference with no definition, an
  index entry with no file. The reviewer resolves every reference.
- **The gate itself is wrong (no class, watch for it).** A verification script
  whose checker is piped through `|| true` or `grep -v`, so exit 1 never fails
  the gate. The reviewer reads the gate script and runs one deliberate failure
  through it. The gate must render the whole book (or bundle) — `verificar.sh`
  runs Asciidoctor with `--failure-level WARN` over the master document, or
  fails under `--require-render` when Asciidoctor is absent — not just list
  files, so an unclosed block or a diagram that does not parse fails it. A
  leaked `footnote:[` renders literal without a warning, so it is the structure
  lint's unclosed-footnote detector that must reject it, not the render step.

## How to run the round

1. Read the chapter in full, then the code behind its citations.
2. Run the mechanical part first (checker, grep the shared numbers and lists,
   resolve the anchors), then read the prose against the classes above.
3. Report each finding with severity, the sentence, the evidence, and the
   correction. List what you ruled out and with what proof.
4. Fix round: answer every P1 and P2. The next round restates each earlier
   finding as fixed, regressed, or open, and re-runs the checkers on the whole
   tree.
5. Ship when a round opens no new P1 and the gate is green on the whole tree.
   Expect two or three rounds: a first review of a real system always
   finds P1s.

## Verification before done

Run the lint (Mode: lint in SKILL.md). Then, before calling the docs done:

- Open a sample of footnotes and read the code: prove the line sustains the
  sentence, not just that it exists.
- Cross-chapter consistency: each shared number, status list, and permission
  table appears once and elsewhere links to it.
- The index matches the files on disk; pending chapters are marked pending
  (check-lint.mjs proves both mechanically).
- A run over the whole tree reports zero problems and zero skip warnings that
  hide a typo (`../misspelled-sibling/...` skips, so check sibling paths by
  hand when the warning fires).
- An independent review round has closed its P1s (Mode: write, step 5).

## Mutation discipline for the checkers

Each checker rule gets a test that fails without it. When you change a checker,
turn off one mechanism at a time, name it, and show the case that discriminates
it plus the control that passes with the mechanism restored. A test that fails
either way proves nothing; a mutant that survives can be equivalent, and you
must then show that no input the code accepts reaches the difference.
