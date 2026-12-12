#!/usr/bin/env python3
"""Require open native tasks when a Claude Code stop mentions pending work."""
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


PENDING = re.compile(
    r"pend[eê]nci|pendente|pr[oó]xim[oa]s?\s+passos?|\bfalta(m)?\b|"
    r"depois\s+(eu\s+)?(vejo|fa[cç]o|confiro|abro|rodo)|quando\s+o\s+ci|"
    r"aguard|esper(a|o|am)\s+(o\s+seu\s+ok|o\s+ci|a\s+revis)|fica(m)?\s+para\s+depois|"
    r"follow-?up|\bTODO\b|next\s+steps?|pending",
    re.IGNORECASE,
)


def last_assistant_text(path):
    """Text blocks of the assistant messages after the last real user prompt."""
    try:
        with open(path, encoding="utf-8") as handle:
            lines = handle.readlines()
    except (OSError, UnicodeError, ValueError):
        return ""
    texts = []
    for raw in reversed(lines):
        try:
            entry = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(entry, dict):
            continue
        kind = entry.get("type")
        message = entry.get("message") or {}
        if not isinstance(message, dict):
            continue
        content = message.get("content")
        if kind == "user":
            # tool results are user entries too; a plain prompt ends the turn scan
            if isinstance(content, str) or (
                isinstance(content, list)
                and any(isinstance(b, dict) and b.get("type") == "text" for b in content)
            ):
                break
            continue
        if kind != "assistant" or not isinstance(content, list):
            continue
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text":
                text = block.get("text")
                if isinstance(text, str):
                    texts.append(text)
    return "\n".join(reversed(texts))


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


def open_tasks(session_id, data=None):
    folder = os.path.join(tasks_root(data), session_id)
    count = 0
    try:
        names = os.listdir(folder)
    except OSError:
        return 0
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as handle:
                task = json.load(handle)
        except (OSError, ValueError):
            continue
        if isinstance(task, dict) and task.get("status") in ("pending", "in_progress"):
            count += 1
    return count


def main():
    if opt_out():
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
    if data.get("stop_hook_active"):
        return
    transcript = data.get("transcript_path") or ""
    if not isinstance(transcript, str) or not transcript:
        return
    text = last_assistant_text(transcript)
    if not text or not PENDING.search(text):
        return
    if open_tasks(session_id, data) > 0:
        return
    reason = (
        "The response mentions pending work and this session has no open native tasks. Register "
        "each pending item with TaskCreate, including its reason or blocker, before finishing. If "
        "there is no actual pending work, finish the turn."
    )
    print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False))


if __name__ == "__main__":
    main()
