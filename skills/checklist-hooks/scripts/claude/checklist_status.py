"""Read-only checklist hook inventory shared by the CLI and Claude SessionStart."""
import json
import os
from shlex import quote

HOME = os.path.expanduser("~")

CODEX_STOP = os.path.join(HOME, ".codex/hooks/checklist-guard-stop.py")
CODEX_START = os.path.join(HOME, ".codex/hooks/checklist-guard-start.py")
CODEX_JSON = os.path.join(HOME, ".codex/hooks.json")
GROK_STOP = os.path.join(HOME, ".grok/hooks/checklist-guard-stop.py")
GROK_START = os.path.join(HOME, ".grok/hooks/checklist-guard-start.py")
GROK_JSON = os.path.join(HOME, ".grok/hooks/checklist-guard.json")
PI_EXT = os.path.join(HOME, ".pi/agent/extensions/checklist-table.ts")
AGY_SCRIPT = os.path.join(HOME, ".gemini/config/hooks/checklist-table-guard.py")
AGY_JSON = os.path.join(HOME, ".gemini/config/hooks.json")
AGY_STATE = os.path.join(HOME, ".gemini/config/hooks/.checklist-state")
OC_PLUGIN = os.path.join(HOME, ".config/opencode/plugins/checklist-guard.ts")
OC_JSON = os.path.join(HOME, ".config/opencode/opencode.json")
SOHO_HOOKS_DIR = os.path.join(HOME, ".local/bin")
SOHO_HOOKS_BIN = os.path.join(SOHO_HOOKS_DIR, "soho-hooks")

GROK_EDIT_MATCHER = "search_replace|apply_patch|write|hashline_edit"

CLAUDE_JSON = os.path.join(HOME, ".claude/settings.json")
CLAUDE_STOP = os.path.join(HOME, ".claude/hooks/checklist-guard.py")
CLAUDE_START = os.path.join(HOME, ".claude/hooks/checklist-start-guard.py")
CLAUDE_CHECK = os.path.join(HOME, ".claude/hooks/checklist-hooks-check.py")
CLAUDE_STATUS = os.path.join(HOME, ".claude/hooks/checklist_status.py")
CLAUDE_EDIT_MATCHER = "Edit|Write|NotebookEdit"


CODEX_EVENTS = (("Stop", CODEX_STOP, ""), ("PreToolUse", CODEX_START, "apply_patch"))
CLAUDE_EVENTS = (
    ("Stop", quote(CLAUDE_STOP), None),
    ("PreToolUse", quote(CLAUDE_START), CLAUDE_EDIT_MATCHER),
    ("SessionStart", quote(CLAUDE_CHECK), None),
)


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def read_json_or_empty(path):
    """Treat an absent config file as an empty document."""
    try:
        return read_json(path)
    except FileNotFoundError:
        return {}


def hook_entry(command, matcher=None, timeout=15):
    entry = {"hooks": [{"type": "command", "command": command, "timeout": timeout}]}
    if matcher is not None:
        entry = {"matcher": matcher, **entry}
    return entry


def has_command(entries, command):
    for entry in entries or []:
        for hook in entry.get("hooks", []):
            if hook.get("command") == command:
                return True
    return False


GROK_CONFIG = {"hooks": {"Stop": [hook_entry(GROK_STOP)],
                         "PreToolUse": [hook_entry(GROK_START, GROK_EDIT_MATCHER)]}}
AGY_CONFIG = {"Stop": [hook_entry(f"python3 {AGY_SCRIPT}", "")]}


def event_checks(path, events):
    hooks = read_json_or_empty(path).get("hooks", {})
    return {event: has_command(hooks.get(event), command)
            for event, command, _matcher in events}


def claude_checks():
    return {**event_checks(CLAUDE_JSON, CLAUDE_EVENTS),
            "scripts": all(os.path.isfile(path) and os.access(path, os.X_OK)
                           for path in (CLAUDE_STOP, CLAUDE_START, CLAUDE_CHECK)),
            "status_reader": os.path.isfile(CLAUDE_STATUS)}


def codex_checks():
    events = event_checks(CODEX_JSON, CODEX_EVENTS)
    return {"stop": events["Stop"], "pre_tool_use": events["PreToolUse"],
            "scripts": all(os.path.isfile(path) for path in (CODEX_STOP, CODEX_START))}


def grok_checks():
    return {"config": read_json_or_empty(GROK_JSON) == GROK_CONFIG,
            "scripts": all(os.path.isfile(path) for path in (GROK_STOP, GROK_START))}


def pi_checks():
    return {"extension": os.path.isfile(PI_EXT)}


def agy_checks():
    return {"config": read_json_or_empty(AGY_JSON).get("checklist-table") == AGY_CONFIG,
            "script": os.path.isfile(AGY_SCRIPT)}


def opencode_checks():
    experimental = read_json_or_empty(OC_JSON).get("experimental")
    return {"todo": isinstance(experimental, dict) and experimental.get("todo") is True,
            "plugin": os.path.isfile(OC_PLUGIN)}


def soho_hooks_checks():
    return {"installed": os.path.isfile(SOHO_HOOKS_BIN) and os.access(SOHO_HOOKS_BIN, os.X_OK)}


TARGETS = {
    "claude": (os.path.dirname(CLAUDE_JSON), claude_checks),
    "codex": (os.path.dirname(CODEX_JSON), codex_checks),
    "grok": (os.path.join(HOME, ".grok"), grok_checks),
    "pi": (os.path.join(HOME, ".pi"), pi_checks),
    "agy": (os.path.join(HOME, ".gemini/config"), agy_checks),
    "opencode": (os.path.dirname(OC_JSON), opencode_checks),
    "soho-hooks": (SOHO_HOOKS_DIR, soho_hooks_checks),
}


def report(names, *, strict=False):
    result = {}
    for name in names:
        footprint, check = TARGETS[name]
        try:
            try:
                os.stat(footprint)
            except FileNotFoundError:
                result[name] = {"status": "harness absent"}
                continue
            checks = check()
        except (OSError, ValueError, AttributeError, TypeError):
            if strict:
                raise
            result[name] = {"status": "missing", "error": "Could not read hook configuration"}
            continue
        result[name] = {"status": "installed" if all(checks.values()) else "missing", **checks}
    return result


def missing(result):
    return [name for name, info in result.items() if info["status"] == "missing"]
