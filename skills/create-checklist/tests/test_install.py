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
from shlex import quote

ROOT = Path(__file__).resolve().parents[1]
INSTALL_PY = ROOT / "scripts" / "install.py"
EVENTS = {
    "claude": (".claude/settings.json", "hooks", "SessionStart",
               ".claude/hooks/create-checklist-check.py", "claude/create-checklist-check.py"),
    "codex": (".codex/hooks.json", "hooks", "PreToolUse",
              ".codex/hooks/checklist-guard-start.py", "codex/checklist-guard-start.py"),
    "grok": (".grok/hooks/checklist-guard.json", "hooks", "PreToolUse",
             ".grok/hooks/checklist-guard-start.py", "grok/checklist-guard-start.py"),
    "agy": (".gemini/config/hooks.json", "checklist-table", "Stop",
            ".gemini/config/hooks/checklist-table-guard.py", "agy/checklist-table-guard.py"),
}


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

    def run_cli(self, *args, installer=INSTALL_PY):
        return subprocess.run(
            [sys.executable, str(installer), *args],
            capture_output=True, text=True,
            env=self.fixture_env(),
            timeout=10,
        )

    def run_install(self, *args, expected_exit=0, installer=INSTALL_PY):
        proc = self.run_cli(*args, installer=installer)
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

    def exercise_edited_registration(self, target, edit, upgrade=False):
        config_rel, key, event, script_rel, source = EVENTS[target]
        config, script = self.home / config_rel, self.home / script_rel
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        data = self.read_json(config)
        entry, = data[key][event]
        original = self.read_json(config)[key][event][0]
        if edit == "matcher":
            entry["matcher"] = "user matcher"
        elif edit == "timeout":
            entry["hooks"][0]["timeout"] = 99
        else:
            entry["hooks"].append({"type": "command", "command": "user command"})
        self.write_json(config, data)
        prior = self.read_json(manifest)[target]["files"][str(script)]
        original_bytes = script.read_bytes()
        if upgrade:
            self.assertNotEqual(original_bytes, (ROOT / "scripts" / source).read_bytes())
        for action in (["install"] if upgrade else []) + ["uninstall", "uninstall"]:
            with self.subTest(action=action):
                result = self.run_install(action, target)[target]
                if action == "install":
                    self.assertEqual(script.read_bytes(), original_bytes)
                self.assertEqual(self.read_json(config)[key][event], [entry])
                record = self.read_json(manifest)[target]
                self.assertEqual(record.get("added_entries", {}).get(event), original)
                self.assertIn(str(config), result["kept"])
                self.assertIn(str(script), result["kept"])
                self.assertEqual(script.read_bytes(), original_bytes)
                self.assertEqual(record["files"][str(script)], prior)
                if target == "claude":
                    self.assertTrue((script.parent / "checklist_status.py").is_file())
        data = self.read_json(config)
        del data[key][event]
        self.write_json(config, data)
        self.run_install("uninstall", target)
        self.assertFalse(script.exists())
        record = self.read_json(manifest).get(target, {})
        self.assertNotIn(str(script), record.get("files", {}))
        self.assertNotIn(event, record.get("added_entries", {}))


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
        self.soho_hooks_dir.mkdir(parents=True)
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
        self.assertTrue(self.soho_hooks_dir.is_dir())  # The installer does not own the directory.

    def test_status_empty_home_reports_absence_without_writing(self):
        before = set(self.home.iterdir())
        result = self.run_install("status")
        self.assertEqual(set(result), {"claude", "codex", "grok", "pi", "agy",
                                       "opencode", "soho-hooks"})
        self.assertTrue(all(item == {"status": "harness absent"} for item in result.values()))
        self.assertEqual(set(self.home.iterdir()), before)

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



class InstallOwnershipTest(InstallTest):
    def test_edited_current_registrations_hold_script_and_inverse(self):
        previous = Path(self._tmp.name) / "previous-bundle"
        shutil.copytree(ROOT / "scripts", previous)
        for _, _, _, _, source in EVENTS.values():
            script = previous / source
            script.write_bytes(script.read_bytes() + b"\n# Previous bundle fixture\n")
        for target in EVENTS:
            for edit in ("matcher", "timeout", "extra-hook"):
                for upgrade in (False, True):
                    with self.subTest(target=target, edit=edit, upgrade=upgrade):
                        self.home = Path(self._tmp.name) / f"{target}-{edit}-{upgrade}"
                        installer = previous / "install.py" if upgrade else INSTALL_PY
                        proc = subprocess.run(
                            [sys.executable, str(installer), "install", target],
                            capture_output=True, text=True, env=self.fixture_env(), timeout=10)
                        self.assertEqual(proc.returncode, 0, proc.stderr)
                        self.exercise_edited_registration(target, edit, upgrade=upgrade)

    def test_any_harness_can_hold_files_from_other_targets(self):
        self.home = self.home.with_name("home with 'quotes'")
        codex_stop = self.home / ".codex/hooks/checklist-guard-stop.py"
        local_bin = self.home / ".local/bin"
        scripts = {
            **{target: self.home / event[3] for target, event in EVENTS.items()},
            "pi": self.home / ".pi/agent/extensions/checklist-table.ts",
            "opencode": self.home / ".config/opencode/plugins/checklist-guard.ts",
            "soho-hooks": local_bin / "soho-hooks",
        }
        local_bin.mkdir(parents=True)
        self.run_install("install")
        settings = self.home / ".claude/settings.json"
        data = self.read_json(settings)
        args = " ".join(quote(str(path)) for path in scripts.values())
        data["hooks"]["Other"] = [{"hooks": [
            {"type": "command", "command": f"runner {args}"},
            {"type": "command", "command": str(codex_stop) + ".other"},
        ]}]
        self.write_json(settings, data)
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        prior = self.read_json(manifest)
        for _attempt in range(2):
            result = self.run_install("uninstall")
            for target, path in scripts.items():
                self.assertTrue(path.is_file(), path)
                self.assertIn(str(path), result[target]["kept"])
                self.assertIn(str(settings), result[target]["kept"])
                self.assertEqual(result[target]["kept_references"][str(path)], [str(settings)])
                self.assertEqual(self.read_json(manifest)[target]["files"][str(path)],
                                 prior[target]["files"][str(path)])
            self.assertFalse(codex_stop.exists())
            self.assertEqual(self.read_json(settings), {"hooks": {"Other": data["hooks"]["Other"]}})
        settings.unlink()
        self.run_install("uninstall")
        self.assertTrue(all(not path.exists() for path in scripts.values()))
        self.assertEqual(self.read_json(manifest), {})

    def test_a_kept_user_script_at_a_guard_destination_is_not_registered(self):
        cases = [
            ("codex", self.codex_start, self.codex_json, self.home / ".claude/settings.json"),
            ("grok", self.home / ".grok/hooks/checklist-guard-start.py", self.grok_json,
             self.home / ".claude/settings.json"),
            ("claude", self.home / ".claude/hooks/checklist-start-guard.py",
             self.home / ".claude/settings.json", self.codex_json),
            ("agy", self.agy_script, self.agy_json, self.codex_json),
        ]
        for target, script, config, other in cases:
            with self.subTest(target=target):
                for path in self.home.iterdir():
                    shutil.rmtree(path) if path.is_dir() else path.unlink()
                script.parent.mkdir(parents=True, exist_ok=True)
                script.write_text("#!/bin/sh\necho user\n")
                script.chmod(0o755)
                reference = {"hooks": {"Stop": [{"hooks": [
                    {"type": "command", "command": str(script)}]}]}}
                self.write_json(other, reference)
                self.run_install("install", target)
                self.assertEqual(script.read_text(), "#!/bin/sh\necho user\n")
                registered = config.read_text() if config.exists() else ""
                self.assertNotIn(str(script), registered)
                self.assertEqual(
                    self.run_install("status", target, expected_exit=1)[target]["status"],
                    "missing")
                self.run_install("uninstall", target)
                self.assertEqual(script.read_text(), "#!/bin/sh\necho user\n")
                self.assertEqual(self.read_json(other)["hooks"]["Stop"],
                                 reference["hooks"]["Stop"])

    def test_matching_user_registration_is_modified_and_preserved(self):
        for target, (config_rel, _key, _event, script_rel, _source) in EVENTS.items():
            with self.subTest(target=target), tempfile.TemporaryDirectory(dir=self._tmp.name) as home:
                self.home = Path(home)
                self.run_install("install", target)
                self.assertEqual(self.run_install("status", target)[target]["status"], "installed")
                (self.home / ".local/state/checklist-hooks/manifest.json").unlink()
                script = self.home / script_rel
                user_bytes = b"#!/bin/sh\necho user\n"
                script.write_bytes(user_bytes)
                other = self.home / (".codex/hooks.json" if target == "claude"
                                     else ".claude/settings.json")
                reference = {"hooks": {"Stop": [{"hooks": [{"command": str(script)}]}]}}
                self.write_json(other, reference)
                config = self.home / config_rel
                original_config = config.read_bytes()

                install = self.run_install("install", target)[target]
                result = self.run_install("status", target, expected_exit=1)[target]
                expected = [{"path": str(script), "reason": "edited"}]
                self.assertEqual(result["status"], "modified")
                self.assertEqual(result["issues"], expected)
                self.assertEqual(install["status"], "modified")
                self.assertEqual(install["issues"], expected)
                self.run_install("uninstall", target)
                self.assertEqual(script.read_bytes(), user_bytes)
                self.assertEqual(config.read_bytes(), original_config)
                self.assertEqual(self.read_json(other), reference)

    def test_status_lists_all_changed_or_deleted_registered_scripts(self):
        self.run_install("install", "codex")
        self.codex_stop.unlink()
        self.codex_start.write_bytes(b"#!/bin/sh\necho edited\n")

        result = self.run_install("status", "codex", expected_exit=1)["codex"]
        self.assertEqual(result["status"], "modified")
        self.assertEqual(result["issues"], [
            {"path": str(self.codex_stop), "reason": "missing script"},
            {"path": str(self.codex_start), "reason": "edited"},
        ])

    def test_status_checks_discovered_guard_files(self):
        self.soho_hooks_dir.mkdir(parents=True)
        for target, script in (("opencode", self.oc_plugin), ("pi", self.pi_ext),
                               ("soho-hooks", self.soho_hooks_bin)):
            with self.subTest(target=target):
                self.run_install("install", target)
                self.assertEqual(self.run_install("status", target)[target]["status"], "installed")
                script.write_bytes(b"// user edit\n")
                result = self.run_install("status", target, expected_exit=1)[target]
                self.assertEqual(result["status"], "modified")
                self.assertEqual(result["issues"], [{"path": str(script), "reason": "edited"}])
                self.run_install("install", target)
                self.assertEqual(script.read_bytes(), b"// user edit\n")
                script.unlink()
                self.assertEqual(self.run_install("status", target, expected_exit=1)[target]["status"],
                                 "missing")

    def test_unreadable_reference_source_prevents_destructive_changes(self):
        self.run_install("install", "pi")
        settings = self.home / ".claude/settings.json"
        settings.parent.mkdir()
        settings.write_text("{bad")
        before = {path: path.read_bytes() for path in self.home.rglob("*") if path.is_file()}
        proc = self.run_cli("uninstall", "pi")
        self.assertEqual(proc.returncode, 1, proc.stderr)
        self.assertIn(str(settings), proc.stderr)
        self.assertEqual(
            {path: path.read_bytes() for path in self.home.rglob("*") if path.is_file()}, before)
        settings.unlink()
        self.run_install("uninstall", "pi")
        self.assertFalse(self.pi_ext.exists())

    def test_grok_merges_and_preserves_later_edits(self):
        seeded = {"hooks": {"Other": [{"command": "user"}], "Stop": []}, "user": True}
        self.write_json(self.grok_json, seeded)
        self.run_install("install", "grok")
        installed = self.read_json(self.grok_json)
        self.assertEqual(installed["hooks"]["Other"], seeded["hooks"]["Other"])
        self.assertIs(installed["user"], True)
        self.assertEqual(len(installed["hooks"]["Stop"]), 1)
        self.assertEqual(len(installed["hooks"]["PreToolUse"]), 1)
        self.assertEqual(self.run_install("status", "grok")["grok"]["status"], "installed")
        seeded["hooks"]["Other"][0]["command"] = "later"
        installed["hooks"]["Other"] = seeded["hooks"]["Other"]
        self.write_json(self.grok_json, installed)
        self.run_install("uninstall", "grok")
        self.assertEqual(self.read_json(self.grok_json), seeded)

    def test_grok_keeps_file_created_by_install_if_now_used(self):
        self.run_install("install", "grok")
        self.write_json(self.grok_json, {"hooks": {"Other": [{"command": "later"}]}})
        self.run_install("uninstall", "grok")
        self.assertEqual(self.read_json(self.grok_json),
                         {"hooks": {"Other": [{"command": "later"}]}})

    def test_a_nonmatching_entry_with_the_command_is_not_a_registration(self):
        stop = str(self.home / ".grok/hooks/checklist-guard-stop.py")
        start = str(self.home / ".grok/hooks/checklist-guard-start.py")
        never = [{"matcher": "never-match", "hooks": [{"type": "command", "command": stop}]}]
        never_start = [{"matcher": "never-match", "hooks": [{"type": "command", "command": start}]}]
        self.write_json(self.grok_json, {"hooks": {"Stop": never, "PreToolUse": never_start}})
        self.assertEqual(self.run_install("status", "grok", expected_exit=1)["grok"]["status"],
                         "missing")
        self.run_install("install", "grok")
        installed = self.read_json(self.grok_json)["hooks"]
        self.assertEqual(installed["Stop"][0], never[0])
        self.assertEqual(installed["PreToolUse"][0], never_start[0])
        self.assertEqual(len(installed["Stop"]), 2)
        self.assertEqual(len(installed["PreToolUse"]), 2)
        self.assertNotEqual(installed["PreToolUse"][1].get("matcher"), "never-match")
        self.assertEqual(self.run_install("status", "grok")["grok"]["status"], "installed")
        self.run_install("uninstall", "grok")
        self.assertEqual(self.read_json(self.grok_json),
                         {"hooks": {"Stop": never, "PreToolUse": never_start}})

    def test_claude_removes_one_exact_entry(self):
        settings = self.home / ".claude/settings.json"
        self.run_install("install", "claude")
        data = self.read_json(settings)
        stop = data["hooks"]["Stop"][0]
        different = {"matcher": "user", **stop}
        data["hooks"]["Stop"].extend([stop, different])
        self.write_json(settings, data)
        for _attempt in range(2):
            self.assertIn(str(settings), self.run_install("uninstall", "claude")["claude"]["kept"])
            self.assertEqual(self.read_json(settings), {"hooks": {"Stop": [stop, different]}})
        settings.unlink()
        self.run_install("uninstall", "claude")
        self.assertFalse((self.home / ".claude/hooks/checklist-guard.py").exists())

    def test_uninstall_backs_up_before_deleting_created_config(self):
        self.run_install("install", "codex")
        original = self.codex_json.read_bytes()
        self.run_install("uninstall", "codex")
        self.assertFalse(self.codex_json.exists())
        backup, = self.codex_json.parent.glob("hooks.json.bak-checklist-*")
        self.assertEqual(backup.read_bytes(), original)

    def test_install_preflights_all_json_before_any_write(self):
        for target, path in (("claude", self.home / ".claude/settings.json"),
                             ("codex", self.codex_json), ("grok", self.grok_json),
                             ("agy", self.agy_json), ("opencode", self.oc_json)):
            for content in (b"{bad", b"[]", b'{"user": NaN}', b'{"user": 1, "user": 2}'):
                with self.subTest(target=target, content=content):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(content)
                    before = set(self.home.rglob("*"))
                    proc = self.run_cli("install", "pi", target)
                    self.assertEqual(proc.returncode, 1, proc.stderr)
                    self.assertIn(str(path), proc.stderr)
                    self.assertNotIn("Traceback", proc.stderr)
                    self.assertEqual(path.read_bytes(), content)
                    self.assertEqual(set(self.home.rglob("*")), before)
                    self.assertFalse(self.pi_ext.exists())
                    path.unlink()

    def test_wrong_config_shapes_refuse_before_any_write(self):
        cases = [("codex", self.codex_json, {"hooks": {"Stop": [{}, None]}}),
                 ("grok", self.grok_json, {"hooks": {"Stop": [{"hooks": [None]}]}}),
                 ("agy", self.agy_json, {"checklist-table": []}),
                 ("opencode", self.oc_json, {"experimental": []})]
        for target, path, data in cases:
            with self.subTest(target=target):
                self.write_json(path, data)
                before = set(self.home.rglob("*"))
                proc = self.run_cli("install", "pi", target)
                self.assertEqual(proc.returncode, 1, proc.stderr)
                self.assertIn(str(path), proc.stderr)
                self.assertEqual(set(self.home.rglob("*")), before)
                self.assertEqual(self.read_json(path), data)

    def test_invalid_codex_json_leaves_nothing_to_uninstall(self):
        self.codex_json.parent.mkdir()
        self.codex_json.write_text("{bad")
        proc = self.run_cli("install", "codex")
        self.assertEqual(proc.returncode, 1, proc.stderr)
        self.assertIn(str(self.codex_json), proc.stderr)
        self.assertFalse(self.codex_stop.exists())
        self.assertFalse((self.home / ".local/state/checklist-hooks/manifest.json").exists())
        self.run_install("uninstall", "codex")
        self.assertFalse(self.codex_stop.exists())

    def test_failure_in_second_target_keeps_first_uninstallable(self):
        self.codex_start.parent.mkdir(parents=True)
        self.codex_start.mkdir()  # The second Codex script cannot replace a directory.
        proc = self.run_cli("install", "pi", "codex")
        self.assertEqual(proc.returncode, 1, proc.stderr)
        self.assertIn(str(self.codex_start), proc.stderr)
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        self.assertTrue(manifest.is_file(), "The completed pi target lost its manifest")
        self.assertEqual(set(self.read_json(manifest)), {"pi"})
        self.assertTrue(self.pi_ext.is_file())
        self.assertFalse(self.codex_stop.exists())
        self.assertTrue(self.codex_start.is_dir())
        self.assertFalse(self.codex_json.exists())
        self.run_install("uninstall", "pi")
        self.assertFalse(self.pi_ext.exists())

    def test_manifest_replace_failure_rolls_back_target(self):
        self.run_install("install", "pi")
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        before = manifest.read_bytes()
        script = """
import os
import runpy
import sys

install = sys.argv[1]
sys.path.insert(0, os.path.dirname(install))
sys.argv = [install, "install", "codex"]
replace = os.replace

def fail_manifest_replace(source, destination):
    if os.path.basename(destination) == "manifest.json":
        raise OSError("fixture: manifest replacement refused")
    replace(source, destination)

os.replace = fail_manifest_replace
runpy.run_path(install, run_name="__main__")
"""
        proc = subprocess.run([sys.executable, "-c", script, str(INSTALL_PY)],
                              capture_output=True, text=True, env=self.fixture_env(), timeout=10)
        self.assertEqual(proc.returncode, 1, proc.stderr)
        self.assertIn("fixture: manifest replacement refused", proc.stderr)
        self.assertEqual(manifest.read_bytes(), before)
        self.assertFalse(self.codex_stop.exists())
        self.assertFalse(self.codex_start.exists())
        self.assertFalse(self.codex_json.exists())
        self.assertFalse(self.codex_json.parent.exists())
        self.assertTrue(self.pi_ext.is_file())
        self.assertEqual(list(manifest.parent.iterdir()), [manifest])
        self.run_install("uninstall", "pi")
        self.assertFalse(self.pi_ext.exists())

    def test_failed_target_restores_a_replaced_script(self):
        self.codex_start.parent.mkdir(parents=True)
        self.codex_stop.write_text("original")
        self.codex_start.mkdir()
        proc = self.run_cli("install", "codex")
        self.assertEqual(proc.returncode, 1, proc.stderr)
        self.assertEqual(self.codex_stop.read_text(), "original")
        self.codex_start.rmdir()
        self.run_install("install", "codex")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.codex_stop.read_text(), "original")

    def test_uninstall_preserves_replaced_script_edited_after_install(self):
        self.codex_stop.parent.mkdir(parents=True)
        self.codex_stop.write_text("original")
        self.run_install("install", "codex")
        self.codex_stop.write_text("later edit")
        self.run_install("uninstall", "codex")
        self.assertEqual(self.codex_stop.read_text(), "later edit")

    def test_reinstall_preserves_edited_script(self):
        self.codex_stop.parent.mkdir(parents=True)
        self.run_install("install", "codex")
        self.codex_stop.write_text("later edit")
        self.run_install("install", "codex")
        self.assertEqual(self.codex_stop.read_text(), "later edit")

    def test_agy_merges_shared_group_and_keeps_runtime_state(self):
        user_stop = {"hooks": [{"command": "user-stop"}]}
        seeded = {"checklist-table": {"Stop": [user_stop], "Other": []}}
        self.write_json(self.agy_json, seeded)
        self.run_install("install", "agy")
        data = self.read_json(self.agy_json)
        self.assertEqual(data["checklist-table"]["Stop"][0], user_stop)
        self.assertEqual(len(data["checklist-table"]["Stop"]), 2)
        self.assertEqual(self.run_install("status", "agy")["agy"]["status"], "installed")
        data["checklist-table"]["Other"].append(user_stop)
        self.write_json(self.agy_json, data)
        state = self.agy_script.parent / ".checklist-state/user-data"
        state.parent.mkdir()
        state.write_text("keep")
        self.run_install("uninstall", "agy")
        seeded["checklist-table"]["Other"].append(user_stop)
        self.assertEqual(self.read_json(self.agy_json), seeded)
        self.assertTrue(state.is_file(), "Uninstall removed user data from the state directory")
        self.assertEqual(state.read_text(), "keep")

    def test_opencode_preserves_edits_to_todo_and_other_keys(self):
        self.write_json(self.oc_json, {"experimental": {"todo": False}})
        self.run_install("install", "opencode")
        updated = {"experimental": {"todo": "later", "other": True}, "theme": "later"}
        self.write_json(self.oc_json, updated)
        self.run_install("uninstall", "opencode")
        self.assertEqual(self.read_json(self.oc_json), updated)

    def test_opencode_preexisting_true_is_not_claimed(self):
        self.write_json(self.oc_json, {"experimental": {"todo": True}})
        self.run_install("install", "opencode")
        data = {"theme": "later"}
        self.write_json(self.oc_json, data)
        self.run_install("install", "opencode")
        self.assertEqual(self.read_json(self.oc_json), data)
        self.run_install("uninstall", "opencode")
        self.assertEqual(self.read_json(self.oc_json), data)

    def test_opencode_reinstall_does_not_overwrite_later_edit(self):
        self.run_install("install", "opencode")
        updated = {"experimental": {"todo": False, "other": True}}
        self.write_json(self.oc_json, updated)
        self.run_install("install", "opencode")
        self.assertEqual(self.read_json(self.oc_json), updated)


if __name__ == "__main__":
    unittest.main()
