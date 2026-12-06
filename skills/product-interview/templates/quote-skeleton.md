# Quote skeleton — <product>

**Status:** draft · **Date:** <YYYY-MM-DD> · **Source scope:** <path to the confirmed scope>

**Policy:** the full mode is the target; the MVP is its first slice — no disposable MVP and no rework between phases. Each row is an incremental price line, not a product alternative. This file stays internal; the client-facing text lives in `templates/client-proposal.md`.

## Real operation facts (block pricing)

The client's current operation as facts, not roleplay — each with source and date: team per role, channels in operation with dedicated staff, volume, current tooling, legacy. Without this block filled, the quote stays draft. Facts outrank interview premises; items affected by a correction are re-estimated and flagged.

## Rate and bands (project parameters)

- Hourly rate: <value + currency> — license price = effort × rate
- Compression factor (implementation effort with AI agents): <factor>
- Monthly support/maintenance bands by license value: <band 1: value/month> · <band 2> · <band 3>
- Payment-model parameters (all project parameters): down payment %, installments count, financing total ratio vs Model 1, buyout fee %, grace period; financing ratio + buyout fee = 100%

## Effort split (internal)

- Implementation hours: AI-agent work, compressed by the compression factor above.
- External hours: provider homologation, acceptance, training — never compressed.
- Per-package totals show the split; the client document shows period and deliveries (mermaid Gantt as reference visualization), not the calculation.

## Tier criteria and effort

| Tier | Criteria (objective) | Effort |
|---|---|---|
| S | Isolated flow, no external integration, few rules | 8-16h |
| M | Business rules and permissions, no regulated domain | 20-32h |
| L | External integrations or regulated domain (fiscal, health), moderate reversibility | 40-72h |
| XL | Regulated domain at scale, low reversibility, multi-party dependencies | 80h+ |

## Lines

| ID | Delivery | Observable outcome | Acceptance | Tier | Case (MVP / MVP+ / full) | Effort | Price | Dependencies |
|---|---|---|---|---|---|---|---|---|
| E1 | | | | | MVP | | | |
| E2 | | | | | MVP | | | |
| M1 | | | | | MVP+ | | | |

## Incremental lines (MVP+)

Contractable at opening or later; each is a slice decision, not a necessity.

## Assumptions and prerequisites

Owner-side prerequisites (licenses, certificates, hardware, homologation) and their impact on acceptance.

## Open points that move price

Open points from the confirmed scope that change effort or price, with conditional scenarios.

## Verification

- [ ] Every delivery in the confirmed scope has a line here
- [ ] Effort and price come from the tier table and the project rate (or stay empty when an estimation skill fills them)
- [ ] Per-package totals show the impl/ext split
- [ ] The case column matches the two-case policy (MVP = first slice of the full mode)
- [ ] Both cases quoted with the same model; the full mode by increment