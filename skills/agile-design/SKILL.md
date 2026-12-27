---
name: agile-design
description: Prototype screens, states, and flows in any design tool (Paper, Figma, Pen.dev, Penpot, OpenPencil, Excalidraw, tldraw, or another canvas) with tool-neutral organization, stable screen IDs, paired notes, and traceability to planning artifacts. Use to prototype, mock up, or wireframe a flow in a design tool, organize an existing design file, or align stories/requirements with design screens before implementation. Not for browser HTML prototypes (agile-proto) or production UI under the root DESIGN.md contract (design-workflow).
---

# Prototyping in a design tool

Use whichever design tool the user or project already works in. This skill owns the **process** (what to prototype, canvas organization, naming, paired notes, handoff); not a component library, capture pipeline, or design-to-code mapping. Mechanics: `references/tools.md`.

The prototype documents observable screens/states/transitions, not behavior — production code implements that later, from paired notes + story criteria.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are. Product UI copy, sample data, text quoted from the product and the locale of a recorded app follow the product's locale.

## Project root

Resolve design files and index from the initiative's repository, not the skills repository. From a sibling repo, prepend the explicit project root. Ask only if genuinely ambiguous.

Versioning the prototype is optional. The **design root** is the folder that holds the visual file (e.g. `.fig`) and the `README.md` index flat, side by side, in `<design-root>/<initiative>/` (no `design/` subfolder). Resolve where it lives, in order:

1. `skills.config.json` at the project root, section `design` (starter: `templates/skills.config.json`). `root` names the design root (default `designs`). `storage` says what happens to it: `repository` versions it for team review; `tracker` keeps it out of version control as the working copy (suggest adding `/<root>/` to `.gitignore`; write it only with approval), and the reviewed version lives in the initiative's tracker item — the visual file and the exported frames as attachments, the index as the item's description. Read only the `design` section and leave other skills' settings intact; when the file already exists, merge the section into it instead of copying the template over it.
2. Project instructions (`AGENTS.md`/`CLAUDE.md`) naming a location.
3. An existing `designs/<initiative>/` or `planning/<initiative>/design/`: keep that layout. It is versioned only if git tracks it; a git-ignored or excluded folder means `tracker` storage — confirm with the developer when unsure.
4. Otherwise ask (*Prototype storage* in `## Prompting`). Then suggest recording the answer in `skills.config.json`: show the change and write it only with approval.

Whatever the storage, design files are saved in a visible folder (some tools refuse hidden ones).

Resolve the planning root in order: (1) project instructions (`AGENTS.md`/`CLAUDE.md`) naming a location win; (2) existing versioned `planning/` at root, or only `.agents/plans/` existing (local, git-ignored — suggest adding `/.agents/` to `.gitignore` if missing); (3) otherwise ask (structured, see *Planning root* in `## Prompting`) whether planning is versioned, then suggest recording the answer in project instructions — never write that file without approval. Project instructions win for either location.

## Prompting

Use the harness's structured-question tool when a choice materially branches the result:

| Decision | Suggested choices |
|---|---|
| Planning root | Versioned (`planning/`) · Local (`.agents/plans/`, not versioned) (recommended) |
| Prototype storage | Repository (`<design-root>/<initiative>/`, versioned) (recommended) · Tracker item (attached to the initiative's tracker item, working copy not versioned) |
| Prototype format | Design file (`.fig` and similar, in OpenPencil, Figma, Penpot…) · Navigable HTML prototype (`agile-proto`) |
| Design tool | Detected tool from project or session · OpenPencil · Paper · Figma · Pen.dev · Penpot · Other canvas |
| Fidelity | Wireframe · Mid-fi · Hi-fi |
| Existing file | Extend existing · Start a new file/page |
| Identity source | Root `DESIGN.md` · Brief defined now · Tool defaults |

Ask *Prototype format* before *Design tool*, only when unsettled. Settled as **design file** when: the request names a design tool; the project has a design file, a design root folder, or a tool link in planning docs; or a design tool's MCP is connected. Settled as **HTML** when the request asks for a browser/HTML prototype (then `agile-proto` owns it). Otherwise ask, recommending HTML. On HTML: hand off to `agile-proto` with the same initiative and IDs and stop — this skill does not build it. No-pause mode: design file if any signal above exists, else hand off; state the choice in the summary.

Infer the tool without asking from a project design file, a planning-doc tool link, or a connected MCP. Free-form prompts: file names, links, screen names.

Explicit uninterrupted execution, or delegated with nobody to ask: record unresolved choices under *Open questions* in the index and proceed with the safest reversible assumption. For *Planning root*, use recommended Local (`.agents/plans/`, not versioned) without asking; record it. For *Prototype storage*, use the recommended Repository layout under `<design-root>/<initiative>/` but leave it uncommitted and unpublished, report the untracked path in the summary, and record the question.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/agile-design/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Inputs

Read before drawing:

1. Planning artifacts (intake, roadmap, epic, stories) under `<planning-root>/<initiative>/`; collect the requirement, story, and business-rule IDs the screens must satisfy.
2. Root `DESIGN.md` if it exists — identity source (tokens, type scale, spacing, voice); `/design-workflow` owns it production-side. Never create a second design contract in the design file.
3. Without `DESIGN.md`: short brief (palette, type scale, spacing, tone) in the index before the first screen; keep short, reuse for every screen.
4. Any existing design file for the initiative — extend it, not start a parallel one, unless the user chooses otherwise.

## Scope the prototype

Decide the screen/state list before opening the tool:

- One **screen** per distinct view reached.
- One **state** frame per alternate rendering that changes behavior/decision: loading, empty, error, validation, confirmation, permission denied, open menu/dialog, success.
- One **flow** per user goal: ordered list of screen/state IDs.

For every listing, panel and asynchronous action, check five states: initial (nothing chosen yet), loading, content, no results, error. Draw each one that changes what the user sees or can do, or record in the note why it does not apply. Long-running jobs get a progress-only state — no partial rows or counters that will still change, a progress bar instead of a spinner, and cancel right below the progress; cancelling a single row belongs on that row.

A state the requirements do not describe still forces the drawing to assume a behavior (what leaving the screen does to a running job, what cancel keeps, whether a failure keeps partial results). Record each assumption as an open question in the paired note and under *Assumed behavior to confirm* in the index, never as a decision.

Assign stable IDs before drawing: `<initiative>-<screen>`, `<initiative>-<screen>-<state>` (kebab-case, e.g. `checkout-review`, `checkout-review-error`). IDs never change once a story references them.

## Canvas organization

Same organization in any tool; map to its containers (pages, artboards, boards, frames, sections) per `references/tools.md`:

1. One **page/board per functional section** (e.g. `Onboarding`, `Checkout`, `Settings`). Small initiatives: one page with sections.
2. **One row per flow** (the badge letter), under a **title band** spanning the row that names the flow and who uses it (e.g. `A · Access conditions and audit — profile manager`). Within a row, frames run in the order the user meets them: initial → loading → content → no results → variants and errors. What the affected end user sees (a refusal, a notice, a toast) gets a row of its own. An optional "Today" row of current-screen captures sits above the proposal, under its own band.
3. **One paired note** per screen/state, directly below it, named after it.
4. Reusable pieces (shell, navigation, repeated cards) at the top of the section or on a dedicated `Components` page, via the tool's native component/symbol feature when available. No catalog mirroring a code library.
5. No overlapping frames; consistent gutter between screens, states, notes.

Frame/note naming:

```text
<Screen name> (<screen-id>)
State · <state name> (<state-id>)
Note · <screen-id or state-id>
```

Visible UI copy: realistic, product locale. Internal commentary: notes/planning only, never the product surface.

## Screen conventions

Defaults when root `DESIGN.md` or the brief says nothing else:

- **No layout shift.** Persistent actions keep their place in every state of a screen; loading replaces only the region that changes, with a skeleton where the content will land.
- **Row actions are icons with a tooltip.** An action that does not apply is disabled, never hidden, so the columns do not move.
- **Information lives inside its container.** No loose title or subtitle repeating what the box below already says; keep gaps between tabs, selectors and boxes short and equal.
- **Another audience, another section.** A tool for a different role (e.g. support looking up a refusal) gets its own section or segment, not a button repeated on every screen.
- **Danger color only for destructive actions.** Cancelling a job is not destructive.
- **Side panels close with an X icon**, not a button at the top.
- **A preview of what the end user receives uses the colors the user actually sees.**

## Paired notes

Exactly one note per screen/state, from `templates/screen-note.md` (a flow note is this paired note; this skill says "paired note" throughout). Record:

- ID and its flow;
- requirement, story, business-rule IDs satisfied;
- trigger reaching this screen/state;
- what the user can do and where each action leads (destination IDs);
- validation/edge rules visible in the frame;
- open questions.

Badge each on-screen action `<flow letter><n>` (A1, A2, B1…; one letter per flow), repeat the badge in the note, and — when the tool draws connectors — link action to destination frame without crossings. Record badges in the index's action-badge table.

Notes are the traceability contract: a story citing `checkout-review-error` must find that ID in the design file and index.

## Prototype index

Maintain `<design-root>/<initiative>/README.md` from `templates/prototype-index.md`, flat beside the visual file (no `design/` subfolder); if already at `<planning-root>/<initiative>/design/README.md`, keep it there. With `tracker` storage the same content becomes the tracker item's description when published. It lists: tool; storage and file/link; brief or `DESIGN.md` pointer; icon set; every flow (one canvas row each) with ordered IDs and badged actions; every screen/state with note summary; assumed behavior to confirm; open questions. The index is what planning/implementation read; the design file is the visual source.

No screenshots as primary record: export only for stakeholder review, named by ID.

## Validation

Before calling ready:

- Every screen/state: stable ID, matching tool name, one paired note.
- Every action points to an existing destination ID or is marked out of scope.
- Every flow walks entry→exit using only index IDs.
- Every referenced requirement/story/business-rule ID exists under `<planning-root>/<initiative>/`.
- Behavior-changing states have their own frame; purely decorative variants do not.
- Every listing, panel and asynchronous action has its initial, loading, content, no-results and error states drawn, or a note saying why one does not apply.
- One row per flow under a title band; frames ordered initial → loading → content → no results → variants and errors.
- Persistent actions keep their place across a screen's states (no layout shift).
- Every assumed behavior is listed as an open question, in the note and the index.
- Identity follows `DESIGN.md`/brief; no silently invented tokens.
- No overlapping frames; section pages ordered by flow.
- Visible copy: no internal notes, IDs, or lorem ipsum.
- Icons from one recorded library (in the index), never typed glyphs.
- Connectors (when drawn): each badged action to its destination, no crossings.
- Each paired note lists its screen's badged actions and destinations.
- The tool's own lint (if any) is clean.

Review changed screens visually in the tool (screenshot/preview) against the note before reporting completion. Gaps: warnings/follow-up debt; they block downstream work only if the user enables a strict gate.

## Publishing

Iterations stay local: the developer reviews the design file directly while the prototype changes. Publish only when the developer calls the round final, to avoid rework. With `tracker` storage, or when the review happens on a tracker item, prepare the attachments (visual file, one export per changed frame named by ID) and the index as the item's description, show them, and publish only after approval — skills never publish on their own. Old attachment links stay valid; replace the link in the description rather than deleting attachments.

## Handoff

After validation:

- Cite screen/state IDs in epic/stories under **Prototype refs**. `/agile-epic` and `/agile-story` consume the index, not the design file.
- Production reads paired notes + story criteria; component choice via project system + `/design-workflow`, never a design-file mapping.
- Seed the usage catalog from the index with `/qa-workflow discover`; once running, `/qa-workflow run <id>` walks the journey as its persona.
- An `/agile-proto` browser prototype may coexist: same IDs in both; index records which is reference per flow.

## Rules

1. Any design tool is acceptable; organization, IDs, notes are the contract. Versioning the prototype is the project's choice (`skills.config.json`).
2. Never build a component catalog, capture pipeline, or design-to-code mapping in this skill.
3. IDs assigned before drawing; never change after a story references them.
4. One paired note per screen/state, no exceptions.
5. Behavior-changing states get their own frame.
6. Root `DESIGN.md` is the identity source when present; do not fork it.
7. Internal commentary in notes/index, not product UI.
8. Validation gaps are warnings/debt, not blockers.

## Chaining

- Before: `/agile-intake` or `/agile-epic` (requirement/story IDs).
- After: `/agile-epic` or `/agile-story` (**Prototype refs**); `/design-workflow` (production UI); `/qa-workflow` (flow catalog).
- Browser prototypes with real interactions: `/agile-proto`.
