#!/usr/bin/env python3
"""Install, uninstall, and check the bundled checklist hooks.

Usage: install.py install|uninstall|status [target ...]  (default: all)
"""
import datetime
import filecmp
import json
import os
import shutil
import sys

sys.dont_write_bytecode = True
from claude import checklist_status as status

from claude.checklist_status import (
    AGY_JSON, AGY_SCRIPT, AGY_STATE, CLAUDE_CHECK, CLAUDE_JSON, CLAUDE_START,
    CLAUDE_STATUS, CLAUDE_STOP, CODEX_JSON, CODEX_START, CODEX_STOP, GROK_JSON,
    GROK_START, GROK_STOP, HOME, OC_JSON, OC_PLUGIN, PI_EXT, SOHO_HOOKS_BIN,
    SOHO_HOOKS_DIR, has_command, hook_entry, read_json, read_json_or_empty,
)

STAGING = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HOME, ".local/state/checklist-hooks/manifest.json")
STAMP = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")

FILES = {
    "claude": [("claude/checklist-guard.py", CLAUDE_STOP, True),
               ("claude/checklist-start-guard.py", CLAUDE_START, True),
               ("claude/checklist-hooks-check.py", CLAUDE_CHECK, True),
               ("claude/checklist_status.py", CLAUDE_STATUS, False)],
    "codex": [("codex/checklist-guard-stop.py", CODEX_STOP, True),
              ("codex/checklist-guard-start.py", CODEX_START, True)],
    "grok": [("grok/checklist-guard-stop.py", GROK_STOP, True),
             ("grok/checklist-guard-start.py", GROK_START, True)],
    "pi": [("pi/checklist-table.ts", PI_EXT, False)],
    "agy": [("agy/checklist-table-guard.py", AGY_SCRIPT, True)],
    "opencode": [("opencode/checklist-guard.ts", OC_PLUGIN, False)],
}

SOHO_HOOKS_FILE = ("soho-hooks", SOHO_HOOKS_BIN, True)


def load_manifest():
    try:
        with open(MANIFEST, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def save_manifest(data):
    os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
    write_json(MANIFEST, data, backup=False)


def backup(path):
    """Create a uniquely named dated backup."""
    if not os.path.exists(path):
        return None
    n = 0
    while True:
        target = f"{path}.bak-checklist-{STAMP}" + (f"-{n}" if n else "")
        try:
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            n += 1
            continue
        os.close(fd)
        shutil.copy2(path, target)
        return target


def read_json_created(path, record):
    """Read the config and record whether the installer creates it."""
    if not os.path.exists(path):
        record["config_created"] = True
        return {}
    return read_json(path)


def write_json(path, data, backup=True):
    if backup:
        globals()["backup"](path)
    tmp = f"{path}.tmp-checklist"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    with open(tmp, encoding="utf-8") as handle:
        json.load(handle)
    os.replace(tmp, path)


def install_files(tool, manifest, files):
    record = manifest.setdefault(tool, {}).setdefault("files", {})
    for rel, dest, executable in files:
        src = os.path.join(STAGING, rel)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        entry = record.get(dest)
        if entry is None:
            if os.path.exists(dest) and filecmp.cmp(src, dest, shallow=False):
                # An identical pre-existing file stays in place on uninstall.
                record[dest] = {"preexisting": True}
                continue
            # Save a pre-existing file before the first replacement.
            record[dest] = {"preexisting": False, "preexisting_backup": backup(dest)}
        elif entry.get("preexisting"):
            continue
        if os.path.exists(dest) and filecmp.cmp(src, dest, shallow=False):
            continue
        shutil.copy2(src, dest)
        if executable:
            os.chmod(dest, 0o755)


def uninstall_files(tool, manifest, files):
    record = manifest.get(tool, {}).get("files", {})
    for _rel, dest, _executable in files:
        entry = record.get(dest)
        if entry is None or entry.get("preexisting"):
            continue
        if os.path.exists(dest):
            os.remove(dest)
        previous = entry.get("preexisting_backup")
        if previous and os.path.exists(previous):
            shutil.copy2(previous, dest)


def drop_command(entries, command):
    kept = []
    for entry in entries or []:
        hooks = [h for h in entry.get("hooks", []) if h.get("command") != command]
        if hooks == entry.get("hooks", []):
            kept.append(entry)
        elif hooks:
            kept.append({**entry, "hooks": hooks})
    return kept


def configure_event_hooks(action, manifest, name, config_path, events, timeout):
    record = manifest.setdefault(name, {})
    added = record.setdefault("added_events", [])
    if action == "install":
        data = read_json_created(config_path, record)
        hooks = data.get("hooks")
        if hooks is None:
            # Record ownership of the hooks key for uninstall.
            record.setdefault("hooks_key_created", True)
            hooks = data["hooks"] = {}
        else:
            record.setdefault("hooks_key_created", False)
        created = record.setdefault("created_events", [])
        changed = False
        for event, command, matcher in events:
            if not has_command(hooks.get(event), command):
                if event not in hooks and event not in created:
                    created.append(event)
                hooks.setdefault(event, []).append(hook_entry(command, matcher, timeout))
                if event not in added:
                    added.append(event)
                changed = True
        if changed:
            write_json(config_path, data)
    elif action == "uninstall":
        if os.path.exists(config_path):
            data = read_json(config_path)
            hooks = data.get("hooks", {})
            # Only remove event arrays that the installer created. Older manifests
            # lack this field and retain empty arrays.
            created = set(record.get("created_events", []))
            changed = False
            for event, command, _matcher in events:
                if event in added and has_command(hooks.get(event), command):
                    hooks[event] = drop_command(hooks.get(event), command)
                    if not hooks[event] and event in created:
                        del hooks[event]
                    changed = True
            if changed and not hooks and record.get("hooks_key_created"):
                del data["hooks"]
            if changed:
                if record.get("config_created") and not data:
                    os.remove(config_path)
                else:
                    write_json(config_path, data)


def claude(action, manifest):
    if action == "install":
        # Read the shared settings before copying files so invalid JSON can't
        # strand an unrecorded backup.
        read_json_or_empty(CLAUDE_JSON)
        install_files("claude", manifest, FILES["claude"])
    configure_event_hooks(action, manifest, "claude", CLAUDE_JSON, status.CLAUDE_EVENTS, 5)
    if action == "uninstall":
        uninstall_files("claude", manifest, FILES["claude"])
    return status.claude_checks()


def codex(action, manifest):
    if action == "install":
        install_files("codex", manifest, FILES["codex"])
    configure_event_hooks(action, manifest, "codex", CODEX_JSON, status.CODEX_EVENTS, 15)
    if action == "uninstall":
        uninstall_files("codex", manifest, FILES["codex"])
    return status.codex_checks()


def grok(action, manifest):
    wanted = status.GROK_CONFIG
    record = manifest.setdefault("grok", {})
    if action == "install":
        install_files("grok", manifest, FILES["grok"])
        current = None
        if os.path.exists(GROK_JSON):
            try:
                current = read_json(GROK_JSON)
            except ValueError:
                current = None
        if "config_state" not in record:
            if current == wanted:
                record["config_state"] = "preexisting"
            elif os.path.exists(GROK_JSON):
                record["config_state"] = "replaced"
                record["config_preexisting_backup"] = backup(GROK_JSON)
            else:
                record["config_state"] = "created"
        if current != wanted and record["config_state"] != "preexisting":
            write_json(GROK_JSON, wanted, backup=False)
    elif action == "uninstall":
        state = record.get("config_state")
        if state in ("created", "replaced") and os.path.exists(GROK_JSON):
            os.remove(GROK_JSON)
        previous = record.get("config_preexisting_backup")
        if state == "replaced" and previous and os.path.exists(previous):
            shutil.copy2(previous, GROK_JSON)
        uninstall_files("grok", manifest, FILES["grok"])
    return status.grok_checks()


def pi(action, manifest):
    if action == "install":
        install_files("pi", manifest, FILES["pi"])
    elif action == "uninstall":
        uninstall_files("pi", manifest, FILES["pi"])
    return status.pi_checks()


def agy(action, manifest):
    wanted = status.AGY_CONFIG
    record = manifest.setdefault("agy", {})
    if action == "install":
        if "state_preexisting" not in record:
            record["state_preexisting"] = os.path.exists(AGY_STATE)
        install_files("agy", manifest, FILES["agy"])
        data = read_json_created(AGY_JSON, record)
        changed = False
        if "key_state" not in record:
            if "checklist-table" not in data:
                record["key_state"] = "created"
            elif data["checklist-table"] == wanted:
                record["key_state"] = "preexisting"
            else:
                record["key_state"] = "replaced"
                record["key_previous"] = data["checklist-table"]
        if data.get("checklist-table") != wanted and record["key_state"] != "preexisting":
            data["checklist-table"] = wanted
            changed = True
        if changed:
            write_json(AGY_JSON, data)
    elif action == "uninstall":
        if os.path.exists(AGY_JSON):
            data = read_json(AGY_JSON)
            changed = False
            state = record.get("key_state")
            if state == "created" and "checklist-table" in data:
                del data["checklist-table"]
                changed = True
            elif state == "replaced":
                data["checklist-table"] = record.get("key_previous")
                changed = True
            if changed:
                if record.get("config_created") and not data:
                    os.remove(AGY_JSON)
                else:
                    write_json(AGY_JSON, data)
        uninstall_files("agy", manifest, FILES["agy"])
        if record.get("state_preexisting") is False:
            # Remove the state directory only when it was absent at install time.
            shutil.rmtree(AGY_STATE, ignore_errors=True)
    return status.agy_checks()


def opencode(action, manifest):
    record = manifest.setdefault("opencode", {})
    if action == "install":
        install_files("opencode", manifest, FILES["opencode"])
        data = read_json_created(OC_JSON, record)
        experimental = data.get("experimental")
        if "todo_previous" not in record:
            if isinstance(experimental, dict) and "todo" in experimental:
                record["todo_previous"] = {"present": True, "value": experimental["todo"]}
            else:
                record["todo_previous"] = {"present": False,
                                           "experimental_present": isinstance(experimental, dict)}
        if not (isinstance(experimental, dict) and experimental.get("todo") is True):
            data.setdefault("experimental", {})["todo"] = True
            write_json(OC_JSON, data)
    elif action == "uninstall":
        previous = record.get("todo_previous")
        if os.path.exists(OC_JSON) and previous is not None:
            data = read_json(OC_JSON)
            experimental = data.get("experimental")
            if previous.get("present"):
                data.setdefault("experimental", {})["todo"] = previous.get("value")
            elif isinstance(experimental, dict):
                experimental.pop("todo", None)
                if not experimental and not previous.get("experimental_present"):
                    data.pop("experimental", None)
            if record.get("config_created") and not data:
                os.remove(OC_JSON)
            else:
                write_json(OC_JSON, data)
        uninstall_files("opencode", manifest, FILES["opencode"])
    return status.opencode_checks()


def soho_hooks(action, manifest):
    if action == "install":
        if not os.path.isdir(SOHO_HOOKS_DIR):
            # Require an existing bin directory for the optional command.
            return {"installed": False,
                    "missing": "~/.local/bin does not exist: create it and run install again"}
        install_files("soho-hooks", manifest, [SOHO_HOOKS_FILE])
    elif action == "uninstall":
        uninstall_files("soho-hooks", manifest, [SOHO_HOOKS_FILE])
    if os.path.exists(SOHO_HOOKS_BIN):
        return {"installed": True}
    if not os.path.isdir(SOHO_HOOKS_DIR):
        return {"installed": False, "missing": "~/.local/bin does not exist"}
    return {"installed": False}


TOOLS = {"claude": claude, "codex": codex, "grok": grok, "pi": pi, "agy": agy, "opencode": opencode,
         "soho-hooks": soho_hooks}


def main(argv):
    if not argv or argv[0] not in ("install", "uninstall", "status"):
        print(__doc__)
        return 2
    action, names = argv[0], argv[1:] or list(TOOLS)
    unknown = [n for n in names if n not in TOOLS]
    if unknown:
        print(f"Unknown target: {', '.join(unknown)}", file=sys.stderr)
        return 2
    if action == "status":
        result = status.report(names)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return int(bool(status.missing(result)))
    manifest = load_manifest()
    result = {}
    for name in names:
        if action == "uninstall" and name not in manifest:
            result[name] = "No manifest record: nothing removed"
            continue
        result[name] = TOOLS[name](action, manifest)
        if action == "uninstall":
            manifest.pop(name, None)
    save_manifest(manifest)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
