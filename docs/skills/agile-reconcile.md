# agile-reconcile

Compares what a sprint, milestone, or initiative planned with what the team actually changed. Every commit or merge request of the period lands in one group — planned, consequence of the plan (QA returns and regressions), added value outside the scope, or pending on third parties — and is mapped to its tracker card. Business decisions still waiting on the client get their own list. Items without a card get a proposed title and description; nothing is created in the tracker without approval.

The point is to keep the history of the valuable work that happened outside the plan: a pre-existing defect fixed on the way, a vulnerable dependency upgraded, a flaky test made deterministic, a local stack that now validates every release. Without this record that work is either lost or mistaken for scope creep.

> In paths, `<planning-root>` stands for `planning/` or `.agents/plans/`, per the planning root rule in [`docs/conventions.md`](../conventions.md).

## When to use

- A cycle ended, before the sprint review
- A stakeholder asks what was done beyond the plan, or what has no card
- A long migration or refactor fixed things along the way
- Before planning the next cycle, to turn unmapped work into backlog items

## When NOT to use

- Progress of work in flight -- use `/agile-status`
- Scope drift of a single story -- use `/agile-status` (closure mode)
- Presenting results to stakeholders -- use `/agile-review` (it consumes this artifact)

## How to use

```
/agile-reconcile
```

Example: `/agile-reconcile milestone "Platform upgrade" across api, web and store`

## End-to-end example

A team spent a milestone upgrading a backend and three frontends. Along the way it fixed a purchase flow that never assigned the voucher, removed credentials committed in clear text, upgraded two dependencies with critical advisories and stabilized two flaky tests.

1. Invoke `/agile-reconcile` and name the milestone as the reference scope.
2. The skill reads the release branches against the main branches of each repository, the merge requests, and the tracker cards.
3. It classifies: the upgrades are *planned*; a serialization regression introduced by the new server and a planned screen that QA returned are *consequences*; the voucher, the credentials, the advisories and the flaky tests are *added value*; credential revocation is *pending on third parties*; whether expired vouchers can be reissued is an *open business decision*.
4. It maps each item to its card and proposes cards for the four that had none.
5. The artifact goes to `<planning-root>/<initiative>/reconcile-YYYY-MM-DD.md`, and its *added value* section feeds `/agile-review`.

## Related skills

- `/agile-status` -- progress and closure of planned work
- `/agile-review` -- presents deliveries, including the added value found here
- `/agile-sprint` -- plans the next cycle with the proposed cards
- `/agile-release` -- turns this artifact into the release record for the client
