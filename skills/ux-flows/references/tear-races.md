# Order and timing regressions with Tear

Some confirmed findings depend on the order in which things arrive, not on the steps: a cancel while a submit is in flight, an older search response replacing a newer one, a message shown twice when a fetch response and a server-sent event cross, a timer firing between two requests. A Playwright test for these passes or fails with timing, which breaks the "no variance" rule of a reproduction. Write these reproductions with [Tear](https://github.com/anomalyco/tear) instead. Everything else stays in the project's native runner (`ux.regression`).

Tear complements the native runner; it does not replace it. A click sequence with no ordering in it is an ordinary end-to-end test.

## Read the current API first

Tear changes quickly. Do not write a test from remembered API: before each test, read the guide that matches the version the project has installed.

- Installed in the project: `node_modules/@anomaly/tear/skills/tear/SKILL.md`, or `npx tear skill`.
- Not installed yet: `npx -y @anomaly/tear skill` prints the current guide; the browser chapter is in the repository's book (`web/book/src/content/docs/mbt/browser.mdx` and `components.mdx`).

Add `@anomaly/tear` and `@anomaly/tear-browser` as development dependencies; the lockfile keeps CI on the same version. The browser adapter drives a headless Chromium through its own pinned `playwright-core`: install that build once with `npx playwright-core install chromium-headless-shell` from the project.

## Pick the shape

| The race lives in | Write |
|---|---|
| One stateful component (debounce, async search, focus trap, optimistic submit) | A component test, `*.tear.tsx`: the real component mounted in the browser, with stand-in services for its requests |
| A page and its backend, or several apps exchanging messages | A system test, `*.system.ts`: the page as a `browser()` node and the server as another node, with Tear as their network and clock |

The test lists the actions a user can take now (read from the page), performs one at a time, and asserts the **correct** behavior in `check` after every step. Keep state only where it is the oracle, such as the newest search sent or the notes the page should show.

## From finding to card

1. Write the test so it fails while the defect is present. Run the search until it finds the failure; the shrunk output is the minimal sequence of steps.
2. Copy the replay command Tear prints (`tear test <file> --test <name> --replay tpbt1_…`) into the card as the proof. When the screens help, add the recording: the same command with `--record <dir>`, then `tear view <dir> --video <file>.mp4` (browser nodes record their screens; other hosts record steps only).
3. Keep the regression title convention: the test name starts with the flow `id`, `<flow-id>: <criterion> [finding <n>]`, so the coverage audit still matches it.
4. After the fix, the same test passes. Keep the replay token as a pinned case in the test or the regression suite.

## Gates

- **Per change:** the pinned replay of each fixed race and a short run (tens of runs). These are fast and deterministic.
- **Out of the fast gate:** searches with hundreds of runs or a controlled schedule (`--runs 200`, `--schedule pct`) belong in CI on a schedule, nightly, or at release. A race can need many runs before it shows; Tear's own browser examples search with `--runs 200`.

## Limits

- The page does not run against a live development or staging server. Tear serves the page's files, stands in for the backend and external services, and fails the step on any undeclared request.
- Chromium only, with timezone `UTC` and locale `en-US` fixed. Service workers are blocked.
- A web view inside a native app (Tauri, Electron, a Rust or Swift host): Tear models the page and JavaScript services, not the native host. Only the interface enters the test, with the bridge to the host replaced by stand-in services; races inside the host stay with its own tests.
- Frameworks: component tests document React, Preact, Vue, Svelte, and plain DOM, with Bun, Vite, or a custom build command. Another framework (Angular, for example) is not documented upstream: serve its built app as a system test (`dir`, `spa: true`) or try a custom build, and prove the setup with a planted bug before relying on it.
- Each test needs a small model of the component or system. It pays off for order and timing defects, not for flows without concurrency.
