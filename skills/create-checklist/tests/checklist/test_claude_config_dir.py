#!/usr/bin/env python3
"""Exercise where the Claude Code guards look for the session's native tasks.

Claude Code keeps tasks under its config dir: CLAUDE_CONFIG_DIR when the
session runs a custom profile, else ~/.claude.
"""
import json
import os

from .hookenv import PENDING_TEXT, HookTest, hook

STOP = hook("claude", "checklist-guard.py")
START = hook("claude", "checklist-start-guard.py")
SESSION_ID = "ac11be20-cd9e-4828-8d7b-18b46034db5f"


class ClaudeConfigDirTest(HookTest):
    def setUp(self):
        super().setUp()
        self.default = os.path.join(self.home, ".claude")
        self.custom = os.path.join(self.home, ".claude-custom")

    def write_task(self, config, status="pending", session_id=SESSION_ID):
        folder = os.path.join(config, "tasks", session_id)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "1.json"), "w", encoding="utf-8") as handle:
            json.dump({"id": "1", "subject": "item", "status": status}, handle)

    def write_transcript(self, config):
        folder = os.path.join(config, "projects", "-work-project")
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, SESSION_ID + ".jsonl")
        lines = [
            {"type": "user", "message": {"role": "user", "content": "go"}},
            {
                "type": "assistant",
                "message": {
                    "role": "assistant",
                    "content": [{"type": "text", "text": PENDING_TEXT}],
                },
            },
        ]
        with open(path, "w", encoding="utf-8") as handle:
            handle.write("".join(json.dumps(line) + "\n" for line in lines))
        return path

    def stop(self, transcript, **env):
        payload = {
            "hook_event_name": "Stop",
            "session_id": SESSION_ID,
            "stop_hook_active": False,
            "transcript_path": transcript,
        }
        env.setdefault("CLAUDE_CONFIG_DIR", None)
        return self.run_hook(STOP, payload, **env)

    def start(self, transcript, **env):
        payload = {
            "hook_event_name": "PreToolUse",
            "session_id": SESSION_ID,
            "tool_name": "Edit",
            "transcript_path": transcript,
        }
        env.setdefault("CLAUDE_CONFIG_DIR", None)
        env.setdefault("SOHO_AGENT", "worker-a")
        return self.run_hook(START, payload, **env)

    def assert_blocked(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout).get("decision"), "block")

    def assert_denied(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        specific = json.loads(proc.stdout).get("hookSpecificOutput") or {}
        self.assertEqual(specific.get("permissionDecision"), "deny")

    # Stop guard

    def test_stop_default_profile_with_open_task_passes(self):
        self.write_task(self.default)
        self.assert_passed(self.stop(self.write_transcript(self.default)))

    def test_stop_default_profile_without_task_blocks(self):
        self.assert_blocked(self.stop(self.write_transcript(self.default)))

    def test_stop_custom_profile_by_env_passes(self):
        self.write_task(self.custom)
        outside = self.write_transcript(os.path.join(self.root, "elsewhere"))
        self.assert_passed(self.stop(outside, CLAUDE_CONFIG_DIR=self.custom))

    def test_stop_custom_profile_by_transcript_passes(self):
        self.write_task(self.custom)
        self.assert_passed(self.stop(self.write_transcript(self.custom)))

    def test_stop_custom_profile_ignores_default_tasks(self):
        self.write_task(self.default)
        transcript = self.write_transcript(self.custom)
        self.assert_blocked(self.stop(transcript, CLAUDE_CONFIG_DIR=self.custom))
        self.assert_blocked(self.stop(transcript))

    def test_stop_env_wins_over_transcript(self):
        self.write_task(self.custom)
        transcript = self.write_transcript(self.default)
        self.assert_passed(self.stop(transcript, CLAUDE_CONFIG_DIR=self.custom))

    def test_stop_blank_env_falls_back(self):
        self.write_task(self.default)
        transcript = self.write_transcript(self.default)
        self.assert_passed(self.stop(transcript, CLAUDE_CONFIG_DIR="  "))

    def test_stop_custom_profile_closed_task_blocks(self):
        self.write_task(self.custom, status="completed")
        transcript = self.write_transcript(self.custom)
        self.assert_blocked(self.stop(transcript, CLAUDE_CONFIG_DIR=self.custom))

    # PreToolUse guard

    def test_start_default_profile_with_task_passes(self):
        self.write_task(self.default)
        self.assert_passed(self.start(self.write_transcript(self.default)))

    def test_start_default_profile_without_task_denies(self):
        self.assert_denied(self.start(self.write_transcript(self.default)))

    def test_start_custom_profile_by_env_passes(self):
        self.write_task(self.custom)
        self.assert_passed(self.start("", CLAUDE_CONFIG_DIR=self.custom))

    def test_start_custom_profile_by_transcript_passes(self):
        self.write_task(self.custom)
        self.assert_passed(self.start(self.write_transcript(self.custom)))

    def test_start_custom_profile_ignores_default_tasks(self):
        self.write_task(self.default)
        transcript = self.write_transcript(self.custom)
        self.assert_denied(self.start(transcript, CLAUDE_CONFIG_DIR=self.custom))
        self.assert_denied(self.start(transcript))

    def test_start_without_transcript_or_env_uses_default(self):
        self.write_task(self.default)
        self.assert_passed(self.start(None))
