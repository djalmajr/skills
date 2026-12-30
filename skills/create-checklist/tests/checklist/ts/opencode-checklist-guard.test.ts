/** Test the OpenCode V2 callbacks with synthetic events and an isolated HOME. */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
process.env.CHECKLIST_GUARD_OPENCODE_GATE = "1"; // gate testado ligado; o padrão desligado tem teste próprio

import checklistGuard, {
	CONTINUATION_TEXT,
	handleIdleHook,
	hasPending,
	lastAssistantText,
	lastInputIsOwnContinuation,
	lastTodoWriteState,
	messagesHaveTodoWrite,
	messagesNeedNudge,
	setupHooks,
} from "../../../scripts/opencode/checklist-guard";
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

type Callback = (event: Record<string, unknown>) => unknown;
type SyntheticInput = { sessionID: string; text: string; metadata?: Record<string, unknown> };

function makeFakeCtx(
	opts: {
		messages?: unknown;
		contextError?: Error;
		syntheticError?: Error;
		promptError?: Error;
		hookError?: Error;
		noTool?: boolean;
	} = {},
) {
	const contextCallbacks: Callback[] = [];
	const compactionCallbacks: Callback[] = [];
	const permissionCallbacks: Callback[] = [];
	const toolCallbacks: Callback[] = [];
	const idleCallbacks: Callback[] = [];
	const synthetics: SyntheticInput[] = [];
	const prompts: Array<{ sessionID: string; text: string }> = [];
	const ctx = {
		session: {
			hook: async (name: string, cb: Callback) => {
				if (opts.hookError) throw opts.hookError;
				if (name === "context") contextCallbacks.push(cb);
				if (name === "compaction") compactionCallbacks.push(cb);
				if (name === "experimental.idle") idleCallbacks.push(cb);
				return { dispose: async () => {} };
			},
			context: async () => {
				if (opts.contextError) throw opts.contextError;
				return opts.messages;
			},
			synthetic: async (input: SyntheticInput) => {
				if (opts.syntheticError) throw opts.syntheticError;
				synthetics.push(input);
				return {};
			},
			prompt: async (input: { sessionID: string; text: string }) => {
				if (opts.promptError) throw opts.promptError;
				prompts.push(input);
				return {};
			},
		},
		permission: {
			hook: async (name: string, cb: Callback) => {
				if (name === "evaluate") permissionCallbacks.push(cb);
				return { dispose: async () => {} };
			},
		},
		...(opts.noTool
			? {}
			: {
					tool: {
						hook: async (name: string, cb: Callback) => {
							if (name === "execute.after") toolCallbacks.push(cb);
							return { dispose: async () => {} };
						},
					},
				}),
	};
	return { ctx, contextCallbacks, compactionCallbacks, permissionCallbacks, toolCallbacks, idleCallbacks, synthetics, prompts };
}

function todoPart() {
	return { type: "tool", callID: "prt_1", tool: "todowrite", state: { status: "completed" } };
}

const savedEnv = process.env.SOHO_AGENT;
afterEach(() => {
	if (savedEnv === undefined) delete process.env.SOHO_AGENT;
	else process.env.SOHO_AGENT = savedEnv;
});

function withSohoAgent(value: string | undefined) {
	if (value === undefined) delete process.env.SOHO_AGENT;
	else process.env.SOHO_AGENT = value;
}

describe("Plugin default export", () => {
	test("Exports a plain object outside the OpenCode runtime", () => {
		expect(checklistGuard.id).toBe("checklist-guard");
		expect(typeof checklistGuard.setup).toBe("function");
	});

	test("Registers all five hooks", async () => {
		const { ctx, contextCallbacks, compactionCallbacks, permissionCallbacks, toolCallbacks, idleCallbacks } =
			makeFakeCtx();
		await checklistGuard.setup(ctx as never);
		expect(contextCallbacks.length).toBe(1);
		expect(compactionCallbacks.length).toBe(1);
		expect(permissionCallbacks.length).toBe(1);
		expect(toolCallbacks.length).toBe(1);
		expect(idleCallbacks.length).toBe(1);
	});
});

describe("messagesHaveTodoWrite", () => {
	test("Detects the todowrite tool part in parts", () => {
		expect(messagesHaveTodoWrite([{ role: "assistant", parts: [todoPart()] }])).toBe(true);
	});
	test("Detects the todowrite tool part in content", () => {
		expect(messagesHaveTodoWrite([{ content: [{ type: "tool", name: "todowrite", state: { status: "completed" } }] }])).toBe(true);
	});
	const callC1 = { role: "assistant", content: [{ type: "tool-call", id: "c1", name: "todowrite", params: { todos: [] } }] };
	const result = (id: string, extra: Record<string, unknown> = {}) => ({
		role: "tool",
		content: [{ type: "tool-result", id, name: "todowrite", result: { type: "text", value: "Todos updated" }, ...extra }],
	});
	test("Counts a successful result for the matching call", () => {
		expect(messagesHaveTodoWrite([{ role: "user", content: [{ type: "text", text: "faça" }] }, callC1, result("c1")])).toBe(true);
	});
	test("Ignores calls without a result", () => {
		expect(messagesHaveTodoWrite([callC1])).toBe(false);
	});
	test("Ignores a result with error type", () => {
		expect(messagesHaveTodoWrite([callC1, result("c1", { result: { type: "error", value: "falhou" } })])).toBe(false);
	});
	test("Ignores a result marked as a failure", () => {
		expect(messagesHaveTodoWrite([callC1, result("c1", { isFailure: true })])).toBe(false);
	});
	test("Ignores a matching ID from a different tool", () => {
		expect(
			messagesHaveTodoWrite([
				callC1,
				{ role: "tool", content: [{ type: "tool-result", id: "c1", name: "bash", result: { type: "text", value: "ok" } }] },
			]),
		).toBe(false);
	});
	test("Ignores a successful result with a different ID", () => {
		expect(messagesHaveTodoWrite([callC1, result("c2")])).toBe(false);
	});
	test("Ignores plain text", () => {
		expect(
			messagesHaveTodoWrite([
				{ parts: [{ type: "text", text: "usei todowrite na resposta" }] },
			]),
		).toBe(false);
	});
	test("Ignores another tool", () => {
		expect(messagesHaveTodoWrite([{ parts: [{ type: "tool", tool: "bash", callID: "x" }] }])).toBe(false);
	});
	test("Ignores another tool call", () => {
		expect(
			messagesHaveTodoWrite([{ role: "assistant", content: [{ type: "tool-call", id: "c1", name: "bash", input: {} }] }]),
		).toBe(false);
	});
	test("Accepts invalid input without throwing", () => {
		expect(messagesHaveTodoWrite(undefined)).toBe(false);
		expect(messagesHaveTodoWrite("string")).toBe(false);
		expect(messagesHaveTodoWrite([null, 42])).toBe(false);
	});
});

describe("Edit gate registration through execute.after", () => {
	test("A completed todowrite allows edits", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, contextCallbacks, permissionCallbacks, toolCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s100", messages: [], system: [] });
		toolCallbacks[0]({ tool: "todowrite", sessionID: "s100", status: "completed" });
		const event: Record<string, unknown> = { sessionID: "s100", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("ask");
	});

	test("A failed todowrite leaves edits denied", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, contextCallbacks, permissionCallbacks, toolCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s101", messages: [], system: [] });
		toolCallbacks[0]({ tool: "todowrite", sessionID: "s101", status: "error" });
		const event: Record<string, unknown> = { sessionID: "s101", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("deny");
	});

	test("Another tool leaves edits denied", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, contextCallbacks, permissionCallbacks, toolCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s102", messages: [], system: [] });
		toolCallbacks[0]({ tool: "write", sessionID: "s102", status: "completed" });
		const event: Record<string, unknown> = { sessionID: "s102", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("deny");
	});

	test("A successful checklist applies only to its own session", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, contextCallbacks, permissionCallbacks, toolCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s103", messages: [], system: [] });
		contextCallbacks[0]({ sessionID: "s104", messages: [], system: [] });
		toolCallbacks[0]({ tool: "todowrite", sessionID: "s103", status: "completed" });
		const marked: Record<string, unknown> = { sessionID: "s103", action: "edit", effect: "ask" };
		const unmarked: Record<string, unknown> = { sessionID: "s104", action: "edit", effect: "ask" };
		permissionCallbacks[0](marked);
		permissionCallbacks[0](unmarked);
		expect(marked.effect).toBe("ask");
		expect(unmarked.effect).toBe("deny");
	});

	test("Malformed execute.after input fails open", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, toolCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		for (const event of [null, {}, { tool: "todowrite" }, { tool: "todowrite", status: "completed" }]) {
			toolCallbacks[0](event as Record<string, unknown>);
		}
	});

	test("Without a tool domain, the edit gate still runs", () => {
		withSohoAgent("hooks-oc-fix");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx({ noTool: true });
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s105", messages: [], system: [] });
		const event: Record<string, unknown> = { sessionID: "s105", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("deny");
	});
});

describe("Worker editing without todowrite", () => {
	test("Denies edits without todowrite", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		// First model request, before any todowrite.
		contextCallbacks[0]({ sessionID: "s1", messages: [], system: [] });
		const event: Record<string, unknown> = {
			sessionID: "s1",
			action: "edit",
			resources: ["/repo/file.ts"],
			effect: "ask",
		};
		permissionCallbacks[0](event);
		expect(event.effect).toBe("deny");
		expect(String(event.message)).toContain("todowrite");
		expect(String(event.message)).toContain("notes.txt");
	});

	test("Allows other actions", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s1", messages: [], system: [] });
		const event: Record<string, unknown> = { sessionID: "s1", action: "read", effect: "allow" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("allow");
	});

	test("Allows edits in an unobserved session", () => {
		withSohoAgent("hooks-b");
		const { ctx, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		const event: Record<string, unknown> = { sessionID: "nunca-vista", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("ask");
	});

	test("Invalid events fail open", () => {
		withSohoAgent("hooks-b");
		const { ctx, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		for (const event of [null, {}, { action: "edit" }, { sessionID: 42, action: "edit" }]) {
			permissionCallbacks[0](event as Record<string, unknown>);
		}
		// Invalid events leave permission state untouched.
	});
});

describe("Worker with todowrite", () => {
	test("Allows edits after a todowrite session part", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s2", messages: [{ parts: [todoPart()] }], system: [] });
		const event: Record<string, unknown> = { sessionID: "s2", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("ask");
	});

	test("Reads matching calls and results from request history", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({
			sessionID: "s2b",
			messages: [
				{ role: "assistant", content: [{ type: "tool-call", id: "c", name: "todowrite", params: { todos: [] } }] },
				{ role: "tool", content: [{ type: "tool-result", id: "c", name: "todowrite", result: { type: "text", value: "ok" } }] },
			],
			system: [],
		});
		const event: Record<string, unknown> = { sessionID: "s2b", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("ask");
	});

	test("A failed todowrite in history leaves edits denied", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({
			sessionID: "s2c",
			messages: [
				{ role: "assistant", content: [{ type: "tool-call", id: "c", name: "todowrite", params: { todos: [] } }] },
				{ role: "tool", content: [{ type: "tool-result", id: "c", name: "todowrite", result: { type: "error", value: "x" } }] },
			],
			system: [],
		});
		const event: Record<string, unknown> = { sessionID: "s2c", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("deny");
	});

	test("The edit gate is off by default", () => {
		withSohoAgent("hooks-b");
		const saved = process.env.CHECKLIST_GUARD_OPENCODE_GATE;
		try {
			for (const value of [undefined, "0", "true"]) {
				if (value === undefined) delete process.env.CHECKLIST_GUARD_OPENCODE_GATE;
				else process.env.CHECKLIST_GUARD_OPENCODE_GATE = value;
				const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
				setupHooks(ctx);
				contextCallbacks[0]({ sessionID: "s-off", messages: [], system: [] });
				const event: Record<string, unknown> = { sessionID: "s-off", action: "edit", effect: "ask" };
				permissionCallbacks[0](event);
				expect(event.effect).toBe("ask");
			}
		} finally {
			process.env.CHECKLIST_GUARD_OPENCODE_GATE = saved;
		}
	});

	test("Checklist state belongs to each session", () => {
		withSohoAgent("hooks-b");
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s2", messages: [{ parts: [todoPart()] }], system: [] });
		contextCallbacks[0]({ sessionID: "s3", messages: [], system: [] });
		const denied: Record<string, unknown> = { sessionID: "s3", action: "edit", effect: "ask" };
		const allowed: Record<string, unknown> = { sessionID: "s2", action: "edit", effect: "ask" };
		permissionCallbacks[0](denied);
		permissionCallbacks[0](allowed);
		expect(denied.effect).toBe("deny");
		expect(allowed.effect).toBe("ask");
	});
});

describe("Sessions without SOHO_AGENT", () => {
	test("Does not deny edits in a regular session", () => {
		withSohoAgent(undefined);
		const { ctx, contextCallbacks, permissionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		contextCallbacks[0]({ sessionID: "s4", messages: [], system: [] });
		const event: Record<string, unknown> = { sessionID: "s4", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		expect(event.effect).toBe("ask");
	});
});

describe("Checklist guidance in the session context", () => {
	test("Adds a system part on each request", () => {
		withSohoAgent(undefined);
		const { ctx, contextCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		const system: Array<Record<string, unknown>> = [];
		contextCallbacks[0]({ sessionID: "s5", messages: [], system });
		expect(system.length).toBe(1);
		expect(system[0].type).toBe("text");
		expect(String(system[0].text)).toContain("todowrite");
	});

	test("The summary request gets the same system parts as a regular request", () => {
		withSohoAgent(undefined);
		const { ctx, contextCallbacks, compactionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		const regular: Array<Record<string, unknown>> = [{ type: "text", text: "base" }];
		const summary: Array<Record<string, unknown>> = [{ type: "text", text: "base" }];
		contextCallbacks[0]({ sessionID: "s7", messages: [], system: regular });
		compactionCallbacks[0]({ sessionID: "s7", system: summary });
		expect(summary.length).toBe(2);
		expect(summary).toEqual(regular);
	});

	test("Invalid compaction input fails open", () => {
		const { ctx, compactionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		for (const event of [null, {}, { system: null }, { system: "x" }]) {
			compactionCallbacks[0](event as Record<string, unknown>);
		}
	});

	test("Invalid context input fails open", () => {
		const { ctx, contextCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		for (const event of [null, {}, { sessionID: "s6", system: null }, { system: "x" }]) {
			contextCallbacks[0](event as Record<string, unknown>);
		}
	});
});

// ---------------------------------------------------------------------------
// End-of-turn guard using experimental.idle, session.context, and
// session.synthetic, with prompt as a fallback.
// ---------------------------------------------------------------------------

const PENDING_TEXT =
	"Implementação pronta, mas falta rodar o gate completo. Próximos passos: revisar o diff.";

function userMsg(text: string) {
	return { id: "msg_u", type: "user", time: { created: 0 }, text };
}

function assistantMsg(text: string, tools: Array<Record<string, unknown>> = []) {
	return {
		id: "msg_a",
		type: "assistant",
		time: { created: 1 },
		content: [...(text ? [{ type: "text", text }] : []), ...tools],
	};
}

function syntheticMsg(text: string) {
	return { id: "msg_s", type: "synthetic", time: { created: 2 }, text };
}

function todoToolPart(todos: Array<Record<string, unknown>>, name = "todowrite") {
	return { type: "tool", id: "prt_1", name, state: { status: "completed", input: { todos } } };
}

describe("Pending work detection", () => {
	test("Detects pending work", () => {
		expect(hasPending("falta rodar os testes")).toBe(true);
		expect(hasPending("Próximos passos: push")).toBe(true);
		expect(hasPending("isso é um TODO")).toBe(true);
	});
	test("Ignores text without pending work", () => {
		expect(hasPending("Relatório pronto. Todos os gates passaram.")).toBe(false);
	});
});

describe("lastAssistantText / lastTodoWriteState", () => {
	test("Reads text parts from the latest assistant message", () => {
		const messages = [
			userMsg("oi"),
			assistantMsg("resposta velha"),
			userMsg("de novo"),
			assistantMsg("linha 1", [{ type: "text", text: "linha 2" }]),
		];
		expect(lastAssistantText(messages)).toBe("linha 1\nlinha 2");
	});
	test("Returns empty when context has no assistant", () => {
		expect(lastAssistantText([userMsg("oi")])).toBe("");
		expect(lastAssistantText("string")).toBe("");
	});
	test("An empty latest message does not inherit earlier text", () => {
		const messages = [assistantMsg("velha"), assistantMsg("", [todoToolPart([])])];
		expect(lastAssistantText(messages)).toBe("");
	});
	test("Reads open, closed, or missing state", () => {
		const open = todoToolPart([{ content: "a", status: "in_progress" }]);
		const closed = todoToolPart([{ content: "a", status: "completed" }]);
		const cancelled = todoToolPart([{ content: "a", status: "cancelled" }]);
		expect(lastTodoWriteState([assistantMsg("x", [open])])).toBe("open");
		expect(lastTodoWriteState([assistantMsg("x", [closed])])).toBe("closed");
		expect(lastTodoWriteState([assistantMsg("x", [cancelled])])).toBe("closed");
		expect(lastTodoWriteState([assistantMsg("x")])).toBe(null);
	});
	test("Latest call replaces earlier state", () => {
		const open = todoToolPart([{ content: "a", status: "pending" }]);
		const closed = todoToolPart([{ content: "a", status: "completed" }]);
		const messages = [assistantMsg("x", [open]), assistantMsg("y", [closed])];
		expect(lastTodoWriteState(messages)).toBe("closed");
	});
	test("Accepts the older tool-part field", () => {
		const part = { type: "tool", callID: "c1", tool: "todowrite", state: { status: "completed", input: { todos: [] } } };
		expect(lastTodoWriteState([assistantMsg("x", [part])])).toBe("closed");
	});
});

describe("End-of-turn checklist reminder", () => {
	test("Reminds when the last response mentions pending work and there is no checklist", () => {
		expect(messagesNeedNudge([userMsg("faça"), assistantMsg(PENDING_TEXT)])).toBe(true);
	});
	test("Continues silently when an open item is present", () => {
		const open = todoToolPart([{ content: "a", status: "pending" }]);
		expect(messagesNeedNudge([userMsg("faça"), assistantMsg(PENDING_TEXT, [open])])).toBe(false);
	});
	test("Reminds when all checklist items are closed", () => {
		const closed = todoToolPart([{ content: "a", status: "completed" }]);
		expect(messagesNeedNudge([userMsg("faça"), assistantMsg(PENDING_TEXT, [closed])])).toBe(true);
	});
	test("Continues silently when there is no pending work", () => {
		expect(messagesNeedNudge([userMsg("faça"), assistantMsg("Tudo pronto.")])).toBe(false);
	});
	test("Continues silently for empty or invalid context", () => {
		expect(messagesNeedNudge([])).toBe(false);
		expect(messagesNeedNudge(null)).toBe(false);
	});
});

describe("lastInputIsOwnContinuation", () => {
	test("Recognizes its own continuation in a user message", () => {
		expect(lastInputIsOwnContinuation([userMsg(CONTINUATION_TEXT), assistantMsg("x")])).toBe(true);
	});
	test("Recognizes its own synthetic continuation", () => {
		expect(
			lastInputIsOwnContinuation([
				userMsg("faça"),
				assistantMsg(PENDING_TEXT),
				syntheticMsg(CONTINUATION_TEXT),
				assistantMsg("respondi ao aviso"),
			]),
		).toBe(true);
	});
	test("Ignores ordinary user messages", () => {
		expect(lastInputIsOwnContinuation([userMsg("faça o slice"), assistantMsg("x")])).toBe(false);
	});
	test("Ignores synthetic input from other sources", () => {
		expect(lastInputIsOwnContinuation([syntheticMsg("outra coisa"), assistantMsg("x")])).toBe(false);
	});
	test("Handles absent user or synthetic input", () => {
		expect(lastInputIsOwnContinuation([assistantMsg("x")])).toBe(false);
	});
});

describe("handleIdleHook (experimental.idle)", () => {
	const idle = (sessionID: string, background: unknown[] = []) => ({ sessionID, background });

	test("Sends a single synthetic continuation for untracked pending work", async () => {
		const { ctx, synthetics } = makeFakeCtx({ messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)] });
		const sent = await handleIdleHook(ctx, idle("s10"));
		expect(sent).toBe(true);
		expect(synthetics.length).toBe(1);
		expect(synthetics[0].sessionID).toBe("s10");
		expect(synthetics[0].text).toBe(CONTINUATION_TEXT);
	});

	test("Defers when background work is active", async () => {
		const { ctx, synthetics } = makeFakeCtx({ messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)] });
		const sent = await handleIdleHook(ctx, {
			sessionID: "s10",
			background: [{ kind: "shell", sessionID: "s10", shellID: "sh1", command: "sleep 1" }],
		});
		expect(sent).toBe(false);
		expect(synthetics.length).toBe(0);
	});

	test("Does not continue when a checklist item is open", async () => {
		const open = todoToolPart([{ content: "a", status: "pending" }]);
		const { ctx, synthetics } = makeFakeCtx({
			messages: [userMsg("faça"), assistantMsg(PENDING_TEXT, [open])],
		});
		expect(await handleIdleHook(ctx, idle("s10"))).toBe(false);
		expect(synthetics.length).toBe(0);
	});

	test("Does not repeat its own reminder", async () => {
		const { ctx, synthetics } = makeFakeCtx({
			messages: [userMsg(CONTINUATION_TEXT), assistantMsg(PENDING_TEXT)],
		});
		expect(await handleIdleHook(ctx, idle("s10"))).toBe(false);
		const { ctx: ctx2, synthetics: synthetics2 } = makeFakeCtx({
			messages: [
				userMsg("faça"),
				assistantMsg(PENDING_TEXT),
				syntheticMsg(CONTINUATION_TEXT),
				assistantMsg("Não há pendência real, ignoro e encerro."),
			],
		});
		expect(await handleIdleHook(ctx2, idle("s10"))).toBe(false);
		expect(synthetics.length).toBe(0);
		expect(synthetics2.length).toBe(0);
	});

	test("Ignores malformed idle events", async () => {
		const { ctx, synthetics } = makeFakeCtx({ messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)] });
		for (const event of [null, "string", {}, { background: [] }, { sessionID: 42 }, { sessionID: "" }]) {
			expect(await handleIdleHook(ctx, event as Record<string, unknown>)).toBe(false);
		}
		expect(synthetics.length).toBe(0);
	});

	test("Skips idle handling without session context", async () => {
		const { ctx } = makeFakeCtx({ noTool: true });
		delete (ctx.session as { context?: unknown }).context;
		expect(await handleIdleHook(ctx, idle("s10"))).toBe(false);
	});

	test("Falls back to prompt when synthetic is unavailable", async () => {
		const { ctx, prompts, synthetics } = makeFakeCtx({
			messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)],
		});
		delete (ctx.session as { synthetic?: unknown }).synthetic;
		expect(await handleIdleHook(ctx, idle("s10"))).toBe(true);
		expect(prompts.length).toBe(1);
		expect(prompts[0]).toEqual({ sessionID: "s10", text: CONTINUATION_TEXT });
		expect(synthetics.length).toBe(0);
	});

	test("Propagates context or synthetic failures to the caller", async () => {
		const a = makeFakeCtx({ messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)], contextError: new Error("boom-context") });
		await expect(handleIdleHook(a.ctx, idle("s10"))).rejects.toThrow("boom-context");
		const b = makeFakeCtx({ messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)], syntheticError: new Error("boom-synthetic") });
		await expect(handleIdleHook(b.ctx, idle("s10"))).rejects.toThrow("boom-synthetic");
	});
});

describe("Registered idle callback", () => {
	test("Nudges once and never repeats the same reminder", async () => {
		const messages = [userMsg("faça"), assistantMsg(PENDING_TEXT)];
		const { ctx, idleCallbacks, synthetics } = makeFakeCtx({ messages });
		setupHooks(ctx);
		expect(idleCallbacks.length).toBe(1);
		await idleCallbacks[0]({ sessionID: "s20", background: [] });
		expect(synthetics.length).toBe(1);
		expect(synthetics[0].sessionID).toBe("s20");
		// The reminder opened the next turn, so the cap still applies.
		messages.push(syntheticMsg(CONTINUATION_TEXT), assistantMsg("Não há pendência real, ignoro e encerro."));
		await idleCallbacks[0]({ sessionID: "s20", background: [] });
		expect(synthetics.length).toBe(1);
	});

	test("Idle callback failures fail open", async () => {
		const { ctx, idleCallbacks } = makeFakeCtx({
			messages: [userMsg("faça"), assistantMsg(PENDING_TEXT)],
			contextError: new Error("boom"),
		});
		setupHooks(ctx);
		await expect(idleCallbacks[0]({ sessionID: "s20", background: [] })).resolves.toBeUndefined();
	});

	test("Rejected registration fails open", () => {
		const { ctx } = makeFakeCtx({ hookError: new Error("unknown hook") });
		const state = setupHooks(ctx);
		expect(state).toBeDefined();
		state.stop();
	});

	test("Disposes registrations on stop", () => {
		const { ctx } = makeFakeCtx();
		const state = setupHooks(ctx);
		state.stop();
		state.stop();
	});
});

// A completed todowrite updates the stored checklist.
describe("Incomplete or failed todowrite results", () => {
	for (const status of ["error", "running", "pending"]) {
		test(`lastTodoWriteState ignores status=${status}`, () => {
			const part = { type: "tool", id: "p", name: "todowrite", state: { status, input: { todos: [{ content: "a", status: "pending" }] } } };
			expect(lastTodoWriteState([{ type: "assistant", content: [part] }])).toBe(null);
		});
		test(`messagesHaveTodoWrite ignores status=${status}`, () => {
			const part = { type: "tool", callID: "c", tool: "todowrite", state: { status } };
			expect(messagesHaveTodoWrite([{ parts: [part] }])).toBe(false);
		});
	}
	test("A completed result after a failure counts", () => {
		const bad = { type: "tool", id: "p1", name: "todowrite", state: { status: "error", input: { todos: [{ content: "a", status: "pending" }] } } };
		const ok = { type: "tool", id: "p2", name: "todowrite", state: { status: "completed", input: { todos: [{ content: "a", status: "completed" }] } } };
		expect(lastTodoWriteState([{ type: "assistant", content: [ok, bad] }])).toBe("closed");
	});
});

// ---------------------------------------------------------------------------
// All three plugin checks honor the opt-out.
// ---------------------------------------------------------------------------

describe("Session opt-out", () => {
	const idleMessages = () => [userMsg("faça"), assistantMsg(PENDING_TEXT)];

	async function runAllBehaviours(): Promise<{
		system: Array<Record<string, unknown>>;
		effect: unknown;
		synthetics: number;
	}> {
		withSohoAgent("hooks-optout");
		const { ctx, contextCallbacks, permissionCallbacks, idleCallbacks, synthetics } = makeFakeCtx({
			messages: idleMessages(),
		});
		setupHooks(ctx);
		const system: Array<Record<string, unknown>> = [];
		await contextCallbacks[0]({ sessionID: "s-opt", messages: [], system });
		const event: Record<string, unknown> = { sessionID: "s-opt", action: "edit", effect: "ask" };
		permissionCallbacks[0](event);
		await idleCallbacks[0]({ sessionID: "s-opt", background: [] });
		return { system, effect: event.effect, synthetics: synthetics.length };
	}

	test("Adds guidance, denies checklist-free edits, and reminds by default", async () => {
		const result = await runAllBehaviours();
		expect(result.system.length).toBe(1);
		expect(result.effect).toBe("deny");
		expect(result.synthetics).toBe(1);
	});

	test("Checklist environment opt-out leaves the summary request untouched", () => {
		process.env.SOHO_HOOKS_OFF = "checklist";
		const { ctx, compactionCallbacks } = makeFakeCtx();
		setupHooks(ctx);
		const system: Array<Record<string, unknown>> = [];
		compactionCallbacks[0]({ sessionID: "s-opt", system });
		expect(system.length).toBe(0);
	});

	test("Checklist environment opt-out skips all checks and logs the source", async () => {
		process.env.SOHO_HOOKS_OFF = "checklist";
		let result: Awaited<ReturnType<typeof runAllBehaviours>>;
		const lines = await captureStderr(async () => {
			result = await runAllBehaviours();
		});
		expect(result!.system.length).toBe(0);
		expect(result!.effect).toBe("ask");
		expect(result!.synthetics).toBe(0);
		expect(lines).toEqual([
			offLine("SOHO_HOOKS_OFF"),
			offLine("SOHO_HOOKS_OFF"),
			offLine("SOHO_HOOKS_OFF"),
		]);
	});

	test("All environment opt-out skips all checks", async () => {
		process.env.SOHO_HOOKS_OFF = "all";
		let result: Awaited<ReturnType<typeof runAllBehaviours>>;
		const lines = await captureStderr(async () => {
			result = await runAllBehaviours();
		});
		expect(result!.system.length).toBe(0);
		expect(result!.effect).toBe("ask");
		expect(result!.synthetics).toBe(0);
		expect(lines.length).toBe(3);
	});

	test("An unrelated environment opt-out keeps checklist checks enabled", async () => {
		process.env.SOHO_HOOKS_OFF = "feedback";
		const result = await runAllBehaviours();
		expect(result.system.length).toBe(1);
		expect(result.effect).toBe("deny");
		expect(result.synthetics).toBe(1);
	});

	test("Terminal marker skips all checks and logs the source", async () => {
		writeMarker(temp.marker, "checklist\n");
		let result: Awaited<ReturnType<typeof runAllBehaviours>>;
		const lines = await captureStderr(async () => {
			result = await runAllBehaviours();
		});
		expect(result!.system.length).toBe(0);
		expect(result!.effect).toBe("ask");
		expect(result!.synthetics).toBe(0);
		expect(lines).toEqual([offLine("marker"), offLine("marker"), offLine("marker")]);
	});

	test("Uppercase ALL marker skips all checks", async () => {
		writeMarker(temp.marker, "ALL\n");
		let result: Awaited<ReturnType<typeof runAllBehaviours>>;
		await captureStderr(async () => {
			result = await runAllBehaviours();
		});
		expect(result!.system.length).toBe(0);
		expect(result!.effect).toBe("ask");
		expect(result!.synthetics).toBe(0);
	});

	test("Oversized marker is ignored", async () => {
		writeMarker(temp.marker, "checklist\n" + "x".repeat(4096));
		const result = await runAllBehaviours();
		expect(result.system.length).toBe(1);
		expect(result.effect).toBe("deny");
		expect(result.synthetics).toBe(1);
	});

	test("An unreadable marker is ignored", async () => {
		markerAsDirectory(temp.marker);
		const result = await runAllBehaviours();
		expect(result.system.length).toBe(1);
		expect(result.effect).toBe("deny");
		expect(result.synthetics).toBe(1);
	});

	test("An invalid terminal ID leaves checklist checks enabled", async () => {
		writeMarker(temp.marker, "checklist\n");
		for (const terminal of ["", "x1test", "t" + "a".repeat(17), "t1TEST", "../t1test"]) {
			process.env.HC_TERMINAL_ID = terminal;
			const result = await runAllBehaviours();
			expect(result.system.length).toBe(1);
			expect(result.effect).toBe("deny");
			expect(result.synthetics).toBe(1);
		}
	});
});
