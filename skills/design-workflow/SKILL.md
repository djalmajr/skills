---
name: design-workflow
description: >
  Production-code side of a project's root DESIGN.md (Google DESIGN.md
  format): process contract for any UI implementation or review, deterministic
  code-vs-tokens parity audit, and per-project bootstrap. Modes:
  --mode=contract (default; load before implementing, restyling, or reviewing
  production UI), --mode=audit (run the parity gate), --mode=bootstrap (set up
  DESIGN.md + rule + CI in a project). Triggers: "design contract",
  "design audit", "token parity", or "bootstrap the design workflow". It
  also recognizes equivalent requests phrased in other languages. Invoke it
  with /design-workflow. Design-tool prototypes (Paper, Figma, Pen.dev, Penpot…)
  belong to agile-design; browser prototypes to agile-proto.
argument-hint: "[--mode=contract|audit|bootstrap] [--project <path>]"
user-invocable: true
metadata:
  short-description: UI contract, code↔DESIGN.md parity, and bootstrap
---

# /design-workflow

Root `DESIGN.md` = single canonical design source (front-matter tokens normative; prose explains application). This skill is **process-only, project-agnostic**: every token value, visual priority, exception, anti-pattern lives in the consumer's `DESIGN.md`, never here. `agile-design` consumes the same file prototype-side; this skill owns the production-code side.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are. Product UI copy, sample data, text quoted from the product and the locale of a recorded app follow the product's locale.

## Project root

Paths relative to the project worked on, not the agent's CWD. Governing `DESIGN.md` = that project's root one; never create or treat a secondary design file (`.stitch/DESIGN.md`, subfolder copies) as canonical. With `--project <path>`, prepend it.

## Install, adopt, update

**Install** (per machine/agent, repo-standard mechanism) from a reviewed commit, so a later push cannot change what is installed:

```bash
bunx skills add https://github.com/djalmajr/skills/tree/<commit>/skills/design-workflow
```

**Adopt** (new/existing — same path): `--mode=bootstrap`, a convergent operation: inventory existing contract, equivalent agent rule, `x-parity`, vendored scripts, CI provider before changing anything. Re-running MUST NOT replace project-owned `DESIGN.md`, duplicate an equivalent rule/job, or change CI provider — only fill gaps, refresh vendored scripts after showing diff. Ask owner before adding agent rule/CI job.

- *New project*: fill the template from owner decisions; `forbidden`/`allowed` start empty, grow as owner sets policy.
- *Existing project*: synthesized `DESIGN.md` draft from the codebase allowed, but MUST be human-reviewed before canonical; seed `allowed` from what the codebase legitimately uses (owner approves each entry); run gate, triage findings (fix vs allowlist) BEFORE enabling CI — never turn a red gate on.

**Update**:

- Skill: review changes since installed commit, re-run install command with newer commit.
- Consumers: gate scripts are VENDORED (`scripts/design/`) — no auto-update. After a skill update, re-run bootstrap to compare/refresh both scripts. Drift checks: `diff <this-skill-dir>/scripts/check-classes.ts scripts/design/check-classes.ts` and `diff <this-skill-dir>/scripts/check-tokens.ts scripts/design/check-tokens.ts`. Re-run both checks green before committing the refresh.
- `DESIGN.md` never "updates" from the skill — project-owned, evolves only via owner indications.

## Mode: contract (default)

Rules of engagement for any production UI change.

**Precedence on conflict** (cite the winner):

1. Current explicit user instruction in this conversation.
2. Project `DESIGN.md` — tokens, declared exceptions, visual priorities, Do's & Don'ts = project policy.
3. Existing local patterns — shared component's own variants, nearest real screen.
4. Generic defaults. Never let one override 1–3.

A user correction on a visual detail is a **new indication**: apply it AND record it in `DESIGN.md` (exceptions or Do's & Don'ts) in the same change, so the next session cannot regress it.

**Closed vocabulary:** only values reachable from `DESIGN.md` front matter (directly or via mapped CSS variables) and existing component variants. Never invent a one-off value, utility, or synonym; a gap = proposed `DESIGN.md` change, never an inline literal. Exception lists are exhaustive — ask, don't extrapolate.

**Mandatory pre-handoff review** — render the real result (browser/runtime), check in order: (1) first-read hierarchy; (2) peers share role/size/weight/alignment; (3) EVERY declared theme (light+dark when both exist; the one theme in single-theme projects); (4) reflow at narrow/wide widths, no overflow; (5) focus, accessible names, keyboard path; (6) every geometry/size claim measured (computed style/bounding box), not eyeballed. Never mark UI complete with a failing step.

## Mode: audit

Deterministic code↔`DESIGN.md` parity gate. No LLM judgment in the gate. Scripts require **Bun >= 1.2.21** (native `Bun.YAML`).

Run **relative to this SKILL.md's directory** (any harness/user root — never assume inside consumer repo):

```bash
bun <this-skill-dir>/scripts/check-classes.ts --project <root>
bun <this-skill-dir>/scripts/check-tokens.ts --project <root>
```

In bootstrapped consumers prefer vendored `scripts/design/` (bootstrap step 4) — CI runs those. Full semantics: [references/x-parity.md](references/x-parity.md).

- `check-classes.ts` — scans string-literal CONTENT (`'…'`, `"…"`, `` `…` `` incl. template text outside `${…}`; JSX `className`, `cn()`/`clsx()`, object keys, templates, ternaries) for `x-parity`-forbidden BASE utilities (variant stripping, arbitrary-variant and important-marker rules, anchored `forbidden`/whole-base `allowed`: [references/x-parity.md](references/x-parity.md)). Exits non-zero listing `file:line:base`. Fixed hygiene: skips `node_modules`, dot-directories, `*.test.*`/`*.spec.*`; every `include` must exist as a directory or exit 2.
- `check-tokens.ts` — each `x-parity.cssVars` token declared with exact value **in the exact scope** (`{selector, var}`; `.dark` for `darkColors`): top-level blocks only, CSS last-wins, `@theme`/`@theme inline` allowed exactly as written, other at-rules/nesting rejected with explicit error; lexically EXACT beyond trim/case/whitespace (quotes semantic: `serif` ≠ `"serif"`; YAML `fontFamily: '"Inter"'`). Selector-tokenizer, competing-`@theme`, and depth/boundary rules: [references/x-parity.md](references/x-parity.md).
- Both read config ONLY from `DESIGN.md` front matter (`x-parity`); nothing project-specific here.
LLM extraction (e.g. Stitch `extract-design-md`) = bootstrap/audit *drafting* aid only (subjective, non-deterministic) — never part of this gate.

## Mode: bootstrap

Set a project up as consumer. Detect CI provider from checked-in config first: `.gitlab-ci.yml` → GitLab CI; `.github/workflows/` → GitHub Actions. **No provider preference.** Both present → ask which owns the required gate; neither → vendor/run local gate, report CI skipped, never invent a provider.

Converge:

1. `DESIGN.md` at root from [templates/DESIGN.template.md](templates/DESIGN.template.md) (Google DESIGN.md format). Existing codebase: synthesized draft allowed as starting point, MUST be human-reviewed before canonical. Seed project-specific sections: visual priorities, exception lists, Do's & Don'ts (product aesthetics live here). Never overwrite an existing project-owned contract.
2. Agent rule from [templates/rule-snippet.md](templates/rule-snippet.md) into rules dir (`.agents/rules/design-workflow.md` or canonical location) — unless an equivalent "read root DESIGN.md before UI work" rule exists (no duplicates).
3. `x-parity` block in `DESIGN.md` front matter (allowlist seeded from legitimate codebase use; owner approves).
4. **Vendor the gate**: copy `scripts/check-classes.ts` + `scripts/check-tokens.ts` into consumer at `scripts/design/` (versioned — CI runners cannot access the private skills checkout). Re-running bootstrap compares/refreshes these copies.
5. **Integrate detected CI provider**, preserving existing pipeline conventions: GitHub Actions [templates/ci/github-actions.yml](templates/ci/github-actions.yml); GitLab CI [templates/ci/gitlab-ci.yml](templates/ci/gitlab-ci.yml). Shared contract: Bun >= 1.2.21, Google DESIGN.md lint, both vendored parity checks. Merge/adapt the job; never overwrite an existing workflow. Run locally, fix/allowlist with owner BEFORE enabling CI — never turn a red gate on.
6. Optional: serve `DESIGN.md` at a dev-server route (e.g. `/design.md`) so external tools fetch the live contract.

Finish with explicit status for all six pieces: canonical contract, equivalent agent rule, `x-parity`, vendored scripts, detected CI provider/job, local gate result. This status makes bootstrap safely repeatable.

## Prompting

Structured-question tool when: governing `DESIGN.md` ambiguous between candidates; vocabulary gap needs new token/exception (offer 2–3 concrete options); bootstrap must choose rules location or CI enablement; audit findings need owner triage (fix vs allowlist). Free-form for paths/names. No-pause/delegated (nobody to ask): record as open questions, proceed conservatively.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/design-workflow/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.
