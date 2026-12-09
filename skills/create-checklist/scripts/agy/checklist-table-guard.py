#!/usr/bin/env python3
"""agy (Antigravity CLI 1.5.25) Stop guard: a final table when the response mentions pending work.

Owner rule (default/_global `_rules/workflow.md`, "Agents without a native
checklist", 05/12/2026): agy has no native checklist (`manage_task` is the
lifecycle of background tasks; plan mode is not a checklist), so the guarantee
is the final table. This hook runs on the `Stop` event and returns
`{"decision": "continue", "reason": ...}` when the last assistant response
mentions pending work (same regex as ~/.claude/hooks/checklist-guard.py) and does
not end with the Markdown table (columns `Issue`/`Card` and `Situação`).

Event contract (evidence: strings of the agy binary, embedded hooks doc):
- input (stdin, camelCase JSON): `transcriptPath`, `continuationActive`,
  `executionNum`, `terminationReason`, `fullyIdle`, `conversationId`,
  `lastUserInput`, `hookEventName`, `cwd`;
- output (stdout, JSON): `{"decision": "continue", "reason": ...}` --
  "Set to \"continue\" to block the stop and re-enter the loop"; `reason`
  becomes a system message;
- failures are fail-open (non-zero, invalid JSON and an unknown decision are
  logged and release the agent).

Loop: `continuationActive` is the official guard ("true after a Stop hook kept
the agent going this turn ... false again once a new user message starts a
turn"). On top of it, its own cap of 1 block per turn in a state file: key
`conversationId` and turn identity equal to the number of `USER_INPUT` entries
in the transcript (F3: the user text is not identity -- two turns in a row with
the same message, for example "continue", must be checked one by one;
`executionNum` is a continuation counter inside the turn,
`continuationActive` <-> `executionNum > 0`, not a turn id). Cancelled or
errored turns are not blocked.

Transcript (evidence: JSONL, one action per line): `PLANNER_RESPONSE` steps
carry `content` and `tool_calls`; the final response is the last
`PLANNER_RESPONSE` without `tool_calls` (the same parser the binary uses in
`finalReply`).

General fail-open: invalid input, missing field or unreadable file -> let it
pass.
"""
import json
import os
import re
import sys
import unicodedata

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


# Same regex as ~/.claude/hooks/checklist-guard.py:16-22.
PENDING = re.compile(
    r"pend[eê]nci|pendente|pr[oó]xim[oa]s?\s+passos?|\bfalta(m)?\b|"
    r"depois\s+(eu\s+)?(vejo|fa[cç]o|confiro|abro|rodo)|quando\s+o\s+ci|"
    r"aguard|esper(a|o|am)\s+(o\s+seu\s+ok|o\s+ci|a\s+revis)|fica(m)?\s+para\s+depois|"
    r"follow-?up|\bTODO\b|next\s+steps?|pending",
    re.IGNORECASE,
)

TABLE_REASON = (
    "The response mentions pending work but does not end with the required table. "
    "Owner rule (_rules/workflow.md, 'No loose pending item'): end with a Markdown "
    "table as the last block, columns `Issue` (or `Card`) and `Situação`, one row per "
    "pending item:\n\n"
    "| Issue | Situação |\n|---|---|\n| #123 | done |\n\n"
    "If there is no real pending item, ignore this and finish."
)

# Terminations that do not deserve a block (the user cancelled or an error happened).
SKIP_TERMINATIONS = {"USER_CANCELED", "ERROR"}


def is_table_row(line):
    s = line.strip()
    return len(s) >= 2 and s.startswith("|") and s.endswith("|")


def is_separator_row(line):
    s = line.strip()
    if not is_table_row(s):
        return False
    cells = s[1:-1].split("|")
    dashes = 0
    for cell in cells:
        t = cell.strip()
        if not re.fullmatch(r":?-+:?", t):
            return False
        dashes += len(t.replace(":", ""))
    return dashes >= 1


def _norm_cell(cell):
    """Normalized cell: lowercase and without accents (F4: `Situação` = `Situacao`)."""
    s = unicodedata.normalize("NFD", cell.strip().lower())
    return "".join(ch for ch in s if not unicodedata.combining(ch))


def has_valid_header(row):
    """True when the 1st column is `Issue`/`Card` and the 2nd is `Situação` (F4).

    Case-insensitive; accents do not matter (`Situacao` is accepted). Extra
    columns beyond the two required ones are allowed.
    """
    if not is_table_row(row):
        return False
    cells = row.strip()[1:-1].split("|")
    if len(cells) < 2:
        return False
    return _norm_cell(cells[0]) in ("issue", "card") and _norm_cell(cells[1]) == "situacao"


def ends_with_table(text):
    """Shared `ends_with_table` definition (brief hooks-fix1, F4): the last
    non-empty lines form a continuous block of `|...|` lines, at least 3, with at
    least one `|---|` separator line and a valid header on the first line of the
    block (1st column `Issue`/`Card`, 2nd `Situação`; F4). Same rule and same
    vectors as the pi TypeScript test."""
    lines = [line for line in text.split("\n") if line.strip()]
    run = []
    for line in reversed(lines):
        if is_table_row(line):
            run.append(line)
        else:
            break
    if len(run) < 3:
        return False
    if not any(is_separator_row(line) for line in run):
        return False
    # run is in reverse order: run[-1] is the first line of the block (header)
    return has_valid_header(run[-1])


def last_assistant_text(path):
    """Text of the last final assistant response in the agy transcript.

    Scans backwards: `USER_INPUT` before any response ends the scan (fail-open);
    the last `PLANNER_RESPONSE` without `tool_calls` is the final response (the
    binary's own `finalReply` parser format).
    """
    try:
        with open(path, encoding="utf-8") as handle:
            lines = handle.readlines()
    except OSError:
        return ""
    for raw in reversed(lines):
        raw = raw.strip()
        if not raw:
            continue
        try:
            step = json.loads(raw)
        except ValueError:
            continue
        if not isinstance(step, dict):
            continue
        kind = step.get("type")
        if kind == "USER_INPUT":
            return ""
        if kind == "PLANNER_RESPONSE":
            calls = step.get("tool_calls")
            if isinstance(calls, list) and calls:
                return ""  # last response had tool calls: not final text
            content = step.get("content")
            return content if isinstance(content, str) else ""
    return ""


def state_dir():
    override = os.environ.get("CHECKLIST_TABLE_STATE_DIR")
    if override:
        return override
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), ".checklist-state")


def user_entry_count(path):
    """Number of `USER_INPUT` entries in the transcript (turn identity, F3).

    Every user message adds an entry, so the count changes from turn to turn even
    with identical messages ("continue" twice in a row). None when the file cannot
    be read.
    """
    try:
        with open(path, encoding="utf-8") as handle:
            lines = handle.readlines()
    except OSError:
        return None
    count = 0
    for raw in lines:
        raw = raw.strip()
        if not raw:
            continue
        try:
            step = json.loads(raw)
        except ValueError:
            continue
        if isinstance(step, dict) and step.get("type") == "USER_INPUT":
            count += 1
    return count


def claim_turn_slot(conversation_id, user_count):
    """Its own cap of 1 block per turn (a layer over continuationActive).

    Key `conversationId`; turn identity is the number of `USER_INPUT` entries in
    the transcript (F3: the user text is not identity). The slot is claimed when
    the identity changes (a new user entry). Returns True if it may block this
    turn. I/O failure -> False (fail-open: do not block).
    """
    path = os.path.join(state_dir(), "state.json")
    try:
        with open(path, encoding="utf-8") as handle:
            state = json.load(handle)
        if not isinstance(state, dict):
            state = {}
    except (OSError, ValueError):
        state = {}
    entry = state.get(conversation_id)
    if not isinstance(entry, dict) or entry.get("user_count") != user_count:
        entry = {"user_count": user_count, "count": 0}
    if entry.get("count", 0) >= 1:
        state[conversation_id] = entry
        return False
    entry["count"] = entry.get("count", 0) + 1
    state[conversation_id] = entry
    # simple pruning: at most 50 conversations
    while len(state) > 50:
        state.pop(next(iter(state)))
    try:
        os.makedirs(state_dir(), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(state, handle)
        os.replace(tmp, path)
    except OSError:
        return False
    return True


def main():
    if opt_out():
        return
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return
    if not isinstance(data, dict):
        return
    # agy's official loop guard.
    if data.get("continuationActive"):
        return
    termination = data.get("terminationReason")
    if termination in SKIP_TERMINATIONS:
        return
    transcript = data.get("transcriptPath")
    if not isinstance(transcript, str) or not transcript:
        return
    text = last_assistant_text(transcript)
    if not text or not PENDING.search(text) or ends_with_table(text):
        return
    conversation_id = data.get("conversationId")
    if not isinstance(conversation_id, str) or not conversation_id:
        return  # campo ausente: fail-open
    user_count = user_entry_count(transcript)
    if user_count is None:
        # transcript unreadable for the turn count: fail-open
        return
    # Its own cap of 1 block per turn (a layer over continuationActive); the
    # turn identity is the number of USER_INPUT entries (F3).
    if not claim_turn_slot(conversation_id, user_count):
        return
    print(json.dumps({"decision": "continue", "reason": TABLE_REASON}, ensure_ascii=False))


if __name__ == "__main__":
    main()