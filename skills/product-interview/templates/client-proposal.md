# Proposal — <product> for <client>

**Date:** <YYYY-MM-DD> · **Source scope:** <path to the confirmed scope> · **Status:** <draft / confirmed>

This document is the client-facing translation of the quote skeleton; effort and tier calculation stay in the skeleton, internal. Write it in the client's language at lay-reader level (pt-BR projects: plain Brazilian Portuguese); English only for terms a lay reader knows (site, app, Pix, WhatsApp); technical acronyms explained at first occurrence or removed; the jargon audit also covers foreign words.

## Executive summary

<3-5 lines: what the product solves for the operation, the recommended scenario, the one-off investment and the monthly, the opening timeline, and one line on the increment options and roadmap.>

## How to read the prices

Read this block before the tables; it explains every column in everyday language:

- **Construction (AI):** the software itself, built with AI agents; shown transparently.
- **External adjustments:** provider homologation, acceptance, training — human effort, never compressed.
- **Package price:** the price of the hours above, rounded to a market entry point; paid once (Model 1, the package becomes yours) or financed (Model 2, a license to use). The internal formula (rate, compression factor) stays in the provider's skeleton.
- **Monthly:** separate and recurring; it keeps regulatory validity and integrations current.

Worked example:

> <package>: <X> h construction (AI) + <Y> h external adjustments = <total> h × <rate> ≈ <rounded package price>; monthly <band>/month.

## What each package solves

For each package (MVP, contracted MVP+, full mode), in business language: the value promise (what it solves for the client's operation) and the price drivers (third-party integrations, legal obligations, business rules — not screen counts).

## Package items (required block)

Each package declares its items — a package-level summary alone is not accepted. Enumerate per package:

| Item (family when grouped) | What it does for the client | Construction (AI) | External adjustments | Package price |
|---|---|---|---|---|

Rules:

- One row per item the client buys; group by family when the package is large.
- MVP+ packages also state, per item, when it makes sense for the client.
- Full-mode increments state what the increment includes and what it unlocks.
- Close each package with a total row (items, hours, price).
- Effort per item appears as price transparency; the tier calculation stays in the internal quote skeleton.

## Why this timeline

Phases with dependencies, external prerequisites running in parallel (sanitary license, fiscal certificate, provider homologation), and what can delay each phase.

## Why the monthly fee

The monthly fee maintains regulatory validity and integrations (fiscal provider, card, updates); it is not optional support.

## Totals per scenario

| Scenario | Meaning | Package price (one-off) | Monthly (recurring) |
|---|---|---|---|
| MVP | First slice that opens the operation | | |
| MVP + contracted MVP+ | Opening with the increment slices the client signs | | |
| Full mode | Permanent target, closed by increment without rework | | |

## Payment models

Payment variants of the same quoted price — no new calculation. Principle: the source code follows every contracted model (use, modify, self-host — non-exclusive); financing is the cheap exception. All models are non-exclusive. At most three models; outcome or payment variations are paths and parameters of the same model, never sub-models.

- **Model 1 — perpetual license + monthly:** one-off payment of the package price; perpetual, non-exclusive license **with the source code** (use, modify, self-host); the recurring monthly keeps regulatory validity and integrations current.
- **Model 2 — non-exclusive financing (lower total, the cheap exception):** down payment (<down payment % parameter>) + up to <installments count> monthly installments with support included; total <ratio parameter> of Model 1 — the only model whose source code is not delivered during the term. At term end, two paths: (a) continue with a support-only monthly or end — the code stays with the provider; (b) buyout of the remaining <buyout % parameter> delivers the source code (use, modify, self-host) without exclusivity. The identity financing + buyout = 100% = single model appears once, here.
- **Dedicated development (exclusivity or dedicated base):** quoted separately; explicitly declared as outside these models.

Worked example (project currency; every model shows its own numbers in the body, sums closing explicitly):

- Model 1: <currency> <base> one-off + <currency> <monthly>/month.
- Model 2: <currency> <financed total> = the ratio label of the base, closed by the installments: <currency> <down payment> (<down % of the financed total>) + <installments count> × <currency> <monthly installment> = <currency> <financed total>; the buyout of the remaining <currency> <buyout fee> (<buyout % of the base>) closes the sum: <currency> <financed total> + <currency> <buyout> = <currency> <base> = 100%.

Percentages appear only as labels of these numbers, never as loose bases; identities between models stay visible as arithmetic.

Mandatory clauses in Model 2:

- Data export in open format guaranteed, including on ending or default;
- Access suspension after default, with grace period and prior notice (<grace period parameter>);
- Explicit declaration that exclusivity never transfers — the code granted is non-exclusive;
- Percentages and terms are project parameters, never fixed in this document.

## Assumptions about your business

Facts of the client's business — volume, legacy, channels, team, tooling — each in the form "we assumed X; if not X, then Y (price/schedule adjustment before signing)". Never list the provider's internal parameters (hourly rate, compression factor) here: they grind the internal calculation, not the quoted price — the client confirms their business, not our math.

- Recurring monthly: fixed bands with values, fixed at signing.
- Third-party transitions (homologation, licenses): depend on third parties; a delay moves the date, not the price.

After signing, nothing changes: scope, price, and monthly are fixed; only pre-signing adjustments move them.