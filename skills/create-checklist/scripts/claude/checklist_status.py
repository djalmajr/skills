"""Read-only checklist hook inventory shared by the CLI and Claude SessionStart."""
import hashlib
import json
import os
import stat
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
CLAUDE_CHECK = os.path.join(HOME, ".claude/hooks/create-checklist-check.py")
CLAUDE_STATUS = os.path.join(HOME, ".claude/hooks/checklist_status.py")
CLAUDE_EDIT_MATCHER = "Edit|Write|NotebookEdit"

FILES = {
    "claude": (("claude/checklist-guard.py", CLAUDE_STOP, True),
               ("claude/checklist-start-guard.py", CLAUDE_START, True),
               ("claude/create-checklist-check.py", CLAUDE_CHECK, True),
               ("claude/checklist_status.py", CLAUDE_STATUS, False)),
    "codex": (("codex/checklist-guard-stop.py", CODEX_STOP, True),
              ("codex/checklist-guard-start.py", CODEX_START, True)),
    "grok": (("grok/checklist-guard-stop.py", GROK_STOP, True),
             ("grok/checklist-guard-start.py", GROK_START, True)),
    "pi": (("pi/checklist-table.ts", PI_EXT, False),),
    "agy": (("agy/checklist-table-guard.py", AGY_SCRIPT, True),),
    "opencode": (("opencode/checklist-guard.ts", OC_PLUGIN, False),),
    "soho-hooks": (("soho-hooks", SOHO_HOOKS_BIN, True),),
}


CODEX_EVENTS = (("Stop", CODEX_STOP, ""), ("PreToolUse", CODEX_START, "apply_patch"))
GROK_EVENTS = (("Stop", GROK_STOP, None), ("PreToolUse", GROK_START, GROK_EDIT_MATCHER))
AGY_EVENTS = (("Stop", f"python3 {quote(AGY_SCRIPT)}", ""),)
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


def config_error(path, message):
    return ValueError(f"{path}: {message}")


def reject_json_constant(value):
    raise ValueError(f"Unexpected constant {value}")


def unique_json_keys(pairs):
    data = {}
    for key, value in pairs:
        if key in data:
            raise ValueError(f"Duplicate key {key!r}")
        data[key] = value
    return data


def read_object(path):
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle, parse_constant=reject_json_constant,
                             object_pairs_hook=unique_json_keys)
    except FileNotFoundError:
        return None
    except ValueError as exc:
        raise config_error(path, f"Invalid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise config_error(path, "Expected a JSON object")
    return data


def read_event_config(path, key, events):
    data = read_object(path)
    if data is None:
        return None
    group = data.get(key, {})
    if not isinstance(group, dict):
        raise config_error(path, f"Expected an object at {key}")
    for event, _command, _matcher in events:
        entries = group.get(event, [])
        if not isinstance(entries, list):
            raise config_error(path, f"Expected an array at {key}.{event}")
        for entry in entries:
            if not isinstance(entry, dict):
                raise config_error(path, f"Expected an object in {key}.{event}")
            hooks = entry.get("hooks", [])
            if not isinstance(hooks, list) or any(not isinstance(hook, dict) for hook in hooks):
                raise config_error(path, f"Invalid hooks in {key}.{event}")
    return data


def hook_entry(command, matcher=None, timeout=15):
    entry = {"hooks": [{"type": "command", "command": command, "timeout": timeout}]}
    if matcher is not None:
        entry = {"matcher": matcher, **entry}
    return entry


def has_command(entries, command, matcher=None):
    """True when one entry runs the command for the expected matcher.

    An entry with the right command but another matcher does not fire on the
    intended events, so it does not count as a registration."""
    for entry in entries or []:
        if entry.get("matcher") != matcher:
            continue
        for hook in entry.get("hooks", []):
            if hook.get("type") == "command" and hook.get("command") == command:
                return True
    return False


AGY_CONFIG = {event: [hook_entry(command, matcher)] for event, command, matcher in AGY_EVENTS}


def event_checks(hooks, events):
    return {event: has_command(hooks.get(event), command, matcher)
            for event, command, matcher in events}


def claude_checks():
    hooks = read_json_or_empty(CLAUDE_JSON).get("hooks", {})
    return {**event_checks(hooks, CLAUDE_EVENTS),
            "scripts": all(os.path.isfile(path) and os.access(path, os.X_OK)
                           for path in (CLAUDE_STOP, CLAUDE_START, CLAUDE_CHECK)),
            "status_reader": os.path.isfile(CLAUDE_STATUS)}


def codex_checks():
    hooks = read_json_or_empty(CODEX_JSON).get("hooks", {})
    events = event_checks(hooks, CODEX_EVENTS)
    return {"stop": events["Stop"], "pre_tool_use": events["PreToolUse"],
            "scripts": all(os.path.isfile(path) and os.access(path, os.X_OK)
                           for path in (CODEX_STOP, CODEX_START))}


def grok_checks():
    data = read_event_config(GROK_JSON, "hooks", GROK_EVENTS) or {}
    return {"config": all(event_checks(data.get("hooks", {}), GROK_EVENTS).values()),
            "scripts": all(os.path.isfile(path) and os.access(path, os.X_OK)
                           for path in (GROK_STOP, GROK_START))}


def pi_checks():
    return {"extension": os.path.isfile(PI_EXT)}


def agy_checks():
    data = read_event_config(AGY_JSON, "checklist-table", AGY_EVENTS) or {}
    return {"config": all(event_checks(data.get("checklist-table", {}), AGY_EVENTS).values()),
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


def digest(path, suffix=b""):
    with open(path, "rb") as handle:
        sha = hashlib.sha256(handle.read())
    sha.update(suffix)
    return sha.hexdigest()


def script_issue(path, fingerprints, source, directly_executed):
    try:
        mode = os.stat(path).st_mode
        if not stat.S_ISREG(mode):
            return "missing script"
        # This module is a dependency, not an event command. Its installed
        # copy contains the fingerprint snapshot and cannot fingerprint itself.
        if path == CLAUDE_STATUS:
            return None if os.access(path, os.R_OK) else "missing script"
        if directly_executed and not os.access(path, os.X_OK):
            return "not executable"
        actual = digest(path)
    except FileNotFoundError:
        return "missing script"
    current, earlier = fingerprints[source]
    if actual != current:
        return "outdated" if actual in earlier else "edited"
    return None


def target_status(name, checks, fingerprints):
    if name == "claude":
        registered = all(checks[event] for event, _, _ in CLAUDE_EVENTS)
    elif name == "codex":
        registered = checks["stop"] and checks["pre_tool_use"]
    elif name in ("grok", "agy"):
        registered = checks["config"]
    elif name == "opencode":
        registered = checks["plugin"]
    elif name == "pi":
        registered = checks["extension"]
    else:
        registered = os.path.isfile(SOHO_HOOKS_BIN)

    if not registered:
        return {"status": "missing", **checks}
    issues = []
    for source, path, executable in FILES[name]:
        # Agy passes its script to Python. FILES also records its install mode.
        reason = script_issue(path, fingerprints, source, executable and name != "agy")
        if reason:
            issues.append({"path": path, "reason": reason})
    if issues:
        return {"status": "modified", "issues": issues, **checks}
    return {"status": "installed" if all(checks.values()) else "missing", **checks}


def report(names, fingerprints, *, strict=False):
    result = {}
    for name in names:
        footprint, check = TARGETS[name]
        try:
            try:
                os.stat(footprint)
            except FileNotFoundError:
                result[name] = {"status": "harness absent"}
                continue
            result[name] = target_status(name, check(), fingerprints)
        except (OSError, ValueError, AttributeError, TypeError):
            if strict:
                raise
            result[name] = {"status": "missing", "error": "Could not read hook configuration"}
            continue
    return result


def targets_with_status(result, value):
    return [name for name, info in result.items() if info["status"] == value]
