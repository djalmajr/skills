# Release <version>

**Date:** <release date>
**Range:** <previous tag> → <release tag, or release branch until the tag exists>
**Planned scope:** <sprint / milestone / epic / label> — source: <document or tracker query>
**Repositories:** <list>
**Also carries:** <earlier version tagged but never deployed, with a link to its record; or remove this line>

## Summary

| Section | Items |
|---|---|
| Planned scope | |
| Fixes to planned work | |
| Pre-existing defects found and fixed | |
| Technical and test improvements | |
| Impediments and pending on third parties | |
| Open business decisions | |

In two or three lines: what the version delivers, and what is still waiting on someone else.

## Planned scope

| Story | What it delivers | Card | MR / PR | Status |
|---|---|---|---|---|
| | | | all of the story's MRs / PRs | delivered / delivered with a caveat: <criterion> / delivered, accepted in this version (code in <version>) / partially delivered / moved to <version> / moved to the next cycle / moved, waiting on <what> / not delivered — add "added during the version (source)" when it applies |

## Fixes to planned work

Fixes to planned stories that did not pass acceptance (QA return), or to something the planned work broke (regression).

| Story | Origin | What was fixed | Card | MR / PR |
|---|---|---|---|---|
| | QA return / regression | | | |

## Pre-existing defects found and fixed

Defects that existed before this version and were found and fixed during it.

| Defect | What was fixed | Card | MR / PR |
|---|---|---|---|

## Technical and test improvements

| Area | What changed | Card | MR / PR |
|---|---|---|---|
| security / tests / CI and operations / documentation / validation infrastructure / technical debt | | | |

## Impediments and pending on third parties

| Item | Who it depends on | What is needed | Card | Reference |
|---|---|---|---|---|

## Open business decisions

| Question | Who decides | What it affects | Card | Reference |
|---|---|---|---|---|

<!-- Optional sections: keep only the ones chosen for this project. -->

## Known defects not fixed in this version

| Defect | Where it shows | Impact | Situation | Card |
|---|---|---|---|---|

## Evidence by layer

| Layer | Verdict | Evidence kind | Head tested | Date |
|---|---|---|---|---|
| | PASS / FAIL / NOT RUN / BLOCKED / N/A | real / simulated / fixture / manual | | |

<!-- Say it explicitly when no real test ran on the release head. -->

## Deployed environments

| Environment | Date | Evidence |
|---|---|---|

<!-- A tag is not a deploy: list only confirmed deploys. -->

## Notes

- Assumptions made while writing this record, if any.
- How the tracker's statuses or labels were mapped, and why the story count differs from the reconciliation's change-request count, when it does.
