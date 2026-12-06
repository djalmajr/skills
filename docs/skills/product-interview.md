# product-interview

Run an exhaustive requirements interview with the client or product owner and close the details of a product, feature, module, or fix into a scope the client can confirm. The interview produces the confirmed scope; it does not plan or implement the work.

## When to use

- The work is worth specifying: a product, feature, module, or fix whose rules, exceptions, data, integrations, or acceptance are still open.
- You need a scope a client can validate before designing, planning, or estimating.
- Another skill needs confirmed requirements: planning (`agile-intake`, `agile-roadmap`, `agile-epic`, `agile-story`), design (`agile-design`), or an estimation/pricing skill.

Use `agile-intake` instead when the problem is still vague and the first need is deciding the next artifact in the agile flow; the two chain well: interview first, then intake.

## How to use

```text
/product-interview <product, feature, or fix>
```

The agent works in rounds: it maps the decisions, asks the questions whose prerequisites are settled (one central question when choices chain, short rounds for independent ones), verifies facts itself, and records rules, terms, and decisions in the artifact as they happen. The interview ends with a summary the client validates — always in two cases, the first delivery (MVP) and the full mode — and, when authorized, hands the summary to the next skill. When the client or owner opts to approve recommendations automatically, the skill runs in YOLO mode and records each recommendation as a delegated decision flagged for review.

## Deliverables

The confirmed scope, saved in the project's plans directory (e.g., `planning/<initiative>/requirements.md`, or the project's agreed source), updated during the interview: rules, deliveries per phase, observable acceptance, assumptions with origin, dependencies with owner, and open points with impact. At closing the skill also suggests the artifacts derivable from it — trajectory roadmap and epics/stories via the skills that own them, an item-by-item quote skeleton (`templates/quote-skeleton.md`) when the deliverable is a product to sell or quote, and prototyping of journeys/states via `agile-design` when a visual anchor helps. When no estimation skill exists, the skill fills the skeleton with a default complexity model (S/M/L/XL tiers, effort per tier split into implementation — AI-compressed by a parameterizable factor — and external/human, never compressed, price = effort × configurable rate, monthly bands by license value, MPE sensitivity with rounded prices and financing as entry path), quoting both cases with the same model. Pricing is gated on real operation facts (team per role, channels with dedicated staff, volume, tooling, legacy — source and date each) that outrank roleplay premises; their absence blocks pricing. When the quote reaches a non-technical client, the client-facing translation ships in `templates/client-proposal.md` (value promise and price drivers per package, item-by-item enumeration, timeline narrative with mermaid Gantt as reference visualization, monthly fee explained, scenario totals, payment models as non-exclusive variants of the same price under one principle — the source code follows every model; financing is the cheap exception: one model without code during the term whose end paths are support-only monthly/ending or buyout delivering the code (financing + buyout = 100%, identity shown once, inside the model; no sub-models); exclusivity or dedicated base quoted separately — each with a worked numeric example whose sums close explicitly), keeping tiers and effort internal; client-facing premises are the client's business facts ("we assumed X; if not X, then Y", adjusted before signing) — never the provider's internal parameters — and the document closes stating that after signing nothing changes; the client-facing document is written in the client's language at lay-reader level, English only for terms lay readers know, and the jargon audit covers foreign words; the closing asks the proposal output format (Markdown + mermaid, AsciiDoc master → .docx via pandoc with mermaid hidden by conditional attribute, PDF, HTML, other) because it affects chart support and export, with the toolchain documented per format in `references/output-toolchain.md`.

## Approach

The questioning mechanism (decision map, frontier of settled questions, rounds with recommendations) follows Matt Pocock's [grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) skill, and the term-recording discipline follows [domain-modeling](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md). Both are MIT licensed; this skill adapts them from stress-testing the user's own plan to interviewing a client about product requirements.

## Install

```bash
bunx skills add djalmajr/skills --skill product-interview -g
```