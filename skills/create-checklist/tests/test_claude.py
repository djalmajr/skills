"""Exercise the installed Claude commands using real shell and Python entry points."""
import json
import os
import shlex
import subprocess

from test_install import InstallTest


class ClaudeFixture(InstallTest):
    def setUp(self):
        super().setUp()
        self.home = self.home.rename(self.home.with_name("Claude's test home"))
        self.settings = self.home / ".claude/settings.json"
        self.hooks = self.settings.parent / "hooks"
        self.stop = self.hooks / "checklist-guard.py"
        self.start = self.hooks / "checklist-start-guard.py"
        self.check = self.hooks / "create-checklist-check.py"
        self.reader = self.hooks / "checklist_status.py"

    def expected_entry(self, path, matcher=None):
        entry = {"hooks": [{"type": "command", "command": shlex.quote(str(path)), "timeout": 5}]}
        if matcher is not None:
            entry["matcher"] = matcher
        return entry

    def run_command(self, command, payload, **environment):
        return subprocess.run(
            ["/bin/sh", "-c", command], text=True, input=payload, capture_output=True,
            env=self.fixture_env(**environment), timeout=4,
        )


class ClaudeTest(ClaudeFixture):
    def test_install_appends_expected_entries_and_backs_up_settings(self):
        other = {"hooks": [{"type": "command", "command": "other-hook"}]}
        seeded = {"hooks": {"Stop": [other], "PreToolUse": [other], "SessionStart": [other]}}
        self.write_json(self.settings, seeded)
        self.run_install("install", "claude")
        self.assertEqual(self.read_json(self.settings)["hooks"], {
            "Stop": [other, self.expected_entry(self.stop)],
            "PreToolUse": [other, self.expected_entry(self.start, "Edit|Write|NotebookEdit")],
            "SessionStart": [other, self.expected_entry(self.check)],
        })
        for path in (self.stop, self.start, self.check):
            self.assertTrue(path.is_file() and os.access(path, os.X_OK), path)
        self.assertTrue(self.reader.is_file())
        backups = list(self.settings.parent.glob("settings.json.bak-checklist-*"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(self.read_json(backups[0]), seeded)

    def test_reinstall_and_uninstall_preserve_existing_command_and_later_edits(self):
        self.stop.parent.mkdir(parents=True)
        self.stop.write_text("prior script\n")
        existing_stop = self.expected_entry(self.stop)
        seeded = {"hooks": {"Stop": [existing_stop], "PreToolUse": []}, "other": True}
        self.write_json(self.settings, seeded)
        self.run_install("install", "claude")
        installed = self.settings.read_bytes()
        self.assertEqual(self.read_json(self.settings)["hooks"]["Stop"], [existing_stop])
        self.run_install("install", "claude")
        self.assertEqual(self.settings.read_bytes(), installed)
        self.assertEqual(len(list(self.settings.parent.glob("settings.json.bak-checklist-*"))), 1)
        edited = self.read_json(self.settings)
        edited["hooks"]["SessionStart"].append({"hooks": [{"command": "later-hook"}]})
        self.write_json(self.settings, edited)
        self.run_install("uninstall", "claude")
        seeded["hooks"]["SessionStart"] = [{"hooks": [{"command": "later-hook"}]}]
        self.assertEqual(self.read_json(self.settings), seeded)
        self.assertTrue(self.stop.is_file(), "Uninstall did not restore the pre-existing Stop script")
        self.assertEqual(self.stop.read_text(), "prior script\n")
        for path in (self.start, self.check, self.reader):
            self.assertFalse(path.exists(), path)

    def test_uninstall_removes_created_settings(self):
        self.run_install("install", "claude")
        self.assertTrue(self.settings.is_file())
        self.run_install("uninstall", "claude")
        self.assertFalse(self.settings.exists())

    def test_status_missing_claude_is_nonzero(self):
        self.write_json(self.settings, {})
        result = self.run_install("status", expected_exit=1)
        self.assertEqual(result["claude"]["status"], "missing")
        self.assertEqual(result["codex"]["status"], "harness absent")


class SessionStartTest(ClaudeFixture):
    # Use the installed command through the same shell entry point as Claude.
    def invoke(self, payload='{"hook_event_name":"SessionStart"}', **environment):
        hooks = self.read_json(self.settings)["hooks"]
        command = hooks["SessionStart"][0]["hooks"][0]["command"]
        before = {p: p.read_bytes() if p.is_file() else None for p in self.home.rglob("*")}
        proc = self.run_command(command, payload, **environment)
        after = {p: p.read_bytes() if p.is_file() else None for p in self.home.rglob("*")}
        self.assertEqual(after, before)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stderr, "")
        return proc.stdout

    def missing_codex(self):
        (self.home / ".codex").mkdir()
        self.run_install("install", "claude")

    def test_main_session_reports_only_missing_targets_and_requests_approval(self):
        self.missing_codex()
        message = self.invoke()
        self.assertTrue(message, "SessionStart did not report the missing Codex hooks")
        output = json.loads(message)["hookSpecificOutput"]
        self.assertEqual(output["hookEventName"], "SessionStart")
        self.assertIn("missing for: codex.", output["additionalContext"])
        self.assertIn("ask for approval before", output["additionalContext"])

    def test_all_installed_is_silent(self):
        (self.home / ".local/bin").mkdir(parents=True)
        self.run_install("install")
        result = self.run_install("status")
        self.assertTrue(all(item["status"] == "installed" for item in result.values()))
        self.assertEqual(self.invoke(), "")

    def test_session_start_reports_modified_and_missing_in_one_owner_notice(self):
        self.run_install("install", "claude", "grok")
        (self.home / ".codex").mkdir()
        (self.home / ".grok/hooks/checklist-guard-start.py").write_text("# user edit\n")
        output = json.loads(self.invoke())["hookSpecificOutput"]
        self.assertEqual(output["hookEventName"], "SessionStart")
        notice = output["additionalContext"]
        self.assertIn("missing for: codex.", notice)
        self.assertIn("modified for: grok.", notice)
        self.assertIn("ask for approval before", notice)
        self.assertNotIn("claude", notice)
        for value in ("worker", ""):
            with self.subTest(worker=value):
                self.assertEqual(self.invoke(SOHO_AGENT=value), "")
        self.assertEqual(self.invoke(SOHO_HOOKS_OFF="checklist"), "")
        (self.home / ".codex").rmdir()
        self.assertIn("modified for: grok.",
                      json.loads(self.invoke())["hookSpecificOutput"]["additionalContext"])

    def test_merged_grok_and_agy_are_installed_and_session_start_is_silent(self):
        other = {"hooks": [{"type": "command", "command": "user-hook"}]}
        targets = (("grok", self.home / ".grok/hooks/checklist-guard.json",
                    "hooks", ("Stop", "PreToolUse")),
                   ("agy", self.home / ".gemini/config/hooks.json",
                    "checklist-table", ("Stop",)))
        for _, path, key, events in targets:
            self.write_json(path, {key: {event: [other] for event in (*events, "Other")}})

        self.run_install("install", "claude", "grok", "agy")
        result = self.run_install("status", "grok", "agy")
        for target, path, key, events in targets:
            self.assertEqual(result[target]["status"], "installed")
            hooks = self.read_json(path)[key]
            self.assertEqual(hooks["Other"], [other])
            for event in events:
                self.assertEqual(len(hooks[event]), 2)
                self.assertEqual(hooks[event][0], other)
        self.assertEqual(self.invoke(), "")

        for target, path, key, events in targets:
            merged = self.read_json(path)
            for event in events:
                with self.subTest(target=target, missing_event=event):
                    self.write_json(path, {key: {**merged[key], event: [other]}})
                    try:
                        result = self.run_install("status", "grok", "agy", expected_exit=1)
                        self.assertEqual(result[target]["status"], "missing")
                        message = json.loads(self.invoke())["hookSpecificOutput"]
                        self.assertIn(f"missing for: {target}.", message["additionalContext"])
                    finally:
                        self.write_json(path, merged)

    def test_worker_is_silent_even_with_empty_value(self):
        self.missing_codex()
        for value in ("worker", ""):
            with self.subTest(value=value):
                self.assertEqual(self.invoke(SOHO_AGENT=value), "")

    def test_environment_opt_out_is_silent(self):
        self.missing_codex()
        for value in ("checklist", "ALL"):
            with self.subTest(value=value):
                self.assertEqual(self.invoke(SOHO_HOOKS_OFF=value), "")

    def test_marker_opt_out_is_silent(self):
        self.missing_codex()
        marker = self.home / ".local/state/soho-hooks/t1test.off"
        marker.parent.mkdir(parents=True)
        marker.write_text("checklist\n")
        self.assertEqual(self.invoke(HC_TERMINAL_ID="t1test"), "")

    def test_malformed_payload_is_silent(self):
        self.missing_codex()
        for payload in ("{", "null", "[]", "{}", '{"hook_event_name":"Stop"}'):
            with self.subTest(payload=payload):
                self.assertEqual(self.invoke(payload), "")

    def test_config_read_error_is_silent_even_with_another_missing_target(self):
        self.missing_codex()
        self.write_json(self.home / ".config/opencode/opencode.json", [])
        self.assertEqual(self.invoke(), "")


class ClaudeGuardTest(ClaudeFixture):
    def setUp(self):
        super().setUp()
        self.run_install("install", "claude")
        self.registered = self.read_json(self.settings)["hooks"]
        self.tasks = self.settings.parent / "tasks/session-test"

    def invoke(self, event, **values):
        payload = {"session_id": "session-test", **values.pop("payload", {})}
        command = self.registered[event][0]["hooks"][0]["command"]
        proc = self.run_command(command, json.dumps(payload), **values)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return proc.stdout

    def test_worker_edit_requires_task_and_empty_worker_value_passes(self):
        self.assertEqual(self.invoke("PreToolUse"), "")
        self.assertEqual(self.invoke("PreToolUse", SOHO_AGENT=""), "")
        result = json.loads(self.invoke("PreToolUse", SOHO_AGENT="worker"))
        self.assertEqual(result["hookSpecificOutput"]["permissionDecision"], "deny")
        self.write_json(self.tasks / "1.json", {"status": "completed"})
        self.assertEqual(self.invoke("PreToolUse", SOHO_AGENT="worker"), "")

    def test_stop_blocks_pending_work_only_once_and_passes_with_open_task(self):
        transcript = self.home / "transcript.jsonl"
        payload = {"transcript_path": str(transcript)}
        transcript.write_text(json.dumps({
            "type": "assistant",
            "message": {"content": [{"type": "text", "text": "Pending: run final checks."}]},
        }) + "\n")
        self.assertEqual(json.loads(self.invoke("Stop", payload=payload))["decision"], "block")
        self.assertEqual(self.invoke("Stop", payload={**payload, "stop_hook_active": True}), "")
        self.write_json(self.tasks / "1.json", {"status": "pending"})
        self.assertEqual(self.invoke("Stop", payload=payload), "")

    def test_stop_fails_open_when_transcript_is_unreadable(self):
        transcript = self.home / "transcript.jsonl"
        payload = {"transcript_path": str(transcript)}
        self.assertEqual(self.invoke("Stop", payload=payload), "")
        transcript.write_bytes(b"\xff")
        self.assertEqual(self.invoke("Stop", payload=payload), "")
