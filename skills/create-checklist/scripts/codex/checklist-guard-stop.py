#!/usr/bin/env python3
"""Stop guard for Codex CLI: a turn that mentions pending work needs an open update_plan item.

Rule (default/_global _rules/workflow.md, "No loose pending item", 05/12/2026):
every pending item lives in the agent's native checklist (update_plan in Codex).
This hook runs on Stop. When the last assistant message mentions pending work and
the last update_plan in the session transcript has no open item
(pending/in_progress) -- or there was never an update_plan -- it blocks the stop
once and asks for the items to be registered. It never blocks twice in a row: it
uses stop_hook_active (Codex's official loop guard) plus its own cap of 1 block
per turn (turn_id). Invalid input or a missing essential field -> let it pass
(fail-open).

Input format (stop.command.input schema embedded in the 0.173.0 binary):
cwd, hook_event_name="Stop", last_assistant_message (string|null), model,
permission_mode, session_id, stop_hook_active (bool), transcript_path
(string|null), turn_id. Output: {"decision": "block", "reason": ...}.

Checklist state: update_plan calls in the transcript (rollout JSONL);
payload {"type":"function_call","name":"update_plan","arguments":"{\"plan\":
\"<JSON string of [{step, status}]>\"}"} -- confirmed in a real rollout of
2026-12-03.

History availability (F1): a readable, empty history (zero items) applies the
rule; an unavailable history -- file missing, unreadable, or in an unexpected
format (lines present but none parsed as a JSON object) -- lets it pass
(fail-open), because a transient storage failure must not interrupt sessions on
Stop.
"""
import json
import os
import re
import sys
import tempfile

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
SAFE_ID = re.compile(r"^[A-Za-z0-9._-]+$")

BLOCK_REASON = (
    "The response mentions pending work, but this session's native checklist "
    "(update_plan) has no open item. Global rule (_rules/workflow.md, 'No loose "
    "pending item'): register every pending item with update_plan (one item per "
    "pending item, with the reason/blocker in the step) before finishing. If there "
    "is no real pending item, ignore this and finish."
)


def codex_home():
    return os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")


def state_dir():
    return os.environ.get("CHECKLIST_GUARD_STATE_DIR") or tempfile.gettempdir()


def load_stdin():
    try:
        data = json.load(sys.stdin)
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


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


def open_item_count(transcript_path):
    """pending/in_progress items of the last valid update_plan in the transcript.

    0 when the history is readable and has no update_plan (applies the rule).
    None when the history is unavailable: file missing, unreadable, or in an
    unexpected format (lines present but none parsed as a JSON object) -- the
    caller lets it pass (fail-open).
    """
    lines = read_history(transcript_path)
    if lines is None:
        return None
    plan = None
    parsed = 0
    for raw in lines:
        try:
            entry = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(entry, dict):
            continue
        parsed += 1
        payload = entry.get("payload")
        if not isinstance(payload, dict):
            continue
        if payload.get("type") != "function_call" or payload.get("name") != "update_plan":
            continue
        arguments = payload.get("arguments")
        if isinstance(arguments, str):
            try:
                arguments = json.loads(arguments)
            except ValueError:
                continue
        if not isinstance(arguments, dict):
            continue
        steps = arguments.get("plan")
        if isinstance(steps, str):
            try:
                steps = json.loads(steps)
            except ValueError:
                continue
        if not isinstance(steps, list):
            continue
        plan = steps
    if lines and parsed == 0:
        # file with lines but no parseable JSON object: unexpected format
        return None
    if plan is None:
        return 0
    count = 0
    for step in plan:
        if isinstance(step, dict) and step.get("status") in OPEN_STATUSES:
            count += 1
    return count


def turn_cap_allows(session_id, turn_id):
    """True when this turn may still be blocked once.

    Its own cap of 1 block per turn (turn_id); without turn_id the cap becomes
    per session. State lives in CHECKLIST_GUARD_STATE_DIR (default: temp dir).
    """
    name = "checklist-codex-stop-%s.json" % re.sub(r"[^A-Za-z0-9._-]", "_", session_id)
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
    if data.get("stop_hook_active"):
        return
    session_id = data.get("session_id") or ""
    if not session_id:
        return
    text = data.get("last_assistant_message")
    if not isinstance(text, str) or not text.strip():
        return
    if not PENDING.search(text):
        return
    transcript = data.get("transcript_path")
    if not isinstance(transcript, str) or not transcript:
        # missing field -> pass (reference shape: no transcript, no action)
        return
    open_items = open_item_count(transcript)
    if open_items is None:
        # unavailable history (missing/unreadable/unexpected format): fail-open
        return
    if open_items > 0:
        return
    turn_id = data.get("turn_id") or ""
    if not isinstance(turn_id, str):
        turn_id = ""
    if not turn_cap_allows(session_id, turn_id):
        return
    print(json.dumps({"decision": "block", "reason": BLOCK_REASON}, ensure_ascii=False))


if __name__ == "__main__":
    main()