#!/usr/bin/env python3
"""Exercise the Grok PreToolUse checklist guard."""
import json
import os
import unittest
from urllib.parse import quote

from .hookenv import HookTest, hook

GUARD = hook("grok", "checklist-guard-start.py")
SESSION_ID = "01a23f35-efe6-7e73-8107-293b9e64d4db"
CWD = "/fixture/workspace"
EDIT_TOOLS = ("search_replace", "apply_patch", "write", "hashline_edit")


def todo_call():
    arguments = json.dumps({"todos": [{"id": "1", "content": "a", "status": "pending"}]})
    return json.dumps({
        "type": "assistant",
        "content": "",
        "tool_calls": [{
            "id": "tc-1",
            "name": "todo_write",
            "arguments": arguments,
            "model_id": "qwen3.8-flash-next",
        }],
    })


class StartGuardTest(HookTest):
    def setUp(self):
        super().setUp()
        session_dir = os.path.join(self.grok, "sessions", quote(CWD, safe=""), SESSION_ID)
        os.makedirs(session_dir)
        self.chat_history = os.path.join(session_dir, "chat_history.jsonl")

    def write_history(self, body):
        with open(self.chat_history, "w", encoding="utf-8") as handle:
            handle.write(body)

    def start_input(self, **over):
        data = {
            "hookEventName": "pre_tool_use",
            "hook_event_name": "PreToolUse",
            "sessionId": SESSION_ID,
            "cwd": CWD,
            "workspaceRoot": CWD,
            "permissionMode": "default",
            "toolName": "search_replace",
            "toolInput": {"file_path": "x.py", "old_str": "a", "new_str": "b"},
            "toolUseId": "tu-1",
            "timestamp": "2026-12-05T12:00:00Z",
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
        self.assertEqual(out.get("decision"), "deny")
        self.assertTrue(out.get("reason"))

    def test_worker_without_checklist_denied(self):
        self.write_history(
            json.dumps({"type": "assistant", "content": "olá", "tool_calls": []}) + "\n"
        )
        self.assert_denied(self.run_guard(self.start_input()))

    def test_worker_with_checklist_passes(self):
        self.write_history(todo_call() + "\n")
        self.assert_passed(self.run_guard(self.start_input()))

    def test_without_soho_agent_passes(self):
        self.write_history("")
        self.assert_passed(self.run_guard(self.start_input(), soho=False))

    def test_non_edit_tool_passes(self):
        self.write_history("")
        self.assert_passed(self.run_guard(self.start_input(toolName="read_file")))
        self.assert_passed(
            self.run_guard(self.start_input(toolName="run_terminal_command"))
        )

    def test_every_edit_tool_denied_without_checklist(self):
        self.write_history("")
        for tool in EDIT_TOOLS:
            with self.subTest(tool=tool):
                self.assert_denied(self.run_guard(self.start_input(toolName=tool)))

    def test_invalid_input_passes(self):
        self.write_history("")
        cases = {
            "not json": "not json at all",
            "json array": "[1, 2]",
            "no tool name": self.start_input(toolName=None),
            "no session": self.start_input(sessionId=""),
            "hostile session": self.start_input(sessionId="../escape"),
            "dotdot session": self.start_input(sessionId=".."),
            "wrong event": self.start_input(hook_event_name="Stop"),
            "tool name not string": self.start_input(toolName=7),
        }
        for name, payload in cases.items():
            with self.subTest(case=name):
                self.assert_passed(self.run_guard(payload))

    def test_no_session_record_passes(self):
        # A valid session ID without corresponding history fails open.
        self.assert_passed(self.run_guard(self.start_input()))

    def test_snake_case_tool_name(self):
        self.write_history("")
        payload = self.start_input()
        del payload["toolName"]
        payload["tool_name"] = "apply_patch"
        self.assert_denied(self.run_guard(payload))

    def test_empty_history_denies(self):
        # Apply the rule to a readable, empty history.
        self.write_history("")
        self.assert_denied(self.run_guard(self.start_input()))

    def test_unreadable_history_passes(self):
        # Treat an unreadable history file as unavailable.
        if os.geteuid() == 0:
            self.skipTest("root ignora permissões de arquivo")
        self.write_history(todo_call() + "\n")
        os.chmod(self.chat_history, 0o000)
        self.assert_passed(self.run_guard(self.start_input()))

    def test_corrupt_history_passes(self):
        # Treat a history with no JSON objects as unavailable.
        self.write_history("linha quebrada {{{\n[1,2,3]\n")
        self.assert_passed(self.run_guard(self.start_input()))


if __name__ == "__main__":
    unittest.main()
