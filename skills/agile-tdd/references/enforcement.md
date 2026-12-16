# TDD enforcement (optional, opt-in per project)

Read when installing, changing, or bypassing the hook guardrails. Paths relative to this skill directory.

Hook templates turn TDD into a project-level guardrail: enabled projects get every session checked at file-write level, without the agent having to invoke this skill.

## What gets enforced

- **PreToolUse on `Write|Edit|MultiEdit`** — target matches `source_paths` in `.tdd-guardrails.yml` and no companion test exists: warn (`mode: warn`) or block the call (`mode: block`)
- **Stop hook** — session end: scans git diff, reports source files touched without a companion test
- **SessionStart hook** — announces "TDD enforcement active"

Templates: `templates/hooks/*.sh.tmpl`; config schema: `templates/tdd-guardrails.yml.tmpl`.

## Config (`.tdd-guardrails.yml`)

| Key | Meaning |
|---|---|
| `enabled` | Global on/off |
| `mode` | `warn` (stderr only) or `block` (PreToolUse rejects) |
| `source_paths` | Globs requiring a companion test |
| `test_strategy` | `sibling` (`foo.ts` → `foo.test.ts`), `sibling_dir` (`__tests__/foo.test.ts`), `tests_root` (`<app>/tests/integration/foo.test.ts`) |
| `exemptions` | Globs allowed without a test (entry points, generated files, UI primitives) |

**Pattern semantics:** bash `case` globs, not extended globstar: `*` matches any characters including `/`; no `**`. So `apps/*/src/*.ts` matches `apps/server/src/handler.ts` and `apps/server/src/auth/handler.ts`. Never use `**` in `source_paths`/`exemptions`.

## Caveats

File-pair existence only — cannot verify: test written **before** source (no Red-before-Green check), test exercises source (no semantic match), test passes (no execution). Semantic discipline (one behavior/test, factories over hardcoded data, descriptive names, AAA) stays with the agent; hooks are guardrails, not a guarantee.

## Manual install (until a `tdd-init` script exists)

Per-harness: Claude Code/Codex run shell hooks directly; OpenCode runs a JS plugin orchestrating the same shell scripts.

1. Copy `templates/tdd-guardrails.yml.tmpl` → `<project-root>/.tdd-guardrails.yml`; edit `source_paths`/`exemptions` to the repo layout. **Run project-type detectors** to populate `project_types`:

   ```bash
   for type in .claude/skills/agile-tdd/templates/project-types/*/; do
     name="$(basename "$type")"
     [ -f "$type/detect.sh" ] || continue
     bash "$type/detect.sh" "$PWD" && echo "detected: $name"
   done
   ```

   Per detected type: append `guardrails.partial.yml` to `.tdd-guardrails.yml` (merge if the block exists); add the type slug to `project_types`.
2. Copy hooks from `templates/hooks/` → `<project-root>/.claude/hooks/`, `.codex/hooks/`, **and** `.opencode/hooks/` (OpenCode plugin invokes them via `node:child_process.spawn`); drop `.tmpl`, `chmod +x`. Also `templates/lib/audit-helpers.sh.tmpl` → `.claude/hooks/lib/audit-helpers.sh`, and `templates/project-types/` → `.claude/hooks/project-types/` (the session-audit searches both locations; Codex/OpenCode mirror under `.codex/hooks/`/`.opencode/hooks/`).
3. Register in each harness config:
   - **Claude Code** (`.claude/settings.json`): `PreToolUse` matching `Write|Edit|MultiEdit` → `$CLAUDE_PROJECT_DIR/.claude/hooks/tdd-pre-write.sh`; `Stop` → `tdd-session-audit.sh`; `SessionStart` → `tdd-announce.sh`. Merge with existing hooks, never replace.
   - **Codex** (`.codex/hooks.json`): `PreToolUse` matching `apply_patch|Edit|Write|MultiEdit`, `Stop`, `SessionStart`; command form `bash "$(git rev-parse --show-toplevel)/.codex/hooks/<script>.sh"`; include `statusMessage` per entry.
   - **OpenCode**: copy `templates/opencode-plugin.js.tmpl` → `<project-root>/.opencode/plugins/tdd-guardrails.js`. Subscribes to `tool.execute.before` (PreToolUse), `session.created` (SessionStart), `session.idle` (closest to Stop; audit script is idempotent via a tmp state file, so multi-firing is safe). Spawns the same `.opencode/hooks/tdd-*.sh` via `node:child_process.spawn`; OpenCode never invokes shell scripts directly — the plugin is the entry point.
4. Append `templates/agents-block.md.tmpl` to `AGENTS.md` and `CLAUDE.md`. Per detected type, also append `templates/project-types/<type>/agents-block.partial.md` (keep `<!-- agile-tdd:<type>:start -->` / `:end` markers for in-place re-install updates).
5. **Type matchers** (e.g. `tauri`) in each harness: Claude Code `.claude/settings.json` `PostToolUse` matching `mcp__tauri__webview_screenshot|mcp__tauri__webview_execute_js|mcp__tauri__webview_dom_snapshot|mcp__tauri__manage_window` → `$CLAUDE_PROJECT_DIR/.claude/hooks/tdd-record-mcp.sh`; Codex `.codex/hooks.json` same matcher, command `bash "$(git rev-parse --show-toplevel)/.codex/hooks/tdd-record-mcp.sh"`; OpenCode: subscribe `tool.execute.after` filtered by tool name, spawn same shell via `node:child_process.spawn`. Generalized in *Installing types* step 4 below.

## Harness compatibility matrix

| Harness | Entry point | Pre-write event | Stop equivalent | Session start |
|---|---|---|---|---|
| Claude Code | `.claude/settings.json` hooks | `PreToolUse` (`Write\|Edit\|MultiEdit`) | `Stop` | `SessionStart` |
| Codex | `.codex/hooks.json` hooks | `PreToolUse` (`apply_patch\|Edit\|Write\|MultiEdit`) | `Stop` | `SessionStart` |
| OpenCode | `.opencode/plugins/tdd-guardrails.js` | `tool.execute.before` | `session.idle` (closest; audit idempotent) | `session.created` |

## Bypassing intentionally

- One path: `.tdd-guardrails.yml → exemptions`
- One session: temporarily `enabled: false` (revert before commit)
- Never delete the test file to silence the hook

## Project-type templates

Under `templates/project-types/<type>/`: opts into type-specific evidence the Stop hook checks beyond companion tests. Session-audit composes base check + one fragment per active type; modes independent per type (TDD `warn` + stricter type `block`).

### Available types

| Type | Detects | Enforces (beyond companion tests) |
|---|---|---|
| `tauri` | `src-tauri/Cargo.toml` (single-repo or monorepo) | `cargo check` fresh + `bun run typecheck` fresh + ≥1 `mcp__tauri__webview_screenshot` per affected app after last edit |
| `pwa` | (planejado) `manifest.webmanifest` + service worker | service worker rebuilt + offline smoke test |
| `mobile` | (planejado) `app.json` (Expo) / `Podfile` / `android/build.gradle` | platform build green + simulator screenshot |
| `desktop` | (planejado) electron/forge config | electron-builder validate + window screenshot |

Active types: `.tdd-guardrails.yml → project_types`. At install, each `templates/project-types/<type>/detect.sh` runs against the repo; successes append to config with their `guardrails.partial.yml`.

### Anatomy of a type

Folder with: `detect.sh` (exit 0 = applies); `guardrails.partial.yml` (block appended to `.tdd-guardrails.yml`); `agents-block.partial.md` (appended to `CLAUDE.md`/`AGENTS.md` inside `<!-- agile-tdd:<type>:start -->` markers); `audit.partial.sh` (sourced by `tdd-session-audit.sh`; exports `check_<type>_evidence "$ROOT"` returning textual violations; sets `<TYPE>_MODE` uppercase for block-vs-warn); `hooks/*.sh.tmpl` (optional extra hooks, e.g. PostToolUse recorder); `README.md` (human description).

Framework helpers live in `templates/lib/audit-helpers.sh` (yml parsing, glob matching, app-root discovery, freshness). New types need no framework-script changes.

### Installing types

Base install above already covers this. Per detected type:

1. Append/merge `guardrails.partial.yml` into `.tdd-guardrails.yml`
2. Append `agents-block.partial.md` to `CLAUDE.md`/`AGENTS.md` between the marker pair
3. Copy `hooks/*.sh.tmpl` → `.claude/hooks/`, `.codex/hooks/`, `.opencode/hooks/`; drop `.tmpl`, `chmod +x`
4. Add the type's matcher per harness (step 5 above; `tauri` example given there for all three harnesses)
5. Append the slug (e.g. `tauri`) to `project_types`; session-audit reads it at run
