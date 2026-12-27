# Order and timing regressions with Tear

Some confirmed findings depend on the order in which things arrive, not on the steps: a cancel while a submit is in flight, an older search response replacing a newer one, a message shown twice when a fetch response and a server-sent event cross, a timer firing between two requests. A Playwright test for these passes or fails with timing, which breaks the "no variance" rule of a reproduction. Write these reproductions with [Tear](https://github.com/anomalyco/tear) instead. Everything else stays in the project's native runner (`ux.regression`).

Tear complements the native runner; it does not replace it. A click sequence with no ordering in it is an ordinary end-to-end test.

The same applies when no browser is involved. A back-end race — two writers on one record, a retry that lands after its first attempt committed, a queue batch delivered twice, a timer firing against a confirmation still in flight — also passes or fails with timing in the native runner. This reference covers both sides: the browser pass below and the back-end recipe in [Back-end races](#back-end-races).

## Read the current API first

Tear changes quickly. Do not write a test from remembered API: before each test, read the guide that matches the version the project has installed.

- Installed in the project: `node_modules/@anomaly/tear/skills/tear/SKILL.md`, or `npx tear skill`.
- Not installed yet: `npx -y @anomaly/tear skill` prints the current guide.
- The guide does not cover browser tests in depth. For the shape of a test, read the repository's book and examples **at the tag of the installed version**: `web/book/src/content/docs/mbt/browser.mdx`, `components.mdx` and `systems.mdx` (system tests: `browser()` with `js()` nodes, links, `env.advance`, the server clock), and `examples/component-app` and `examples/browser-chat`. For the back end, the same guide's host table names `cloudflare()`, `js()` and `mysqlServer()`, and links `cloudflare.mdx`, `hosts.mdx` and `databases.mdx`.

Add `@anomaly/tear` as a development dependency, and `@anomaly/tear-browser` when a test runs a page or a component in the browser; generate the lockfile with the package manager version CI uses, so CI stays on the same Tear. For a Cloudflare back end add `@anomaly/tear-cloudflare` instead of (or besides) the browser adapter — with the `effect` peer it declares — and run it under Bun; plain JS/TS services and MySQL need no extra adapter package beyond `@anomaly/tear`. The `races` mode of `/qa-workflow doctor` asks only for `@anomaly/tear`. When the project has a page, or an app whose window shows one, a second line suggests `@anomaly/tear-browser` with the Chromium step. It is information, never an error, also when `races` is `required`.

**Install the right Chromium.** The browser adapter pins its own `playwright-core`, which can differ from the project's Playwright. Running `npx playwright-core install chromium-headless-shell` without a version installs the project's build, and the test then fails to launch. Read the version `@anomaly/tear-browser` pins in its `package.json` and install with it, `npx playwright-core@<that version> install chromium-headless-shell`, and keep that as a script (for example `test:tear:install`).

### Install Tear's agent skill

The guide above also ships as an agent skill in the `anomalyco/tear` repository. Install it so the coding agent finds Tear when a task asks for a property, model or race test:

- Per project: `npx skills add anomalyco/tear -s tear -y` writes `.agents/skills/tear/`, with a link at `.claude/skills/tear/`, and records the source in `skills-lock.json`.
- Per user: `npx skills add anomalyco/tear -s tear -g -a claude-code codex opencode pi -y` writes the `.agents/skills/tear` directory in the home directory, read by Codex, OpenCode and Pi, with a link for Claude Code. Update with `npx skills update`.

The `skills` CLI installs the repository's default branch, not the package version the project pins, and the two can differ: the branch can name generators, replay-token prefixes and host languages that the installed package does not have yet. Use the agent skill to choose the layer and the shape. For the API, the guide of the installed package (`npx tear skill`) wins.

### Upstream examples by shape

Read the example closest to the race **at the tag of the installed version** (`https://github.com/anomalyco/tear/tree/v<version>/examples/<name>`), instead of copying code into the project from memory or from this reference:

| Shape | Example |
|---|---|
| Browser component, stand-in services | `component-app` |
| Page with a JS backend as a system | `browser-chat` |
| Local host, first model test | `rare-path-ts`, `query-cache-ts` |
| Concurrent rounds (double claim, lost update) | `ledger` |
| Delayed or reordered delivery between a store and its replica | `replica-push-ts` |
| Processes racing over HTTP or WebSocket | `two-host-race`, `node-http-race` (real Node.js), `ws-race` |
| Cloudflare Worker with a Durable Object, D1 and a queue | `seat-booking` |
| Retries and backoff | `retry-backoff` |
| Statements against MySQL | `db-gates-ts` (gates on the app's pool), `mysql-host-ts` (Tear's own MySQL server) |
| External LLM service | `llm-chat` |
| Host written in Rust | `counter`, `stream-race` |

Example names change between versions: list the tag's `examples/` folder first.

## Pick the shape

| The race lives in | Write |
|---|---|
| One stateful component (debounce, async search, focus trap, optimistic submit) | A component test, `*.tear.tsx`: the real component mounted in the browser, with stand-in services for its requests |
| A page and its backend, or several apps exchanging messages | A system test, `*.system.ts`: the page as a `browser()` node and the server as another node, with Tear as their network and clock |
| A plain JS/TS service (handlers that `await` between reading and writing) | A model test, `*.tear.ts`, with the service as a `js()` node from `@anomaly/tear/host/js` — its own Bun or Node process, its network and timers through Tear |
| A Cloudflare Worker with Durable Objects, D1, KV or Queues | A model test with a `cloudflare()` host from `@anomaly/tear-cloudflare`, configured from the project's `wrangler.toml` (`wrangler` option) or its `main` module; the option reads TOML only: a project on `wrangler.jsonc` keeps a test-only `wrangler.toml` with the same `main` and bindings, or, when it binds only Durable Objects, passes `main` and `bindings` (KV, D1, Queues and `vars` come only from the TOML file) |
| Statements against a real MySQL deciding the order (lock waits, lost updates) | `mysqlServer()` from `@anomaly/tear/host/db`: real MySQL with each statement a choice point; its `setup` builds the template database (migrations, seed) once per host |
| A rule that holds for every input to one function (round-trips, idempotency-key normalization, merge invariants) | A property test with `@anomaly/tear/pbt` (`property(...)`/`propTest(...)`, plus the `/pbt/bun`, `/pbt/vitest`, `/pbt/jest` or `/pbt/node` adapter for the project's runner) — it runs in the project's own runner, not under `tear test` |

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

### Invariants that pass for the wrong reason

Each of these hid the race the test existed for, in a browser model test that was already green:

- **Count only what the action caused.** An invariant such as "a write triggers a refetch" must count only the requests that were not already open when the write was confirmed. A poll already in flight predates the write, answers with the old data, and satisfies a loose check.
- **An unreachable action passes vacuously.** If the run never reaches the action under test (the menu never opens, the delete is never offered), every invariant about it holds trivially. Assert reachability: in the settle after each action of the chain, the next control or request is present (the menu after opening it, the dialog after the click, the request after the confirmation).
- **Reachability, not step deadlines.** "X happens within N steps" raises false alarms on some seeds, because the search spends steps on other choices. Check reachability in the same settle, assert the whole chain once at `maxSteps`, and while a reply the chain needs is pending, stop offering choices that make no progress, so the backlog stays finite.
- **Exit animations under the virtual clock.** A component library's exit overlay (an inert layer kept during a transition) may never leave the hit test under Tear's clock and intercept coordinate clicks. Dispatching the click on the element (`el.click()`) still runs the real handler; record the deviation in the test's README, since it skips the hit test.

## Back-end races

A back-end race test pays off when the defect needs a particular interleaving of concurrent work, and a sequential test cannot reach it:

- **Concurrent writers on one record:** two requests, workers or jobs read the same row/object, `await`, then write — a lost update, or two claims on the same item.
- **Retries and timeouts:** a caller times out and retries while the first attempt is still running, or after it committed but before its reply arrived. Without idempotency, the effect happens twice.
- **Queues:** at-least-once delivery hands the same batch to the consumer twice; handling it must be idempotent.
- **Expiry versus confirmation:** a timer, alarm or TTL fires while a confirmation or write is in flight — the winner must be decided by the code, not by which request the scheduler happened to run first.
- **Idempotency as the invariant:** the same key submitted concurrently, retried, or redelivered produces one effect and convergent replies.

The first-pass shape is the same as the front end's: pick **one candidate race** (for example, two workers claiming the next item), write **a model with an invariant** (an item is claimed once; one effect per idempotency key; the final record equals one serial composition of the writes), **plant a defect that proves the test bites** (drop the re-read or the conditional write between the read and the write, in a copy), keep **the pinned replay token beside the test**, and keep **the long search outside the PR path** (see [Gates](#gates)).

Give the search real choices at every step: offer the racing action more than once (two different workers claiming, the same key submitted by two callers), a retry after a timeout, a queue redelivery, and advancing the clock past an expiry. With one action per phase, hundreds of runs repeat the same sequence. Where the host supports concurrent rounds, a round can hold both halves of the race; where it is a system of process hosts, the schedule search (`--schedule random|pct`) interleaves deliveries and statements instead.

What each host puts under test:

- **`cloudflare()`** (`@anomaly/tear-cloudflare`): the Worker and its Durable Objects as nodes, with D1, KV and Queues emulated. An action on the Worker is a request through its `fetch` (`{ method, path, headers, body }`); a queue's last acknowledged batch can be redelivered (`{ kind: "redeliver", queue }`), an isolate reset, or a scheduled (`cron`) invocation fired. `observe` reads a Durable Object's storage file, a KV namespace or D1 rows without waking the object — that snapshot is the oracle for expiry-versus-confirmation cases.
- **`js()`** (`@anomaly/tear/host/js`): a JS/TS app in its own Bun or Node process (`engine`), started from its entry module (`main`) or by the host's `start`, with `act`/`observe` bridging the model.
- **`mysqlServer()`** (`@anomaly/tear/host/db`): the real database behind gated connections, so statement order is a recorded choice. It needs a `mysqld` binary (its `binary` option, else `TEAR_MYSQLD`, else `mysqld` on `PATH`).
- **`pbt`** (`@anomaly/tear/pbt`): no host and no interleaving — properties over generated inputs, for the parts of a back-end rule that hold per input. A failing property saves its counterexample and replays with `PBT_REPLAY=tpbt1_…`; pin the minimal input with `.example([...])` once fixed.

Keep model state only where it is the oracle — idempotency keys already applied, the number of effects expected — never a shadow copy of the store. Assert in `check` the invariant the whole round must preserve, not which concurrent request won.

### A back end in another language

Tear ships host helpers for TypeScript, Rust, Swift and Kotlin, and property tests for the first three (`@anomaly/tear/pbt`, `tear-pbt`, `TearPBT`); check the installed guide, since later versions add languages. A service in another language (Go, Python, Java, …) has two paths:

- **A process host** (`tear test --host '<cmd>'`), a process that speaks Tear's JSON-lines host protocol (`reference/host-protocol.mdx` in the book). An adapter process can start the service and turn each action into a request. This gives sequences of actions, concurrent rounds, shrinking and a replay token. Time is Tear's: every step request (`open`, `act`, `choices`, `check`, …) carries Tear's clock (`nowNs`), but only code that reads that clock runs on it. A server binary keeps its own timers and wall clock unless the service takes an injected clock, and `--twice` reports the divergence. Use this path for races between processes: several instances, failover, admission under concurrent clients.
- **The language's own deterministic tools** for what lives inside one process: a virtual clock (in Go, `testing/synctest`), property tests (in Go, `testing/quick` or a property library) and native fuzzing for parsers. These are not Tear, but they follow the same rules here: a planted defect that the test catches, and a recorded seed or counterexample pinned as a regression.

Pick by where the race lives. The kinds of Tear test, one line each with where they work, are in [the kinds of test](kinds.md#tear). Queue deadlines and timers inside one service go to the virtual clock. Sequences across processes go to the process host, with timing kept out of the invariants unless the service reads Tear's clock.

## CI on Linux: the sandbox needs `unshare()`

As a fact of the current Tear build, not a policy: on Linux, Tear's full deterministic sandbox calls `unshare()` for the user, network and UTS namespaces before it starts the driver. A container with the default seccomp profile and no `CAP_SYS_ADMIN` — a common Kubernetes runner — answers `EPERM` to that call, and the run dies with `failed to spawn "bun": Operation not permitted` before any test runs.

Two ways out:

- Run on a runner whose seccomp profile allows `unshare` (the namespace calls the sandbox makes), so the full sandbox applies.
- Set `TEAR_DET=0`. The run then starts, the schedule search still explores orderings, and a pinned replay token still replays. What it gives up is the process-level sandbox around the driver: the namespaces and the rest of the deterministic wrapping that `tear det exec` applies. The variable is not described in the package's documentation, so treat the exact extent as unconfirmed for the installed version and prove the mode the same way as the test: with the variable set, the planted defect must still be found, and its pinned token must fail with the defect and pass without it. The `browser()` host keeps its page on the browser-level controls in either mode. This is a fallback for runners that cannot grant `unshare`, not the default: where the sandbox runs, keep it on.

## From finding to pinned regression

1. Write the test so it fails while the defect is present. Run the search until it finds the failure; the shrunk output is the minimal sequence of steps.
2. Keep the proof in the project, not in the tracker: pin the replay token (`tpbt1_…`) in the test or in the regression gate, and write how to run it (install, the test, the replay, the long search) in a README next to the test. Do not paste replay commands or run instructions into card comments or issues.
3. Keep the regression title convention: the test name starts with the flow `id`, `<flow-id>: <criterion> [finding <n>]`. That title and the pinned case are what link the finding to its card. The [map of the criteria](coverage.md#criteria-and-their-tests) links the test to its criterion: a row names the `id` of the Tear test, and `node tools/coverage/coverage.mjs criteria` checks that it is in the file.
4. After the fix, the same test passes. On the fixed code the replay can end as `stale token` instead of passing: the cancelled request no longer becomes a choice, so the recorded path does not exist. Let the gate accept a pass or `stale` and fail on any other error, but a `stale` result proves nothing by itself: an old token also ends `stale` after the test or the model changes, and then it no longer protects the case. Keep the negative control runnable, so the token can be checked against the planted defect, and regenerate it when the model changes.
5. If the defect was already fixed when you wrote the test, prove the test with a negative control: plant the defect back in a copy, show the red, and restore.
6. One token per defect: when the fix has several parts (for example cancelling the old request and recovering from an error), plant each one back separately, pin one token per planted defect, and write in the README how to regenerate each.

## Gates

Heavy work belongs in CI by default, but the developer decides. `ux.races.heavyRuns` in `skills.config.json` records the choice: `ci` (the default and the recommendation) or `local`. When it is missing, recommend CI, ask once, and record the answer.

- **Per change:** the pinned replay of each fixed race and a short run (tens of runs). In the first projects this took 20 to 60 seconds, so it can run on the developer's machine either way.
- **Heavy searches,** out of the fast gate: hundreds of runs or a controlled schedule (`--runs 200`, `--schedule pct`). With `ci`, they run in CI on a schedule, nightly, or at release. With `local`, they run on the developer's machine before a release. A race can need many runs before it shows; Tear's own browser examples search with `--runs 200`.
- When the screens help a reviewer, record a run locally (`--record <dir>`, then `tear view <dir> --video <file>.mp4`) and keep it with the project's local evidence, not in the tracker.
- On a Linux CI runner, check [CI on Linux](#ci-on-linux-the-sandbox-needs-unshare) first: a container that refuses `unshare()` fails before the first test, which reads as an infrastructure error, not a finding.

## Limits

- The page does not run against a live development or staging server. Tear serves the page's files, stands in for the backend and external services, and fails the step on any undeclared request.
- Chromium only, with timezone `UTC` and locale `en-US` fixed. Service workers are blocked.
- A web view inside a native app (Tauri, Electron, a Rust or Swift host): Tear models the page and JavaScript services, not the native host. Only the interface enters the test, with the bridge to the host replaced by stand-in services; races inside the host stay with its own tests.
- Frameworks: component tests document React, Preact, Vue, Svelte, and plain DOM, with Bun, Vite, or a custom build command. Angular is not documented upstream but works as a system test: serve its built app with `browser({ dir, spa: true })` and replace the API with a stand-in service. Prove the setup with a planted bug before relying on it.
- Back-end hosts emulate their platform; they are not the production platform. `cloudflare()` emulates Workers, Durable Objects, D1, KV and Queues, so a semantics the emulator does not model (a consistency edge of the real service) is not proven by a green run. `js()` only controls traffic and timers it can intercept in the host process, and `mysqlServer()` needs a local `mysqld`. The planted-defect control still applies: a back-end test that never went red proves nothing about the real interleaving.
- Each test needs a small model of the component or system. It pays off for order and timing defects, not for flows without concurrency.
