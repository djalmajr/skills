#!/usr/bin/env python3
"""PreToolUse guard for Codex CLI: a soho worker opens its checklist before editing.

Rule (default/_global _rules/workflow.md, "No loose pending item", 05/12/2026):
every soho worker keeps the brief's decisions and acceptance criteria in its
native checklist (update_plan in Codex). The Stop guard
(checklist-guard-stop.py) only acts at the end of a turn that mentions pending
work, so a worker could run a whole slice without a list. This hook runs before
the editing tools: when the session belongs to a soho worker (SOHO_AGENT in the
environment) and the session transcript has no update_plan call, it denies the
edit and asks for the checklist. Reading, searching and shell stay free;
orchestrators and ordinary sessions (no SOHO_AGENT) are never affected.

Input format (pre-tool-use.command.input schema embedded in the 0.173.0 binary):
agent_id, agent_type, cwd, hook_event_name="PreToolUse", model, permission_mode,
session_id, tool_input, tool_name, tool_use_id, transcript_path (string|null),
turn_id. Denial output: {"hookSpecificOutput": {"hookEventName": "PreToolUse",
"permissionDecision": "deny", "permissionDecisionReason": ...}}.

Editing tools: the hooks.json matcher and the internal list match only
apply_patch, the only workspace editing tool confirmed in the binary strings
("expected a completed plaintext exec_command, apply_patch, request_permissions,
or MCP call"; the binary's read_file/write_file are the model's private
notes/state tools, not workspace editing). Shell/exec is not guarded, like the
Claude reference (which does not guard Bash).

History availability (F1): a readable, empty history (zero update_plan calls)
applies the rule and denies; an unavailable history -- file missing,
unreadable, unexpected format (lines present but none parsed as a JSON
object), or no record of the session -- lets it pass (fail-open): a transient
storage failure must not lock the worker's edit.
"""
import glob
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


EDIT_TOOLS = ("apply_patch",)
# session id used in a path/glob: no "/" and no leading dot (".." does not pass)
SAFE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")

DENY_REASON = (
    "Soho worker without a native checklist. Before editing, open the checklist with "
    "update_plan: one item per decision and per acceptance criterion of the brief and "
    "one item for the report; mark each item in progress when you start and completed "
    "only with the proof already run. Then repeat this edit. If update_plan does not "
    "exist in this harness, record the checklist in <report>.notes.txt (the rule of the "
    "brief's Checklist section) and repeat the edit: this warning does not repeat in "
    "this session. Global rule 'No loose pending item' (_rules/workflow.md)."
)


def codex_home():
    return os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")


def load_stdin():
    try:
        data = json.load(sys.stdin)
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


def find_transcript(session_id):
    """Session rollout under CODEX_HOME/sessions/*/*/*/; None when there is none."""
    if not SAFE_ID.match(session_id):
        return None
    pattern = os.path.join(
        codex_home(), "sessions", "*", "*", "*", "*%s.jsonl" % glob.escape(session_id)
    )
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


def update_plan_call_count(transcript_path):
    """update_plan calls in the transcript.

    None when the history is unavailable: file missing, unreadable, or
    unexpected format (lines present but none parsed as a JSON object). A
    readable, empty file is zero calls (0), which applies the rule.
    """
    lines = read_history(transcript_path)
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
        payload = entry.get("payload")
        if not isinstance(payload, dict):
            continue
        if payload.get("type") == "function_call" and payload.get("name") == "update_plan":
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
    tool_name = data.get("tool_name")
    if not isinstance(tool_name, str) or tool_name not in EDIT_TOOLS:
        return
    session_id = data.get("session_id") or ""
    if not session_id or not SAFE_ID.match(session_id):
        # invalid input or hostile id -> pass (fail-open)
        return
    transcript = data.get("transcript_path")
    if not isinstance(transcript, str) or not transcript:
        transcript = find_transcript(session_id)
    if transcript is None:
        # no record of the session: fail-open (F1)
        return
    count = update_plan_call_count(transcript)
    if count is None or count > 0:
        # unavailable history or checklist already open: fail-open
        return
    # SOH-607 (05/12/2026): a harness without update_plan (codex with gpt-6.1-terra)
    # must not get stuck: the denial applies once per session; afterwards the worker
    # continues with the checklist in <report>.notes.txt, as the brief's Checklist
    # section requires.
    stamp_dir = os.path.join(codex_home(), "hooks-state")
    stamp = os.path.join(stamp_dir, "checklist-start-denied-" + session_id)
    if os.path.exists(stamp):
        return
    try:
        os.makedirs(stamp_dir, mode=0o700, exist_ok=True)
        with open(stamp, "w") as handle:
            handle.write("denied once\n")
    except OSError:
        return
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": DENY_REASON,
        }
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()