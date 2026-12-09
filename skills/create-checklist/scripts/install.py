#!/usr/bin/env python3
"""Install, uninstall, and check the bundled checklist hooks.

Usage: install.py install|uninstall|status [target ...]  (default: all)
"""
import datetime
import filecmp
import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile

sys.dont_write_bytecode = True
from claude import checklist_status as status

from claude.checklist_status import (
    AGY_JSON, AGY_SCRIPT, CLAUDE_CHECK, CLAUDE_JSON, CLAUDE_START,
    CLAUDE_STATUS, CLAUDE_STOP, CODEX_JSON, CODEX_START, CODEX_STOP, GROK_JSON,
    GROK_START, GROK_STOP, HOME, OC_JSON, OC_PLUGIN, PI_EXT, SOHO_HOOKS_BIN,
    SOHO_HOOKS_DIR, config_error, has_command, hook_entry, read_event_config, read_object,
)

STAGING = os.path.dirname(os.path.abspath(__file__))
# Kept under the earlier package name so existing installations stay owned.
MANIFEST = os.path.join(HOME, ".local/state/checklist-hooks/manifest.json")
STAMP = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")

FILES = {
    "claude": [("claude/checklist-guard.py", CLAUDE_STOP, True),
               ("claude/checklist-start-guard.py", CLAUDE_START, True),
               ("claude/create-checklist-check.py", CLAUDE_CHECK, True),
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


# Each entry names the shared object containing this installer's event arrays.
EVENT_CONFIGS = {
    "claude": (CLAUDE_JSON, "hooks", status.CLAUDE_EVENTS, 5),
    "codex": (CODEX_JSON, "hooks", status.CODEX_EVENTS, 15),
    "grok": (GROK_JSON, "hooks", status.GROK_EVENTS, 15),
    "agy": (AGY_JSON, "checklist-table", status.AGY_EVENTS, 15),
}
TOOLS = tuple(status.TARGETS)


def read_target_config(name):
    if name in EVENT_CONFIGS:
        path, key, events, _timeout = EVENT_CONFIGS[name]
        return read_event_config(path, key, events)
    if name == "opencode":
        data = read_object(OC_JSON)
        if data is not None and not isinstance(data.get("experimental", {}), dict):
            raise config_error(OC_JSON, "Expected an object at experimental")
        return data
    return None


def backup(path):
    """Keep a dated copy of an existing regular file before every destructive edit."""
    if not os.path.lexists(path):
        return None
    if not stat.S_ISREG(os.lstat(path).st_mode):
        raise config_error(path, "Expected a regular file")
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


def atomic_write(path, write):
    fd, temp = tempfile.mkstemp(prefix=f".{os.path.basename(path)}.", dir=os.path.dirname(path))
    os.close(fd)
    try:
        write(temp)
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.remove(temp)


def write_json(path, data):
    def encode(temp):
        if os.path.exists(path):
            os.chmod(temp, stat.S_IMODE(os.stat(path).st_mode))
        with open(temp, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write("\n")

    atomic_write(path, encode)


def copy_file(source, dest, executable=False):
    def copy(temp):
        shutil.copy2(source, temp)
        if executable:
            os.chmod(temp, 0o755)

    atomic_write(dest, copy)


class TargetEdits:
    """Roll back completed file edits if this target cannot commit its manifest."""

    def __init__(self):
        self.edits = []
        self.directories = []

    def ensure_parent(self, path):
        directory = os.path.dirname(path)
        if not os.path.isdir(directory):
            self.ensure_parent(directory)
            os.mkdir(directory)
            self.directories.append(directory)

    def change(self, path, apply):
        previous = backup(path)
        self.ensure_parent(path)
        apply()
        self.edits.append((path, previous))
        return previous

    def rollback(self):
        errors = []
        for path, previous in reversed(self.edits):
            try:
                if previous is None:
                    os.remove(path)
                else:
                    copy_file(previous, path)
            except OSError as exc:
                errors.append(str(exc))
        for directory in reversed(self.directories):
            try:
                os.rmdir(directory)
            except OSError as exc:
                errors.append(str(exc))
        return errors


def digest(path):
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def owns_file(src, dest, entry):
    if not os.path.isfile(dest) or os.path.islink(dest):
        return False
    if "installed_digest" not in entry:
        # For older manifests, compare against the bundled file conservatively.
        return filecmp.cmp(src, dest, shallow=False)
    return (digest(dest) == entry["installed_digest"]
            and stat.S_IMODE(os.stat(dest).st_mode) == entry["installed_mode"])


def configure_files(action, edits, record, files):
    recorded = record.setdefault("files", {})
    for rel, dest, executable in files:
        src = os.path.join(STAGING, rel)
        entry = recorded.get(dest)
        if entry and entry.get("preexisting"):
            continue
        if action == "install":
            exists = os.path.lexists(dest)
            if exists and entry and not owns_file(src, dest, entry):
                # Preserve edits made after the first installation.
                continue
            if exists and os.path.isfile(dest) and filecmp.cmp(src, dest, shallow=False):
                if entry is None:
                    recorded[dest] = {"preexisting": True}
                continue
            previous = edits.change(dest, lambda: copy_file(src, dest, executable))
            if entry is None:
                entry = recorded[dest] = {"preexisting": False, "preexisting_backup": previous}
            entry["installed_digest"] = digest(dest)
            entry["installed_mode"] = stat.S_IMODE(os.stat(dest).st_mode)
        elif entry and owns_file(src, dest, entry):
            previous = entry.get("preexisting_backup")
            if previous:
                edits.change(dest, lambda: copy_file(previous, dest))
            else:
                edits.change(dest, lambda: os.remove(dest))


def update_config(edits, path, data, record):
    if not data and record.get("config_created"):
        edits.change(path, lambda: os.remove(path))
    else:
        edits.change(path, lambda: write_json(path, data))


def read_event_entries(record, name, events, timeout):
    """Recover the exact bundled entries recorded by older installer versions."""
    if "added_entries" in record:
        return record["added_entries"]
    old_events = record.get("added_events", [])
    if name == "grok" and record.get("config_state") in ("created", "replaced"):
        old_events = [event for event, _command, _matcher in events]
        if record["config_state"] == "created":
            record.update(config_created=True, group_created=True, created_events=old_events)
    if name == "agy" and record.get("key_state") in ("created", "replaced"):
        old_events = ["Stop"]
        if record["key_state"] == "created":
            record.update(group_created=True, created_events=old_events)
    return {event: hook_entry(command, matcher, timeout)
            for event, command, matcher in events if event in old_events}


def configure_event_hooks(action, edits, record, name, current):
    path, key, events, timeout = EVENT_CONFIGS[name]
    added = record["added_entries"] = read_event_entries(record, name, events, timeout)
    if current is None:
        if action == "uninstall":
            return
        record["config_created"] = True
    data = current if current is not None else {}
    group = data.get(key, {})
    changed = False
    created = record.setdefault("created_events", [])
    if action == "install":
        if name == "agy" and record.get("key_state") == "replaced" and group == status.AGY_CONFIG:
            # A legacy replacement is still installed. Keep its scoped inverse.
            return
        if key not in data:
            record["group_created"] = True
        for event, command, matcher in events:
            if has_command(group.get(event), command, matcher):
                continue
            if event not in group and event not in created:
                created.append(event)
            entry = hook_entry(command, matcher, timeout)
            group.setdefault(event, []).append(entry)
            added[event] = entry
            changed = True
        if changed:
            data[key] = group
    elif name == "agy" and record.get("key_state") == "replaced" and group == status.AGY_CONFIG:
        data[key] = record["key_previous"]
        changed = True
    else:
        for event, entry in added.items():
            entries = group.get(event, [])
            if entry in entries:
                entries.remove(entry)
                if not entries and event in created:
                    del group[event]
                changed = True
        if changed and not group and record.get("group_created", record.get("hooks_key_created")):
            del data[key]
    if changed:
        update_config(edits, path, data, record)


def configure_opencode(action, edits, record, current):
    data = current if current is not None else {}
    experimental = data.get("experimental", {})
    previous = record.get("todo_previous")
    if action == "install":
        if previous is not None:
            return
        if current is None:
            record["config_created"] = True
        record["todo_previous"] = {
            "present": "todo" in experimental, "value": experimental.get("todo"),
            "experimental_present": "experimental" in data,
        }
        if experimental.get("todo") is True:
            return
        experimental["todo"] = True
        data["experimental"] = experimental
    elif (previous is None or experimental.get("todo") is not True
          or previous.get("value") is True):
        return
    elif previous["present"]:
        experimental["todo"] = previous["value"]
    else:
        del experimental["todo"]
        if not experimental and not previous["experimental_present"]:
            del data["experimental"]
    update_config(edits, OC_JSON, data, record)


def target_checks(name):
    if name == "soho-hooks" and not os.path.isdir(SOHO_HOOKS_DIR):
        return {"installed": False, "missing": "~/.local/bin does not exist"}
    return status.TARGETS[name][1]()


def change_target(action, name, manifest, current):
    if action == "install" and name == "soho-hooks" and not os.path.isdir(SOHO_HOOKS_DIR):
        return {"installed": False,
                "missing": "~/.local/bin does not exist: create it and run install again"}
    edits = TargetEdits()
    record = manifest.setdefault(name, {})
    files = [SOHO_HOOKS_FILE] if name == "soho-hooks" else FILES[name]
    try:
        if action == "install":
            configure_files(action, edits, record, files)
        if name in EVENT_CONFIGS:
            configure_event_hooks(action, edits, record, name, current)
        elif name == "opencode":
            configure_opencode(action, edits, record, current)
        if action == "uninstall":
            configure_files(action, edits, record, files)
            manifest.pop(name)
        result = target_checks(name)
        edits.ensure_parent(MANIFEST)
        write_json(MANIFEST, manifest)
    except BaseException:
        for error in edits.rollback():
            print(f"Could not roll back target {name}: {error}", file=sys.stderr)
        raise
    return result


def main(argv):
    if not argv or argv[0] not in ("install", "uninstall", "status"):
        print(__doc__)
        return 2
    action, names = argv[0], list(dict.fromkeys(argv[1:])) or TOOLS
    unknown = [n for n in names if n not in TOOLS]
    if unknown:
        print(f"Unknown target: {', '.join(unknown)}", file=sys.stderr)
        return 2
    if action == "status":
        result = status.report(names)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return int(bool(status.missing(result)))
    try:
        manifest = read_object(MANIFEST) or {}
        configs = {name: read_target_config(name) for name in names
                   if action == "install" or name in manifest}
        result = {}
        for name in names:
            if name not in configs:
                result[name] = "No manifest record: nothing removed"
                continue
            result[name] = change_target(action, name, manifest, configs[name])
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
