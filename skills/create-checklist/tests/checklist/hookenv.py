"""Support shared by the checklist opt-out tests.

Every test runs the hook through its real entry point (the command, JSON on
stdin) with a temporary HOME, TMPDIR and PATH, so no state of the machine or
of another slice leaks in.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# The harness directories live under the bundled scripts directory.
SRC = os.path.join(ROOT, "scripts")
TERMINAL_ID = "t1test"
PENDING_TEXT = (
    "Implementação pronta, mas falta rodar o gate completo. "
    "Próximos passos: revisar o diff."
)


def hook(tool, name):
    return os.path.join(SRC, tool, name)


def off_line(source="SOHO_HOOKS_OFF"):
    return "soho-hooks: checklist is off for this session (%s)\n" % source


class HookTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="checklist-optout-")
        self.addCleanup(shutil.rmtree, self.root, True)
        self.home = os.path.join(self.root, "home")
        self.bin = os.path.join(self.root, "bin")
        self.tmp = os.path.join(self.root, "tmp")
        self.codex = os.path.join(self.root, "codex")
        self.grok = os.path.join(self.root, "grok")
        self.state = os.path.join(self.root, "state")
        for directory in (self.home, self.bin, self.tmp, self.codex, self.grok, self.state):
            os.makedirs(directory)
        self.marker_dir = os.path.join(self.home, ".local", "state", "soho-hooks")
        self.marker = os.path.join(self.marker_dir, TERMINAL_ID + ".off")
        self.base_env = {
            "PATH": self.bin,
            "HOME": self.home,
            "USERPROFILE": self.home,
            "XDG_CONFIG_HOME": os.path.join(self.home, ".config"),
            "TMPDIR": self.tmp,
            "CODEX_HOME": self.codex,
            "GROK_HOME": self.grok,
            "CHECKLIST_GUARD_STATE_DIR": self.state,
            "CHECKLIST_TABLE_STATE_DIR": os.path.join(self.root, "table-state"),
            "HC_TERMINAL_ID": TERMINAL_ID,
        }

    def env(self, **extra):
        env = dict(self.base_env)
        for key, value in extra.items():
            if value is None:
                env.pop(key, None)
            else:
                env[key] = value
        return env

    def run_hook(self, path, payload, **extra):
        raw = payload if isinstance(payload, str) else json.dumps(payload)
        return subprocess.run(
            [sys.executable, path],
            input=raw,
            capture_output=True,
            text=True,
            env=self.env(**extra),
            timeout=30,
        )

    def write_marker(self, body):
        os.makedirs(self.marker_dir, mode=0o700, exist_ok=True)
        with open(self.marker, "w", encoding="utf-8") as handle:
            handle.write(body)

    def assert_off(self, proc, source="SOHO_HOOKS_OFF"):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, "")
        self.assertEqual(proc.stderr, off_line(source))

    def assert_passed(self, proc):
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout, "", proc.stdout)
