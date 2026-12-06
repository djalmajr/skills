# Quote skeleton — <product>

**Status:** draft · **Date:** <YYYY-MM-DD> · **Source scope:** <path to the confirmed scope>

This file stays internal; the client-facing text lives in `templates/client-proposal.md`. Policy: the full mode is the target and Básico is its first slice — no disposable Básico and no rework between phases; Completo is a superset of Básico, never a sum.

## Parameters (project parameters)

- Function-point anchor: <value + currency>/FP — package price = FP × anchor; items moved between packages price at FP × anchor.
- Levels per item (internal weight): 2 · 3 · 5 · 8 · 13 · 21; mapping to tiers: S→2-3, M→5, L→8, XL→13-21.
- Adjustment portes (on demand, tied to the anchor): P (up to <FP> FP) <value> · M (up to <FP> FP) <value> · G (up to <FP> FP) <value>.
- Remote support included for <period parameter> after opening; schedule in monthly releases: Básico ~<N> months, Completo ~<M> months.
- Payment parameters: direct parcelamento down payment % and installments count; card installments = one-off purchase with the acquirer fee absorbed; gateway on the client account → the client's fee.

## Real operation facts (block pricing)

The client's current operation as facts, not roleplay — each with source and date: team per role, channels in operation with dedicated staff, volume, current tooling, legacy. Without this block filled, the quote stays draft. Facts outrank interview premises; items affected by a correction are re-estimated and flagged.

## Packages

| Item (module) | Level | FP | Price | Package |
|---|---|---|---|---|
| | | | | Básico |
| | | | | Completo |

- Package totals in FP: Completo shows the total (superset), with the Básico + expansions breakdown in parentheses.
- Implementation vs external effort is an internal planning split; hours never reach the client document.
- Multi-stage deliverables (e.g., POS) tier by scope: Básico = minimum operable; Completo = market tier.

## Verification

- [ ] Every delivery in the confirmed scope has a line here
- [ ] Package totals in FP; Completo shows the superset total
- [ ] Adjustment portes visible and confirmed at signing
- [ ] The client document carries no hours, no scale names, no épico/user story
- [ ] Payment forms named by mechanism, with worked examples whose sums close