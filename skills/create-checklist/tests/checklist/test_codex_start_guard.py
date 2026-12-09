#!/usr/bin/env python3
"""Exercise the Codex PreToolUse checklist guard."""
import json
import os
import unittest

from .hookenv import HookTest, hook

GUARD = hook("codex", "checklist-guard-start.py")
SESSION_ID = "01a23eaf-8f31-7e31-a8a2-4ca7cf23c0bb"


def plan_call():
    arguments = json.dumps({"plan": json.dumps([{"step": "a", "status": "pending"}])})
    return json.dumps({
        "type": "response_item",
        "payload": {
            "type": "function_call",
            "name": "update_plan",
            "arguments": arguments,
            "call_id": "call-1",
            "id": "fc-1",
            "status": "completed",
        },
    })


class StartGuardTest(HookTest):
    def setUp(self):
        super().setUp()
        self.transcript = os.path.join(self.root, "rollout-test.jsonl")

    def write_transcript(self, body):
        with open(self.transcript, "w", encoding="utf-8") as handle:
            handle.write(body)

    def start_input(self, **over):
        data = {
            "agent_id": "worker",
            "agent_type": "codex",
            "cwd": self.root,
            "hook_event_name": "PreToolUse",
            "model": "gpt-5-codex",
            "permission_mode": "default",
            "session_id": SESSION_ID,
            "tool_input": {"input": "***"},
            "tool_name": "apply_patch",
            "tool_use_id": "tu-1",
            "transcript_path": self.transcript,
            "turn_id": "turn-1",
        }
        data.update(over)
        return data

    def run_guard(self, payload, soho=True, **extra):
        env = {"SOHO_AGENT": "hooks-a"} if soho else {"SOHO_AGENT": None}
        env.update(extra)
        return self.run_hook(GUARD, payload, **env)

    def assert_denied(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = json.loads(proc.stdout)
        specific = out.get("hookSpecificOutput") or {}
        self.assertEqual(specific.get("hookEventName"), "PreToolUse")
        self.assertEqual(specific.get("permissionDecision"), "deny")
        self.assertTrue(specific.get("permissionDecisionReason"))

    def test_worker_without_checklist_denied(self):
        self.write_transcript(
            json.dumps({"type": "session_meta", "payload": {"session_id": SESSION_ID}})
            + "\n"
        )
        self.assert_denied(self.run_guard(self.start_input()))

    def test_worker_with_checklist_passes(self):
        self.write_transcript(plan_call() + "\n")
        self.assert_passed(self.run_guard(self.start_input()))

    def test_without_soho_agent_passes(self):
        self.write_transcript("")
        self.assert_passed(self.run_guard(self.start_input(), soho=False))

    def test_non_edit_tool_passes(self):
        self.write_transcript("")
        self.assert_passed(
            self.run_guard(self.start_input(tool_name="view_image"))
        )

    def test_invalid_input_passes(self):
        self.write_transcript("")
        cases = {
            "not json": "not json at all",
            "json array": "[1, 2]",
            "no tool name": self.start_input(tool_name=None),
            "no session": self.start_input(session_id=""),
            "hostile session": self.start_input(session_id="../../etc/passwd"),
            "dotdot session": self.start_input(session_id=".."),
            "wrong event": self.start_input(hook_event_name="Stop"),
            "tool name not string": self.start_input(tool_name=7),
        }
        for name, payload in cases.items():
            with self.subTest(case=name):
                self.assert_passed(self.run_guard(payload))

    def test_glob_fallback_finds_rollout(self):
        day = os.path.join(self.base_env["CODEX_HOME"], "sessions", "2026", "12", "05")
        os.makedirs(day)
        rollout = os.path.join(day, "rollout-2026-12-05T10-00-00-%s.jsonl" % SESSION_ID)
        with open(rollout, "w", encoding="utf-8") as handle:
            handle.write(plan_call() + "\n")
        self.assert_passed(
            self.run_guard(self.start_input(transcript_path=None))
        )
        # Deny when readable history has no update_plan call.
        with open(rollout, "w", encoding="utf-8") as handle:
            handle.write(json.dumps({"type": "session_meta", "payload": {}}) + "\n")
        self.assert_denied(self.run_guard(self.start_input(transcript_path=None)))

    def test_empty_transcript_denies(self):
        # Apply the rule to a readable, empty history.
        self.write_transcript("")
        self.assert_denied(self.run_guard(self.start_input()))

    def test_missing_transcript_passes(self):
        # A missing history file fails open.
        missing = os.path.join(self.root, "nao-existe.jsonl")
        self.assert_passed(
            self.run_guard(self.start_input(transcript_path=missing))
        )

    def test_unreadable_transcript_passes(self):
        # A directory cannot be read as a history file.
        unreadable = os.path.join(self.root, "diretorio.jsonl")
        os.makedirs(unreadable)
        self.assert_passed(
            self.run_guard(self.start_input(transcript_path=unreadable))
        )

    def test_corrupt_transcript_passes(self):
        # Treat a history with no JSON objects as unavailable.
        self.write_transcript("linha quebrada {{{\n[1,2,3]\n")
        self.assert_passed(self.run_guard(self.start_input()))


if __name__ == "__main__":
    unittest.main()
