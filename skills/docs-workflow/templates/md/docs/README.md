# Order System — Documentation

This book was written for people arriving at the project. It explains why each
part of the order system exists, how it works in practice, and which rules
hold, always with a concrete example. Code references sit in footnotes: the
text reads without them.

> [!TIP]
> Start with Part I, `business/00-why-this-system-exists.md`, even when your
> interest is technical. It carries the context, one full example, and the
> glossary the rest of the book uses.

| Track | What it covers |
|---|---|
| [Part I — Business](business/_index.md) | Why the system exists, how an order is placed, which rules apply. |
| [Part II — Developers](developers/_index.md) | Architecture, the REST surface, and the rules the code enforces. |
| [Part III — Operations](operations/_index.md) | Environments, configuration, and what to look at first when something fails. |
| [Index](INDEX.md) · [Writing guide](guide.md) · [ADRs](adr/README.md) | The chapter list; how to write in this documentation; the decisions observed in the code. |

> [!TIP]
> Source of truth: **the code** (last word) -> *this documentation*. Odd, dead,
> or self-contradictory code is recorded in the chapter that covers it, in a
> warning block with the evidence. The `path:line` citations age with the code:
> run `sh docs/tools/verificar.sh` after any change.

## Path shortcuts

Citations write long package roots as prefixes, the same mechanism the
AsciiDoc variant spells `{NAME}`. The checkers resolve them from the conf's
`ATTRS` in `tools/docs-workflow.conf`; this table is what the reader sees:

| Name | Expands to |
|---|---|
| `{src}` | `sample-src/main/java/com/example/orders` |
| `{res}` | `sample-src/main/resources` |

A Markdown tree has no includes: this master links the three parts instead of
assembling one document, and each part index links its chapters in reading
order.
