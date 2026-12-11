---
name: agile-release
description: Writes the release record of a version for the client, from the scope reconciliation of its range. Separates the planned scope from what entered during the work — fixes to planned stories (QA returns and regressions), pre-existing defects fixed, technical and test improvements — and lists impediments with third parties and business decisions still open, each item with its card and merge request, in neutral wording. Use when a version is tagged or about to be, and the project needs a versioned release document that the release page on the tag can point to.
compatibility: opencode
metadata:
  audience: engineering
  workflow: tracking
---

# Release Record

Use this skill to write the record of one released version: what it was planned to deliver, what else entered during the work and why, and what is still waiting on someone else. The document is for the client and stays in the repository, reviewed like code, next to the tag it describes.

Initial context received via slash: $ARGUMENTS

If `$ARGUMENTS` is filled (for example a version, a tag, or a milestone), use it as the starting point. If empty, ask which version to record.

## Language

Write the document in the user's language. Apply correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it. If the user's language is unclear, ask before generating output. The template is in English — translate headers and content to match.

## Project root

This skill writes artifacts at paths relative to the **project root** (the repo where the work happens), not the agent's current working directory.

- If invoked from inside the project, use the relative paths shown in this skill.
- If invoked from another directory (e.g., a sibling repo, or when the project lives elsewhere), prepend `<project-root>/` to every artifact path.
- When the release spans several repositories, save the record in the repository that owns the release; confirm it with the harness question tool when it is ambiguous.

## Prompting

Follow the project-wide convention in `CLAUDE.md` / `AGENTS.md` ("Skill Prompting Conventions"). Use the harness's structured-question tool — `AskUserQuestion` (Claude Code), `ask_user_question` (Codex), or `question` (OpenCode) — for the decision points below. Use free-form text only where a path/name/value cannot be enumerated.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Reconciliation of the range | The record is built from it | Use the existing one (recommended when it covers the range) · Run `/agile-reconcile` first |
| Where to save | Must match the project's convention | Existing release or changelog folder · `docs/releases/<version>.md` (recommended for a new project) |
| Release page on the tag | Publishing is outward-facing | Propose the command only (recommended) · Create it after approval |

Free-form prompts (no structured tool):

- Version and the refs of its range (previous tag → release tag or branch)
- Release date
- Client-facing names for the planned items, when the cards use internal titles

No-pause mode: if the user has explicitly disabled mid-skill clarification, or the skill runs as a delegated, non-interactive agent with nobody to ask, apply the recommended option for every structured prompt, record it under *Notes*, and proceed without blocking. Never create a tag, a release page, or a tracker change in no-pause mode.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-release/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Objective

- Keep one versioned record per release, readable by the client
- Separate the planned scope from what entered during the work, with the origin of each item
- Back every item with its card and merge request
- Make visible what depends on third parties and which business decisions are still open
- Stay neutral: record what was done and where it came from, not who proposed it

## When to use

- A version was tagged, or is about to be, and needs its release record
- The client asks what a version contains beyond the stories it requested
- Release notes on the hosting platform should point to a reviewed document instead of free text

## When NOT to use

- Reconciling a cycle for the team, with missing cards and tracker hygiene → `/agile-reconcile`
- Presenting deliveries, demo and metrics at the end of a sprint → `/agile-review`
- Closing a single delivery against its acceptance criteria → `/agile-status` (closure mode)

## Process

### 1. Fix the version and its range

Name the version, the release date, and the refs of its range: the previous release tag against the new tag, or against the release branch while the tag does not exist yet (update the header when it is created). Name the planned scope the same way `/agile-reconcile` does (sprint, milestone, epic, or label) and quote its source.

### 2. Load the reconciliation

Use the `/agile-reconcile` artifact that covers exactly this range and scope. When there is none, or it covers another range, run `/agile-reconcile` first instead of classifying again here. Do not reclassify items: when an item looks wrong for the client, fix the reconciliation and keep both documents consistent.

### 3. Map the groups

| Release section | Comes from the reconciliation |
|---|---|
| Planned scope | *Planned* and *Planned without change* |
| Fixes to planned work | *Consequence of the plan*: *QA returns* and *regressions*, each with its origin |
| Pre-existing defects found and fixed | *Added value → pre-existing product defect* |
| Technical and test improvements | *Added value*: security, quality and tests, operations and CI, documentation, validation infrastructure, technical debt |
| Impediments and pending on third parties | *Pending on third parties* |
| Open business decisions | *Open business decisions* |

List every story of the planned scope, delivered or not, so the client sees what was requested. Map the statuses: *merged* → delivered; *in review* or *in progress* at the release ref → partially delivered or moved, as the scope source says; *Planned without change* → read its "Where it went" column: moved to the version a document names for that cycle, "moved to the next cycle" when no version is named, or not delivered when it was dropped.

Leave out what is internal to the team: work in flight that is not in the release, proposed cards, cards claimed as done without a change, desirable cards left out, the ruled-out list, and the open questions. A question the client must answer belongs in *Open business decisions*: move it there in the reconciliation first. An item with a merge request but no card keeps its merge request and shows no card; it is not flagged here.

### 4. Write the record

Use `templates/release.md` from this skill. Save it where the project keeps release documents; for a new project, `docs/releases/<version>.md`. Each row carries its card and merge request with the tracker's own numbering (for example `repo#12` and `repo!7`); never invent a number. Describe planned items with the client-facing name of the story.

### 5. Check neutrality

Before handing off, read the record once against these rules:

- Each item says what changed and its origin (planned story, QA return, regression, pre-existing defect, technical improvement). No item says who found, proposed, or asked for it, and no item praises or blames a person or a team.
- No secret values, internal hostnames, or customer data beyond what the client already has.
- Counts in the summary match the tables.

### 6. Hand off

- Open the record through the project's normal review: a merge or pull request.
- After it is merged, propose the release page on the tag, pointing to the record (for example `glab release create <tag> --notes "<link to the record>"` or `gh release create <tag> --notes "<link to the record>"`). Creating the tag or the release page is outward-facing: propose it and act only after explicit approval.
- *Impediments* and *open business decisions* go to the people who own them; the record is where they are written down, not how they are delivered.

## Reference template

Use `templates/release.md` from this skill as base.

## Rules

- Read-only by default. Tags, release pages, and tracker changes are outward-facing: propose, and act only after explicit approval.
- Build from the reconciliation of the same range. Never classify an item differently from it.
- Every item needs its evidence: merge request or commit, and the card when there is one. A planned story without change cites the scope source; impediments and open business decisions cite the card, merge request thread, or meeting note where they were raised. Never cite a number you did not find.
- Neutral wording: what was done and where it came from, never who took the initiative.
- Never print secret values: cite the card instead.
- One record per version. A later fix to a released version gets its own record.

## Chaining

- Before: `/agile-reconcile` over the release range.
- After: the review of the record, then the release page on the tag after approval.
- Open business decisions and impediments feed the next `/agile-sprint`.

## Relationship with the flow

```mermaid
flowchart LR
    A["/agile-sprint"] --> B[execution]
    B --> C["/agile-status"]
    C --> D["/agile-reconcile"]
    D --> E["/agile-review"]
    D --> F["/agile-release"]
    F --> G[release page on the tag]
```

The reconciliation is the team's working record of a range; the release record is the client-facing version of it, frozen with the tag.
