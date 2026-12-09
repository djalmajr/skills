#!/usr/bin/env python3
"""Install, uninstall, and check the bundled checklist hooks.

Usage: install.py install|uninstall|status [target ...]  (default: all)
"""
import datetime
import json
import os
import shlex
import shutil
import stat
import sys
import tempfile

sys.dont_write_bytecode = True
from claude import checklist_status as status
from legacy_digests import LEGACY_DIGESTS

from claude.checklist_status import (
    AGY_JSON, AGY_SCRIPT, CLAUDE_CHECK, CLAUDE_JSON, CLAUDE_STATUS, CODEX_JSON, FILES, GROK_JSON,
    HOME, OC_JSON, SOHO_HOOKS_DIR, config_error, digest, has_command, hook_entry,
    read_event_config, read_object,
)

STAGING = os.path.dirname(os.path.abspath(__file__))
# Kept under the earlier package name so existing installations stay owned.
MANIFEST = os.path.join(HOME, ".local/state/checklist-hooks/manifest.json")
STAMP = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
AGY_LEGACY_COMMAND = f"python3 {AGY_SCRIPT}"

# Each entry names the shared object containing this installer's event arrays.
EVENT_CONFIGS = {
    "claude": (CLAUDE_JSON, "hooks", status.CLAUDE_EVENTS, 5),
    "codex": (CODEX_JSON, "hooks", status.CODEX_EVENTS, 15),
    "grok": (GROK_JSON, "hooks", status.GROK_EVENTS, 15),
    "agy": (AGY_JSON, "checklist-table", status.AGY_EVENTS, 15),
}
CONFIG_PATHS = {name: config[0] for name, config in EVENT_CONFIGS.items()}
CONFIG_PATHS["opencode"] = OC_JSON
TOOLS = tuple(status.TARGETS)


def bundled_fingerprints():
    return {
        source: (digest(os.path.join(STAGING, source)), LEGACY_DIGESTS.get(source, ()))
        for files in FILES.values()
        for source, path, _ in files
        if path != CLAUDE_STATUS
    }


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


def copy_file(source, dest, executable=False, suffix=b""):
    def copy(temp):
        shutil.copy2(source, temp)
        if suffix:
            with open(temp, "ab") as handle:
                handle.write(suffix)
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


def owns_file(rel, src, dest, entry):
    if not os.path.isfile(dest) or os.path.islink(dest):
        return False
    installed = digest(dest)
    if "installed_digest" not in entry:
        return installed == digest(src) or installed in LEGACY_DIGESTS.get(rel, ())
    return (installed == entry["installed_digest"]
            and stat.S_IMODE(os.stat(dest).st_mode) == entry["installed_mode"])


def command_paths(command):
    """Recognize a verbatim command and literal shell arguments."""
    paths = {command}
    if command == AGY_LEGACY_COMMAND:
        paths.add(AGY_SCRIPT)
    try:
        words = shlex.shlex(command, posix=True, punctuation_chars=True)
        words.whitespace_split = True
        words.commenters = ""
        paths.update(list(words))
    except ValueError:
        # No complete shell command can be parsed from an unterminated quote.
        pass
    return paths


def registration_references(configs, ignored=()):
    """Index command arguments across managed documents, including other events."""
    references = {}
    for path, data in configs.items():
        nodes = [data]
        while nodes:
            node = nodes.pop()
            if id(node) in ignored:
                continue
            if isinstance(node, list):
                nodes.extend(node)
            elif isinstance(node, dict):
                command = node.get("command")
                if isinstance(command, str):
                    for argument in command_paths(command):
                        references.setdefault(argument, set()).add(path)
                nodes.extend(node.values())
    # The Claude SessionStart hook imports the installed status reader.
    if CLAUDE_CHECK in references:
        references.setdefault(CLAUDE_STATUS, set()).update(references[CLAUDE_CHECK])
    return references


def keep_reference(dest, references, kept, kept_references):
    paths = references.get(dest)
    if paths:
        kept.extend([dest, *sorted(paths)])
        kept_references[dest] = sorted(paths)
    return bool(paths)


def configure_files(action, edits, record, files, kept, references, kept_references,
                    fingerprints=None):
    recorded = record.setdefault("files", {})
    for rel, dest, executable in files:
        src = os.path.join(STAGING, rel)
        entry = recorded.get(dest)
        exists = os.path.lexists(dest)
        if action == "uninstall" and entry is not None and keep_reference(
                dest, references, kept, kept_references):
            continue
        if entry is not None and entry.get("preexisting"):
            if action == "uninstall":
                del recorded[dest]
            continue
        if exists and entry is not None and not owns_file(rel, src, dest, entry):
            kept.append(dest)
            continue
        if action == "install":
            suffix = b""
            if dest == CLAUDE_STATUS:
                # SessionStart runs independently of the skill directory.
                suffix = f"\n\nBUNDLED_FINGERPRINTS = {fingerprints!r}\n".encode()
            expected = digest(src, suffix)
            same = (exists and not os.path.islink(dest) and os.path.isfile(dest)
                    and digest(dest) == expected)
            if same:
                if entry is None:
                    recorded[dest] = {"preexisting": True}
                    continue
            else:
                if exists and keep_reference(dest, references, kept, kept_references):
                    continue
                previous = edits.change(dest, lambda: copy_file(src, dest, executable, suffix))
                if entry is None:
                    entry = recorded[dest] = {"preexisting": False, "preexisting_backup": previous}
            entry["installed_digest"] = expected
            entry["installed_mode"] = stat.S_IMODE(os.stat(dest).st_mode)
        elif entry is not None:
            previous = entry.get("preexisting_backup")
            if previous:
                if not os.path.isfile(previous) or os.path.islink(previous):
                    kept.append(dest)
                    continue
                edits.change(dest, lambda: copy_file(previous, dest))
            elif exists:
                edits.change(dest, lambda: os.remove(dest))
            del recorded[dest]
    if not recorded:
        record.pop("files")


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
        record.update(group_created=True, created_events=old_events)
        if record["config_state"] == "created":
            record["config_created"] = True
    if name == "agy" and record.get("key_state") in ("created", "replaced"):
        old_events = ["Stop"]
        record.update(group_created=True, created_events=old_events)
    return {event: hook_entry(AGY_LEGACY_COMMAND if name == "agy" else command,
                              matcher, timeout)
            for event, command, matcher in events if event in old_events}


def restore_entries(previous, later):
    """Merge displaced event arrays with later user entries."""
    if not later:
        return previous
    if not isinstance(previous, dict):
        raise ValueError("Previous event group is not an object")
    restored = dict(previous)
    for event, entries in later.items():
        if event not in restored:
            restored[event] = entries
        elif isinstance(restored[event], list) and isinstance(entries, list):
            restored[event] = restored[event] + entries
        elif restored[event] != entries:
            raise ValueError(f"Conflicting event {event}")
    return restored


def restore_legacy_config(edits, record, name, data, path, key):
    """Restore a legacy replacement after removing its exact registrations."""
    if name == "agy" and record.get("key_state") == "replaced":
        data[key] = restore_entries(record["key_previous"], data.get(key, {}))
        return True, False
    if name != "grok" or record.get("config_state") != "replaced":
        return False, False
    previous = record.get("config_preexisting_backup")
    if not previous or not os.path.isfile(previous) or os.path.islink(previous):
        raise ValueError("Missing previous config backup")
    if not data:
        # The legacy installer could replace even invalid JSON. Restore its
        # bytes and permissions when there are no later entries to merge.
        edits.change(path, lambda: copy_file(previous, path))
        try:
            data.update(read_object(previous) or {})
        except ValueError:
            pass  # The restored bytes are not a readable registration document.
        return True, True
    original = read_object(previous)
    if original is None:
        raise ValueError("Missing previous config backup")
    merged = dict(original)
    for field, value in data.items():
        if field == key and key in original:
            merged[key] = restore_entries(original[key], value)
        elif field not in original or original[field] == value:
            merged[field] = value
        else:
            raise ValueError(f"Conflicting config field {field}")
    data.clear()
    data.update(merged)
    return True, False


def release_event_config(record, name):
    for field in ("added_entries", "added_events", "group_created"):
        record.pop(field, None)
    # Codex and agy used these fields for the shared feedback config too.
    if record.get("feedback_entry_added"):
        if "created_events" in record:
            managed_events = {event for event, _command, _matcher in EVENT_CONFIGS[name][2]}
            record["created_events"] = [event for event in record["created_events"]
                                        if event not in managed_events]
    else:
        record.pop("created_events", None)
        record.pop("hooks_key_created", None)
    if not (record.get("feedback_entry_added") or record.get("feedback_key_added")):
        record.pop("config_created", None)
    if name == "grok":
        record.pop("config_state", None)
        record.pop("config_preexisting_backup", None)
    if name == "agy":
        record.pop("key_state", None)
        record.pop("key_previous", None)
        record.pop("state_preexisting", None)


def owned_entries(group, added, removed):
    """Find at most one exact occurrence of each still-owned entry."""
    for event, entry in added.items():
        if event in removed:
            continue
        for index, candidate in enumerate(group.get(event, [])):
            if candidate == entry:
                yield event, index, candidate
                break


def configure_event_hooks(action, edits, record, name, current, configs, kept, kept_references,
                          references):
    path, key, events, timeout = EVENT_CONFIGS[name]
    added = record["added_entries"] = read_event_entries(record, name, events, timeout)
    if current is None and action == "install":
        record["config_created"] = True
    data = current if current is not None else {}
    configs[path] = data
    group = data.get(key, {})
    changed = False
    created = record.setdefault("created_events", [])
    removed = set(record.pop("removed_entries", []))
    scripts = {event: next(dest for _rel, dest, _executable in FILES[name]
                           if dest in command_paths(command))
               for event, command, _matcher in events}
    if action == "install":
        if key not in data:
            record["group_created"] = True
        for event, command, matcher in events:
            if event in added and keep_reference(scripts[event], references, kept, kept_references):
                kept.append(path)
                continue
            if event not in added and scripts[event] in kept_references:
                # A user script kept at the guard's destination is not the guard:
                # registering it would run that script and report the guard installed.
                kept.append(path)
                continue
            if (name == "agy" and command != AGY_LEGACY_COMMAND
                    and added.get(event) == hook_entry(AGY_LEGACY_COMMAND, matcher, timeout)):
                # Drop the exact owned unquoted entry before adding its replacement.
                for _, index, _entry in owned_entries(group, added, removed):
                    del group[event][index]
                    del added[event]
                    changed = True
                    break
            if has_command(group.get(event), command, matcher):
                continue
            if event not in group and event not in created:
                created.append(event)
            entry = hook_entry(command, matcher, timeout)
            group.setdefault(event, []).append(entry)
            added[event] = entry
            removed.discard(event)
            changed = True
        if changed:
            data[key] = group
    else:
        for event, index, _entry in owned_entries(group, added, removed):
            del group[event][index]
            if not group[event] and event in created:
                del group[event]
            removed.add(event)
            changed = True
        if (key in data and not group
                and record.get("group_created", record.get("hooks_key_created"))):
            del data[key]
            changed = True
        restored, copied = False, False
        references = registration_references(configs)
        if not any(scripts[event] in references for event in added):
            try:
                restored, copied = restore_legacy_config(edits, record, name, data, path, key)
            except ValueError:
                # Keep the inverse for a later retry without overwriting user edits.
                kept.append(path)
        if restored:
            # A restored user entry can reference a script too. The inverse was
            # applied once, so those entries can never be removed on a retry.
            for field in ("key_state", "key_previous", "config_state", "config_preexisting_backup"):
                record.pop(field, None)
            removed.update(added)
            references = registration_references(configs)
        for event in list(added):
            if keep_reference(scripts[event], references, kept, kept_references):
                kept.append(path)
            else:
                del added[event]
                removed.discard(event)
        if not copied and (changed or restored):
            update_config(edits, path, data, record)
        if path not in kept:
            release_event_config(record, name)
        if removed:
            record["removed_entries"] = sorted(removed)
        return restored
    if changed:
        update_config(edits, path, data, record)
    if removed:
        record["removed_entries"] = sorted(removed)


def configure_opencode(action, edits, record, current, kept):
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
    else:
        if previous is None:
            return
        old_value = previous.get("value")
        todo = experimental.get("todo")
        if todo is True and old_value is not True:
            if previous["present"]:
                experimental["todo"] = old_value
            else:
                del experimental["todo"]
                if not experimental and not previous["experimental_present"]:
                    del data["experimental"]
            update_config(edits, OC_JSON, data, record)
        elif old_value is not True and "todo" in experimental and (
                not previous["present"] or type(todo) is not type(old_value) or todo != old_value):
            kept.append(OC_JSON)
            return
        record.pop("todo_previous")
        record.pop("config_created", None)
        return
    update_config(edits, OC_JSON, data, record)


def target_checks(name):
    if name == "soho-hooks" and not os.path.isdir(SOHO_HOOKS_DIR):
        return {"installed": False, "missing": "~/.local/bin does not exist"}
    return status.TARGETS[name][1]()


def refresh_claude_reader(edits, manifest, configs, fingerprints, kept, kept_references):
    record = manifest.get("claude", {})
    if CLAUDE_STATUS not in record.get("files", {}) or not os.path.lexists(CLAUDE_STATUS):
        return
    group = (configs.get(CLAUDE_JSON) or {}).get("hooks", {})
    sessions = group.get("SessionStart") if isinstance(group, dict) else None
    if not isinstance(sessions, list):
        return
    owned = record.get("added_entries", {}).get("SessionStart")
    # Ignore the reader's own managed registration, just as a Claude install does.
    # Both reference indexing and ownership checks still protect user files.
    added = {"SessionStart": owned} if owned is not None else {}
    ignored = {id(entry) for _, _, entry in owned_entries(
        {"SessionStart": sessions}, added, record.get("removed_entries", []))}
    references = registration_references(configs, ignored)
    reader = tuple(file for file in FILES["claude"] if file[1] == CLAUDE_STATUS)
    configure_files("install", edits, record, reader, kept, references, kept_references,
                    fingerprints)


def change_target(action, name, manifest, current, configs, fingerprints):
    if action == "install" and name == "soho-hooks" and not os.path.isdir(SOHO_HOOKS_DIR):
        return {"installed": False,
                "missing": "~/.local/bin does not exist: create it and run install again"}
    edits = TargetEdits()
    kept = []
    kept_references = {}
    record = manifest.setdefault(name, {})
    files = FILES[name]
    try:
        restored = False
        references = {}
        if action == "install":
            ignored = set()
            if name in EVENT_CONFIGS:
                _path, key, events, timeout = EVENT_CONFIGS[name]
                added = record["added_entries"] = read_event_entries(record, name, events, timeout)
                group = (current or {}).get(key, {})
                ignored = {id(entry) for _, _, entry in
                           owned_entries(group, added, record.get("removed_entries", []))}
            references = registration_references(configs, ignored)
            configure_files(action, edits, record, files, kept, references, kept_references,
                            fingerprints)
        if name in EVENT_CONFIGS:
            restored = configure_event_hooks(
                action, edits, record, name, current, configs, kept, kept_references, references)
        elif name == "opencode":
            configure_opencode(action, edits, record, current, kept)
        if action == "uninstall":
            references = registration_references(configs)
            configure_files(action, edits, record, files, kept, references, kept_references)
            if not record:
                manifest.pop(name)
        try:
            checks = target_checks(name)
            result = (status.target_status(name, checks, fingerprints) if action == "install"
                      else checks)
        except ValueError as exc:
            if not restored:
                raise
            result = {"restored_config": str(exc)}
        if name != "claude":
            refresh_claude_reader(edits, manifest, configs, fingerprints, kept, kept_references)
        if kept:
            result["kept"] = list(dict.fromkeys(kept))
        if kept_references:
            result["kept_references"] = kept_references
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
        result = status.report(names, bundled_fingerprints())
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return int(any(info["status"] in ("missing", "modified") for info in result.values()))
    try:
        manifest = read_object(MANIFEST) or {}
        selected = {name: read_target_config(name) for name in names
                    if action == "install" or name in manifest}
        configs = {path: selected[name] if name in selected else read_object(path)
                   for name, path in CONFIG_PATHS.items()} if selected else {}
        fingerprints = bundled_fingerprints() if selected else None
        result = {}
        for name in names:
            if name not in selected:
                result[name] = "No manifest record: nothing removed"
                continue
            result[name] = change_target(action, name, manifest, selected[name], configs,
                                         fingerprints)
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
