#!/usr/bin/env python3
"""Exercise environment and terminal opt-out across the ported Python guards."""
import json
import os
import unittest
from urllib.parse import quote

from .hookenv import HookTest, PENDING_TEXT, TERMINAL_ID, hook

SOHO_AGENT = "hooks-a"
CODEX_SESSION = "01a23eaf-8f31-7e31-a8a2-4ca7cf23c0bb"
GROK_SESSION = "01a23f35-efe6-7e73-8107-293b9e64d4db"
GROK_CWD = "/fixture/workspace"


def write(path, body):
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(body)


def jsonl(*entries):
    return "".join(json.dumps(entry) + "\n" for entry in entries)


class HookCase:
    """A fixture that takes effect when the hook is enabled."""

    def __init__(self, name, path, prepare, payload, decision):
        self.name = name
        self.path = path
        self.prepare = prepare
        self.payload = payload
        self.decision = decision

    def stdin(self):
        payload = self.payload()
        return payload if isinstance(payload, str) else json.dumps(payload)


def cases(test):
    home = test.home
    root = test.root
    codex = test.codex
    grok = test.grok

    codex_transcript = os.path.join(root, "codex.jsonl")
    agy_transcript = os.path.join(root, "agy.jsonl")
    grok_dir = os.path.join(grok, "sessions", quote(GROK_CWD, safe=""), GROK_SESSION)
    grok_history = os.path.join(grok_dir, "chat_history.jsonl")

    def prepare_codex_stop():
        write(codex_transcript, "")
        return {}

    def prepare_codex_start():
        write(codex_transcript, "")
        return {"SOHO_AGENT": SOHO_AGENT}

    def prepare_grok_stop():
        os.makedirs(grok_dir, exist_ok=True)
        write(grok_history, "")
        return {}

    def prepare_grok_start():
        os.makedirs(grok_dir, exist_ok=True)
        write(grok_history, "")
        return {"SOHO_AGENT": SOHO_AGENT}

    def prepare_agy():
        write(agy_transcript, jsonl(
            {"type": "USER_INPUT", "content": "faça"},
            {"type": "PLANNER_RESPONSE", "step_index": 1,
             "content": PENDING_TEXT, "tool_calls": []},
        ))
        return {}

    cases = [
        HookCase(
            "codex-stop", hook("codex", "checklist-guard-stop.py"),
            prepare_codex_stop,
            lambda: {
                "hook_event_name": "Stop",
                "last_assistant_message": PENDING_TEXT,
                "session_id": CODEX_SESSION,
                "stop_hook_active": False,
                "transcript_path": codex_transcript,
                "turn_id": "turn-1",
            },
            "block",
        ),
        HookCase(
            "codex-start", hook("codex", "checklist-guard-start.py"),
            prepare_codex_start,
            lambda: {
                "hook_event_name": "PreToolUse",
                "session_id": CODEX_SESSION,
                "tool_name": "apply_patch",
                "transcript_path": codex_transcript,
                "turn_id": "turn-1",
            },
            "deny",
        ),
        HookCase(
            "grok-stop", hook("grok", "checklist-guard-stop.py"),
            prepare_grok_stop,
            lambda: {
                "hookEventName": "stop",
                "hook_event_name": "Stop",
                "sessionId": GROK_SESSION,
                "cwd": GROK_CWD,
                "workspaceRoot": GROK_CWD,
                "promptId": "turn-1",
                "reason": "end_turn",
                "stopHookActive": False,
                "lastAssistantMessage": PENDING_TEXT,
            },
            "block",
        ),
        HookCase(
            "grok-start", hook("grok", "checklist-guard-start.py"),
            prepare_grok_start,
            lambda: {
                "hookEventName": "pre_tool_use",
                "hook_event_name": "PreToolUse",
                "sessionId": GROK_SESSION,
                "cwd": GROK_CWD,
                "workspaceRoot": GROK_CWD,
                "toolName": "search_replace",
                "toolInput": {"file_path": "x.py"},
            },
            "deny",
        ),
        HookCase(
            "agy", hook("agy", "checklist-table-guard.py"),
            prepare_agy,
            lambda: {
                "conversationId": "conv-1",
                "transcriptPath": agy_transcript,
                "continuationActive": False,
                "terminationReason": "NO_TOOL_CALL",
                "hookEventName": "Stop",
            },
            "continue",
        ),
    ]
    return cases


class OptOutMatrixTest(HookTest):
    def run_case(self, case, **extra):
        extra.update(case.prepare())
        return self.run_hook(case.path, case.stdin(), **extra)

    def assert_acted(self, case, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotEqual(proc.stdout.strip(), "", "%s should act" % case.name)
        self.assertEqual(proc.stderr, "", case.name)
        out = json.loads(proc.stdout)
        if case.decision == "deny" and "hookSpecificOutput" in out:
            specific = out["hookSpecificOutput"]
            self.assertEqual(specific.get("hookEventName"), "PreToolUse", case.name)
            self.assertEqual(specific.get("permissionDecision"), "deny", case.name)
            return
        self.assertEqual(out.get("decision"), case.decision, case.name)

    def assert_off(self, case, proc, source="SOHO_HOOKS_OFF"):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, "", case.name)
        self.assertEqual(
            proc.stderr,
            "soho-hooks: checklist is off for this session (%s)\n" % source,
            case.name,
        )

    def test_default_on(self):
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def test_env_checklist(self):
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_off(
                    case, self.run_case(case, SOHO_HOOKS_OFF="checklist"))

    def test_env_all(self):
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_off(case, self.run_case(case, SOHO_HOOKS_OFF="all"))

    def test_env_separators_and_case(self):
        for value in ("Checklist", "FEEDBACK, checklist", "feedback checklist"):
            for case in cases(self):
                with self.subTest(value=value, case=case.name):
                    self.assert_off(
                        case, self.run_case(case, SOHO_HOOKS_OFF=value))

    def test_env_feedback_leaves_checklist_on(self):
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(
                    case, self.run_case(case, SOHO_HOOKS_OFF="feedback"))

    def test_marker_checklist(self):
        self.write_marker("checklist\n")
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_off(case, self.run_case(case), source="marker")

    def test_marker_all_and_case_insensitive(self):
        for body in ("ALL\n", "CheckList\n", "feedback\nchecklist\n"):
            self.write_marker(body)
            for case in cases(self):
                with self.subTest(body=body, case=case.name):
                    self.assert_off(case, self.run_case(case), source="marker")

    def test_marker_feedback_leaves_checklist_on(self):
        self.write_marker("feedback\n")
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def test_missing_marker_leaves_it_on(self):
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def test_marker_at_exactly_4096_bytes_is_read(self):
        # A 4096-byte marker is within the limit.
        body = "checklist\n" + ("#" * (4096 - len("checklist\n") - 1)) + "\n"
        self.assertEqual(len(body), 4096)
        self.write_marker(body)
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_off(case, self.run_case(case), source="marker")

    def test_oversized_marker_leaves_it_on(self):
        self.write_marker("checklist\n" + "x" * 4096)
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def test_unreadable_marker_leaves_it_on(self):
        if os.geteuid() == 0:
            self.skipTest("root ignora permissões de arquivo")
        self.write_marker("checklist\n")
        os.chmod(self.marker, 0o000)
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def test_marker_that_is_a_directory_leaves_it_on(self):
        os.makedirs(self.marker)
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_acted(case, self.run_case(case))

    def reset_state(self):
        """Clear the once-per-turn state for this fixture."""
        for directory in (
            self.state,
            os.path.join(self.root, "table-state"),
            os.path.join(self.codex, "hooks-state"),
        ):
            if not os.path.isdir(directory):
                continue
            for name in os.listdir(directory):
                path = os.path.join(directory, name)
                if os.path.isfile(path):
                    os.unlink(path)

    def test_invalid_terminal_id_does_not_read_marker(self):
        self.write_marker("checklist\n")
        invalid = ["", "x1test", "t" + "a" * 17, "t1TEST", "../t1test"]
        for terminal in invalid:
            self.reset_state()
            for case in cases(self):
                with self.subTest(terminal=terminal, case=case.name):
                    self.assert_acted(
                        case, self.run_case(case, HC_TERMINAL_ID=terminal))

    def test_marker_path_uses_terminal_id(self):
        other = os.path.join(self.marker_dir, "t2other.off")
        os.makedirs(self.marker_dir, mode=0o700, exist_ok=True)
        write(other, "checklist\n")
        for case in cases(self):
            with self.subTest(case=case.name):
                self.assert_off(
                    case, self.run_case(case, HC_TERMINAL_ID="t2other"),
                    source="marker")


if __name__ == "__main__":
    unittest.main()
