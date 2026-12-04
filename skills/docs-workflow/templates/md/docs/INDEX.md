# Order System — Index of chapters and anchors

The documentation was written from the code at commit `0000000` (date of the
commit: YYYY-MM-DD). Update this page when you add or renumber a chapter.
The master document, `README.md`, links the three parts, and each part index
links its chapters in reading order.

Each entry names the anchor the chapter defines (an explicit `<a id=…>` so the
anchor survives title rewording and format conversion), which is what other
chapters use to refer to it.

## Part I — business/

* `business/00-why-this-system-exists.md` — [00 — Why this system exists](business/00-why-this-system-exists.md#biz-why-it-exists). Context, one full example, glossary.

## Part II — developers/

* `developers/01-architecture.md` — [01 — Architecture](developers/01-architecture.md#dev-architecture). The classes that carry the rules, and where each rule lives.

## Part III — operations/

* `operations/01-environments-and-configuration.md` — [01 — Environments and configuration](operations/01-environments-and-configuration.md#ops-environments). What is set where, and what to read first when an order is rejected.

## Architecture records — adr/

* [ADR index](adr/README.md) — decisions observed in the code, with dates and
  the main file each one names.

## Pending

No file yet; the part indexes list these until they are written, and the lint
fails the day one appears without its index entry being moved out of Pending.

* `developers/02-rest-surface.md` — the REST surface and its conventions.
* `operations/02-troubleshooting.md` — failures and where to look.
