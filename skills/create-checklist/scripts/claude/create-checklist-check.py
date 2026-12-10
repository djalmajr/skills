#!/usr/bin/env python3
"""Report missing or modified checklist hooks as Claude Code SessionStart context."""
import json
import os
import re
import sys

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


def opted_out():
    disabled = {"checklist", "all"}
    if disabled.intersection(_opt_out_names(os.environ.get("SOHO_HOOKS_OFF"))):
        return True
    return bool(disabled.intersection(_marker_names() or ()))


def main():
    if "SOHO_AGENT" in os.environ or opted_out():
        return
    try:
        payload = json.load(sys.stdin)
        if not isinstance(payload, dict) or payload.get("hook_event_name") != "SessionStart":
            return

        # Importing the shared reader must not create a cache in the hooks directory.
        sys.dont_write_bytecode = True
        import checklist_status

        result = checklist_status.report(
            checklist_status.TARGETS, checklist_status.BUNDLED_FINGERPRINTS, strict=True
        )
        notices = []
        for value in ("missing", "modified"):
            targets = checklist_status.targets_with_status(result, value)
            if targets:
                notices.append(f"Checklist guard hooks are {value} for: {', '.join(targets)}.")
        if not notices:
            return
        print(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "SessionStart",
                "additionalContext": (
                    " ".join(notices) + " "
                    "Tell the owner and ask for approval before running the create-checklist "
                    "installer. Its settings files are shared by all sessions on this machine."
                ),
            }
        }))
    except Exception:
        # A failed read or parser must never interrupt session startup.
        return


if __name__ == "__main__":
    main()
