---
name: ux-flows
description: Former name of the qa-workflow skill, kept so that old commands and notes still find it. Use qa-workflow. Load this one only when a command, a note or a file names ux-flows.
---

# UX flows is now QA workflow

The skill `ux-flows` was renamed to `qa-workflow`. This one has no content of its own.

1. When `qa-workflow` is among the available skills, load it and carry out the request there, with the same arguments: `/ux-flows plan` is `/qa-workflow plan`.
2. When it is not, say so and give the command that installs it, `npx skills add djalmajr/skills --skill qa-workflow -g`. Run it only with the user's yes. A session that is open may need to start again to see the new skill.

Every file of the former skill has the same place inside the folder of `qa-workflow`.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are. Product UI copy, sample data, text quoted from the product and the locale of a recorded app follow the product's locale.

## Project root

Nothing in a project changes with the name. The catalog in `docs/ux`, the `ux` section of `skills.config.json`, `coverage.config.json` and the scripts in `tools/coverage` stay where they are. When a file of the project names `ux-flows`, propose the new name in a change that already touches that file.

## Prompting

Ask only before installing. In a noninteractive session, stop after giving the command.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/ux-flows/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.
