#!/usr/bin/env python3
"""Exercise the Grok Stop checklist guard."""
import json
import os
import unittest
from urllib.parse import quote

from .hookenv import HookTest, PENDING_TEXT, hook

GUARD = hook("grok", "checklist-guard-stop.py")
SESSION_ID = "01a23f35-efe6-7e73-8107-293b9e64d4db"
CWD = "/fixture/workspace"


def todo_call(todos, merge=False):
    arguments = {"todos": todos}
    if merge:
        arguments["merge"] = True
    return json.dumps({
        "type": "assistant",
        "content": "",
        "tool_calls": [{
            "id": "tc-1",
            "name": "todo_write",
            "arguments": json.dumps(arguments),
            "model_id": "qwen3.8-flash-next",
        }],
    })


class StopGuardTest(HookTest):
    def setUp(self):
        super().setUp()
        session_dir = os.path.join(
            self.grok, "sessions", quote(CWD, safe=""), SESSION_ID
        )
        os.makedirs(session_dir)
        self.chat_history = os.path.join(session_dir, "chat_history.jsonl")

    def write_history(self, body):
        with open(self.chat_history, "w", encoding="utf-8") as handle:
            handle.write(body)

    def stop_input(self, **over):
        data = {
            "hookEventName": "stop",
            "hook_event_name": "Stop",
            "sessionId": SESSION_ID,
            "cwd": CWD,
            "workspaceRoot": CWD,
            "permissionMode": "default",
            "promptId": "turn-1",
            "reason": "end_turn",
            "stopHookActive": False,
            "lastAssistantMessage": PENDING_TEXT,
            "timestamp": "2026-12-05T12:00:00Z",
        }
        data.update(over)
        return data

    def run_guard(self, payload, **extra):
        return self.run_hook(GUARD, payload, **extra)

    def assert_blocked(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = json.loads(proc.stdout)
        self.assertEqual(out.get("decision"), "block")
        self.assertTrue(out.get("reason"))

    def test_no_session_record_passes(self):
        # A missing chat_history.jsonl fails open.
        self.assert_passed(self.run_guard(self.stop_input()))

    def test_empty_history_blocks(self):
        # Apply the rule to a readable, empty history.
        self.write_history("")
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_unreadable_history_passes(self):
        # Treat an unreadable history file as unavailable.
        if os.geteuid() == 0:
            self.skipTest("root ignora permissões de arquivo")
        self.write_history(todo_call([{"id": "1", "content": "a", "status": "completed"}]) + "\n")
        os.chmod(self.chat_history, 0o000)
        self.assert_passed(self.run_guard(self.stop_input()))

    def test_corrupt_history_passes(self):
        # Treat a history with no JSON objects as unavailable.
        self.write_history("linha quebrada {{{\n[1,2,3]\n")
        self.assert_passed(self.run_guard(self.stop_input()))

    def test_history_without_todo_blocks(self):
        self.write_history(
            json.dumps({"type": "assistant", "content": "olá", "tool_calls": []})
            + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_open_item_passes(self):
        for status in ("pending", "in_progress"):
            with self.subTest(status=status):
                self.write_history(
                    todo_call([{"id": "1", "content": "a", "status": "completed"},
                               {"id": "2", "content": "b", "status": status}]) + "\n"
                )
                self.assert_passed(self.run_guard(self.stop_input()))

    def test_all_completed_blocks(self):
        self.write_history(
            todo_call([{"id": "1", "content": "a", "status": "completed"}]) + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_merge_upserts_over_previous_calls(self):
        # The merge closes A and leaves B open.
        self.write_history(
            todo_call([{"id": "A", "content": "a", "status": "pending"},
                       {"id": "B", "content": "b", "status": "pending"}]) + "\n"
            + todo_call([{"id": "A", "content": "a", "status": "completed"}],
                        merge=True) + "\n"
        )
        self.assert_passed(self.run_guard(self.stop_input()))

    def test_merge_closing_all_blocks(self):
        self.write_history(
            todo_call([{"id": "A", "content": "a", "status": "pending"},
                       {"id": "B", "content": "b", "status": "pending"}]) + "\n"
            + todo_call([{"id": "A", "content": "a", "status": "completed"},
                         {"id": "B", "content": "b", "status": "completed"}],
                        merge=True) + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_without_merge_replaces_list(self):
        # Replacing the list drops B and leaves no open items.
        self.write_history(
            todo_call([{"id": "A", "content": "a", "status": "pending"},
                       {"id": "B", "content": "b", "status": "pending"}]) + "\n"
            + todo_call([{"id": "A", "content": "a", "status": "completed"}]) + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_loop_guard_passes(self):
        self.write_history("")
        for key in ("stopHookActive", "stop_hook_active"):
            with self.subTest(key=key):
                self.assert_passed(
                    self.run_guard(self.stop_input(**{key: True}))
                )

    def test_cap_blocks_once_per_turn(self):
        self.write_history("")
        self.assert_blocked(self.run_guard(self.stop_input()))
        self.assert_passed(self.run_guard(self.stop_input()))
        self.assert_blocked(self.run_guard(self.stop_input(promptId="turn-2")))

    def test_session_end_fire_skipped(self):
        self.write_history("")
        self.assert_passed(
            self.run_guard(self.stop_input(reason="channel_closed"))
        )
        self.assert_passed(
            self.run_guard(self.stop_input(reason="shutdown"))
        )

    def test_missing_reason_proceeds(self):
        # An absent reason still uses the stop guard and the once-per-turn cap.
        self.write_history("")
        payload = self.stop_input()
        del payload["reason"]
        self.assert_blocked(self.run_guard(payload))

    def test_invalid_input_passes(self):
        self.write_history("")
        cases = {
            "not json": "not json at all",
            "json array": "[1, 2]",
            "null message": self.stop_input(lastAssistantMessage=None),
            "empty message": self.stop_input(lastAssistantMessage=""),
            "no session": self.stop_input(sessionId=""),
            "hostile session": self.stop_input(sessionId="../escape"),
            "dotdot session": self.stop_input(sessionId=".."),
            "wrong event": self.stop_input(hook_event_name="PreToolUse"),
            "message not string": self.stop_input(lastAssistantMessage=42),
        }
        for name, payload in cases.items():
            with self.subTest(case=name):
                self.assert_passed(self.run_guard(payload))

    def test_no_pending_mention_passes(self):
        self.write_history("")
        self.assert_passed(
            self.run_guard(self.stop_input(
                lastAssistantMessage="Tudo pronto: testes verdes, nada em aberto."))
        )

    def test_snake_case_aliases(self):
        self.write_history("")
        payload = {
            "hook_event_name": "Stop",
            "session_id": SESSION_ID,
            "cwd": CWD,
            "workspaceRoot": CWD,
            "prompt_id": "turn-1",
            "reason": "end_turn",
            "stop_hook_active": False,
            "last_assistant_message": PENDING_TEXT,
        }
        self.assert_blocked(self.run_guard(payload))

    def test_workspace_root_and_glob_fallbacks(self):
        self.write_history(
            todo_call([{"id": "1", "content": "a", "status": "pending"}]) + "\n"
        )
        # A valid workspaceRoot compensates for an incorrect cwd.
        self.assert_passed(
            self.run_guard(self.stop_input(cwd="/outra/pasta", workspaceRoot=CWD))
        )
        # A session-ID lookup works with both roots incorrect.
        self.assert_passed(
            self.run_guard(self.stop_input(
                cwd="/outra/pasta", workspaceRoot="/mais/uma"))
        )


if __name__ == "__main__":
    unittest.main()
