# Proposal — <product> for <client>

**Date:** <YYYY-MM-DD> · **Source scope:** <path to the confirmed scope> · **Status:** <draft / confirmed>

This document is the client-facing translation of the quote skeleton; effort and tier calculation stay in the skeleton, internal.

## Executive summary

<3-5 lines: what the product solves for the operation, the recommended scenario, the one-off investment and the monthly, the opening timeline, and one line on the increment options and roadmap.>

## How to read the prices

Read this block before the tables; it explains every column in everyday language:

- **Construction (AI):** the software itself, built with AI agents; the effort is compressed by a project parameter and shown transparently.
- **External adjustments:** provider homologation, acceptance, training — human effort, never compressed.
- **Package price:** total hours × the project rate, rounded to a market entry point; paid once (Model 1, the package becomes yours) or financed (Model 2, a license to use).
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

Payment variants of the same quoted price — no new calculation. Principle: the source code follows every contracted model (use, modify, self-host — non-exclusive); financing is the cheap exception. All models are non-exclusive.

- **Model 1 — perpetual license + monthly:** one-off payment of the package price; perpetual, non-exclusive license **with the source code** (use, modify, self-host); the recurring monthly keeps regulatory validity and integrations current.
- **Model 2 — non-exclusive financing (lower total, the cheap exception):** down payment (<down payment % parameter>) + up to <installments count> monthly installments with support included; total <ratio parameter> of Model 1 — the only model whose source code is not delivered during the term; at term end the client continues with a support-only monthly, ends, or buys out (Model 2B); combinable per package.
- **Model 2B — source-code buyout:** fee (<buyout % parameter>) at term end or proportional at any moment; delivers the source code (use, modify, self-host) without exclusivity. The client sees the identity: financing % + buyout % = 100% of the base price — financing plus buyout is a single payment model.
- **No model includes exclusivity or a dedicated base:** dedicated development is quoted separately; explicitly declared as outside these models.

Worked example (project currency; every model shows its own numbers in the body, sums closing explicitly):

- Model 1: <currency> <base> one-off + <currency> <monthly>/month.
- Model 2: <currency> <financed total> = the ratio label of the base, closed by the installments: <currency> <down payment> (<down % of the financed total>) + <installments count> × <currency> <monthly installment> = <currency> <financed total>.
- Model 2B: <currency> <buyout fee> (<buyout % of the base>) delivers the code; <currency> <financed total> + <currency> <buyout> = <currency> <base> = 100%.

Percentages appear only as labels of these numbers, never as loose bases; identities between models stay visible as arithmetic.

Mandatory clauses in Models 2 and 2B:

- Data export in open format guaranteed, including on ending or default;
- Access suspension after default, with grace period and prior notice (<grace period parameter>);
- Explicit declaration that exclusivity never transfers — the code granted is non-exclusive;
- Percentages and terms are project parameters, never fixed in this document.

## Assumptions to revalidate

Roleplay or assumed premises (volume, legacy, channels) that, if wrong, move price or timeline, with the conditional scenario for each.