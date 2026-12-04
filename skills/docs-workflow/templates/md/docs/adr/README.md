# Order System — Architecture decision records

State: a photograph of the code at commit `0000000` (date of the commit:
YYYY-MM-DD).

Note: these ADRs record decisions *observed* in the code, the configuration, and
the CI of this repository. The repository holds no record of a formal ADR
process — what is stated here is the absence of local evidence, not the team's
history; the text describes what is implemented, not an interviewed intention.
Where the code does not show the reason, the document says the motivation is
unknown.

Format: MADR-light — title, `Status`, `Date`, `Context`, `Decision`,
`Consequences`, and `Points of application`, which closes the document. The
`path:line` sources sit inline, in parentheses or in the points-of-application
list: this is the exception the writing guide registers for `adr/`, because a
decision record is read with its evidence beside the claim. Code identifiers in
backticks.

The dates come from
`git log --diff-filter=A --format=%ad --date=short -- <main file>`: the date of
the commit that introduced the main file each ADR names, not necessarily the
date each cited line was written.

Model for a new ADR (`NNNN` is the next number in date order):

```
# ADR 00NN — Title of the decision

* *Status:* Accepted (inferred from the code)
* *Date:* YYYY-MM-DD (commit that introduced the main file)

## Context
The problem and the forces in play, with inline `path:line` citations for the
current state.

## Decision
The choice, in one affirmative sentence, and what it implies in code.

## Consequences
What now holds, what got harder, the risks.

## Points of application
The files where the decision lives, each line with the `path:line` citation that
sustains it, inline (the exception the guide registers for `adr/`).
```

| ADR | Title | Date | Main file |
|---|---|---|---|
| [0001](0001-order-numbers-come-from-the-repository.md) | Order numbers come from the stored maximum, not from a database sequence | YYYY-MM-DD | `sample-src/main/java/com/example/orders/service/OrderService.java` |
