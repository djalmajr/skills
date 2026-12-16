"""Exercise the installed Claude commands using real shell and Python entry points."""
import hashlib
import json
import os
import shlex
import shutil
import subprocess
from pathlib import Path

from test_install import INSTALL_PY, InstallTest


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

    def assert_status_matches_session(self, installer=INSTALL_PY):
        proc = self.run_cli("status", installer=installer)
        self.assertEqual(proc.stderr, "")
        statuses = json.loads(proc.stdout)
        notices = []
        for value in ("missing", "modified"):
            names = [name for name, info in statuses.items() if info["status"] == value]
            if names:
                notices.append(f"Checklist guard hooks are {value} for: {', '.join(names)}.")
        self.assertEqual(proc.returncode, int(bool(notices)))
        output = self.invoke()
        if notices:
            notice = json.loads(output)["hookSpecificOutput"]["additionalContext"]
            self.assertTrue(notice.startswith(" ".join(notices) + " "), notice)
        else:
            self.assertEqual(output, "")
        return statuses

    def upgrade_bundle(self, *sources):
        bundle = Path(self._tmp.name) / "release"
        shutil.copytree(INSTALL_PY.parent, bundle)
        with (bundle / "legacy_digests.py").open("a") as legacy:
            for source in sources:
                script = bundle / source
                original = script.read_bytes()
                previous = hashlib.sha256(original).hexdigest()
                legacy.write(f"\nLEGACY_DIGESTS[{source!r}] = "
                             f"(*LEGACY_DIGESTS.get({source!r}, ()), {previous!r})\n")
                comment = b"//" if script.suffix == ".ts" else b"#"
                script.write_bytes(original + b"\n" + comment + b" new release fixture\n")
        return bundle / "install.py"

    def test_codex_only_upgrade_refreshes_session_start(self):
        installer = self.upgrade_bundle("codex/checklist-guard-start.py")
        self.run_install("install", "claude", "codex")
        self.assertEqual(self.invoke(), "")
        self.run_install("install", "codex", installer=installer)
        self.assertEqual(self.run_install("status", "codex", installer=installer)["codex"]["status"],
                         "installed")
        self.assertEqual(self.invoke(), "")

    def test_partial_upgrades_keep_cli_and_session_in_sync_in_both_orders(self):
        sources = {
            "codex": "codex/checklist-guard-start.py",
            "grok": "grok/checklist-guard-start.py",
            "agy": "agy/checklist-table-guard.py",
            "opencode": "opencode/checklist-guard.ts",
            "pi": "pi/checklist-table.ts",
            "soho-hooks": "soho-hooks",
            "claude": "claude/checklist-guard.py",
        }
        installer = self.upgrade_bundle(*sources.values())
        original_home = self.home
        for index, order in enumerate((tuple(sources), tuple(reversed(sources)))):
            with self.subTest(order=order):
                self.home = original_home / str(index)
                self.settings = self.home / ".claude/settings.json"
                self.reader = self.settings.parent / "hooks/checklist_status.py"
                (self.home / ".local/bin").mkdir(parents=True)
                self.run_install("install")
                self.assert_status_matches_session()
                for target in order:
                    self.run_install("install", target, installer=installer)
                    statuses = self.assert_status_matches_session(installer)
                    self.assertEqual(statuses[target]["status"], "installed", target)
                self.run_install("uninstall", "claude", installer=installer)
                self.assertFalse(self.reader.exists())

    def test_uninstall_refreshes_snapshot_and_preserves_edited_reader(self):
        installer = self.upgrade_bundle("codex/checklist-guard-start.py")
        self.run_install("install", "claude", "codex", "grok")
        self.run_install("uninstall", "grok", installer=installer)
        statuses = self.assert_status_matches_session(installer)
        self.assertEqual(statuses["codex"]["issues"][0]["reason"], "outdated")
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        record = self.read_json(manifest)["claude"]["files"][str(self.reader)]
        self.assertEqual(record["installed_digest"],
                         hashlib.sha256(self.reader.read_bytes()).hexdigest())
        self.assertEqual(record["installed_mode"], self.reader.stat().st_mode & 0o777)
        edited = self.reader.read_bytes() + b"\n# owner edit\n"
        self.reader.write_bytes(edited)
        result = self.run_install("install", "grok", installer=installer)
        self.assertIn(str(self.reader), result["grok"]["kept"])
        self.assertEqual(self.reader.read_bytes(), edited)
        self.assertEqual(self.read_json(manifest)["claude"]["files"][str(self.reader)], record)

    def test_direct_commands_need_execute_permission(self):
        (self.home / ".local/bin").mkdir(parents=True)
        self.run_install("install")
        configs = {
            "claude": self.settings,
            "codex": self.home / ".codex/hooks.json",
            "grok": self.home / ".grok/hooks/checklist-guard.json",
        }
        direct = [("soho-hooks", "", self.home / ".local/bin/soho-hooks")]
        for target, config in configs.items():
            for event, entries in self.read_json(config)["hooks"].items():
                command = entries[0]["hooks"][0]["command"]
                path = Path(shlex.split(command)[0] if target == "claude" else command)
                direct.append((target, event, path))
        for target, event, path in direct:
            with self.subTest(target=target, event=event):
                path.chmod(0o644)
                try:
                    proc = self.run_command(shlex.quote(str(path)), "{}")
                    self.assertEqual(proc.returncode, 126, proc.stderr)
                    if event == "SessionStart":
                        result = self.run_install("status", target, expected_exit=1)
                    else:
                        result = self.assert_status_matches_session()
                    self.assertEqual(result[target]["status"], "modified")
                    self.assertEqual(result[target]["issues"], [
                        {"path": str(path), "reason": "not executable"}])
                finally:
                    path.chmod(0o755)
                self.assert_status_matches_session()

    def test_registration_requires_interpreter_prefix_and_command_type(self):
        self.run_install("install", "claude", "codex", "agy")
        config = self.home / ".gemini/config/hooks.json"
        script = self.home / ".gemini/config/hooks/checklist-table-guard.py"
        script.chmod(0o644)
        group = self.read_json(config)
        hook = group["checklist-table"]["Stop"][0]["hooks"][0]
        proc = self.run_command(hook["command"], "{}")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.assert_status_matches_session()["agy"]["status"], "installed")

        hook["command"] = shlex.quote(str(script))
        self.write_json(config, group)
        self.assertEqual(self.assert_status_matches_session()["agy"]["status"], "missing")

        config = self.home / ".codex/hooks.json"
        group = self.read_json(config)
        group["hooks"]["Stop"][0]["hooks"][0]["type"] = "prompt"
        self.write_json(config, group)
        self.assertEqual(self.assert_status_matches_session()["codex"]["status"], "missing")

    def test_reinstall_replaces_exact_owned_unquoted_agy_entry(self):
        # Reconstruct the previous installer's registration and manifest for a shell-unsafe HOME.
        self.run_install("install", "claude", "agy")
        config = self.home / ".gemini/config/hooks.json"
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        script = self.home / ".gemini/config/hooks/checklist-table-guard.py"
        group = self.read_json(config)
        entries = group["checklist-table"]["Stop"]
        entries[0]["hooks"][0]["command"] = f"python3 {script}"
        record = self.read_json(manifest)
        record["agy"]["added_entries"]["Stop"] = entries[0]
        self.write_json(manifest, record)
        user = {"hooks": [{"type": "command", "command": "user command"}]}
        entries.append(user)
        self.write_json(config, group)
        self.assertEqual(self.assert_status_matches_session()["agy"]["status"], "missing")

        self.run_install("install", "agy")
        entries = self.read_json(config)["checklist-table"]["Stop"]
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0], user)
        command = entries[1]["hooks"][0]["command"]
        self.assertEqual(command, f"python3 {shlex.quote(str(script))}")
        self.assertEqual(self.run_command(command, "{}").returncode, 0)
        self.assertEqual(self.assert_status_matches_session()["agy"]["status"], "installed")
        self.run_install("uninstall", "agy")
        self.assertEqual(self.read_json(config)["checklist-table"]["Stop"], [user])

    def test_dangling_guard_symlink_is_a_missing_script(self):
        self.run_install("install", "claude", "codex")
        path = self.home / ".codex/hooks/checklist-guard-start.py"
        path.unlink()
        path.symlink_to(path.with_name("missing.py"))
        self.assertEqual(self.run_command(shlex.quote(str(path)), "{}").returncode, 127)
        result = self.assert_status_matches_session()["codex"]
        self.assertEqual(result["status"], "modified")
        self.assertEqual(result["issues"], [{"path": str(path), "reason": "missing script"}])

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
