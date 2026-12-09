#!/usr/bin/env python3
"""Exercise the agy Stop guard and its closing-table parser."""
import importlib.util
import json
import os
import unittest

from .hookenv import HookTest, PENDING_TEXT, hook

GUARD = hook("agy", "checklist-table-guard.py")
CLEAN_TEXT = "Relatório pronto. Todos os gates passaram. Nenhum item em aberto."

# These cases match the pi closing-table tests.
ENDS_WITH_TABLE_VECTORS = [
    ("Complete closing table", "texto\n\n| Issue | Situação |\n|---|---|\n| #1 | feito |", True),
    ("Cell alignment with a valid header", "| Issue | Situação |\n|:---|---:|\n| x | y |", True),
    ("Trailing whitespace", "| Issue | Situação |\n|---|---|\n| #1 | ok |\n\n\n", True),
    ("Card and unaccented Situacao", "| Card | Situacao |\n|---|---|\n| x | y |", True),
    ("Uppercase and accented header", "| ISSUE | SITUAÇÃO |\n|---|---|\n| x | y |", True),
    ("Extra column", "| Issue | Situação | Dono |\n|---|---|---|\n| x | y | z |", True),
    ("Unrelated header (Name/Value)", "texto\n| Name | Value |\n|---|---|\n| x | y |", False),
    ("Wrong first column", "| Foo | Situação |\n|---|---|\n| x | y |", False),
    ("Wrong second column", "| Issue | Status |\n|---|---|\n| x | y |", False),
    ("Two-line table", "| Issue | Situação |\n|---|---|", False),
    ("Missing separator", "| Issue | Situação |\n| #1 | feito |\n| #2 | pendente |", False),
    ("Prose after the table", "| Issue | Situação |\n|---|---|\n| #1 | feito |\n\nFalta o push.", False),
    ("Row missing its closing pipe", "| Issue | Situação |\n|---|---|\n| #1 | feito | sem fecho", False),
    ("Standalone rule inside the table", "| a | b |\n---\n| c | d |\n| e | f |", False),
]


def turn_lines(text, user="faça o slice", tool_calls=None):
    """An agy turn contains USER_INPUT followed by PLANNER_RESPONSE."""
    return [
        json.dumps({"type": "USER_INPUT", "content": user}),
        json.dumps(
            {
                "type": "PLANNER_RESPONSE",
                "step_index": 1,
                "content": text,
                "tool_calls": tool_calls or [],
            }
        ),
    ]


def transcript_with(text, tool_calls=None):
    return "\n".join(turn_lines(text, tool_calls=tool_calls)) + "\n"


def transcript_with_turns(pairs):
    lines = []
    for text, user in pairs:
        lines.extend(turn_lines(text, user=user))
    return "\n".join(lines) + "\n"


class GuardTest(HookTest):
    def setUp(self):
        super().setUp()
        self.transcript = os.path.join(self.root, "transcript.jsonl")

    def write_transcript(self, text, tool_calls=None):
        with open(self.transcript, "w", encoding="utf-8") as handle:
            handle.write(transcript_with(text, tool_calls))

    def base_input(self, **extra):
        data = {
            "conversationId": "conv-1",
            "transcriptPath": self.transcript,
            "continuationActive": False,
            "executionNum": 0,
            "terminationReason": "NO_TOOL_CALL",
            "fullyIdle": True,
            "lastUserInput": "faça o slice",
            "hookEventName": "Stop",
        }
        data.update(extra)
        return data

    def run_guard(self, payload, **extra):
        return self.run_hook(GUARD, payload, **extra)

    # Closing-table parser cases.

    def test_ends_with_table_vectors(self):
        spec = importlib.util.spec_from_file_location("guard_mod", GUARD)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        for name, text, expected in ENDS_WITH_TABLE_VECTORS:
            with self.subTest(name):
                self.assertEqual(mod.ends_with_table(text), expected)

    # Stop-hook behavior.

    def test_sem_pendencia_passa(self):
        self.write_transcript(CLEAN_TEXT)
        proc = self.run_guard(self.base_input())
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.strip(), "")

    def test_pendencia_sem_tabela_continua(self):
        self.write_transcript(PENDING_TEXT)
        proc = self.run_guard(self.base_input())
        self.assertEqual(proc.returncode, 0)
        out = json.loads(proc.stdout)
        self.assertEqual(out["decision"], "continue")
        self.assertIn("Issue", out["reason"])
        self.assertIn("Situação", out["reason"])

    def test_tabela_no_fim_passa(self):
        self.write_transcript(
            PENDING_TEXT + "\n\n| Issue | Situação |\n|---|---|\n| #135 | feito |"
        )
        proc = self.run_guard(self.base_input())
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.strip(), "")

    def test_tabela_no_meio_bloqueia(self):
        self.write_transcript(
            PENDING_TEXT
            + "\n\n| Issue | Situação |\n|---|---|\n| #135 | feito |\n\nDepois falta o push."
        )
        proc = self.run_guard(self.base_input())
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(json.loads(proc.stdout)["decision"], "continue")

    def test_guarda_oficial_de_laco_passa(self):
        self.write_transcript(PENDING_TEXT)
        proc = self.run_guard(self.base_input(continuationActive=True))
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.strip(), "")

    def test_teto_proprio_mesma_identidade_passa(self):
        self.write_transcript(PENDING_TEXT)
        first = self.run_guard(self.base_input())
        self.assertEqual(json.loads(first.stdout)["decision"], "continue")
        second = self.run_guard(self.base_input())
        self.assertEqual(second.stdout.strip(), "")

    def test_segunda_mensagem_igual_e_verificada(self):
        with open(self.transcript, "w", encoding="utf-8") as handle:
            handle.write(transcript_with_turns([(PENDING_TEXT, "continue")]))
        first = self.run_guard(self.base_input(lastUserInput="continue"))
        self.assertEqual(json.loads(first.stdout)["decision"], "continue")
        with open(self.transcript, "a", encoding="utf-8") as handle:
            handle.write(transcript_with_turns([(PENDING_TEXT, "continue")]))
        second = self.run_guard(self.base_input(lastUserInput="continue"))
        self.assertEqual(json.loads(second.stdout)["decision"], "continue")

    def test_identidade_nao_usa_texto_do_usuario(self):
        self.write_transcript(PENDING_TEXT)
        first = self.run_guard(self.base_input(lastUserInput="continue"))
        self.assertEqual(json.loads(first.stdout)["decision"], "continue")
        again = self.run_guard(
            self.base_input(lastUserInput="mensagem totalmente diferente"),
        )
        self.assertEqual(again.stdout.strip(), "")

    def test_terminacao_cancelada_ou_erro_passa(self):
        self.write_transcript(PENDING_TEXT)
        for reason in ("USER_CANCELED", "ERROR"):
            with self.subTest(reason):
                proc = self.run_guard(self.base_input(terminationReason=reason))
                self.assertEqual(proc.stdout.strip(), "")

    def test_entrada_invalida_passa(self):
        cases = [
            "não é json",
            json.dumps(["lista", "não", "dict"]),
            json.dumps({"transcriptPath": self.transcript}),
            json.dumps({"transcriptPath": "/caminho/que/nao/existe.jsonl", "continuationActive": False}),
        ]
        for payload in cases:
            with self.subTest(payload[:40]):
                proc = self.run_hook(GUARD, payload)
                self.assertEqual(proc.returncode, 0)
                self.assertEqual(proc.stdout.strip(), "")

    def test_ultima_resposta_com_tool_calls_passa(self):
        self.write_transcript(PENDING_TEXT, tool_calls=[{"name": "run_command", "args": {}}])
        proc = self.run_guard(self.base_input())
        self.assertEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout.strip(), "")

    def test_transcript_com_linhas_invalidas_e_ignoradas(self):
        with open(self.transcript, "w", encoding="utf-8") as handle:
            handle.write("linha quebrada {{{\n")
            handle.write(transcript_with(PENDING_TEXT))
        proc = self.run_guard(self.base_input())
        self.assertEqual(json.loads(proc.stdout)["decision"], "continue")


if __name__ == "__main__":
    unittest.main()
