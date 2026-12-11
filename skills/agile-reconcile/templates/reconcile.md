# Scope Reconciliation: <Cycle>

**Reference scope:** <sprint / milestone / epic / label> — source: <document or tracker query>
**Period:** <start> to <end> (refs: <base ref> → <head ref>)
**Repositories:** <list>

## Summary

| Group | Items | With card | Without card |
|---|---|---|---|
| Planned | | | |
| Planned without change | | | |
| Found, not fixed | | | |
| Consequence of the plan | | | |
| Added value outside the scope | | | |
| Pending on third parties | | | |
| Open business decisions | | | |
| **Total** | | | |

Key points (three lines at most): what the cycle delivered beyond the plan, and what still has no card.

## Planned

| Item | Origin | Repository | Change | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|---|
| | planned / added during the cycle (source: <decision or card>) | | | | | merged / in review / in progress |

### Planned without change

Planned items with no commit or merge request in the period.

| Item | Scope source | Card(s) | Where it went (next cycle, dropped, waiting on <what>, accepted in this cycle: code in <version or commit>) |
|---|---|---|---|

## Consequence of the plan

### QA returns

| Item | Repository | Planned item and the acceptance it failed | How it was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|---|

### Regressions

| Item | Repository | What the plan broke and how it was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

## Added value outside the scope

### Pre-existing product defects

| Item | Repository | What was fixed | Proof it predates the cycle | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|---|

### Security

| Item | Repository | What was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

### Quality and tests

| Item | Repository | What was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

### Operations and CI

| Item | Repository | What was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

### Documentation

| Item | Repository | What was fixed | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

### Validation infrastructure

| Item | Repository | What was built | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

### Technical debt

| Item | Repository | What was paid | MR / commit | Card(s) | Status |
|---|---|---|---|---|---|

## Work in flight

| Item | Repository | Branch / worktree | Group | Card(s) | Next step |
|---|---|---|---|---|---|

## Pending on third parties

| Finding | Owner | What they need to do | Reference | Card(s) |
|---|---|---|---|---|

## Open business decisions

| Question | Who decides | What it blocks or shapes | Where it was raised | Card(s) |
|---|---|---|---|---|

## Found, not fixed

Defects found in the period that stay open.

| Defect | Repository | Impact | Where it was found | Card(s) |
|---|---|---|---|---|

## Tracker hygiene

### Items without card (proposed)

| Item | Proposed title | Proposed description | Repository | Labels |
|---|---|---|---|---|

### Cards claimed as done without a change

| Card | Claimed status | What is missing |
|---|---|---|

### Desirable cards left out (open, outside the scope, untouched)

| Card | Title | Why it matters |
|---|---|---|

## Ruled out

- What was checked and left out of the tables, and why.

## Open questions

- Decisions this reconciliation could not make.
