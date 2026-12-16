# Retroactive ADR format

ADRs written from the code, after the fact. MADR-light: fewer sections than
full MADR, no interview, no options matrix.

## What they are and are not

An ADR records a decision visible in code, configuration, or CI that a
newcomer would otherwise reverse-engineer. Nobody was interviewed, so the
record states it is a photograph of the code at a commit, and missing written
motivation is missing local evidence — not a claim about team discussions.
Where the code does not show the reason, say the motivation is unknown. That
sentence keeps a retroactive ADR honest.

Citations sit inline (prose and points-of-application list), not in
footnotes: the record is read with evidence beside the claim. The writing
guide registers this as its one exception.

## Dates

From the commit that introduced the main named file:

```sh
git log --diff-filter=A --format=%ad --date=short -- path/to/MainFile.java | tail -1
```

State that the date is that file's commit date — not when the decision was
taken or each cited line written.

## Template

```markdown
# ADR NNNN — decision in one phrase

* **Status:** Accepted (inferred from the code)
* **Date:** YYYY-MM-DD (commit that introduced `path/to/MainFile.java`)

## Context

Problem and forces, inline `file:line` citations for the current state.
What breaks if the choice is not made.

## Decision

The choice, one affirmative sentence, and its code implications. Inline
citations for the mechanism.

## Consequences

What now holds, what got harder, the risks. A *Risk* item, cited, for
anything the code makes fragile.

## Points of application

Files where the decision lives; each line a `file:line` citation + what it
shows. Closes the document.
```

Numbering chronological by that date. One decision per record: two
independent switches → two records, or one stating they are coupled and why
(that coupling is a consequence).

## Status values

`Accepted (inferred from the code)`. Add `Deprecated` when the code shows
retirement (second mechanism alongside the first, old one still wired),
naming both in Consequences. Never invent `Proposed`: a retroactive record
is never a proposal.

## What earns a record

Expensive-to-undo, surface-invisible choices:

- A codebase-wide pattern (integration naming, batch self-callbacks,
  configuration injection).
- A switch, flag, or boundary deciding behavior per environment.
- A persistence/audit choice; any schema management at boot.
- A publish/deployment pipeline shape, esp. two-system or
  config-injected-at-publish.
- Anything a reviewer calls odd and a maintainer explains in one sentence.

Not: a plain framework default, a library choice with no local mechanism, a
detail a chapter already explains with citations.

## Cross-links

ADR described by a chapter links to the chapter anchor; the chapter's
warning/rules section links back to the ADR. The ADR index carries title,
date, and main file, showing coverage at a glance.
