"""CLI migration tests using the three published source trees via git show."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from shlex import quote

from test_install import InstallTest, ROOT


REPO = os.environ.get("CHECKLIST_LEGACY_REPO")
COMMITS = ("8dd1a80", "f748a6d", "6bab9c2")
# Destination relative to HOME and source in the earlier package.
FILES = {
    "codex": [(".codex/hooks/checklist-guard-stop.py", "codex/checklist-guard-stop.py"),
              (".codex/hooks/checklist-guard-start.py", "codex/checklist-guard-start.py")],
    "grok": [(".grok/hooks/checklist-guard-stop.py", "grok/checklist-guard-stop.py"),
             (".grok/hooks/checklist-guard-start.py", "grok/checklist-guard-start.py")],
    "pi": [(".pi/agent/extensions/checklist-table.ts", "pi/checklist-table.ts")],
    "agy": [(".gemini/config/hooks/checklist-table-guard.py", "agy/checklist-table-guard.py")],
    "opencode": [(".config/opencode/plugins/checklist-guard.ts", "opencode/checklist-guard.ts")],
    "soho-hooks": [(".local/bin/soho-hooks", "bin/soho-hooks")],
}
FEEDBACK = {
    "codex": (".codex/hooks/soho-feedback-nudge.py", "codex/soho-feedback-nudge.py"),
    "pi": (".pi/agent/extensions/soho-feedback.ts", "pi/soho-feedback.ts"),
    "agy": (".gemini/config/hooks/soho-feedback-nudge.py", "agy/soho-feedback-nudge.py"),
    "opencode": (".config/opencode/plugins/soho-feedback.ts", "opencode/soho-feedback.ts"),
}
CONFIGS = {
    "codex": ".codex/hooks.json",
    "grok": ".grok/hooks/checklist-guard.json",
    "agy": ".gemini/config/hooks.json",
    "opencode": ".config/opencode/opencode.json",
}
USER_ENTRY = {"hooks": [{"type": "command", "command": "user command", "timeout": 30}]}


@unittest.skipUnless(REPO, "set CHECKLIST_LEGACY_REPO to the earlier package clone")
class LegacyInstallerTest(InstallTest):
    @classmethod
    def setUpClass(cls):
        sources = tempfile.TemporaryDirectory()
        cls.addClassCleanup(sources.cleanup)
        cls.packages = {}
        cls.digests = {}
        scripts = {source for paths in FILES.values() for _dest, source in paths}
        scripts.update(source for _dest, source in FEEDBACK.values())
        for commit in COMMITS:
            package = cls.packages[commit] = Path(sources.name) / commit
            paths = set(subprocess.check_output(
                ["git", "-C", REPO, "ls-tree", "-r", "--name-only", commit],
                text=True, timeout=10).splitlines())
            for rel in sorted(paths & (scripts | {"install.py"})):
                blob = subprocess.check_output(
                    ["git", "-C", REPO, "show", f"{commit}:{rel}"], timeout=10)
                path = package / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(blob)
                if rel != "install.py":
                    current_rel = "soho-hooks" if rel == "bin/soho-hooks" else rel
                    cls.digests.setdefault(current_rel, set()).add(
                        hashlib.sha256(blob).hexdigest())

    def test_legacy_digest_table_matches_published_files(self):
        actual = subprocess.check_output(
            [sys.executable, "-B", "-c",
             "import json; from legacy_digests import LEGACY_DIGESTS;"
             "print(json.dumps({p: sorted(ds) for p, ds in LEGACY_DIGESTS.items()}))"],
            cwd=ROOT / "scripts", timeout=10, env=self.fixture_env())
        self.assertEqual(json.loads(actual), {p: sorted(ds) for p, ds in self.digests.items()})

    def seed(self, commit, target, scenario):
        if target == "soho-hooks":
            self.soho_hooks_dir.mkdir(parents=True)
        paths = [(self.home / dest, source) for dest, source in FILES[target]]
        config = self.home / CONFIGS[target] if target in CONFIGS else None
        seeded = {
            "codex": {"hooks": {"Stop": [USER_ENTRY], "PreToolUse": []}},
            "grok": {"hooks": {"Stop": [USER_ENTRY]}, "origin": True},
            "agy": {"checklist-table": {"Stop": [USER_ENTRY], "Other": []}},
            "opencode": {"experimental": {"todo": False}, "theme": "user"},
        }.get(target)
        if config:
            self.write_json(config, seeded)
        if scenario in {"backed-up", "preexisting"}:
            path, source = paths[0]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes((self.packages[commit] / source).read_bytes()
                             if scenario == "preexisting" else b"original user bytes\n")
            path.chmod(0o741)
        proc = subprocess.run(
            [sys.executable, str(self.packages[commit] / "install.py"), "install", target],
            capture_output=True, text=True, env=self.fixture_env(), timeout=10)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        manifest = self.home / ".local/state/checklist-hooks/manifest.json"
        record = self.read_json(manifest)[target]
        expected_feedback = {}
        expected_flags = {key: value for key, value in record.items()
                          if key.startswith("feedback_")}
        for path, source in paths:
            self.assertNotIn("installed_digest", record["files"][str(path)])
            self.assertEqual(path.read_bytes(), (self.packages[commit] / source).read_bytes())
        if target in FEEDBACK:
            dest, source = FEEDBACK[target]
            if (self.packages[commit] / source).exists():
                path = self.home / dest
                expected_feedback[path] = (path.read_bytes(), record["files"][str(path)])
        installed = self.read_json(config) if config else None
        if target == "codex" and "PostToolUse" in installed["hooks"]:
            seeded["hooks"]["PostToolUse"] = installed["hooks"]["PostToolUse"]
        if target == "agy" and "soho-feedback" in installed:
            seeded["soho-feedback"] = installed["soho-feedback"]
        return paths, config, seeded, manifest, record, expected_feedback, expected_flags

    def exercise(self, commit, target, scenario, upgrade):
        paths, config, expected, manifest, prior, feedback, feedback_flags = self.seed(
            commit, target, scenario)
        first, _source = paths[0]
        preserved = None
        if scenario == "preexisting":
            preserved = first.read_bytes()
        elif scenario == "edited":
            preserved = b"user edit after installation\n"
            first.write_bytes(preserved)
        elif scenario == "backed-up":
            preserved = b"original user bytes\n"
        elif scenario == "later-config":
            data = self.read_json(config)
            group = data["hooks"] if target == "grok" else data["checklist-table"]
            group["Stop"].append({"hooks": [{"command": "later user command"}]})
            self.write_json(config, data)
            key = "hooks" if target == "grok" else "checklist-table"
            expected[key]["Stop"].append({"hooks": [{"command": "later user command"}]})

        def assert_feedback(record):
            for path, (content, entry) in feedback.items():
                self.assertEqual(path.read_bytes(), content)
                self.assertEqual(record["files"][str(path)], entry)
            for key, value in feedback_flags.items():
                self.assertEqual(record[key], value)

        if upgrade:
            result = self.run_install("install", target)[target]
            record = self.read_json(manifest)[target]
            assert_feedback(record)
            for index, (path, rel) in enumerate(paths):
                if index == 0 and scenario in {"edited", "preexisting"}:
                    self.assertEqual(path.read_bytes(), preserved)
                    self.assertEqual(record["files"][str(path)], prior["files"][str(path)])
                    if scenario == "edited":
                        self.assertIn(str(path), result["kept"])
                    continue
                bundle = ROOT / "scripts" / ("soho-hooks" if rel == "bin/soho-hooks" else rel)
                self.assertEqual(path.read_bytes(), bundle.read_bytes())
                self.assertEqual(record["files"][str(path)]["installed_digest"],
                                 hashlib.sha256(bundle.read_bytes()).hexdigest())
        for _attempt in range(2):
            result = self.run_install("uninstall", target)[target]
            records = self.read_json(manifest)
            record = records.get(target, {})
            assert_feedback(record)
            for index, (path, _rel) in enumerate(paths):
                if index == 0 and preserved is not None:
                    self.assertEqual(path.read_bytes(), preserved)
                    if scenario in {"preexisting", "backed-up"}:
                        self.assertEqual(path.stat().st_mode & 0o777, 0o741)
                else:
                    self.assertFalse(path.exists(), path)
            unresolved = set(map(str, feedback))
            if scenario == "edited":
                self.assertIn(str(first), result["kept"])
                self.assertEqual(record["files"][str(first)], prior["files"][str(first)])
                unresolved.add(str(first))
            self.assertEqual(set(record.get("files", {})), unresolved)
            if not unresolved and not feedback_flags:
                self.assertNotIn(target, records)
                break
        if config:
            self.assertEqual(self.read_json(config), expected)

    def test_migrate_installed_targets(self):
        for commit in COMMITS:
            for target in FILES:
                if target == "soho-hooks" and commit == COMMITS[0]:
                    continue  # The first package did not install this command.
                for scenario in ("clean", "edited", "preexisting", "backed-up",
                                 *(("later-config",) if target in {"grok", "agy"} else ())):
                    for upgrade in (False, True):
                        with self.subTest(commit=commit, target=target, scenario=scenario,
                                          upgrade=upgrade), tempfile.TemporaryDirectory(
                                              dir=self._tmp.name) as tmp:
                            self.home = Path(tmp)
                            self.soho_hooks_dir = self.home / ".local/bin"
                            self.exercise(commit, target, scenario, upgrade)
                if os.environ.get("CHECKLIST_LEGACY_MATRIX"):
                    print(f"executed {commit} {target}: direct and upgrade; clean, edited, "
                          "preexisting, backed-up"
                          + (", later-config" if target in {"grok", "agy"} else ""), flush=True)

    def test_status_reports_outdated_guards_until_upgrade(self):
        paths, *_ = self.seed(COMMITS[-1], "codex", "clean")
        result = self.run_install("status", "codex", expected_exit=1)["codex"]
        expected = [{"path": str(path), "reason": "outdated"} for path, source in paths
                    if path.read_bytes() != (ROOT / "scripts" / source).read_bytes()]
        self.assertTrue(expected, "The legacy fixture needs at least one outdated guard")
        self.assertEqual(result["status"], "modified")
        self.assertEqual(result["issues"], expected)

        self.run_install("install", "codex")
        upgraded = self.run_install("status", "codex")["codex"]
        self.assertEqual(upgraded["status"], "installed")
        self.assertNotIn("issues", upgraded)

    def test_edited_config_entry_is_kept_until_resolved(self):
        _paths, config, expected, manifest, prior, _feedback, _flags = self.seed(
            COMMITS[-1], "codex", "clean")
        data = self.read_json(config)
        owned = data["hooks"]["PreToolUse"][0]
        owned["hooks"][0]["timeout"] = 99
        self.write_json(config, data)
        self.run_install("install", "codex")
        for _attempt in range(2):
            self.assertIn(str(config), self.run_install("uninstall", "codex")["codex"]["kept"])
            self.assertEqual(self.read_json(config)["hooks"]["PreToolUse"], [owned])
            record = self.read_json(manifest)["codex"]
            self.assertEqual(set(record["added_entries"]), {"PreToolUse"})
            self.assertEqual(record["feedback_entry_added"], prior["feedback_entry_added"])
        data = self.read_json(config)
        data["hooks"]["PreToolUse"][0]["hooks"][0]["timeout"] = 15
        self.write_json(config, data)
        self.run_install("uninstall", "codex")
        self.assertEqual(self.read_json(config), expected)
        self.assertNotIn("added_entries", self.read_json(manifest)["codex"])

    def test_edited_legacy_registrations_hold_script_and_inverse(self):
        for target in ("codex", "grok", "agy"):
            for edit in ("matcher", "timeout", "extra-hook"):
                for upgrade in (False, True):
                    with self.subTest(target=target, edit=edit, upgrade=upgrade):
                        self.home = Path(self._tmp.name) / f"{target}-{edit}-{upgrade}"
                        proc = subprocess.run(
                            [sys.executable, str(self.packages[COMMITS[-1]] / "install.py"),
                             "install", target], capture_output=True, text=True,
                            env=self.fixture_env(), timeout=10)
                        self.assertEqual(proc.returncode, 0, proc.stderr)
                        self.exercise_edited_registration(target, edit, upgrade=upgrade)

    def test_conflicting_grok_config_keeps_inverse_until_retry(self):
        _paths, config, expected, manifest, prior, _feedback, _flags = self.seed(
            COMMITS[-1], "grok", "clean")
        later = self.read_json(config)
        later["origin"] = False
        self.write_json(config, later)
        self.assertIn(str(config), self.run_install("uninstall", "grok")["grok"]["kept"])
        self.assertEqual(self.read_json(config), {"origin": False})
        record = self.read_json(manifest)["grok"]
        self.assertEqual(record["config_preexisting_backup"], prior["config_preexisting_backup"])
        self.assertEqual(record["added_entries"], {})
        self.write_json(config, {})
        self.run_install("uninstall", "grok")
        self.assertEqual(self.read_json(config), expected)
        self.assertNotIn("grok", self.read_json(manifest))

    def test_restored_legacy_registration_holds_script_until_removed(self):
        for target, key in (("grok", "hooks"), ("agy", "checklist-table")):
            with self.subTest(target=target):
                self.home = Path(self._tmp.name) / target
                script = self.home / FILES[target][0][0]
                script.parent.mkdir(parents=True)
                script.write_bytes(b"preexisting script\n")
                config = self.home / CONFIGS[target]
                original = {key: {"Other": [{"hooks": [
                    {"type": "command", "command": f"python3 {quote(str(script))}"}]}]}}
                self.write_json(config, original)
                proc = subprocess.run(
                    [sys.executable, str(self.packages[COMMITS[-1]] / "install.py"),
                     "install", target], capture_output=True, text=True,
                    env=self.fixture_env(), timeout=10)
                self.assertEqual(proc.returncode, 0, proc.stderr)
                installed = script.read_bytes()
                manifest = self.home / ".local/state/checklist-hooks/manifest.json"
                prior = self.read_json(manifest)[target]["files"][str(script)]
                event = "Stop"
                added = self.read_json(config)[key][event][0]
                for _attempt in range(2):
                    result = self.run_install("uninstall", target)[target]
                    self.assertEqual(result["kept_references"][str(script)], [str(config)])
                    self.assertEqual(self.read_json(config)[key], original[key])
                    self.assertEqual(script.read_bytes(), installed)
                    record = self.read_json(manifest)[target]
                    self.assertEqual(record["files"][str(script)], prior)
                    self.assertEqual(record["added_entries"][event], added)
                data = self.read_json(config)
                del data[key]
                self.write_json(config, data)
                self.run_install("uninstall", target)
                self.assertEqual(script.read_bytes(), b"preexisting script\n")
                self.assertNotIn(str(script), self.read_json(manifest).get(target, {}).get("files", {}))

    def test_grok_restores_non_json_replacement_backup(self):
        original = b"original non-JSON file\n"
        self.grok_json.parent.mkdir(parents=True)
        self.grok_json.write_bytes(original)
        proc = subprocess.run(
            [sys.executable, str(self.packages[COMMITS[-1]] / "install.py"), "install", "grok"],
            capture_output=True, text=True, env=self.fixture_env(), timeout=10)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.run_install("install", "grok")
        self.assertIn("restored_config", self.run_install("uninstall", "grok")["grok"])
        self.assertEqual(self.grok_json.read_bytes(), original)
        self.assertNotIn("grok", self.read_json(self.home / ".local/state/checklist-hooks/manifest.json"))

    def test_uninstall_releases_created_configs_and_preserves_feedback_metadata(self):
        proc = subprocess.run(
            [sys.executable, str(self.packages[COMMITS[-1]] / "install.py"), "install",
             "codex", "grok", "agy", "opencode"],
            capture_output=True, text=True, env=self.fixture_env(), timeout=10)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        post = self.read_json(self.codex_json)["hooks"]["PostToolUse"]
        agy_feedback = self.read_json(self.agy_json)["soho-feedback"]
        self.run_install("uninstall", "codex", "grok", "agy", "opencode")
        self.assertFalse(self.grok_json.exists())
        self.assertFalse(self.oc_json.exists())
        self.assertEqual(self.read_json(self.codex_json), {"hooks": {"PostToolUse": post}})
        self.assertEqual(self.read_json(self.agy_json), {"soho-feedback": agy_feedback})
        manifest = self.read_json(self.home / ".local/state/checklist-hooks/manifest.json")
        self.assertNotIn("grok", manifest)
        self.assertEqual(manifest["codex"]["created_events"], ["PostToolUse"])
        self.assertTrue(manifest["codex"]["hooks_key_created"])
        self.assertTrue(manifest["codex"]["config_created"])
        self.assertTrue(manifest["agy"]["config_created"])

    def test_legacy_digest_belongs_only_to_its_source_path(self):
        paths, _config, _expected, manifest, record, _feedback, _flags = self.seed(
            COMMITS[-1], "codex", "clean")
        stop, start = (path for path, _source in paths)
        other_legacy_file = start.read_bytes()
        stop.write_bytes(other_legacy_file)
        self.assertIn(str(stop), self.run_install("uninstall", "codex")["codex"]["kept"])
        self.assertEqual(stop.read_bytes(), other_legacy_file)
        self.assertFalse(start.exists())
        self.assertEqual(self.read_json(manifest)["codex"]["files"][str(stop)],
                         record["files"][str(stop)])
