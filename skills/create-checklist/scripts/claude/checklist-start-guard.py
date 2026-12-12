#!/usr/bin/env python3
"""Require a native task before a soho worker edits files."""
import json
import os
import re
import sys

HOOK_NAME = "checklist"
OPT_OUT_ID = re.compile(r"^t[0-9a-z]{1,16}$")
OPT_OUT_LIMIT = 4096


def _opt_out_names(value):
    return {part.lower() for part in re.split(r"[,\s]+", value or "") if part}


def _marker_names():
    terminal = os.environ.get("HC_TERMINAL_ID") or ""
    if not OPT_OUT_ID.fullmatch(terminal):
        return None
    path = os.path.join(
        os.path.expanduser("~/.local/state/soho-hooks"), terminal + ".off"
    )
    try:
        with open(path, "rb") as handle:
            raw = handle.read(OPT_OUT_LIMIT + 1)
    except OSError:
        return None
    if len(raw) > OPT_OUT_LIMIT:
        return None
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return None
    return {line.strip().lower() for line in text.splitlines() if line.strip()}


def opt_out():
    """Return whether checklist hooks are disabled for this session."""
    env = _opt_out_names(os.environ.get("SOHO_HOOKS_OFF"))
    source = "SOHO_HOOKS_OFF" if HOOK_NAME in env or "all" in env else None
    if source is None:
        marker = _marker_names()
        if marker and (HOOK_NAME in marker or "all" in marker):
            source = "marker"
    if source is None:
        return False
    sys.stderr.write(
        "soho-hooks: %s is off for this session (%s)\n" % (HOOK_NAME, source)
    )
    return True


def tasks_root(data=None):
    """Folder that holds <session_id>/ task files for the running Claude Code profile.

    Claude Code keeps tasks under its config dir: CLAUDE_CONFIG_DIR when the
    session runs a custom profile, else ~/.claude. When the variable did not
    reach the hook, the transcript path (<config dir>/projects/...) names it.
    """
    config = (os.environ.get("CLAUDE_CONFIG_DIR") or "").strip()
    if not config and isinstance(data, dict):
        transcript = data.get("transcript_path") or ""
        marker = os.sep + "projects" + os.sep
        if isinstance(transcript, str) and marker in transcript:
            config = os.path.expanduser(transcript).split(marker, 1)[0]
    if not config:
        config = "~/.claude"
    return os.path.join(os.path.expanduser(config), "tasks")


def task_count(session_id, data=None):
    folder = os.path.join(tasks_root(data), session_id)
    try:
        return sum(1 for name in os.listdir(folder) if name.endswith(".json"))
    except OSError:
        return 0


def main():
    if opt_out():
        return
    if not os.environ.get("SOHO_AGENT"):
        return
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return
    if not isinstance(data, dict):
        return
    session_id = data.get("session_id") or ""
    if not isinstance(session_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", session_id):
        return
    if task_count(session_id, data) > 0:
        return
    reason = (
        "This soho worker has no native checklist. Before editing, use TaskCreate to record each "
        "decision, acceptance criterion, and the report. Mark each item in progress when you "
        "start and completed after verification. Then retry the edit. If TaskCreate is "
        "unavailable, report the missing checklist tool as a blocker."
    )
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
