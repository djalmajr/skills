#!/usr/bin/env python3
"""PreToolUse guard for grok: a soho worker opens its checklist before editing.

Rule (default/_global _rules/workflow.md, "No loose pending item", 05/12/2026):
every soho worker keeps the brief's decisions and acceptance criteria in its
native checklist (todo_write in grok). The Stop guard
(checklist-guard-stop.py) only acts at the end of a turn that mentions pending
work, so a worker could run a whole slice without a list. This hook runs before
the editing tools: when the session belongs to a soho worker (SOHO_AGENT in the
environment) and the session's chat_history.jsonl has no todo_write call, it
denies the edit and asks for the checklist. Reading, searching and the terminal
stay free; orchestrators and ordinary sessions (no SOHO_AGENT) are never
affected.

Input format (installed docs ~/.grok/docs/user-guide/10-hooks.md:444-462):
camelCase keys with snake_case aliases -- toolName/tool_name, toolInput/tool_input,
sessionId/session_id, cwd, workspaceRoot, hook_event_name="PreToolUse" (PascalCase)
and hookEventName="pre_tool_use" (grok's snake_case). Denial output:
{"decision": "deny", "reason": ...} (10-hooks.md:466-482).

Editing tools: the hooks.json matcher and the internal list match search_replace
(Edit/Write/MultiEdit -> search_replace, 10-hooks.md:317), apply_patch, write and
hashline_edit (file tool names of the shell/daemon routes, 10-hooks.md:341-351
and strings of the 1.0.104 binary). run_terminal_command is not guarded (like the
Claude reference, which does not guard Bash).

Checklist state: todo_write calls in the session's chat_history.jsonl
(~/.grok/sessions/<cwd URL-enc>/<session-id>/chat_history.jsonl; see the Stop
guard for the format evidence).

History availability (F1): a readable, empty history (zero todo_write calls)
applies the rule and denies; an unavailable history -- file missing, unreadable,
unexpected format (lines present but none parsed as a JSON object), or no record
of the session -- lets it pass (fail-open): a transient storage failure must not
lock the worker's edit.
"""
import glob
import json
import os
import re
import sys
from urllib.parse import quote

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
    """True when the hook is off for this session (SPEC-optout.md, name checklist).

    It is turned off by SOHO_HOOKS_OFF or by the terminal marker. The check runs
    first and repeats on every call, so a change applies without a restart.
    """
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


EDIT_TOOLS = ("search_replace", "apply_patch", "write", "hashline_edit")
# session id used in a path/glob: no "/" and no leading dot (".." does not pass)
SAFE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")

DENY_REASON = (
    "Soho worker without a native checklist. Before editing, open the checklist with "
    "todo_write: one item per decision and per acceptance criterion of the brief and "
    "one item for the report; mark each item in progress when you start and completed "
    "only with the proof already run. Then repeat this edit. If todo_write does not "
    "exist in this harness, do not work around it: stop and record result: blocked in "
    "the report with the reason. Global rule 'No loose pending item' "
    "(_rules/workflow.md)."
)


def grok_home():
    return os.environ.get("GROK_HOME") or os.path.expanduser("~/.grok")


def load_stdin():
    try:
        data = json.load(sys.stdin)
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


def pick(data, camel, snake):
    value = data.get(camel)
    if value is None:
        value = data.get(snake)
    return value


def session_chat_history(session_id, cwd, workspace_root):
    """The session's chat_history.jsonl; None when it cannot be located."""
    base = os.path.join(grok_home(), "sessions")
    for directory in (cwd, workspace_root):
        if isinstance(directory, str) and directory:
            candidate = os.path.join(
                base, quote(directory, safe=""), session_id, "chat_history.jsonl"
            )
            if os.path.isfile(candidate):
                return candidate
    pattern = os.path.join(base, "*", session_id, "chat_history.jsonl")
    matches = sorted(glob.glob(pattern))
    return matches[0] if matches else None


def read_history(path):
    """History lines; None when the file is missing or unreadable.

    A readable, empty file returns [] (zero items: different from
    unavailable).
    """
    try:
        with open(path, encoding="utf-8", errors="replace") as handle:
            return handle.readlines()
    except OSError:
        return None


def todo_write_call_count(chat_history_path):
    """todo_write calls in chat_history.

    None when the history is unavailable: file missing, unreadable, or
    unexpected format (lines present but none parsed as a JSON object). A
    readable, empty file is zero calls (0), which applies the rule.
    """
    lines = read_history(chat_history_path)
    if lines is None:
        return None
    count = 0
    parsed = 0
    for raw in lines:
        try:
            entry = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(entry, dict):
            continue
        parsed += 1
        tool_calls = entry.get("tool_calls")
        if not isinstance(tool_calls, list):
            continue
        for call in tool_calls:
            if isinstance(call, dict) and call.get("name") == "todo_write":
                count += 1
    if lines and parsed == 0:
        # file with lines but no parseable JSON object: unexpected format
        return None
    return count


def main():
    if opt_out():
        return
    # The start guard activates with a non-empty SOHO_AGENT: the gate is the
    # variable's value, not its presence (SOHO_AGENT="" lets it pass). Package
    # decision recorded in the README on 06/12/2026; do not change the code.
    if not os.environ.get("SOHO_AGENT"):
        return
    data = load_stdin()
    if data is None:
        return
    event = data.get("hook_event_name")
    if event is not None and event != "PreToolUse":
        return
    tool_name = pick(data, "toolName", "tool_name")
    if not isinstance(tool_name, str) or tool_name not in EDIT_TOOLS:
        return
    session_id = pick(data, "sessionId", "session_id") or ""
    if not isinstance(session_id, str) or not SAFE_ID.match(session_id):
        # invalid input or hostile id -> pass (fail-open)
        return
    chat_history = session_chat_history(
        session_id, data.get("cwd"), data.get("workspaceRoot")
    )
    if chat_history is None:
        # no record of the session: fail-open (F1)
        return
    count = todo_write_call_count(chat_history)
    if count is None or count > 0:
        # unavailable history or checklist already open: fail-open
        return
    print(json.dumps({"decision": "deny", "reason": DENY_REASON}, ensure_ascii=False))


if __name__ == "__main__":
    main()