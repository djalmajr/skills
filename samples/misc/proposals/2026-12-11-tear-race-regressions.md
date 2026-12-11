---
status: open
reviewed: 2026-12-11
resolution: "Pending: adopt Tear for order and timing regressions next to the native runner, starting with one real confirmed race."
---

# Use Tear for order and timing regressions in ux-flows and agile-tdd

## Problem

`ux-flows` turns each confirmed finding into a deterministic regression test in the project's native runner (Playwright or e2e) and requires one worker and no retries, so that a red result means a defect rather than variance. Some UI defects depend on the order in which things arrive rather than on the steps: cancelling while a submit is in flight, an older search response replacing a newer one, or a message shown twice when a fetch response and a server-sent event cross. A Playwright test for these cases passes or fails depending on timing. This conflicts with the "no variance" rule and leaves the card without a reliable proof.

`agile-tdd` (`references/by-project-type.md`) already asks for race and schedule exploration in the concurrent archetype and fault injection for async I/O in the UI layer, but names no tool that drives a real page under a controlled order.

## Candidate

[Tear](https://github.com/anomalyco/tear) (MIT, `@anomaly/tear` and `@anomaly/tear-browser`, v0.3.1) is a deterministic simulation and model-based testing toolkit. Its browser adapter runs the real page in headless Chromium through Playwright, with Tear's clock, timers, seeded randomness and an in-band network. It tries many delivery orders, shrinks a failure to the shortest sequence of steps, and prints a `tpbt1_…` token that replays the same failure on any machine. `tear view --video` exports the recorded screens.

Tear complements Playwright; it does not replace it. Tear's own guide says that a click sequence with no concurrency in it is ordinary end-to-end testing, and that Playwright should be used directly for it. Tear also cannot run against a live development or staging server: it serves the page's files, stands in for the backend and external services, and fails the step on any undeclared request. Chromium is the only browser, with UTC and `en-US` fixed.

## Evidence (2026-12-11, Linux)

- `npx -y @anomaly/tear@0.3.1 init shop`: `--plant-bug` found the bug and shrank it to 2 steps with a replay token; the fixed build passed 200 of 200 runs.
- `examples/component-app` from the v0.3.1 tag, with the workspace dependencies switched to the npm `^0.3.1` packages: `tests/modal.tear.tsx --plant-bug --runs 200` found the `cancel-race` bug in run 56 and shrank it to 7 steps (open, title, next, owner, submit, cancel, late response). The replay token reproduced the same failure. The fixed component passed 50 of 50 runs.
- Setup cost: the browser adapter pins `playwright-core` 1.62.1. Its Chromium headless shell had to be installed once (`npx playwright-core install chromium-headless-shell`). With only 20 runs the modal bug was not found; the example's own command uses 200.

## Proposed change

1. **ux-flows, "Reproducing a finding" (`references/e2e-exploration.md`):** when a confirmed finding depends on order or timing (a late response, a debounce, a push update crossing a request, a timer between two requests), write the reproduction as a Tear component test (`*.tear.tsx`) or a Tear system test (`*.system.ts`) instead of a Playwright test. The test asserts the correct behavior in `check`. The card carries the replay token and, when useful, the `tear view --video` export. Keep the `<flow-id>: <criterion> [finding <n>]` title convention so the coverage audit still matches it. Everything else stays in the native runner.
2. **ux-flows configuration:** accept `tear` as an optional additional regression runner (for example `ux.regression.races: "tear"`) next to `playwright` or `e2e`. `/ux-flows doctor` then reports a missing `tear` CLI or Chromium as a suggestion, never as a failure of the other modes.
3. **agile-tdd (`references/by-project-type.md`):** name Tear in the UI layer (stateful components with debounces, async search, optimistic submit) and in the concurrent archetype (client and server messages crossing), with Tear's rule of thumb: pick the lightest layer that exercises the risk, and use unit tests or Playwright when there is no ordering in the behavior.
4. **VALIDATION.md template:** no new row; Tear runs under the existing "Other (property-based, fuzzing, visual, performance)" layer, gated per change for the tests that pin a fixed race and at release for longer searches (`--runs` in the hundreds).

## Risks and limits

- The project was created on 2026-12-10 and is at v0.3.1; its API can change. Pin the version in the consumer project and in any template.
- Each test needs a small model of the component or system (actions, what to read from the page, what must stay true). This is more work than a Playwright test, so it pays off only for order and timing defects.
- Finding a race can take hundreds of runs. Keep long searches out of the pre-commit gate.

## Validation before applying

Apply the change only after one real consumer project confirms a race found by a `ux-flows` exploration, reproduces it with Tear, fixes it, and keeps the Tear test in CI. Record that project, the test, and the replay token here, then set `status: applied`.
