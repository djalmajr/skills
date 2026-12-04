# Retroactive ADR format

Architecture decision records written from the code, after the fact. The format
is MADR-light: fewer sections than full MADR, no interview, no options matrix.

## What they are and what they are not

An ADR records a decision that is visible in the code, the configuration, or the
CI, and that a newcomer would otherwise have to reverse-engineer. Because nobody
was interviewed, the record states that it is a photograph of the code at a
commit, and that the absence of a written motivation is the absence of local
evidence — not a claim about what the team discussed. Where the code does not
show the reason, the document says the motivation is unknown. That sentence is
what keeps a retroactive ADR honest.

Citations sit inline in an ADR (in the prose and in the points-of-application
list), not in footnotes. A decision record is read with its evidence beside the
claim. The project's writing guide registers this as its one exception.

## Dates

Take the date from the commit that introduced the main file the ADR names:

```sh
git log --diff-filter=A --format=%ad --date=short -- path/to/MainFile.java | tail -1
```

Say in the document that the date is the commit date of that file, not the date
the decision was taken or the date each cited line was written.

## Template

```markdown
# ADR NNNN — decision in one phrase

* **Status:** Accepted (inferred from the code)
* **Date:** YYYY-MM-DD (commit that introduced `path/to/MainFile.java`)

## Context

The problem and the forces in play, with inline `file:line` citations for the
current state. What breaks if the choice is not made.

## Decision

The choice, in one affirmative sentence, and what it implies in code. Inline
citations for the mechanism.

## Consequences

What now holds, what got harder, the risks. A *Risk* item for anything the code
makes fragile, with its citation.

## Points of application

The files where the decision lives. Each line is a `file:line` citation with
what it shows. This section closes the document.
```

Numbering is chronological by the date above. One decision per record: a
mechanism with two independent switches gets two records, or one record that
says the switches are coupled and why that is a consequence.

## Status values

Retroactive records use `Accepted (inferred from the code)`. Add `Deprecated`
when the code shows the decision being retired (a second mechanism alongside the
first, with the old one still wired), and name both in the consequences. Do not
invent `Proposed`: a retroactive record is never a proposal.

## What earns a record

Look for a choice that is expensive to undo and invisible from the surface:

- A pattern the whole codebase follows (a naming convention for integrations, a
  way batches call themselves back, a way configuration is injected).
- A switch, a flag, or a boundary that decides behavior per environment.
- A persistence or audit choice, and any schema-management choice at boot.
- A publish or deployment pipeline shape, especially two-system or
  config-injected-at-publish.
- Anything a reviewer would call odd and a maintainer would explain in one
  sentence.

What does not: a plain framework default, a library choice with no local
mechanism, a detail a chapter already explains with citations.

## Cross-links

An ADR that a chapter describes links to the chapter anchor, and the chapter's
warning or rules section links to the ADR. The ADR index carries the title, the
date, and the main file, so a reader can see coverage at a glance.
