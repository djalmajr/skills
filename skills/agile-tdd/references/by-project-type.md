# Testing by project type

Pick `VALIDATION.md` layers by archetype. Most repos combine several (desktop app = UI + pure-logic core + native backend) — combine the sets. `SKILL.md`'s bar (observable behavior, named mutation, rejected shapes) applies to all; this guide adds which extra techniques pay.

## Identify by signals

- Pure inputs → deterministic outputs, often a public format: pure logic
- Crosses trust/process boundary (filesystem, network, IPC) or untrusted input: backend/boundary
- Renders DOM, props/events, conditional UI: UI layer
- Shared mutable state, threads/locks, long-running process, shipped binary: concurrent/desktop/CLI
- Mostly docs/templates/config around an external tool: docs/configuration/tool-wrapper

## 1. Pure logic (library, parser, converter)

- **High value:** property-based, differential vs reference implementation, official conformance suite (if the format has one), approval/golden, metamorphic relations, pinned regressions
- **Adversarial:** mutation (pays most here); fuzzing untrusted bytes
- **Overkill:** soak tests, end to end

## 2. Backend / API / boundary

- **High value:** contract tests syncing both sides; integration with the real dependency (database, HTTP, filesystem); security-boundary tests (path traversal, authorization, tenant/scope isolation)
- **Must fail a test:** removing validation, ignoring a scoping key, duplicating a delivery/webhook, dropping transaction/idempotency key
- **Add:** property-based on validators/canonicalizers; idempotency/ordering for retries/dedup; fuzzing deserializers
- **Overkill:** visual regression

## 3. UI layer

- **High value:** render tests on small-prop-surface components asserting DOM/accessibility state; one named mutation per conditional rule; extract small child/pure function when the host is too heavy to mount
- **Shared module state:** mount two instances to catch cross-instance coupling
- **Add:** fault injection (async I/O); E2E golden path only, asserting content
- **Order/timing races** (older response replacing newer, cancel during submit, push crossing response): Tear component test (`*.tear.tsx`) — real component in headless browser, controlled clock/network, many delivery orders, shrinks + replays failure from a token. Playwright for flows with no ordering
- **Avoid:** assertion-less "it renders", large snapshots, testing library internals

## 4. Concurrent core / desktop / CLI

- **High value:** stateful property-based tests (stores/state machines); race/schedule exploration (shared state behind locks); memory-safety tools (unsafe/FFI)
- **Cross-process/app races** (client↔server, workers↔store): Tear system test (`*.system.ts`) — Tear as network/clock/scheduler, exact replay of message ordering
- **Long-running processes:** soak/leak tests, nightly
- **Performance paths:** benchmark baselines + regression gate
- **CLI:** golden tests (stdout, stderr, exit codes); property tests on argument parsing

## 5. Docs / configuration / tool-wrapper

Signals: mostly Markdown/templates/config; thin scripts driving an external tool (CLI, API, code generator).

- **High value:** structural lint (required sections, links/paths exist, names match); run every documented command once; smoke tests vs the real tool, strict in CI so a missing tool fails, not skips
- **Watch:** smoke tests passing with guarded code broken — break it once (named mutation), confirm smoke fails
- **Overkill:** coverage targets; E2E beyond documented commands

## Every archetype

- Pin every property-test counterexample as a permanent regression
- Fast pre-commit gate (typecheck, unit, lint). Heavy gates (full suite, mutation, E2E, soak, simulation searches with hundreds of runs): CI/nightly/release by default — a recommendation, not a rule; if the developer prefers running them locally, record that in the contract. A pinned replay of a fixed race is fast, stays per-change, token pinned in the test
- Tear changes fast: before writing a Tear test, read the installed version's guide (`npx tear skill`), not remembered API. That guide ships with the version the project pins, so it needs no other install. Tear's optional agent skill follows the repository's default branch: suggest it only when the user asks, install it only with their yes and from a commit they reviewed; where it differs from the installed guide, the installed guide wins
- A back end in a language without a Tear host (Go, Python, Java): the language's own virtual clock, property tests and fuzzing inside one process, and a Tear process host (`tear test --host`) only for races between processes; see `qa-workflow` `references/tear-races.md`
- Confirm a test hook fires by feeding it a real payload
- Avoid platform-only shell tooling (`sed -i`, `readlink -f`, `grep -P`)
