# Create checklist

These hooks keep pending work in the harness's native checklist or a closing
status table. See [the skill](../../skills/create-checklist/SKILL.md) for
session startup and opt-out instructions.

From the skill directory, run `python3 scripts/install.py status` to list
all targets. Status uses the target's configuration footprint under the
current user's home. It exits 1 if any target is `missing` or `modified`,
and 0 otherwise.

| Status | Meaning |
|---|---|
| `installed` | The required registration or discovery file is present, the guard scripts match the bundle, directly executed scripts are executable, and any required setting is enabled. |
| `modified` | The registration or discovery file is present, and at least one script needs attention. Each entry in `issues` has a `path` and `reason`. |
| `missing` | A present target lacks a required registration, discovery file, or setting. |
| `harness absent` | The target has no configuration footprint. |

Script reasons are `edited` for unrecognized bytes, `outdated` for bytes
matching a known earlier release, `missing script` for an unavailable script
whose registration remains, and `not executable` for a direct command whose
script lacks execute permission. Claude SessionStart reports missing and
modified targets in one notice. When another target is installed or uninstalled,
the installer refreshes the bundle snapshot in the installed Claude reader
after checking its manifest ownership.

Install or uninstall selected targets with
`python3 scripts/install.py install <targets>` or
`python3 scripts/install.py uninstall <targets>`. Omitting targets selects
all seven. Get the owner's approval and coordinate a single writer because
these settings are shared by every session on the machine.

| Target | Settings and hook locations under the home directory |
|---|---|
| `claude` | `.claude/settings.json` and `.claude/hooks/`. Registers Stop, PreToolUse for edits, and a read-only SessionStart notice. The guards read the session's tasks from the running profile: `$CLAUDE_CONFIG_DIR/tasks/`, else the config directory in the hook's `transcript_path`, else `~/.claude/tasks/`. |
| `codex` | `.codex/hooks.json` and `.codex/hooks/`. Trust newly installed hooks in Codex and check them with `/hooks`. |
| `grok` | `.grok/hooks/checklist-guard.json` and scripts beside it. |
| `pi` | `.pi/agent/extensions/checklist-table.ts`, discovered by pi. |
| `agy` | `.gemini/config/hooks.json` and `.gemini/config/hooks/`. |
| `opencode` | `.config/opencode/opencode.json` and `.config/opencode/plugins/`. Enables `experimental.todo`. |
| `soho-hooks` | `.local/bin/soho-hooks`. Installation requires an existing `.local/bin/`. |

Install validates the selected JSON configuration files before copying any
hooks. Each target saves its ownership record atomically under
`.local/state/checklist-hooks/` after its edits complete. If an edit or
manifest write fails, the installer attempts to roll back that target's edits.

The installer makes dated `.bak-checklist-*` copies before rewriting or
deleting existing settings files or hook scripts. Uninstall removes one exact match per recorded hook
entry and preserves other entries. It deletes installer-created settings
files only when empty. It reverts OpenCode's prior `experimental.todo`
value only while that setting still has the installed value. It restores a
replaced hook script only while the installed copy is unchanged.

To upgrade the earlier checklist-hooks package, run the same install command.
The installer recognizes recorded files whose bytes match a known release
and updates them in place. Uninstall also recognizes those releases directly.
Both operations list unresolved paths under `kept` and retain their ownership
records. Before removing, restoring or replacing a script, the installer checks
the managed JSON files for remaining commands that name it directly or as a
literal shell argument. An edited registration keeps its record and the script
it references until the reference is removed and uninstall runs again. An
upgrade can update scripts used only by their exact installer-owned entries.
`kept_references` lists the configuration paths holding each script. An
unreadable managed JSON file stops the operation before any edit. Legacy
feedback files, registrations, and records stay with soho.

The Codex and agy command format requires home paths with no spaces or shell
metacharacters.

Run the package tests from the repository root:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s skills/create-checklist/tests -p 'test_*.py'
bun test skills/create-checklist/tests/checklist/ts
```
