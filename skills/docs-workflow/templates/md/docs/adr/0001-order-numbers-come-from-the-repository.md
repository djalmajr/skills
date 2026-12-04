# ADR 0001 — Order numbers come from the stored maximum, not from a database sequence

* *Status:* Accepted (inferred from the code)
* *Date:* YYYY-MM-DD (commit that introduced
  `sample-src/main/java/com/example/orders/service/OrderService.java`)

## Context

Every accepted order carries a number that billing quotes, so the number has to
be assigned by the system and be hard to guess wrong. The codebase has a store it
already talks to, and no sequence table or database sequence appears anywhere in
the source: `grep -rniE 'sequence|identity' sample-src/main/java` run at the
documentation root returns no match. The repository gives the service one number
to work with, the highest stored one (`{src}/service/OrderService.java:37-38`).

## Decision

The service assigns each new order the highest stored number plus one, read at
the moment of creation (`{src}/service/OrderService.java:24`, where the new order
is built with `nextNumber()`, defined at `:37-38`). No database sequence, no
number generator, no allocation table.

## Consequences

* Numbers are consecutive by construction, so a gap in the printed list is
  evidence something was written and removed, not that the numbering skipped.
* The number is decided before the write (`{src}/service/OrderService.java:24-25`,
  the order is built and then saved), so two creations that read the maximum at
  the same instant compute the same number. The codebase has no lock, retry, or
  unique-index handling around that pair of lines, so concurrent creation is the
  risk this decision carries. *Motivation for the choice is unknown:* the code
  does not show why a plain maximum was preferred over a sequence.
* A caller that splits a rejected order into two gets the next two numbers in
  send order, which is what the business expects and what makes the sequence
  meaningful to report on.

## Points of application

* `{src}/service/OrderService.java:24` — the new order is built with
  `nextNumber()`.
* `{src}/service/OrderService.java:37-38` — `nextNumber()` returns the stored
  maximum plus one.
* `{src}/service/OrderService.java:25` — the save that follows the assignment,
  which is where two concurrent creations would collide.
