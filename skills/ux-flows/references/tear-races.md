# Order and timing regressions with Tear

Some confirmed findings depend on the order in which things arrive, not on the steps: a cancel while a submit is in flight, an older search response replacing a newer one, a message shown twice when a fetch response and a server-sent event cross, a timer firing between two requests. A Playwright test for these passes or fails with timing, which breaks the "no variance" rule of a reproduction. Write these reproductions with [Tear](https://github.com/anomalyco/tear) instead. Everything else stays in the project's native runner (`ux.regression`).

Tear complements the native runner; it does not replace it. A click sequence with no ordering in it is an ordinary end-to-end test.

## Read the current API first

Tear changes quickly. Do not write a test from remembered API: before each test, read the guide that matches the version the project has installed.

- Installed in the project: `node_modules/@anomaly/tear/skills/tear/SKILL.md`, or `npx tear skill`.
- Not installed yet: `npx -y @anomaly/tear skill` prints the current guide.
- The guide does not cover browser tests in depth. For the shape of a test, read the repository's book and examples **at the tag of the installed version**: `web/book/src/content/docs/mbt/browser.mdx`, `components.mdx` and `systems.mdx` (system tests: `browser()` with `js()` nodes, links, `env.advance`, the server clock), and `examples/component-app` and `examples/browser-chat`.

Add `@anomaly/tear` and `@anomaly/tear-browser` as development dependencies; generate the lockfile with the package manager version CI uses, so CI stays on the same Tear.

**Install the right Chromium.** The browser adapter pins its own `playwright-core`, which can differ from the project's Playwright. Running `npx playwright-core install chromium-headless-shell` without a version installs the project's build, and the test then fails to launch. Read the version `@anomaly/tear-browser` pins in its `package.json` and install with it, `npx playwright-core@<that version> install chromium-headless-shell`, and keep that as a script (for example `test:tear:install`).

## Pick the shape

| The race lives in | Write |
|---|---|
| One stateful component (debounce, async search, focus trap, optimistic submit) | A component test, `*.tear.tsx`: the real component mounted in the browser, with stand-in services for its requests |
| A page and its backend, or several apps exchanging messages | A system test, `*.system.ts`: the page as a `browser()` node and the server as another node, with Tear as their network and clock |

The test lists the actions a user can take now (read from the page), performs one at a time, and asserts the **correct** behavior in `check` after every step. Keep state only where it is the oracle, such as the newest search sent or the notes the page should show. Give the search real choices: at every step offer at least two (which request answers first, a repeat, an error, when the clock advances). With one action per phase, hundreds of runs repeat the same sequence.

### Making a real app testable

These came up when adopting Tear in real projects (React, and Angular served as a system test):

- **Runtime:** check what the installed guide requires to run the tests; `@anomaly/tear` does not bring its own runtime, and one project needed Bun installed.
- **Prove the setup first.** Before the real race, make a minimal test green on the original code, red with a defect planted in a copy, and green again after reverting.
- **API on the same origin or baked into the build** (`/v1`, `localhost:8080`): Tear serves the page's origin as files. Rewrite `fetch` and XHR to the stand-in service's URL in `initScript`, which runs before `document.head` exists.
- **Assets from an external CDN** (a design system stylesheet) are refused as undeclared traffic. Remove them from the copy of the build the test serves, never from the source.
- **Stale build:** a test against an old build passes for the wrong reason. Rebuild before the run, or make the gate refuse a build older than the source.
- **Offer only actions the page allows:** a control that starts disabled, or a full-screen loading overlay that intercepts the pointer, makes an early action time out. Offer the action only when the snapshot shows it is possible; if you move an overlay out of the way, say so in the review, since it may hide real behavior.
- **Browser hosts do not take `concurrency`;** the search explores orders between steps.
- **`reply()` does not run before the `check` of an `env/advance` step:** read counts from the page (the snapshot) rather than from state that `reply()` updates.

## From finding to pinned regression

1. Write the test so it fails while the defect is present. Run the search until it finds the failure; the shrunk output is the minimal sequence of steps.
2. Keep the proof in the project, not in the tracker: pin the replay token (`tpbt1_…`) in the test or in the regression gate, and write how to run it (install, the test, the replay, the long search) in a README next to the test. Do not paste replay commands or run instructions into card comments or issues.
3. Keep the regression title convention: the test name starts with the flow `id`, `<flow-id>: <criterion> [finding <n>]`. That title and the pinned case are what link the finding to its card and to the coverage audit.
4. After the fix, the same test passes. On the fixed code the replay can end as `stale token` instead of passing: the cancelled request no longer becomes a choice, so the recorded path does not exist. Let the gate accept a pass or `stale` and fail on any other error, but a `stale` result proves nothing by itself: an old token also ends `stale` after the test or the model changes, and then it no longer protects the case. Keep the negative control runnable, so the token can be checked against the planted defect, and regenerate it when the model changes.
5. If the defect was already fixed when you wrote the test, prove the test with a negative control: plant the defect back in a copy, show the red, and restore.
6. One token per defect: when the fix has several parts (for example cancelling the old request and recovering from an error), plant each one back separately, pin one token per planted defect, and write in the README how to regenerate each.

## Gates

Heavy work belongs in CI by default, but the developer decides. `ux.races.heavyRuns` in `skills.config.json` records the choice: `ci` (the default and the recommendation) or `local`. When it is missing, recommend CI, ask once, and record the answer.

- **Per change:** the pinned replay of each fixed race and a short run (tens of runs). In the first projects this took 20 to 60 seconds, so it can run on the developer's machine either way.
- **Heavy searches,** out of the fast gate: hundreds of runs or a controlled schedule (`--runs 200`, `--schedule pct`). With `ci`, they run in CI on a schedule, nightly, or at release. With `local`, they run on the developer's machine before a release. A race can need many runs before it shows; Tear's own browser examples search with `--runs 200`.
- When the screens help a reviewer, record a run locally (`--record <dir>`, then `tear view <dir> --video <file>.mp4`) and keep it with the project's local evidence, not in the tracker.

## Limits

- The page does not run against a live development or staging server. Tear serves the page's files, stands in for the backend and external services, and fails the step on any undeclared request.
- Chromium only, with timezone `UTC` and locale `en-US` fixed. Service workers are blocked.
- A web view inside a native app (Tauri, Electron, a Rust or Swift host): Tear models the page and JavaScript services, not the native host. Only the interface enters the test, with the bridge to the host replaced by stand-in services; races inside the host stay with its own tests.
- Frameworks: component tests document React, Preact, Vue, Svelte, and plain DOM, with Bun, Vite, or a custom build command. Angular is not documented upstream but works as a system test: serve its built app with `browser({ dir, spa: true })` and replace the API with a stand-in service. Prove the setup with a planted bug before relying on it.
- Each test needs a small model of the component or system. It pays off for order and timing defects, not for flows without concurrency.
