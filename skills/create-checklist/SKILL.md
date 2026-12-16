---
name: create-checklist
description: Check or manage the session hooks that keep pending work in an agent's native checklist or closing status table. Use at main-session startup or when the owner asks to install, troubleshoot, or opt out of the hooks.
---

# Create checklist

Claude Code, Codex, Grok and OpenCode use their native checklists through
`TaskCreate`, `update_plan`, `todo_write` and `todowrite`, respectively. The
stop guards ask for untracked pending work to be recorded. The pi and agy
guards ask for a closing Markdown table with `Issue` or `Card` and `Situação`
columns. Worker edit guards require an initial checklist where supported.
The OpenCode edit guard requires `CHECKLIST_GUARD_OPENCODE_GATE=1`.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are, and so do the column names the guards require (`Issue` or `Card`, `Situação`).

## Project root

Hook settings and backups live under the current user's home directory,
shared by sessions across projects. Resolve the script relative to this skill's
directory. The current project and working directory do not select a target.
Ask before installing or removing the hooks, and keep the backup the script
writes.

## Session start

In a main session, when `SOHO_AGENT` is absent, run
`python3 <skill dir>/scripts/install.py status` at startup. Claude Code
can run the same read-only check through its installed SessionStart hook.
Skip the startup check when `SOHO_AGENT` is present, including an empty value,
or when checklist hooks are opted out. Workers still use their checklist guards.

If status reports `missing` or `modified`, tell the owner which targets need
attention. A `modified` result lists each affected script path and its reason
(`edited`, `outdated`, `missing script`, or `not executable`). Known earlier releases are
`outdated`.
Wait for the owner's explicit approval before running
`python3 <skill dir>/scripts/install.py install <targets>`. Only one session
per machine may edit the shared settings at a time. Use
`python3 <skill dir>/scripts/install.py uninstall <targets>` when the owner
requests removal.

## Opt out

Start the session with `SOHO_HOOKS_OFF=checklist` or `SOHO_HOOKS_OFF=all`.
In a supported terminal, use `soho-hooks off checklist`,
`soho-hooks status` and `soho-hooks on checklist`.

## Prompting

Use the harness's structured question tool to ask the owner whether to
install the missing hooks now or defer. Mention the target names and that
installation edits shared settings. In a noninteractive session, report
what is missing and defer installation.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/create-checklist/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.
