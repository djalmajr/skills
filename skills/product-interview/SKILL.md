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

Write the artifact in the user's language. Apply correct grammar and any required diacritics or script-specific characters. If the user's language is unclear, ask before generating output.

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

The roadmap and epic formats belong to the skills that own them; this skill only suggests them. The quote skeleton has no owning skill in the library, so it ships here: the confirmed scope fills the delivery and acceptance columns; the effort and price columns come from the quote model below when the project has no estimation skill, and stay empty when one does.

When journeys or states need a visual anchor before execution, suggest prototyping them through `agile-design`, which detects the canvas tool available in the project or session (e.g., OpenPencil when that is what the project uses); skip the suggestion when no tool is reachable.

### Quote model

Default complexity model, used at closing when the project has no estimation skill; when one exists, defer to it and provide these tiers and effort as input.

- Tier per item with objective criteria — external integrations, regulated domain, business-rule density, reversibility: S, M, L, XL.
- Effort per tier: S 8-16h · M 20-32h · L 40-72h · XL 80h+.
- Split effort into implementation (AI agents, compressed by a parameterizable compression factor) and external/human (provider homologation, acceptance, training — never compressed); the timeline compresses only on the implementation side, external gates (homologation, licensing) stay unchanged; per-package totals show the impl/ext split for transparency.
- Start pricing from real operation facts (team per role, channels in operation with dedicated staff, volume, current tooling, legacy), each with source and date; their absence blocks pricing; facts outrank interview premises and affected items are re-estimated and flagged — with AI-compressed prices, a small hours delta moves a large percentage at market entry points.
- License price = effort × hourly rate; the rate, the compression factor and the monthly bands are configurable parameters of the project, never hardcoded in the skill.
- Monthly fee by license-value band, also parameterized.
- For micro and small businesses, prefer rounded package prices at market entry points, lower monthly bands, and financing as the entry path.
- Quote both cases — MVP and full mode — with the same model; the full mode by increment.
- When the deliverable reaches a non-technical client, the client-facing document translates the calculation: a value promise in business language and price drivers per package (third-party integrations, legal obligations, business rules — not screen counts); each package declares its items one by one (name, what it does for the client, construction and external hours, package price) — a package-level summary alone is not accepted; a "why this timeline" narrative (phases with dependencies, external prerequisites in parallel, what can delay); the monthly fee explained as maintenance of regulatory validity and integrations; the tier calculation stays in the internal skeleton; totals per scenario with the meaning of each. The document must be self-explanatory: executive summary at the top, a "how to read the prices" block with a worked example before the tables, and column names in common language (construction by AI, external adjustments, package price) — technical names only when the reading block accompanies the table. Use a mermaid Gantt (phases, opening milestone, external prerequisites in parallel) as the reference visualization — the Gantt shows period and deliveries, not calculation — and other charts the format supports when they help; in AsciiDoc output, render diagrams with the `[mermaid]` block attribute. Use `templates/client-proposal.md`.
- Present the payment-model spectrum as variants of the same quoted price, without a new tier calculation, all non-exclusive, under one principle: the source code follows every contracted model (use, modify, self-host) and financing is the cheap exception. At most three models — perpetual license + monthly with code; a single non-exclusive financing model without code during the term whose term-end paths are (a) support-only monthly or ending, or (b) buyout of the remaining (parameter) delivering the code, with the identity financing + buyout = 100% appearing once, inside the model; and dedicated development (exclusivity or dedicated base) quoted separately, declared as outside the models. Outcome or payment variations are paths and parameters of the same model, never sub-models. The financing model carries mandatory clauses: data export in open format (including on ending or default), suspension after default with grace period and notice, explicit declaration that exclusivity never transfers; percentages and terms are project parameters. Each model shows a complete worked example in the project currency whose sums close explicitly (down payment + installments = financed total; financed total + buyout = 100% of the base price); percentages appear only as labels of numbers, never as loose bases. Client-facing premises are the client's business facts in the form "we assumed X; if not X, then Y (adjustment before signing)" — never the provider's internal parameters (rate, compression factor), which stay in the internal skeleton; the monthly is a fixed band fixed at signing; third-party delays move the date, not the price; the document closes stating that after signing nothing changes; every revision audits jargon — acronyms and technical terms get a plain-language explanation at first occurrence or are removed, and the audit also covers foreign words. The client-facing document is written in the client's language at lay-reader level (for pt-BR projects, plain Brazilian Portuguese): English only for terms a lay reader already knows (site, app, Pix, WhatsApp, payment link); everything else in Portuguese (buyout → compra do código-fonte; kickoff → início do projeto; backoffice → gestão/painel; lite → leve; milestone → marco; checkout → retirada). Word deliverables build from the AsciiDoc master through docbook + pandoc, hiding mermaid with a conditional attribute and letting fallback tables take over; the toolchain per format lives in [output toolchain](references/output-toolchain.md).

Hand the same summary to the next skill when it is part of the authorized work: `agile-intake` can use the problem definition, `agile-roadmap` the phases and dependencies, `agile-epic` or `agile-story` the deliveries and acceptance, and `agile-design` the journeys and states. An estimation or pricing skill receives the summary to size effort, calendar, and price with its own rules. The interview stays usable when those skills are absent.