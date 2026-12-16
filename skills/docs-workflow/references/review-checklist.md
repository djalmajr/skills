# Review checklist

What an independent reviewer checks in code-written documentation. Classes
from documenting four production systems: 224 findings in 20 reports, 142
distinct classes (75 P1, 111 P2, 38 P3); each became a rule here or a checker
line; counts = occurrences of that class group. **P1** misleads a reader who
acts on it, **P2** wrong detail, limited reach, **P3** style/drift, no wrong
claim.

Review against the code, not the previous draft. Every finding names the
sentence, the proving file:line, and the wanted correction.

## Citation findings (20 tagged)

- **Wrong file after a source switch inside one note (10).** Note cites
  `A.java:10-20`, then `B.xml:5`, then short `:40-50` silently inheriting
  `B.xml` though the writer meant `A.java`. The checker resolves it — in the
  wrong file — looking green. Rule: repeat the path on any file change;
  re-derive each short form by hand in multi-file notes.
- **Line outside the file, or file gone (3).** Caught by `check-cites.py`
  (`outside file … (has N lines)`, `missing file …`). Green = resolves, not
  right line.
- **Citation not proving its sentence (3, much of the long tail).** Range
  exists but covers a class declaration, import, or related-but-different
  method — invisible to the checker; the reviewer opens it. Rule: read every
  citation of each claim kind (numbers, statuses, permissions, thresholds),
  not a sample.
- **Checker blind spot (4).** Too-narrow path pattern (extension with `_`),
  unmatched backtick shifting span pairing, matcher with no word boundary.
  Fixed in `scripts/check-cites.py`: extension regex admitting `_`, safety
  net reading `path.ext:NNN` outside backticks, `(?<![\w./-])` boundary so
  `sources:12` is not a citation. Closing a blind spot: add the proving
  mutant to the checker's tests.

## Claim findings (126 tagged; long tail = 61 findings, 42 one-off classes)

- **Two mechanisms described as one (40).** Contract signature + consent
  record; authorization check + feature policy; scheduled job + manual
  endpoint reusing one service; publish gate + deploy gate. Merged text →
  wrong effect expected from wrong trigger. Rule: "and" joining two effects
  gets each its own citation + trigger.
- **Scope wider than the guard (12).** "Anyone with the role can edit" where
  code also requires ownership; "all records" where a filter drops a kind;
  dispatched path documented, manual one unsurveyed.
- **Stronger than the evidence: always, all, every, never (17).** 17-value
  enum → "all statuses"; one call site → "always retried". Rule: universal
  claims cite the enumeration/default branch making them universal.
- **Contradicts code or another chapter (16).** Same number/status list/
  permission table twice, copies disagree. Rule: one chapter owns each list,
  others link its anchor. Reviewer greps every shared number/list tree-wide.
- **Thresholds/boundaries/durations wrong (13).** Percentage on a different
  base than stated; "24 hours" where the scheduler re-fires intra-day; rule
  called calendar-exact where code uses a lenient date class. Rule: recompute
  every number from cited code on one worked case.
- **Outside-world claim, no source (10).** Vendor behavior, legal rule,
  "the platform guarantees X". Rule: official source, URL opened; no source,
  no claim.
- **Behaviour not in the code (9).** Retry/validation/cache the code lacks;
  example flowing through an unsustainable platform path.
- **Absence/inactivity claimed without scope (9).** "There is no retry" where
  one hides behind a flag; branch documented live, annotation commented out.
  Rule: absence claims name the search (pattern, tree); reviewer reruns it.
- **Other doc-quality (12).** Test command not running what text claims,
  undeclared prerequisite, secret value or person's name left in text,
  encoding rule stated backwards.

## Structure findings (5 tagged)

- **Dangling anchor/cross-reference (5).** Reference with no definition, index
  entry with no file. Reviewer resolves every reference.
- **The gate itself is wrong (no class — watch for it).** Checker piped
  through `|| true` or `grep -v`, so exit 1 never fails it. Reviewer reads
  the gate script and runs one deliberate failure through it. The gate must
  render the whole book/bundle — `verificar.sh` runs Asciidoctor
  `--failure-level WARN` over the master, or fails under `--require-render`
  when Asciidoctor is absent — not just list files, so unclosed blocks and
  unparseable diagrams fail it. A leaked `footnote:[` renders literal without
  a warning, so the structure lint's unclosed-footnote detector must reject
  it, not the render step.

## How to run the round

1. Read the chapter fully, then the code behind its citations.
2. Mechanical first (checker, grep shared numbers/lists, resolve anchors),
   then prose vs the classes above.
3. Report each finding: severity, sentence, evidence, correction. List
   ruled-out items with proof.
4. Fix round: answer every P1/P2. Next round restates each earlier finding
   fixed/regressed/open and re-runs checkers tree-wide.
5. Ship when a round opens no new P1 and the gate is green tree-wide. Expect
   2–3 rounds: a real system's first review always finds P1s.

## Verification before done

Run lint (Mode: lint in SKILL.md). Then, before calling docs done:

- Open a footnote sample, read the code: lines sustain sentences, not merely
  exist.
- Cross-chapter consistency: each shared number/status list/permission table
  once, elsewhere linked.
- Index matches files; pendings marked pending (`check-lint.mjs` proves both).
- Whole-tree run: zero problems, zero skip warnings hiding typos
  (`../misspelled-sibling/...` skips — check sibling paths by hand when the
  warning fires).
- Independent review closed its P1s (Mode: write, step 5).

## Mutation discipline for the checkers

Each checker rule gets a test failing without it. Changing a checker: disable
one mechanism at a time, name it, show the discriminating case + the control
passing with it restored. A test failing either way proves nothing; a
surviving mutant may be equivalent — then show no accepted input reaches the
difference.
