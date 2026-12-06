# product-interview

Run an exhaustive requirements interview with the client or product owner and close the details of a product, feature, module, or fix into a scope the client can confirm. The interview produces the confirmed scope and the commercial artifacts derivable from it; it does not plan or implement the work.

## When to use

- The work is worth specifying: a product, feature, module, or fix whose rules, exceptions, data, integrations, or acceptance are still open.
- You need a scope a client can validate before designing, planning, or estimating.
- Another skill needs confirmed requirements: planning (`agile-intake`, `agile-roadmap`, `agile-epic`, `agile-story`), design (`agile-design`), or an estimation/pricing skill.

Use `agile-intake` instead when the problem is still vague and the first need is deciding the next artifact in the agile flow; the two chain well: interview first, then intake.

## How to use

```text
/product-interview <product, feature, or fix>
```

The agent works in rounds: it maps the decisions, asks the questions whose prerequisites are settled (one central question when choices chain, short rounds for independent ones), verifies facts itself, and records rules, terms, and decisions in the artifact as they happen. Pricing starts from real operation facts (team per role, channels with dedicated staff, volume, tooling, legacy — source and date each) that outrank roleplay premises; their absence blocks pricing. The interview ends with a summary the client validates and, when authorized, hands it to the next skill. When the client or owner opts to approve recommendations automatically, the skill runs in YOLO mode and records each recommendation as a delegated decision flagged for review.

## Deliverables

The confirmed scope, saved in the project's plans directory (e.g., `planning/<initiative>/requirements.md`, or the project's agreed source), updated during the interview: rules, deliveries per phase, observable acceptance, assumptions with origin, dependencies with owner, and open points with impact.

The commercial model uses the function point as the commercial unit (FP × R$/FP anchor, a project parameter), an internal complexity scale 2–21 that the client document never names, descriptive packages Básico/Completo (Completo a superset of Básico, shown with its total FP), adjustments on demand with a P/M/G porte table in place of a mandatory monthly, and a monthly-releases schedule. When no estimation skill exists, the skill fills the skeleton with this model; client-facing premises are the client's business facts ("we assumed X; if not X, then Y"), and the client document is written in the client's language at lay-reader level, self-explanatory, with reference tables in Anexos cited by footnote.

At closing the skill also suggests the artifacts derivable from it — trajectory roadmap and epics/stories via the skills that own them, the item-by-item quote skeleton (`templates/quote-skeleton.md`), the client proposal (`templates/client-proposal.md`), and prototyping of journeys/states via `agile-design`; the closing asks the proposal output format (Markdown + mermaid, AsciiDoc master → .docx via pandoc, PDF, HTML, other) because it affects chart support and export, with the toolchain documented per format in `references/output-toolchain.md`.

## Approach

The questioning mechanism (decision map, frontier of settled questions, rounds with recommendations) follows Matt Pocock's [grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) skill, and the term-recording discipline follows [domain-modeling](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md). Both are MIT licensed; this skill adapts them from stress-testing the user's own plan to interviewing a client about product requirements.

## Install

```bash
bunx skills add djalmajr/skills --skill product-interview -g
```