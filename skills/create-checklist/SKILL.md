---
name: create-checklist
description: Check or manage the session hooks that keep pending work in an agent's native checklist or closing status table. Use at main-session startup or when the owner asks to install, troubleshoot, or opt out of the hooks.
---

# Create checklist

- Claude Code/Codex/Grok/OpenCode: native checklists (`TaskCreate`/`update_plan`/`todo_write`/`todowrite`); stop guards require recording untracked pending work.
- pi/agy: stop guards require closing Markdown table (`Issue`|`Card`, `Situação`).
- Worker edit guards: initial checklist where supported. OpenCode edit guard: `CHECKLIST_GUARD_OPENCODE_GATE=1`.

## Language

Write every artifact and reply in the user's language, with correct grammar and any required diacritics or script-specific characters. Use another language only when the user explicitly asks for it, or when the project documents a language rule (in `AGENTS.md`, `CLAUDE.md`, or its writing guide) for files committed to the repository or for documents addressed to its client or users: that project rule wins over the user's language. This skill and its templates are in English: translate headers and content. Code, identifiers, commands, file paths and tool names stay as they are, and so do the column names the guards require (`Issue` or `Card`, `Situação`).

## Project root

Settings/backups: user's home, shared across projects/sessions. Scripts relative to this skill's directory; project/cwd select no target. Ask before install/remove; keep script's backup.

## Session start

Main session, `SOHO_AGENT` absent: startup-run `python3 <skill dir>/scripts/install.py status` (Claude Code: installed SessionStart hook, read-only). Skip if `SOHO_AGENT` present (even empty)/opted out. Workers: checklist guards still apply.

- `missing`/`modified`: name targets needing attention; `modified` lists script path + reason (`edited`, `outdated`, `missing script`, `not executable`); known earlier releases = `outdated`.
- Explicit owner approval before `python3 <skill dir>/scripts/install.py install <targets>`; one session/machine edits shared settings at a time.
- Owner-requested removal: `python3 <skill dir>/scripts/install.py uninstall <targets>`.

## Opt out

Session start: `SOHO_HOOKS_OFF=checklist` or `SOHO_HOOKS_OFF=all`. Supported terminal: `soho-hooks off checklist`, `soho-hooks status`, `soho-hooks on checklist`.

## Prompting

Structured-question tool: install missing hooks now or defer? Name targets; note install edits shared settings. Noninteractive: report missing, defer.

## Improving this skill

This skill is maintained at https://github.com/djalmajr/skills, in `skills/create-checklist/`. When using it reveals a gap, a wrong instruction or a better default, propose the change upstream instead of editing the installed copy:

- With the user's approval, open a draft pull request with the smallest change that fixes it, the evidence (what happened, the command and its output) and how you validated it. When the fix is unclear, open an issue instead.
- Keep the proposal generic: no secrets, credentials, customer data, private project names, internal URLs or local paths. Usage metrics and model comparisons stay in the project's own notes, not in the skill.
- Follow the repository's `AGENTS.md`: English, `npm test` before the pull request.
