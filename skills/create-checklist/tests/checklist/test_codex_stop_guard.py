#!/usr/bin/env python3
"""Exercise the Codex Stop checklist guard."""
import json
import os
import unittest

from .hookenv import HookTest, PENDING_TEXT, hook

GUARD = hook("codex", "checklist-guard-stop.py")
SESSION_ID = "01a23eaf-8f31-7e31-a8a2-4ca7cf23c0bb"


def plan_call(steps):
    """A rollout line whose update_plan arguments contain encoded JSON."""
    arguments = json.dumps({"plan": json.dumps(steps)})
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


class StopGuardTest(HookTest):
    def setUp(self):
        super().setUp()
        self.transcript = os.path.join(self.root, "rollout-test.jsonl")

    def write_transcript(self, body):
        with open(self.transcript, "w", encoding="utf-8") as handle:
            handle.write(body)

    def stop_input(self, **over):
        data = {
            "cwd": self.root,
            "hook_event_name": "Stop",
            "last_assistant_message": PENDING_TEXT,
            "model": "gpt-5-codex",
            "permission_mode": "default",
            "session_id": SESSION_ID,
            "stop_hook_active": False,
            "transcript_path": self.transcript,
            "turn_id": "turn-1",
        }
        data.update(over)
        return data

    def run_guard(self, payload, **extra):
        return self.run_hook(GUARD, payload, **extra)

    def assert_blocked(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stderr, "")
        out = json.loads(proc.stdout)
        self.assertEqual(out.get("decision"), "block")
        self.assertTrue(out.get("reason"))

    def test_pending_without_plan_blocks(self):
        self.write_transcript(
            json.dumps({"type": "session_meta", "payload": {"session_id": SESSION_ID}})
            + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_pending_with_all_completed_blocks(self):
        self.write_transcript(
            plan_call([{"step": "a", "status": "completed"}]) + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_open_item_passes(self):
        for status in ("pending", "in_progress"):
            with self.subTest(status=status):
                self.write_transcript(
                    plan_call([{"step": "a", "status": "completed"},
                               {"step": "b", "status": status}]) + "\n"
                )
                self.assert_passed(self.run_guard(self.stop_input()))

    def test_last_plan_wins(self):
        self.write_transcript(
            plan_call([{"step": "a", "status": "pending"}]) + "\n"
            + plan_call([{"step": "a", "status": "completed"}]) + "\n"
        )
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_loop_guard_stop_hook_active_passes(self):
        self.write_transcript("")
        self.assert_passed(
            self.run_guard(self.stop_input(stop_hook_active=True))
        )

    def test_cap_blocks_once_per_turn(self):
        self.write_transcript("")
        self.assert_blocked(self.run_guard(self.stop_input()))
        self.assert_passed(self.run_guard(self.stop_input()))
        # A new turn may block once.
        self.assert_blocked(self.run_guard(self.stop_input(turn_id="turn-2")))

    def test_without_turn_id_cap_is_per_session(self):
        self.write_transcript("")
        self.assert_blocked(self.run_guard(self.stop_input(turn_id="")))
        self.assert_passed(self.run_guard(self.stop_input(turn_id="")))

    def test_invalid_input_passes(self):
        self.write_transcript("")
        cases = {
            "not json": "not json at all",
            "json array": "[1, 2]",
            "null message": self.stop_input(last_assistant_message=None),
            "empty message": self.stop_input(last_assistant_message=""),
            "no session": self.stop_input(session_id=""),
            "no transcript": self.stop_input(transcript_path=None),
            "wrong event": self.stop_input(hook_event_name="PreToolUse"),
            "message not string": self.stop_input(last_assistant_message=42),
        }
        for name, payload in cases.items():
            with self.subTest(case=name):
                self.assert_passed(self.run_guard(payload))

    def test_no_pending_mention_passes(self):
        self.write_transcript("")
        self.assert_passed(
            self.run_guard(self.stop_input(
                last_assistant_message="Tudo pronto: testes verdes, nada em aberto."))
        )

    def test_empty_transcript_blocks(self):
        # Apply the rule to a readable, empty history.
        self.write_transcript("")
        self.assert_blocked(self.run_guard(self.stop_input()))

    def test_missing_transcript_passes(self):
        # A missing history file fails open.
        missing = os.path.join(self.root, "nao-existe.jsonl")
        self.assert_passed(self.run_guard(self.stop_input(transcript_path=missing)))

    def test_unreadable_transcript_passes(self):
        # A directory cannot be read as a history file.
        unreadable = os.path.join(self.root, "diretorio.jsonl")
        os.makedirs(unreadable)
        self.assert_passed(self.run_guard(self.stop_input(transcript_path=unreadable)))

    def test_corrupt_transcript_passes(self):
        # Treat a history with no JSON objects as unavailable.
        self.write_transcript("linha quebrada {{{\n[1,2,3]\n")
        self.assert_passed(self.run_guard(self.stop_input()))

    def test_garbage_lines_skipped_valid_call_counted(self):
        self.write_transcript(
            "linha quebrada {{{\n"
            + "[1,2,3]\n"
            + json.dumps({"type": "response_item", "payload": "nao-dict"}) + "\n"
            + plan_call([{"step": "a", "status": "in_progress"}]) + "\n"
        )
        self.assert_passed(self.run_guard(self.stop_input()))


if __name__ == "__main__":
    unittest.main()
