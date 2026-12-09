#!/usr/bin/env python3
"""Exercise the opt-out command and marker permissions."""
import os
import stat
import subprocess
import sys
import unittest

from .hookenv import HookTest, ROOT, TERMINAL_ID

BIN = os.path.join(ROOT, "scripts", "soho-hooks")
NO_TERMINAL = (
    "soho-hooks: no Herdr Core terminal; start the session with "
    "SOHO_HOOKS_OFF=<names> instead\n"
)
WORKER_REFUSAL = (
    "soho-hooks: a soho worker does not change its own hooks; the orchestrator "
    "sets SOHO_HOOKS_OFF in the worker environment\n"
)


class SohoHooksTest(HookTest):
    def run_cli(self, *args, **extra):
        env = self.env(**extra)
        env["PATH"] = os.path.dirname(sys.executable)
        return subprocess.run(
            [BIN, *args],
            capture_output=True,
            text=True,
            env=env,
            timeout=30,
        )

    def marker_lines(self):
        with open(self.marker, encoding="utf-8") as handle:
            return [line for line in handle.read().splitlines() if line]

    def assert_ok(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_off_writes_marker_with_modes(self):
        proc = self.run_cli("off", "checklist")
        self.assert_ok(proc)
        self.assertEqual(self.marker_lines(), ["checklist"])
        mode = stat.S_IMODE(os.stat(self.marker).st_mode)
        self.assertEqual(mode, 0o600)
        dir_mode = stat.S_IMODE(os.stat(self.marker_dir).st_mode)
        self.assertEqual(dir_mode, 0o700)

    def test_off_merges_names_and_dedupes(self):
        self.assert_ok(self.run_cli("off", "checklist"))
        self.assert_ok(self.run_cli("off", "feedback"))
        self.assert_ok(self.run_cli("off", "checklist"))
        self.assertEqual(self.marker_lines(), ["checklist", "feedback"])

    def test_off_all_expands_to_both(self):
        self.assert_ok(self.run_cli("off", "all"))
        self.assertEqual(self.marker_lines(), ["checklist", "feedback"])

    def test_off_names_are_case_insensitive(self):
        self.assert_ok(self.run_cli("off", "CheckList"))
        self.assertEqual(self.marker_lines(), ["checklist"])

    def test_on_removes_only_the_named_hook(self):
        self.assert_ok(self.run_cli("off", "all"))
        self.assert_ok(self.run_cli("on", "checklist"))
        self.assertEqual(self.marker_lines(), ["feedback"])

    def test_on_without_names_removes_the_marker(self):
        self.assert_ok(self.run_cli("off", "checklist"))
        self.assert_ok(self.run_cli("on"))
        self.assertFalse(os.path.exists(self.marker))

    def test_on_missing_marker_is_success(self):
        self.assert_ok(self.run_cli("on"))
        self.assertFalse(os.path.exists(self.marker))

    def test_on_all_removes_the_marker(self):
        self.assert_ok(self.run_cli("off", "all"))
        self.assert_ok(self.run_cli("on", "all"))
        self.assertFalse(os.path.exists(self.marker))

    def test_on_checklist_with_hand_written_all_keeps_feedback_off(self):
        self.write_marker("all\n")
        self.assert_ok(self.run_cli("on", "checklist"))
        self.assertEqual(self.marker_lines(), ["feedback"])

    def test_rewrite_fixes_a_loose_mode(self):
        self.write_marker("checklist\n")
        os.chmod(self.marker, 0o644)
        self.assert_ok(self.run_cli("off", "feedback"))
        mode = stat.S_IMODE(os.stat(self.marker).st_mode)
        self.assertEqual(mode, 0o600)

    def test_no_temporary_file_is_left_behind(self):
        self.assert_ok(self.run_cli("off", "checklist"))
        self.assertEqual(os.listdir(self.marker_dir), [TERMINAL_ID + ".off"])

    def test_status_default(self):
        proc = self.run_cli("status")
        self.assert_ok(proc)
        self.assertEqual(proc.stdout.splitlines(), [
            "checklist: on (default)",
            "feedback: on (default)",
            "marker: " + self.marker,
        ])

    def test_status_env_source(self):
        proc = self.run_cli("status", SOHO_HOOKS_OFF="feedback")
        self.assert_ok(proc)
        self.assertEqual(proc.stdout.splitlines()[0], "checklist: on (default)")
        self.assertEqual(proc.stdout.splitlines()[1], "feedback: off (SOHO_HOOKS_OFF)")

    def test_status_all_in_env_turns_both_off(self):
        proc = self.run_cli("status", SOHO_HOOKS_OFF="all")
        self.assert_ok(proc)
        lines = proc.stdout.splitlines()
        self.assertEqual(lines[0], "checklist: off (SOHO_HOOKS_OFF)")
        self.assertEqual(lines[1], "feedback: off (SOHO_HOOKS_OFF)")

    def test_status_marker_source(self):
        self.write_marker("checklist\n")
        proc = self.run_cli("status")
        self.assert_ok(proc)
        lines = proc.stdout.splitlines()
        self.assertEqual(lines[0], "checklist: off (marker)")
        self.assertEqual(lines[1], "feedback: on (default)")

    def test_status_env_wins_over_marker(self):
        self.write_marker("checklist\n")
        proc = self.run_cli("status", SOHO_HOOKS_OFF="feedback")
        self.assert_ok(proc)
        lines = proc.stdout.splitlines()
        self.assertEqual(lines[0], "checklist: off (marker)")
        self.assertEqual(lines[1], "feedback: off (SOHO_HOOKS_OFF)")

    def test_status_works_for_a_worker(self):
        proc = self.run_cli("status", SOHO_AGENT="hkochk-impl")
        self.assert_ok(proc)
        self.assertIn("checklist: on (default)", proc.stdout)

    def test_worker_cannot_change_hooks(self):
        for command in (("off", "checklist"), ("on",), ("off", "all")):
            with self.subTest(command=command):
                proc = self.run_cli(*command, SOHO_AGENT="hkochk-impl")
                self.assertEqual(proc.returncode, 2)
                self.assertEqual(proc.stderr, WORKER_REFUSAL)
                self.assertFalse(os.path.exists(self.marker))

    def test_an_empty_soho_agent_still_counts_as_a_worker(self):
        for command in (("off", "checklist"), ("on",)):
            with self.subTest(command=command):
                proc = self.run_cli(*command, SOHO_AGENT="")
                self.assertEqual(proc.returncode, 2)
                self.assertEqual(proc.stderr, WORKER_REFUSAL)
                self.assertFalse(os.path.exists(self.marker))
        proc = self.run_cli("status", SOHO_AGENT="")
        self.assert_ok(proc)

    def test_status_without_terminal_shows_the_environment_state(self):
        proc = self.run_cli("status", HC_TERMINAL_ID="", SOHO_HOOKS_OFF="feedback")
        self.assert_ok(proc)
        self.assertIn("checklist: on (default)", proc.stdout)
        self.assertIn("feedback: off (SOHO_HOOKS_OFF)", proc.stdout)
        self.assertIn("marker: none (no Herdr Core terminal", proc.stdout)

    def test_invalid_name_exits_2_with_usage(self):
        proc = self.run_cli("off", "todos")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("unknown hook name: todos", proc.stderr)
        self.assertIn("usage: soho-hooks off", proc.stderr)
        self.assertFalse(os.path.exists(self.marker))

    def test_extra_argument_to_status_exits_2(self):
        proc = self.run_cli("status", "checklist")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("usage: soho-hooks off", proc.stderr)

    def test_off_without_name_exits_2_with_usage(self):
        proc = self.run_cli("off")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("usage: soho-hooks off", proc.stderr)

    def test_unknown_command_exits_2_with_usage(self):
        proc = self.run_cli("ligar")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("unknown command: ligar", proc.stderr)

    def test_no_arguments_exits_2_with_usage(self):
        proc = self.run_cli()
        self.assertEqual(proc.returncode, 2)
        self.assertIn("usage: soho-hooks off", proc.stderr)

    def test_no_terminal_exits_2(self):
        for args in (("off", "checklist"), ("on",)):
            for terminal in ("", "x1test", "t" + "a" * 17, "t1TEST", "../t1test"):
                with self.subTest(args=args, terminal=terminal):
                    proc = self.run_cli(*args, HC_TERMINAL_ID=terminal)
                    self.assertEqual(proc.returncode, 2)
                    self.assertEqual(proc.stderr, NO_TERMINAL)

    def test_valid_terminal_ids_are_accepted(self):
        for terminal in ("t1", "t1a", "t" + "a" * 16):
            with self.subTest(terminal=terminal):
                proc = self.run_cli("off", "checklist", HC_TERMINAL_ID=terminal)
                self.assert_ok(proc)
                self.assertTrue(os.path.exists(
                    os.path.join(self.marker_dir, terminal + ".off")))


if __name__ == "__main__":
    unittest.main()
