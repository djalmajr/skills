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

The project's root `DESIGN.md` is the single canonical design source
(front-matter tokens are normative; prose sections explain application). This
skill is **process-only and project-agnostic**: every token value, visual
priority, exception, and anti-pattern lives in the consumer project's
`DESIGN.md`, never here. `agile-design` consumes the same file on the prototype
side; this skill owns the production-code side.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are. Product UI copy, sample data, text quoted from the product and the locale of a recorded app follow the product's locale.

## Project root

All paths are relative to the project being worked on, not the agent's CWD.
The governing `DESIGN.md` is the one at that project's root. Never create or
treat a secondary design file (`.stitch/DESIGN.md`, subfolder copies) as
canonical. With `--project <path>`, prepend it.

## Install, adopt, update

**Install the skill** (per machine/agent, repo-standard mechanism), from a
reviewed commit of this repository, so a later push cannot change what is
installed:

```bash
bunx skills add https://github.com/djalmajr/skills/tree/<commit>/skills/design-workflow
```

**Adopt in a project** — new or existing, the path is the same:
`--mode=bootstrap`. Bootstrap is a convergent operation, not a one-time
scaffold: inventory the existing contract, equivalent agent rule, `x-parity`
configuration, vendored scripts, and CI provider before changing anything.
Re-running it MUST NOT replace the project-owned `DESIGN.md`, duplicate an
equivalent rule/job, or change CI provider. It only fills missing pieces and
refreshes vendored scripts after showing their diff. Ask the owner
before adding an agent rule or a CI job.

The starting material differs:

- *New project*: fill the template from the owner's decisions; `forbidden`/
  `allowed` start empty and grow as the owner sets policy.
- *Existing project*: a synthesized `DESIGN.md` draft from the codebase is
  allowed but MUST be human-reviewed before becoming canonical; seed the
  `allowed` list from what the codebase legitimately uses (owner approves
  each entry), then run the gate and triage findings (fix vs allowlist)
  BEFORE enabling CI — never turn a red gate on.

**Update**:

- Skill itself: review the changes since the installed commit, then run the
  install command again with the newer commit.
- Consumers: the gate scripts are VENDORED (`scripts/design/`), so consumer
  repos do not auto-update. After a skill update, re-run bootstrap to compare
  and refresh both scripts. Drift checks:
  `diff <this-skill-dir>/scripts/check-classes.ts scripts/design/check-classes.ts`
  and
  `diff <this-skill-dir>/scripts/check-tokens.ts scripts/design/check-tokens.ts`.
  Re-run both checks green before committing the refresh.
- `DESIGN.md` itself never "updates" from the skill — it is owned by the
  project and evolves only through owner indications.

## Mode: contract (default)

Rules of engagement for any production UI change.

**Precedence when rules conflict** (cite the winner when deciding):

1. Current explicit user instruction in this conversation.
2. Project `DESIGN.md` — tokens, declared exceptions, visual priorities, and
   Do's & Don'ts are project policy.
3. Existing local patterns — the shared component's own variants and the
   nearest real screen.
4. Generic defaults. Never let one override 1–3.

A user correction on a visual detail is a **new indication**: apply it AND
record it in the project `DESIGN.md` (exceptions or Do's & Don'ts) in the same
change, so the next session cannot regress it.

**Closed vocabulary:** only values reachable from the `DESIGN.md` front matter
(directly or via the project's mapped CSS variables) and existing component
variants. Never invent a one-off value, utility, or synonym; a vocabulary gap
is a proposed `DESIGN.md` change, never an inline literal. Exception lists are
exhaustive — ask instead of extrapolating.

**Mandatory pre-handoff review** — render the real result (browser/runtime)
and check, in order: (1) first-read hierarchy; (2) peers share role, size,
weight, alignment; (3) EVERY theme the project declares (light+dark when
both exist; a single-theme project reviews its one theme); (4) reflow at narrow and
wide widths without overflow; (5) focus, accessible names, keyboard path;
(6) every geometry/size claim measured (computed style / bounding box), not
eyeballed. Never mark UI work complete with a failing step.

## Mode: audit

Deterministic parity gate between code and `DESIGN.md`. No LLM judgment in
the gate. Scripts require **Bun >= 1.2.21** (they use the native `Bun.YAML`).

Run the bundled scripts **relative to this SKILL.md's own directory** (the
skill may be installed under any harness/user skill root — never assume they
exist inside the consumer repo):

```bash
bun <this-skill-dir>/scripts/check-classes.ts --project <root>
bun <this-skill-dir>/scripts/check-tokens.ts --project <root>
```

In a bootstrapped consumer, prefer the vendored copies at
`scripts/design/` (see bootstrap step 4) — that is what CI runs.

- `check-classes.ts` — scans the CONTENT of string literals (`'…'`, `"…"`,
  `` `…` `` including template text outside `${…}`; nested expressions are
  scanned too), which covers JSX `className`, `cn()`/`clsx()` string and array
  arguments, object keys, templates and ternaries, for utility classes
  forbidden by the project's `x-parity` front-matter block. Each literal is
  split on whitespace; a leading bracket group is an arbitrary variant ONLY
  when immediately followed by `:` (`[&_p]:text-sm`), so a bare JS `[` is
  never a variant. Other variant prefixes are stripped with bracket-aware
  `:` splitting outside brackets, so `dark:text-[13px]` is checked as
  `text-[13px]`; text inside arbitrary-variant brackets
  (`[&_[data-value='text-[13px]']]`) is selector text, not a utility.
  `forbidden` regexes are anchored at the start of the BASE utility and
  `allowed` exact entries compare the whole base — URLs, test IDs and CSS
  text that merely end in a utility-like suffix are not classes. Exits
  non-zero listing `file:line:base`. Fixed traversal hygiene
  (not project configuration): skips `node_modules`, dot-directories, and
  `*.test.*` / `*.spec.*`; every configured `include` must be an existing
  directory or the scanner exits 2.
- `check-tokens.ts` — asserts each front-matter token mapped in
  `x-parity.cssVars` is declared with the exact value **in the exact CSS
  scope** (`{selector, var}`; `.dark` mappings for `darkColors`). Semantics:
  top-level selector blocks only; a mapping may also name `@theme` or
  `@theme inline` exactly as written (other at-rules stay rejected). Selector
  lists use a conservative tokenizer: whitespace runs become ONE descendant
  combinator (never deleted), `> + ~` and attribute operators/modifiers are
  kept, and quoted/unquoted attribute values are equivalent ONLY when the
  decoded value is a valid CSS identifier (`[data-theme=dark]` ≡
  `[data-theme="dark"]`, but `[data-theme=dark i]` ≠ `[data-theme="dark i"]`
  and `[data-theme=dark]` ≠ `[data-theme="dark "]`). Anything unparsed is
  compared literally; list order is significant and multi-line heads are
  supported. Duplicate declarations
  across ALL top-level blocks with the normalized target selector resolve
  by CSS last-wins (only the effective value is compared); comments/strings
  are masked for structure and declaration lookup while values and selector
  heads are read quote-aware from the original CSS (quoted values with
  `;`/`{` inside work). Comparison is lexically EXACT beyond
  trim/case/whitespace — CSS quotes are semantic (`serif` ≠ `"serif"`), so a
  quoted CSS value must be quoted inside the YAML token value
  (`fontFamily: '"Inter"'`); a target selector nested in `@layer`/`@media`
  is **rejected with an explicit error** — this scanner does not resolve
  at-rule context (move the mapped vars to top level, or swap in a real CSS
  parser).
- Both read configuration ONLY from the project `DESIGN.md` front matter
  (`x-parity`); nothing project-specific lives in this skill. See
  [references/x-parity.md](references/x-parity.md) for the block format.

LLM-based extraction (e.g. Stitch `extract-design-md`) is a bootstrap/audit
*drafting* aid only — subjective and non-deterministic — never part of this
gate.

## Mode: bootstrap

Set a project up as a consumer. First detect the CI provider from checked-in
configuration: `.gitlab-ci.yml` means GitLab CI; `.github/workflows/` means
GitHub Actions. The skill has **no provider preference**. If both are present,
ask which provider owns the required gate; if neither is present, vendor and
run the local gate but report CI as skipped rather than inventing a provider.

Then converge these pieces:

1. `DESIGN.md` at the root from
   [templates/DESIGN.template.md](templates/DESIGN.template.md) — Google
   DESIGN.md format. For an existing codebase, a synthesized draft is allowed
   as a starting point but MUST be human-reviewed before becoming canonical.
   Seed the project-specific sections: visual priorities, exception lists,
   and Do's & Don'ts (this is where product aesthetics live). Never overwrite
   an existing project-owned contract during bootstrap.
2. Agent rule from [templates/rule-snippet.md](templates/rule-snippet.md)
   into the project's rules dir (`.agents/rules/design-workflow.md` or the
   project's canonical location) — unless an equivalent "read root DESIGN.md
   before UI work" rule already exists (do not duplicate).
3. `x-parity` block in the `DESIGN.md` front matter (allowlist starts from
   what the codebase legitimately uses; owner approves).
4. **Vendor the gate**: copy `scripts/check-classes.ts` and
   `scripts/check-tokens.ts` from this skill into the consumer repo at
   `scripts/design/` (versioned — CI runners have no access to the private
   skills checkout). Re-running bootstrap compares and refreshes these copies.
5. **Integrate the detected CI provider** without replacing its existing
   pipeline conventions:
   - GitHub Actions:
     [templates/ci/github-actions.yml](templates/ci/github-actions.yml).
   - GitLab CI:
     [templates/ci/gitlab-ci.yml](templates/ci/gitlab-ci.yml).

   The templates share one contract: Bun >= 1.2.21, Google DESIGN.md lint,
   then both vendored parity checks. Merge/adapt the job; never overwrite an
   existing workflow. Run the commands locally and fix or allowlist findings
   with the owner BEFORE enabling the CI job — never turn a red gate on.
6. Optional: serve `DESIGN.md` at a dev-server route (e.g. `/design.md`) so
   external tools fetch the live contract.

Finish with an explicit status for all six pieces: canonical contract,
equivalent agent rule, `x-parity`, vendored scripts, detected CI provider/job,
and local gate result. This status is what makes bootstrap safely repeatable.

## Prompting

Use the harness's structured-question tool when: the governing `DESIGN.md` is
ambiguous between candidates; a vocabulary gap needs a new token/exception
(offer 2–3 concrete options); bootstrap must choose where rules live or
whether to enable CI; audit findings need owner triage (fix vs allowlist).
Free-form for paths and names. In no-pause mode, or when running as a delegated
agent with nobody to ask, record these as open questions and proceed conservatively.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/design-workflow/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.
