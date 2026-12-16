---
name: product-interview
description: Runs an exhaustive requirements interview with the client or product owner to close the details of a product, feature, module, or fix. Use when scoping work whose rules, exceptions, data, integrations, or acceptance are still open, or when you need a confirmed scope before designing, planning, or estimating.
argument-hint: "<product, feature, or fix to scope>"
---

# Product interview

Run the conversation until you can explain what the product must do, for whom, under which conditions, and how delivery is proven. Use the client's language and record the decisions other skills can reuse.

Initial context received via slash: $ARGUMENTS

If `$ARGUMENTS` is filled (e.g., a feature description, file path, or issue reference), use it as the starting point. If empty, ask what needs scoping and who the client is.

## Language

Write the artifact in the user's language. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. Apply correct grammar and any required diacritics or script-specific characters. If the user's language is unclear, ask before generating output.

## Project root

This skill writes artifacts at paths relative to the **project root** (the repo where the work happens), not the agent's current working directory.

- If invoked from inside the project, use the relative paths shown in this skill (e.g., `planning/<initiative>/requirements.md`).
- If invoked from another directory (e.g., a sibling repo, or when the project lives elsewhere), prepend `<project-root>/` to every artifact path.
- Respect the project's own convention: if its `AGENTS.md` or existing artifacts keep plans or drafts elsewhere (e.g., `.agents/plans/`), save there instead, and offer that convention in the save decision.
- When the project root is ambiguous, confirm with the user via the harness question tool before writing.

## Prompting

Follow the project-wide convention in `CLAUDE.md` / `AGENTS.md` ("Skill Prompting Conventions"). Use the harness's structured-question tool — `AskUserQuestion` (Claude Code), `ask_user_question` (Codex), or `question` (OpenCode) — for the decision points below. Use free-form text only where a path/name/value cannot be enumerated.

| Decision point | Why structured | Suggested options |
|---|---|---|
| Save the confirmed scope | Hard-to-undo write | Save at the project's plans directory (e.g., `planning/<initiative>/requirements.md`) · Present inline only |
| Phase split | Branches scope and promises | Confirm the proposed split · Adjust now |
| Hand off the summary | Branches the chain | `agile-intake` · `agile-roadmap` / `agile-epic` · an estimation or pricing skill · none |
| Client-proposal output format | Affects chart support and export | Markdown + mermaid · AsciiDoc master → .docx via pandoc · PDF · HTML · other |

Free-form prompts (no structured tool):

- Initiative name (kebab-case slug)
- The client's narration of routines, business facts, and constraints

During the interview itself, offer options whenever they represent real choices and let the client narrate freely when they need to describe a routine or report a fact (see below).

No-pause mode: if the user has explicitly disabled mid-skill clarification, or the skill runs as a delegated, non-interactive agent with nobody to ask, apply the recommended option for every structured prompt, record it under *Open questions*, and proceed without blocking.

YOLO mode: when the client or owner is present but opts to approve recommendations automatically (pilots, fast tracking), apply the recommended option at every decision point, record each as a delegated decision with its justification, and flag them for review in the closing summary. Distinct from no-pause: there nobody exists to ask; in YOLO someone exists and chose automatic approval.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/product-interview/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.

## Start from what is already known

- Gather what the client already said, documents, prototypes, and the existing system's behavior when there is one. Consult accessible sources to resolve facts yourself; bring divergences to the client with a concrete example and preserve the most recent decision.
- Identify the expected outcome and the initial boundary of the work. For a whole product, propose the journeys and areas to check coverage. For a module, examine its inputs, outputs, and integrations. For a fix, clarify the observed behavior, the expected behavior, and the conditions under which the problem happens.
- Use the [coverage checklist](references/coverage.md) to remember relevant paths and to structure the final summary. Adapt the depth to the impact each answer has on the delivery.
- When a scope document already exists (a pilot, a previous interview), run the coverage checklist as a diff table first — each dimension marked covered or gap, with the source of the coverage — and open new rounds only for the gaps.

## Ask questions by dependency

The questioning mechanism follows Matt Pocock's [grilling](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) skill (MIT): keep a decision map, ask the questions whose prerequisites are settled, and recompute after every answer. The steps below restate the mechanism completely; when those external skills are not installed, follow the steps as written.

1. Maintain a simple decision map: what is settled, what depends on another answer, and what still needs a source. A question enters the next round when its assumptions are resolved. Prioritize the question that unblocks the most decisions or changes scope, acceptance, deadline, or cost the most.
2. Ask one central question at a time when there is ambiguity or chained choices. Group independent questions into short rounds. Use options when they represent real choices; ask for free narration when the client needs to describe a routine or report a fact. Give a recommendation and its reason when it makes sense.
3. Test sweeping statements with concrete scenarios. For "the customer can cancel the order", ask in which states that is possible and what happens to the payment and the stock reservation. When behavior depends on the answer, explore that consequence in the next round.
4. After each answer, update the affected decisions and move to the next applicable question. Leave unanswered questions open and follow the independent branches. When the client delegates a decision, record the choice and the justification. When the client says "consider the full mode", propose the integral coverage and the first delivery of value. Still verify facts such as location, existing data, integrations, and dates when they impact the work.
5. Finding facts is your job, never the client's: look up what files, documents, and systems can answer. The decisions and the business facts only the client knows belong to them.

## Record during the interview

- Update the artifact in the agreed source. Record rules, deliveries, observable acceptance, assumptions with origin, dependencies with owner, and open points with their impact. Show what enters the MVP, the following phases, or stays out when that decision is part of the conversation.
- Give precise names to business terms that generate different interpretations. Sharpen a fuzzy term the moment it resolves; the discipline follows [domain-modeling](https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md) (MIT), adapted: write terms into the project's existing glossary, or into the artifact's own glossary section when there is none. For hard-to-reverse architectural decisions, use the existing decision record when the interview has already defined the choice and the reason.
- When an answer changes an earlier decision, propagate the change to every part of the artifact that depended on it. Preserve the link to the answer or the original document when it helps to review the decision later.

## Close the interview

Present the client a summary they can validate: expected outcome, main flows and relevant exceptions, scope per phase, acceptance criteria, dependencies, and open decisions that affect a promise. For each remaining doubt, indicate the impact and, when possible, present conditional scenarios. Treat the scope as confirmed when the client confirms it or a delegated decision is recorded.

The summary always presents two cases: the first delivery (MVP) and the full mode. Default policy: the full mode is always the target and the MVP is the first slice of it — no disposable MVP and no rework between phases.

When the confirmed scope feeds downstream work, suggest the artifacts derivable from it, each tied to the coverage dimensions that feed it:

| Derived artifact | Suggest when | Feeds from |
|---|---|---|
| Trajectory roadmap (`/agile-roadmap`) | Phases and dependencies exist | Scope and phases; integrations and dependencies |
| Item-by-item quote skeleton (`templates/quote-skeleton.md`) | The deliverable is a product to sell or quote | Commercial model; acceptance and constraints |
| Epics and stories (`/agile-epic`, `/agile-story`) | The first slice needs stories | Scope and phases; journeys and states |

The roadmap and epic formats belong to the skills that own them; this skill only suggests them. The quote skeleton has no owning skill in the library, so it ships here: the confirmed scope fills the delivery and acceptance columns; the points/FP and price columns come from the quote model below when the project has no estimation skill, and stay empty when one does.

When journeys or states need a visual anchor before execution, suggest prototyping them through `agile-design`, which detects the canvas tool available in the project or session (e.g., OpenPencil when that is what the project uses); skip the suggestion when no tool is reachable.

### Quote model

Default commercial model, used at closing when the project has no estimation skill; when one exists, defer to it and provide these inputs.

- The commercial unit is the function point (FP): it measures the delivered functionality, anchors the price (FP × R$/FP anchor, a project parameter), and decouples price from effort — with AI-assisted development the hourly price becomes commodity, while FP keeps the value of the functionality and turns AI efficiency into margin.
- The complexity scale 2 · 3 · 5 · 8 · 13 · 21 is the internal weight/level per item; the client document never names the sequence. Internal mapping to tiers: S→2-3, M→5, L→8, XL→13-21. A level-21 item is never quoted in the dark: it requires clarification/definition first, or slicing.
- Effort is measured in points, never in hours, and hours never reach the client document: the quote skeleton carries level and FP per item; implementation vs external effort stays an internal planning split (external gates — homologation, licensing, acceptance, training — never compress).
- Packages are descriptive (Básico/Completo), never numbered; Completo is a superset of Básico (everything included), shown with its total FP (breakdown in parentheses) — never offered as "Básico + Completo" summed. In regulated sectors Básico always includes the mandatory fiscal issuance; convenience items (orders by messaging app, accountant export, services, online payment) live in Completo. Moving an item between packages requires a per-item price (FP × anchor).
- Multi-stage deliverables tier by scope (e.g., POS): Básico = minimum operable tier; Completo = market tier; promotions/combos belong to the Completo tier.
- Start pricing from real operation facts (team per role, channels in operation with dedicated staff, volume, current tooling, legacy), each with source and date; their absence blocks pricing; facts outrank interview premises and affected items are re-estimated and flagged.
- Adjustments on demand replace a mandatory monthly: the client pays for updates/adjustments when they request it or when a legal rule changes and they authorize; a porte table (P/M/G tied to the FP anchor) confirmed at signing; remote support included for a fixed period after opening (parameter); refusing a compliance adjustment means a warned risk and the system may stop issuing the affected document — decision and risk are the client's. Any recurring or adjustment cost explains, in lay language and with concrete consequences, what changes in the external world (tax layouts, certificates, regulator rules, provider APIs).
- Payment forms are named by their real mechanism (who receives and when): à vista (baseline); credit-card installments — the client pays the issuer and the provider receives at once, so it is a one-off purchase with the same conditions, and an integrated acquirer's fee is absorbed by the provider; direct parcelamento — the provider receives over time, deliveries conditional (e.g., source code on balance purchase), with a down-payment parameter and an installments count closing an explicit worked example. "Financing" only when a bank or lender is involved; a gateway on the client's account puts the provider's fee on the client. Descriptive labels, never numbered models. Every form carries the mandatory clauses: data export in open format (including on ending or default), suspension after default with grace period and notice, explicit declaration that exclusivity never transfers; percentages and terms are project parameters.
- Schedule in monthly releases, not a single deadline: one release per month, the client validates each, and the first package operates while the additional releases continue (package durations are parameters). External prerequisites run in parallel; third-party delays move the date, not the price.
- Legacy desktop systems without API/SDK: options in order — read-only direct DB import; CSV/Excel export bridge (safe default); app watch/proxy last resort. Never write to the legacy database; fiscal issues through its own provider.
- The rework promise is honest: never promise "never rebuild"; commit that rework caused by a provider decision or error is at the provider's cost.
- MPE sensitivity: rounded package prices at market entry points and the direct parcelamento as entry path.
- When the deliverable reaches a non-technical client, the client-facing document translates the calculation: functionality per module/area (no épico, no user story, no hours, no scale names); the transparency block answers the client's question ("How was this proposal built?"), never reads as an instruction; reference tables live in Anexos cited by numbered footnotes; packages present as a tree (package → module with price and FP → items); legal/technical terms get a lay translation before entering the artifact; the version line carries only the simple state; the document is self-explanatory (executive summary at top; worked example whose sums close; plain names). Use a mermaid Gantt (releases, opening milestone, external prerequisites in parallel) as the reference visualization. Use `templates/client-proposal.md`.
- The client document is written in the client's language at lay-reader level: simple terms, no jargon, no foreign words when the language has a common equivalent (buyout → compra do código-fonte; kickoff → início do projeto; backoffice → gestão/painel; lite → leve; milestone → marco; checkout → retirada); the same simplicity rule applies to an English client document (plain English); the repo and internal guides stay in English. Every revision audits jargon, acronyms and foreign words; every text passes the test "would a lay pharmacy owner understand it first time?".
- Word deliverables build from the AsciiDoc master through docbook + pandoc, hiding mermaid with a conditional attribute and letting fallback tables take over; the toolchain per format lives in [output toolchain](references/output-toolchain.md).
- The commercial delivery may split in two parts: proposal (modules/functionalities/prices as tree) and contract (clauses, with the proposal included as an annex); the contract's clauses follow the payment forms and the rework commitment above.

Hand the same summary to the next skill when it is part of the authorized work: `agile-intake` can use the problem definition, `agile-roadmap` the phases and dependencies, `agile-epic` or `agile-story` the deliveries and acceptance, and `agile-design` the journeys and states. An estimation or pricing skill receives the summary to size effort, calendar, and price with its own rules. The interview stays usable when those skills are absent.