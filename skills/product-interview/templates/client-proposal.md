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

Payment variants of the same quoted price — no new calculation.

- **Model 1 — one-off license + monthly support:** the package becomes the client's asset once paid off; the monthly keeps regulatory validity and integrations current.
- **Model 2 — financing/leasing:** small down payment (<down payment % parameter> of the package license) + up to <installments count> monthly installments with support/maintenance included; ownership and IP stay with the provider (license to use, not ownership); at term end the client continues with a support-only monthly or ends; combinable per package.

Mandatory clauses in Model 2:

- Data export in open format guaranteed, including on ending or default;
- Access suspension after default, with grace period and prior notice (<grace period parameter>);
- Explicit declaration that the software stays with the provider;
- Percentages and terms are project parameters, never fixed in this document.

## Assumptions to revalidate

Roleplay or assumed premises (volume, legacy, channels) that, if wrong, move price or timeline, with the conditional scenario for each.