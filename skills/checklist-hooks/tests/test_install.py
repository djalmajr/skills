#!/usr/bin/env python3
"""Exercise the installer CLI against an isolated HOME."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INSTALL_PY = ROOT / "scripts" / "install.py"


class InstallTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.home = Path(self._tmp.name) / "home"
        self.home.mkdir()
        self.bin = Path(self._tmp.name) / "bin"
        self.bin.mkdir()
        (self.bin / "python3").symlink_to(sys.executable)

        self.codex_json = self.home / ".codex/hooks.json"
        self.codex_stop = self.home / ".codex/hooks/checklist-guard-stop.py"
        self.codex_start = self.home / ".codex/hooks/checklist-guard-start.py"
        self.agy_json = self.home / ".gemini/config/hooks.json"
        self.agy_script = self.home / ".gemini/config/hooks/checklist-table-guard.py"
        self.oc_json = self.home / ".config/opencode/opencode.json"
        self.oc_plugin = self.home / ".config/opencode/plugins/checklist-guard.ts"
        self.pi_ext = self.home / ".pi/agent/extensions/checklist-table.ts"
        self.grok_json = self.home / ".grok/hooks/checklist-guard.json"
        self.soho_hooks_dir = self.home / ".local/bin"
        self.soho_hooks_bin = self.soho_hooks_dir / "soho-hooks"

    def fixture_env(self, **overrides):
        return {"HOME": str(self.home), "USERPROFILE": str(self.home),
                "XDG_CONFIG_HOME": str(self.home / ".config"),
                "TMPDIR": self._tmp.name, "PATH": str(self.bin), **overrides}

    def run_install(self, *args, expected_exit=0):
        proc = subprocess.run(
            [sys.executable, str(INSTALL_PY), *args],
            capture_output=True, text=True,
            env=self.fixture_env(),
            timeout=120,
        )
        self.assertEqual(proc.returncode, expected_exit, proc.stderr)
        try:
            return json.loads(proc.stdout)
        except ValueError:
            self.fail("Output is not JSON: %r" % proc.stdout)

    def read_json(self, path):
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)

    def write_json(self, path, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)


class InstallFreshTest(InstallTest):
    """Install files, configuration and manifests into an empty HOME."""

    def test_install_codex(self):
        self.run_install("install", "codex")
        for path in (self.codex_stop, self.codex_start):
            self.assertTrue(path.is_file(), path)
            self.assertTrue(os.access(path, os.X_OK), path)
        hooks = self.read_json(self.codex_json)["hooks"]
        self.assertEqual(len(hooks["Stop"]), 1)
        self.assertEqual(hooks["Stop"][0]["hooks"][0]["command"], str(self.codex_stop))
        self.assertEqual(len(hooks["PreToolUse"]), 1)
        self.assertEqual(hooks["PreToolUse"][0]["matcher"], "apply_patch")
        self.assertEqual(hooks["PreToolUse"][0]["hooks"][0]["command"], str(self.codex_start))
        self.assertTrue(
            (self.home / ".local/state/checklist-hooks/manifest.json").is_file())

    def test_install_agy(self):
        self.run_install("install", "agy")
        self.assertTrue(self.agy_script.is_file())
        self.assertTrue(os.access(self.agy_script, os.X_OK))
        data = self.read_json(self.agy_json)
        checklist = data["checklist-table"]
        self.assertEqual(checklist["Stop"][0]["matcher"], "")
        self.assertEqual(checklist["Stop"][0]["hooks"][0]["command"],
                         "python3 " + str(self.agy_script))
        self.assertEqual(checklist["Stop"][0]["hooks"][0]["timeout"], 15)
    def test_install_pi_and_opencode_files_only(self):
        self.run_install("install", "pi", "opencode")
        self.assertTrue(self.pi_ext.is_file())
        self.assertTrue(self.oc_plugin.is_file())
        # Only OpenCode needs a JSON setting.
        self.assertIs(self.read_json(self.oc_json)["experimental"]["todo"], True)
        self.assertEqual(list((self.home / ".pi/agent/extensions").glob("*.json")), [])

    def test_install_all_fresh_home_skips_missing_local_bin(self):
        result = self.run_install("install")
        self.assertEqual(set(result), {"claude", "codex", "grok", "pi", "agy", "opencode",
                                       "soho-hooks"})
        for name in ("claude", "codex", "grok", "pi", "agy", "opencode"):
            self.assertNotIsInstance(result[name], str, name)
        # The optional command requires an existing bin directory.
        self.assertFalse(result["soho-hooks"]["installed"])
        self.assertIn("~/.local/bin", result["soho-hooks"]["missing"])
        self.assertFalse(self.soho_hooks_dir.exists())
        self.assertTrue(self.codex_stop.is_file())
        self.assertTrue(self.grok_json.is_file())
        self.assertTrue(self.pi_ext.is_file())
        self.assertTrue(self.agy_script.is_file())
        self.assertTrue(self.oc_plugin.is_file())

    def test_soho_hooks_install_uninstall(self):
        result = self.run_install("install", "soho-hooks")
        self.assertFalse(result["soho-hooks"]["installed"])
        (self.soho_hooks_dir).mkdir()
        result = self.run_install("install", "soho-hooks")
        self.assertTrue(result["soho-hooks"]["installed"])
        self.assertTrue(os.access(self.soho_hooks_bin, os.X_OK))
        # Run the installed command with the same HOME.
        proc = subprocess.run(
            [str(self.soho_hooks_bin), "status"],
            capture_output=True, text=True,
            env=self.fixture_env(HC_TERMINAL_ID="t1test"),
            timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("checklist: on (default)", proc.stdout)
        self.run_install("uninstall", "soho-hooks")
        self.assertFalse(self.soho_hooks_bin.exists())
        self.assertTrue(self.soho_hooks_dir.is_dir())  # o diretório não é nosso

    def test_status_empty_home_reports_absence_without_writing(self):
        result = self.run_install("status")
        self.assertEqual(set(result), {"claude", "codex", "grok", "pi", "agy",
                                       "opencode", "soho-hooks"})
        self.assertTrue(all(item == {"status": "harness absent"} for item in result.values()))
        self.assertEqual(os.listdir(self.home), [])

    def test_uninstall_without_install(self):
        result = self.run_install("uninstall", "codex")
        self.assertEqual(result["codex"], "No manifest record: nothing removed")
        self.assertFalse(self.codex_json.exists())


class InstallIdempotencyTest(InstallTest):
    """Reinstall is idempotent."""

    def test_second_install_codex_does_not_duplicate(self):
        self.run_install("install", "codex")
        before = self.codex_json.read_text(encoding="utf-8")
        self.run_install("install", "codex")
        hooks = self.read_json(self.codex_json)["hooks"]
        self.assertEqual(len(hooks["Stop"]), 1)
        self.assertEqual(len(hooks["PreToolUse"]), 1)
        # Reinstall leaves the config and backups unchanged.
        self.assertEqual(self.codex_json.read_text(encoding="utf-8"), before)
        self.assertEqual(list(self.home.glob(".codex/hooks.json.bak-checklist-*")), [])

    def test_second_install_agy_does_not_duplicate(self):
        self.run_install("install", "agy")
        before = self.agy_json.read_text(encoding="utf-8")
        self.run_install("install", "agy")
        data = self.read_json(self.agy_json)
        self.assertEqual(len(data["checklist-table"]["Stop"]), 1)
        self.assertEqual(self.agy_json.read_text(encoding="utf-8"), before)
        self.assertEqual(list(self.home.glob(".gemini/config/hooks.json.bak-checklist-*")), [])

    def test_second_install_files_not_recopied(self):
        self.run_install("install", "codex")
        stamp = self.codex_stop.stat().st_mtime_ns
        self.run_install("install", "codex")
        self.assertEqual(self.codex_stop.stat().st_mtime_ns, stamp)


class UninstallRestoreTest(InstallTest):
    """Uninstall restores the preceding config state."""

    def test_uninstall_codex_restores_seeded_config(self):
        seeded = {"hooks": {"Stop": [{"matcher": "",
                                      "hooks": [{"type": "command",
                                                 "command": "meu-stop",
                                                 "timeout": 5}]}]}}
        self.write_json(self.codex_json, seeded)
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(self.codex_json), seeded)
        self.assertFalse(self.codex_stop.exists())
        self.assertFalse(self.codex_start.exists())

    def test_uninstall_codex_removes_config_it_created(self):
        self.run_install("install", "codex")
        self.assertTrue(self.codex_json.is_file())
        self.run_install("uninstall", "codex")
        self.assertFalse(self.codex_json.exists())

    def test_uninstall_codex_keeps_preexisting_empty_arrays(self):
        # Uninstall preserves existing empty event arrays.
        seeded = {"hooks": {"Stop": [], "PreToolUse": [], "PostToolUse": []}}
        self.write_json(self.codex_json, seeded)
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(self.codex_json), seeded)

    def test_uninstall_codex_keeps_preexisting_empty_hooks_dict(self):
        # Uninstall preserves an existing empty hooks object.
        seeded = {"hooks": {}}
        self.write_json(self.codex_json, seeded)
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(self.codex_json), seeded)

    def test_uninstall_codex_old_manifest_keeps_arrays(self):
        # A legacy manifest preserves empty event arrays.
        seeded = {"hooks": {"Stop": [], "PreToolUse": [], "PostToolUse": []}}
        self.write_json(self.codex_json, seeded)
        self.run_install("install", "codex")
        manifest_path = self.home / ".local/state/checklist-hooks/manifest.json"
        manifest = self.read_json(manifest_path)
        manifest["codex"].pop("created_events", None)
        manifest["codex"].pop("hooks_key_created", None)
        with open(manifest_path, "w", encoding="utf-8") as handle:
            json.dump(manifest, handle, ensure_ascii=False, indent=2)
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(self.codex_json), seeded)

    def test_uninstall_codex_removes_hooks_key_it_created(self):
        # Uninstall removes the hooks key when the installer created it.
        seeded = {}
        self.write_json(self.codex_json, seeded)
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(self.codex_json), seeded)

    def test_uninstall_agy_restores_seeded_config(self):
        # Restore the original checklist-table and preserve unrelated entries.
        seeded = {
            "ai-memory": {"Stop": [{"hooks": [{"type": "command",
                                               "command": "ai-memory-stop"}]}]},
            "checklist-table": {"Stop": [{"matcher": "",
                                          "hooks": [{"type": "command",
                                                     "command": "python3 /outro/checklist.py",
                                                     "timeout": 15}]}]},
        }
        self.write_json(self.agy_json, seeded)
        self.run_install("install", "agy")
        self.run_install("uninstall", "agy")
        self.assertEqual(self.read_json(self.agy_json), seeded)
        self.assertFalse(self.agy_script.exists())

    def test_uninstall_opencode_restores_seeded_config(self):
        seeded = {"experimental": {"todo": False}, "theme": "x"}
        self.write_json(self.oc_json, seeded)
        self.run_install("install", "opencode")
        data = self.read_json(self.oc_json)
        self.assertIs(data["experimental"]["todo"], True)
        self.assertEqual(data["theme"], "x")
        self.run_install("uninstall", "opencode")
        self.assertEqual(self.read_json(self.oc_json), seeded)
        self.assertFalse(self.oc_plugin.exists())

    def test_uninstall_opencode_removes_config_it_created(self):
        self.run_install("install", "opencode")
        self.assertTrue(self.oc_json.is_file())
        self.run_install("uninstall", "opencode")
        self.assertFalse(self.oc_json.exists())

    def test_uninstall_agy_removes_config_it_created(self):
        # Uninstall removes a config file the installer created.
        self.run_install("install", "agy")
        self.assertTrue(self.agy_json.is_file())
        self.run_install("uninstall", "agy")
        self.assertFalse(self.agy_json.exists())

    def test_preexisting_identical_file_is_not_removed(self):
        # Preserve an identical file that already existed.
        self.codex_stop.parent.mkdir(parents=True)
        shutil.copy2(ROOT / "scripts/codex/checklist-guard-stop.py", self.codex_stop)
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertTrue(self.codex_stop.is_file())

    def test_preexisting_different_file_is_restored_from_backup(self):
        self.codex_stop.parent.mkdir(parents=True)
        self.codex_stop.write_text("original user script\n", encoding="utf-8")
        self.run_install("install", "codex")
        self.assertNotEqual(self.codex_stop.read_text(encoding="utf-8"),
                            "original user script\n")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.codex_stop.read_text(encoding="utf-8"),
                         "original user script\n")



if __name__ == "__main__":
    unittest.main()
