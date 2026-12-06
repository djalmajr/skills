# Proposal — <product> for <client>

**Version:** <N> — draft · **Date:** <YYYY-MM-DD> · **Source scope:** <path to the confirmed scope>

The internal revision history stays in the internal document; the client document carries only its simple state. This document is the client-facing translation of the quote skeleton; levels, points, FP and effort calculation stay in the skeleton, internal. Write it in the client's language at lay-reader level: simple terms, no jargon, no foreign words when the language has a common equivalent (the repo and internal guides stay in English); acronyms only when lay readers know them (site, app, Pix, WhatsApp) or with a plain explanation at first occurrence. Every text passes the test "would a lay pharmacy owner understand it first time?".

## Executive summary

<3-5 lines: what the product solves for the operation, the recommended package, the investment and the adjustment model, the opening timeline in monthly releases, one line on the roadmap.>

## How this proposal was built

The criteria behind the price, as answers to the client's question — never as reading instructions:

- Construction size and external size per item, in function points, by the levels table (Anexo B);
- Fixed price per package (FP × the project's anchor rate);
- Adjustments on demand by porte (Anexo C), confirmed at signing;
- Parameters confirmed at signing.

<worked example of one package: total FP × anchor = price; one adjustment example by porte. Sums close explicitly; percentages appear only as labels of numbers.>

## Packages

Presentation as a tree (level 1 package, level 2 module/option with price and FP, level 3 items). The Completo package is a superset of Básico — show its total FP and detail the breakdown in parentheses; never offer "Básico + Completo" as a sum.

- **Básico** — the minimum legal and operational opening · <total FP> · <price>:
  - Module / option — <price, FP>
    - item
- **Completo (tudo incluso)** — everything from Básico + expansions · <total FP = Básico + expansions> · <price>:
  - Module / option — <price, FP>
    - item

In regulated sectors Básico always includes the mandatory fiscal issuance; convenience items (orders by messaging app, accountant export, services, online payment) live in Completo. Moving an item between packages requires a per-item price (FP × anchor).

## Why this schedule

Monthly releases, not a single deadline: one release per month, the client tests and validates each one, and from the first operating release the package is already in operation while the additional releases continue. External prerequisites (sanitary license, fiscal certificate, provider homologation) run in parallel; a third-party delay moves the date, not the price.

## Updates and adjustments

No mandatory monthly: the client pays for updates and adjustments when they request it or when a legal rule changes and they authorize (porte table in Anexo C, confirmed at signing). Remote support is included for <support period parameter> after opening. If a compliance adjustment is refused, the system warns the risk and may stop issuing the affected document — decision and risk are the client's.

Why adjustments exist, in everyday language: the system issues fiscal documents and operates in a regulated sector; tax layouts change (sometimes without notice), certificates expire, regulator rules change, payment providers update their APIs; without updates the system stops issuing valid documents and the store falls out of compliance.

## Rework commitment

If something needs to be redone because of our decision or our error, the cost is ours — never an extra charge for you.

## Payment forms

Named by the real mechanism (who receives and when):

- **À vista** — baseline: Pix/transfer.
- **Parcelado no cartão** — the client pays the issuer in installments and the provider receives everything at once: for the provider it is a one-off purchase, with the same conditions as à vista (includes what is delivered, e.g., source code). Integrated card/acquirer: the provider absorbs the fee.
- **Parcelamento direto** — the provider receives over time (payment link or monthly Pix, no card): deliveries are conditional (e.g., source code on balance purchase). Down payment <parameter> + <installments> × <installment> — numeric example closing the sum. Gateway on the client's account: the provider's fee is the client's.

"Financing" only when a bank or lender is involved. Mandatory clauses in every form: data export in open format (including on ending or default); access suspension after default with grace period and prior notice; explicit declaration that exclusivity never transfers.

## Totals per scenario

| Scenario | Meaning | Package price |
|---|---|---|
| Básico | The minimum legal and operational opening | |
| Completo (superset of Básico) | Everything included, closed by monthly release | |

## Assumptions about your business

Facts of the client's business — volume, legacy, channels, team, tooling — each in the form "we assumed X; if not X, then Y (price/schedule adjustment before signing)". Never list the provider's internal parameters here: the client confirms their business, not our math.

After signing, nothing changes: scope, price, and adjustment portes are fixed; only pre-signing adjustments move them.

## Anexos

Cited in the body by numbered footnote.

### Anexo A — Hardware and prerequisites

### Anexo B — Levels of size

Levels 2 (very simple) · 3 (simple) · 5 (medium) · 8 (hard) · 13 (very hard) · 21 (complex — requires clarification and definitions before, or slicing). The sequence is not named in the body; the table speaks for itself. A level-21 item is never quoted in the dark.

### Anexo C — Porte of adjustments on demand

P / M / G table tied to the FP anchor (values are project parameters), confirmed at signing.