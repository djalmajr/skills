/** Test the pi extension callbacks with synthetic events and an isolated HOME. */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import checklistTable, {
	endsWithTable,
	hasPending,
	lastAssistantText,
	TABLE_REASON,
} from "../../../scripts/pi/checklist-table";
import {
	captureStderr,
	markerAsDirectory,
	offLine,
	useTempHome,
	writeMarker,
	type TempHome,
} from "./optout-env";

let temp: TempHome;
beforeEach(() => {
	temp = useTempHome();
});
afterEach(() => {
	temp.restore();
});

/** Match the closing-table fixtures exercised by the agy guard tests. */
const ends_with_table_vectors: Array<{ name: string; text: string; expected: boolean }> = [
	{
		name: "Complete closing table",
		text: "texto\n\n| Issue | Situação |\n|---|---|\n| #1 | feito |",
		expected: true,
	},
	{
		name: "Cell alignment with a valid header",
		text: "| Issue | Situação |\n|:---|---:|\n| x | y |",
		expected: true,
	},
	{
		name: "Trailing whitespace",
		text: "| Issue | Situação |\n|---|---|\n| #1 | ok |\n\n\n",
		expected: true,
	},
	{
		name: "Card and unaccented Situacao",
		text: "| Card | Situacao |\n|---|---|\n| x | y |",
		expected: true,
	},
	{
		name: "Uppercase and accented header",
		text: "| ISSUE | SITUAÇÃO |\n|---|---|\n| x | y |",
		expected: true,
	},
	{
		name: "Extra column",
		text: "| Issue | Situação | Dono |\n|---|---|---|\n| x | y | z |",
		expected: true,
	},
	{
		name: "Unrelated header (Name/Value)",
		text: "texto\n| Name | Value |\n|---|---|\n| x | y |",
		expected: false,
	},
	{
		name: "Wrong first column",
		text: "| Foo | Situação |\n|---|---|\n| x | y |",
		expected: false,
	},
	{
		name: "Wrong second column",
		text: "| Issue | Status |\n|---|---|\n| x | y |",
		expected: false,
	},
	{
		name: "Two-line table",
		text: "| Issue | Situação |\n|---|---|",
		expected: false,
	},
	{
		name: "Missing separator",
		text: "| Issue | Situação |\n| #1 | feito |\n| #2 | pendente |",
		expected: false,
	},
	{
		name: "Prose after the table",
		text: "| Issue | Situação |\n|---|---|\n| #1 | feito |\n\nFalta o push.",
		expected: false,
	},
	{
		name: "Row missing its closing pipe",
		text: "| Issue | Situação |\n|---|---|\n| #1 | feito | sem fecho",
		expected: false,
	},
	{
		name: "Standalone rule inside the table",
		text: "| a | b |\n---\n| c | d |\n| e | f |",
		expected: false,
	},
];

type Handler = (event?: unknown, ctx?: unknown) => unknown | Promise<unknown>;

function makeFakePi() {
	const handlers = new Map<string, Handler>();
	const pi = {
		on(name: string, handler: Handler) {
			handlers.set(name, handler);
		},
	};
	return { pi, handlers };
}

/** Entradas de sessão no formato de docs/session-format.md:89-93. */
function sessionEntries(lastAssistant: string | null) {
	const entries: unknown[] = [
		{ type: "message", message: { role: "user", content: "faça o slice" } },
	];
	if (lastAssistant !== null) {
		entries.push({
			type: "message",
			message: {
				role: "assistant",
				content: [{ type: "text", text: lastAssistant }],
			},
		});
	}
	return entries;
}

function makeCtx(entries: unknown[]) {
	return { sessionManager: { getBranch: () => entries, getEntries: () => entries } };
}

async function settle(piHandlers: Map<string, Handler>, text: string | null) {
	const ctx = makeCtx(sessionEntries(text));
	const before = piHandlers.get("before_agent_start");
	// A new user turn resets the cap.
	if (before) await before({ messageType: "user" }, ctx);
	const settleHandler = piHandlers.get("agent_before_settle");
	return settleHandler ? await settleHandler({ entries: [] }, ctx) : undefined;
}

const PENDING_TEXT =
	"Implementação pronta, mas falta rodar o gate completo. Próximos passos: revisar o diff.";

describe("Pending work detection", () => {
	test("Detects pending work", () => {
		expect(hasPending("falta rodar os testes")).toBe(true);
		expect(hasPending("Próximos passos: push")).toBe(true);
		expect(hasPending("isso é um TODO")).toBe(true);
		expect(hasPending("pending items")).toBe(true);
	});
	test("Ignores text without pending work", () => {
		expect(hasPending("Relatório pronto. Todos os gates passaram.")).toBe(false);
	});
});

describe("Closing table detection", () => {
	for (const vector of ends_with_table_vectors) {
		test(vector.name, () => {
			expect(endsWithTable(vector.text)).toBe(vector.expected);
		});
	}
});

describe("lastAssistantText", () => {
	test("Reads assistant blocks after the most recent prompt", () => {
		const entries = [
			{ type: "message", message: { role: "user", content: "oi" } },
			{
				type: "message",
				message: {
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "..." },
						{ type: "text", text: "linha 1" },
						{ type: "text", text: "linha 2" },
					],
				},
			},
		];
		expect(lastAssistantText(makeCtx(entries) as never)).toBe("linha 1\nlinha 2");
	});
	test("Stops at the latest actual user prompt", () => {
		const entries = [
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "resposta velha" }] } },
			{ type: "message", message: { role: "user", content: "prompt novo" } },
		];
		expect(lastAssistantText(makeCtx(entries) as never)).toBe("");
	});
	test("Missing sessionManager fails open", () => {
		expect(lastAssistantText({} as never)).toBe("");
	});
});

describe("Closing table extension", () => {
	test("Does not continue without pending work", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const result = await settle(handlers, "Relatório pronto. Todos os gates passaram.");
		expect(result).toBeUndefined();
	});

	test("Asks for a closing table when pending work is untracked", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const result = (await settle(handlers, PENDING_TEXT)) as {
			entries: Array<Record<string, unknown>>;
			continue?: boolean;
		};
		expect(result.continue).toBe(true);
		const injected = result.entries.at(-1);
		expect(injected?.type).toBe("custom_message");
		expect(injected?.customType).toBe("checklist-table");
		expect(injected?.display).toBe(false);
		expect(String(injected?.content)).toContain("Issue");
		expect(String(injected?.content)).toContain("Situação");
		expect(String(injected?.content)).toBe(TABLE_REASON);
	});

	test("Accepts pending work with a closing table", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const text =
			PENDING_TEXT +
			"\n\n| Issue | Situação |\n|---|---|\n| #135 | feito |\n| #136 | aguarda revisão |";
		expect(await settle(handlers, text)).toBeUndefined();
	});

	test("Requires the table to be the last element", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const text =
			PENDING_TEXT +
			"\n\n| Issue | Situação |\n|---|---|\n| #135 | feito |\n\nDepois disso falta o push.";
		const result = (await settle(handlers, text)) as { continue?: boolean };
		expect(result.continue).toBe(true);
	});

	test("Never requests a second continuation in the same turn", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const first = await settle(handlers, PENDING_TEXT);
		expect(first).toBeDefined();
		// No new block until the next user turn.
		const ctx = makeCtx(sessionEntries(PENDING_TEXT));
		const second = await handlers.get("agent_before_settle")!({ entries: [] }, ctx);
		expect(second).toBeUndefined();
		// A new turn permits a new reminder.
		await handlers.get("before_agent_start")!({ messageType: "user" }, ctx);
		const third = await handlers.get("agent_before_settle")!({ entries: [] }, ctx);
		expect(third).toBeDefined();
	});

	test("Missing sessionManager fails open", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		const result = await handlers
			.get("agent_before_settle")!({ entries: [] }, { sessionManager: null });
		expect(result).toBeUndefined();
	});

	test("Missing assistant text passes", async () => {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		expect(await settle(handlers, null)).toBeUndefined();
	});
});

describe("Session opt-out", () => {
	async function runNudge(): Promise<unknown> {
		const { pi, handlers } = makeFakePi();
		checklistTable(pi as never);
		return settle(handlers, PENDING_TEXT);
	}

	test("Requests a single continuation by default", async () => {
		expect(await runNudge()).toBeDefined();
	});

	test("Checklist environment opt-out skips the check and logs the source", async () => {
		process.env.SOHO_HOOKS_OFF = "checklist";
		let result: unknown;
		const lines = await captureStderr(async () => {
			result = await runNudge();
		});
		expect(result).toBeUndefined();
		expect(lines.join("")).toBe(offLine("SOHO_HOOKS_OFF"));
	});

	test("All environment opt-out skips the check", async () => {
		process.env.SOHO_HOOKS_OFF = "all";
		let result: unknown;
		const lines = await captureStderr(async () => {
			result = await runNudge();
		});
		expect(result).toBeUndefined();
		expect(lines.join("")).toBe(offLine("SOHO_HOOKS_OFF"));
	});

	test("An unrelated environment opt-out keeps the check enabled", async () => {
		process.env.SOHO_HOOKS_OFF = "feedback";
		expect(await runNudge()).toBeDefined();
	});

	test("Terminal marker skips the check and logs the source", async () => {
		writeMarker(temp.marker, "checklist\n");
		let result: unknown;
		const lines = await captureStderr(async () => {
			result = await runNudge();
		});
		expect(result).toBeUndefined();
		expect(lines.join("")).toBe(offLine("marker"));
	});

	test("Uppercase ALL marker skips the check", async () => {
		writeMarker(temp.marker, "ALL\n");
		let result: unknown;
		const lines = await captureStderr(async () => {
			result = await runNudge();
		});
		expect(result).toBeUndefined();
		expect(lines.join("")).toBe(offLine("marker"));
	});

	test("An unrelated marker keeps the check enabled", async () => {
		writeMarker(temp.marker, "feedback\n");
		expect(await runNudge()).toBeDefined();
	});

	test("Oversized marker is ignored", async () => {
		writeMarker(temp.marker, "checklist\n" + "x".repeat(4096));
		expect(await runNudge()).toBeDefined();
	});

	test("An unreadable marker is ignored", async () => {
		markerAsDirectory(temp.marker);
		expect(await runNudge()).toBeDefined();
	});

	test("An invalid terminal ID leaves the check enabled", async () => {
		writeMarker(temp.marker, "checklist\n");
		for (const terminal of ["", "x1test", "t" + "a".repeat(17), "t1TEST", "../t1test"]) {
			process.env.HC_TERMINAL_ID = terminal;
			expect(await runNudge()).toBeDefined();
		}
	});
});
