---
status: applied
reviewed: 2026-11-19
resolution: "skills/design-workflow/ exists with contract/audit/bootstrap modes (SKILL.md:6-14) and scripts/check-classes.ts + check-tokens.ts; figma-capture and minions absent from skills/ and skills.json."
---

# 2026-08-31 — creation of `design-workflow` plus removal of `figma-capture`/`minions`

## Evidence

Dashboard redesign session for an internal low-code app builder (2026-08-31): approximately 15 rounds of visual correction through pins. Recurring patterns observed:

1. **Rule conflicts without declared precedence** (shadow versus attached footer; fixed height versus default font; preset compactness versus “default text”) — each conflict cost an extra round.
2. **Open vocabulary** — size utilities scattered across the codebase (approximately 330 removals in the final sweep); the correction stabilized only when the owner declared “default everywhere, I will indicate exceptions.”
3. **Measured verification** (Playwright/computed styles) prevented regressions; dark mode was never checked because there was no checklist.
4. The initial parity-gate idea using `extract-design-md` (LLM) was rejected in analysis: subjective synthesis does not belong in CI, so deterministic `check-classes`/`check-tokens` scripts were configured through `x-parity` in the project's DESIGN.md.

## Overlap analysis (CLAUDE.md:24–32)

- `agile-pen`: owner of the PROTOTYPE side of the root DESIGN.md (identity, theme bindings, lock/checksum, prototype↔token parity). Activation intent: work in Pen.dev.
- `agile-proto`: HTML prototypes in the browser; does not touch DESIGN.md.
- Real gap: the PRODUCTION CODE side (process contract during implementation, deterministic gate, consumer bootstrap).

Decision: **one** `design-workflow` skill with contract/audit/bootstrap modes (the original proposal for 3–4 fragmented skills would fragment routing). It uses the same canonical file as `agile-pen`, with different sides cross-referenced in the descriptions.

Portability invariant: the skill contains process only (precedence, closed-vocabulary mechanics, review mechanics). Product aesthetics (visual priorities, exceptions, anti-patterns) are seeded by the bootstrap into EACH project's DESIGN.md — installing the kit does not impose Studio aesthetics on other brands.

## Removals (direct owner request)

- `figma-capture` and `minions` were removed from `skills/`, registries (`skills.json`, `skills-lock.json`), README, docs, and local copies in `.agents/skills/`. Existing installations in other projects were not touched.

## Validation

First consumer: an internal low-code app builder (`x-parity` block in the root DESIGN.md; `check-classes` green in the current state and red with a seeded violation; `check-tokens` against `src/index.css`).
