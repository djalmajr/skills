#!/usr/bin/env python3
"""Stop guard for grok: a turn that mentions pending work needs an open todo_write item.

Rule (default/_global _rules/workflow.md, "No loose pending item", 05/12/2026):
every pending item lives in the agent's native checklist (todo_write in grok).
This hook runs on Stop. When the last assistant message mentions pending work and
the session's todo list (last todo_write call in chat_history.jsonl, with merge
applied over earlier calls) has no open item (pending/in_progress) -- or there was
never a todo_write -- it blocks the stop once and asks for the items to be
registered. It never blocks twice in a row: it uses stopHookActive (the official
loop guard; grok also has a native cap of 8 continuations per turn) plus its own
cap of 1 block per turn (promptId). Invalid input or a missing essential field ->
let it pass (fail-open).

Input format (installed docs ~/.grok/docs/user-guide/10-hooks.md:444-462 and
:618-634): camelCase keys with snake_case aliases -- lastAssistantMessage/
last_assistant_message, stopHookActive/stop_hook_active, sessionId/session_id,
cwd, workspaceRoot, promptId, reason. Only the end-of-session firing carries
reason ("channel_closed"/"shutdown"); a genuine turn carries reason "end_turn"
(10-hooks.md:634,768). Output: {"decision": "block", "reason": ...}.

Checklist state: todo_write calls in the session's chat_history.jsonl
(~/.grok/sessions/<cwd URL-enc>/<session-id>/chat_history.jsonl; directory
confirmed by a real listing and quote(cwd, safe="") verified against existing
sessions). Each call: assistant.tool_calls[].name == "todo_write",
arguments = JSON string {"todos": [{"id","content","status"}], "merge"?: bool};
real statuses observed: pending, in_progress, completed.

History availability (F1): a readable, empty history (zero open items) applies
the rule; an unavailable history -- file missing, unreadable, or in an unexpected
format (lines present but none parsed as a JSON object), or no record of the
session -- lets it pass (fail-open): a transient storage failure must not
interrupt sessions on Stop.
"""
import glob
import json
import os
import re
import sys
import tempfile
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


PENDING = re.compile(
    r"pend[eê]nci|pendente|pr[oó]xim[oa]s?\s+passos?|\bfalta(m)?\b|"
    r"depois\s+(eu\s+)?(vejo|fa[cç]o|confiro|abro|rodo)|quando\s+o\s+ci|"
    r"aguard|esper(a|o|am)\s+(o\s+seu\s+ok|o\s+ci|a\s+revis)|fica(m)?\s+para\s+depois|"
    r"follow-?up|\bTODO\b|next\s+steps?|pending",
    re.IGNORECASE,
)

OPEN_STATUSES = ("pending", "in_progress")
# session id used in a path/glob: no "/" and no leading dot (".." does not pass)
SAFE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")

BLOCK_REASON = (
    "The response mentions pending work, but this session's native checklist "
    "(todo_write) has no open item. Global rule (_rules/workflow.md, 'No loose "
    "pending item'): register every pending item with todo_write (one item per "
    "pending item, with the reason/blocker in content) before finishing. If there "
    "is no real pending item, ignore this and finish."
)


def grok_home():
    return os.environ.get("GROK_HOME") or os.path.expanduser("~/.grok")


def state_dir():
    return os.environ.get("CHECKLIST_GUARD_STATE_DIR") or tempfile.gettempdir()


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
    """The session's chat_history.jsonl; None when it cannot be located.

    Candidates: <cwd URL-enc>, <workspaceRoot URL-enc> and a glob of every
    session directory (the event's cwd may differ from the launch cwd).
    """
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


def todo_state(chat_history_path):
    """(saw_call, open_items) rebuilding the session's todo list.

    Walks the todo_write calls in order: without merge the list is replaced;
    with merge, the given items are updated/included by id. A malformed call is
    ignored (it does not change the state).

    None when the history is unavailable: file missing, unreadable, or
    unexpected format (lines present but none parsed as a JSON object) -- the
    caller lets it pass (fail-open). A readable, empty file is (False, 0): zero
    items, applies the rule.
    """
    lines = read_history(chat_history_path)
    if lines is None:
        return None
    items = {}
    saw_call = False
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
            if not isinstance(call, dict) or call.get("name") != "todo_write":
                continue
            saw_call = True
            arguments = call.get("arguments")
            if isinstance(arguments, str):
                try:
                    arguments = json.loads(arguments)
                except ValueError:
                    continue
            if not isinstance(arguments, dict):
                continue
            todos = arguments.get("todos")
            if not isinstance(todos, list):
                continue
            if not arguments.get("merge"):
                items = {}
            for index, todo in enumerate(todos):
                if not isinstance(todo, dict):
                    continue
                key = str(todo.get("id") or todo.get("content") or index)
                items[key] = todo.get("status")
    if lines and parsed == 0:
        # file with lines but no parseable JSON object: unexpected format
        return None
    if not saw_call:
        return False, 0
    open_items = sum(1 for status in items.values() if status in OPEN_STATUSES)
    return True, open_items


def turn_cap_allows(session_id, turn_id):
    """True when this turn may still be blocked once.

    Its own cap of 1 block per turn (promptId); without promptId the cap becomes
    per session. State lives in CHECKLIST_GUARD_STATE_DIR (default: temp dir).
    """
    name = "checklist-grok-stop-%s.json" % re.sub(r"[^A-Za-z0-9._-]", "_", session_id)
    path = os.path.join(state_dir(), name)
    state = {}
    try:
        with open(path, encoding="utf-8") as handle:
            loaded = json.load(handle)
        if isinstance(loaded, dict):
            state = loaded
    except (OSError, ValueError):
        state = {}
    same_turn = state.get("turn_id") == turn_id
    if same_turn and int(state.get("blocks") or 0) >= 1:
        return False
    blocks = (int(state.get("blocks") or 0) + 1) if same_turn else 1
    try:
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"turn_id": turn_id, "blocks": blocks}, handle)
    except (OSError, ValueError):
        pass
    return True


def main():
    if opt_out():
        return
    data = load_stdin()
    if data is None:
        return
    event = data.get("hook_event_name")
    if event is not None and event != "Stop":
        return
    reason = data.get("reason")
    if isinstance(reason, str) and reason != "end_turn":
        # end-of-session/observation firing: not a genuine end of turn
        return
    if data.get("stopHookActive") or data.get("stop_hook_active"):
        return
    session_id = pick(data, "sessionId", "session_id") or ""
    if not isinstance(session_id, str) or not SAFE_ID.match(session_id):
        # missing field or hostile id -> pass (fail-open)
        return
    text = pick(data, "lastAssistantMessage", "last_assistant_message")
    if not isinstance(text, str) or not text.strip():
        return
    if not PENDING.search(text):
        return
    chat_history = session_chat_history(
        session_id, data.get("cwd"), data.get("workspaceRoot")
    )
    if chat_history is None:
        # no record of the session: fail-open (F1)
        return
    state = todo_state(chat_history)
    if state is None:
        # unavailable history (missing/unreadable/unexpected format): fail-open
        return
    if state[1] > 0:
        return
    # readable history with no open item: block once per turn
    turn_id = pick(data, "promptId", "prompt_id") or ""
    if not isinstance(turn_id, str):
        turn_id = ""
    if not turn_cap_allows(session_id, turn_id):
        return
    print(json.dumps({"decision": "block", "reason": BLOCK_REASON}, ensure_ascii=False))


if __name__ == "__main__":
    main()