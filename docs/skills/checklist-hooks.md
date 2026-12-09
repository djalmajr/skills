# Checklist hooks

These hooks keep pending work in the harness's native checklist or a closing
status table. See [the skill](../../skills/checklist-hooks/SKILL.md) for
session startup and opt-out instructions.

From the skill directory, run `python3 scripts/install.py status` to list
all targets. Status uses the target's configuration footprint under the
current user's home. It exits 1 if a present target is missing hooks and 0
if every present target has its hooks. A target with no configuration
footprint is reported as `harness absent`.

Install or uninstall selected targets with
`python3 scripts/install.py install <targets>` or
`python3 scripts/install.py uninstall <targets>`. Omitting targets selects
all seven. Get the owner's approval and coordinate a single writer because
these settings are shared by every session on the machine.

| Target | Settings and hook locations under the home directory |
|---|---|
| `claude` | `.claude/settings.json` and `.claude/hooks/`. Registers Stop, PreToolUse for edits, and a read-only SessionStart notice. |
| `codex` | `.codex/hooks.json` and `.codex/hooks/`. Trust newly installed hooks in Codex and check them with `/hooks`. |
| `grok` | `.grok/hooks/checklist-guard.json` and scripts beside it. |
| `pi` | `.pi/agent/extensions/checklist-table.ts`, discovered by pi. |
| `agy` | `.gemini/config/hooks.json` and `.gemini/config/hooks/`. |
| `opencode` | `.config/opencode/opencode.json` and `.config/opencode/plugins/`. Enables `experimental.todo`. |
| `soho-hooks` | `.local/bin/soho-hooks`. Installation requires an existing `.local/bin/`. |

The installer keeps its ownership manifest under
`.local/state/checklist-hooks/` and makes dated `.bak-checklist-*` backups
before rewriting existing shared config files. Uninstall uses the manifest to
remove the installed entries and restore replaced files. The port retains the
existing Codex and agy command format, which requires home paths with no
spaces or shell metacharacters.

Run the package tests from the repository root:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s skills/checklist-hooks/tests -p 'test_*.py'
bun test skills/checklist-hooks/tests/checklist/ts
```
