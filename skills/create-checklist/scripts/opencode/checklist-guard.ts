/**
 * OpenCode (V2) global plugin -- native `todowrite` checklist.
 *
 * Owner rule (default/_global `_rules/workflow.md`, "No loose pending item",
 * 05/12/2026): OpenCode 2.4.0 HAS a native checklist (`todowrite`,
 * experimental -- off by default in every build; opt in with
 * `experimental.todo: true` or `OPENCODE_FLAGS=todo`, evidence in the binary
 * strings). With a native checklist, the guarantee is that the checklist is
 * used:
 *
 * 1. Edit gate: a soho worker (`SOHO_AGENT` in the environment) with no
 *    completed `todowrite` call in the session -> `permission.hook("evaluate")`
 *    sets `effect: "deny"` on the `edit` action (which covers edit, write and
 *    patch -- opencode.ai/docs/permissions). The session is marked as "has a
 *    checklist" in the `tool.hook("execute.after")` hook as soon as the
 *    `todowrite` tool execution ends with `status: "completed"` (the hook the
 *    installed package offers after the tool runs --
 *    @opencode/plugin/dist/promise/tool.d.ts; the binary's internal plugins use
 *    it: `e.tool.hook("execute.after", ...)`), with history reading in the
 *    `context` hook as a fallback (`event.messages` in model request form,
 *    @opencode/ai: `{role, content:[{type:"tool-call", name:"todowrite"}]}`).
 *    The previous version only read history as session parts and never marked
 *    a real session (validator 05/12/2026: the gate denied even with a
 *    completed `todowrite`). The gate stays off by default: only with
 *    `CHECKLIST_GUARD_OPENCODE_GATE=1`. Sessions without `SOHO_AGENT` are never
 *    affected; a session not yet observed passes (fail-open).
 *
 * 2. Rule injection: `session.hook("context")` pushes a system part reminding
 *    the model to keep `todowrite` up to date on every request.
 *
 * 3. End-of-turn guard (F2): `session.hook("experimental.idle")` --
 *    `SessionIdle {sessionID, background}` (installed types
 *    @opencode/plugin/dist/promise/session.d.ts: "Runs when a Session finishes
 *    model work and has no pending input, just before it goes idle"; the same
 *    mechanism as the GoalPlugin embedded in the binary:
 *    `e.session.hook("experimental.idle", ...)` + `e.session.synthetic`). The
 *    bus event `session.idle` via `ctx.event.subscribe` never reached the
 *    plugin subscription in 4 real sessions and was removed. On idle: read the
 *    session context (`session.context` -> `SessionMessageInfo[]`, shape
 *    `{type:"assistant", content:[{type:"text"|"tool",...}]}`); if the last
 *    response mentions pending work and the last `todowrite` has no open item
 *    (or there was never a `todowrite`), send ONE continuation message via
 *    `session.synthetic` (`session.prompt` is the fallback): at most 1 per turn
 *    (the hook runs once per end of turn), a turn opened by the nudge itself is
 *    not nudged again (`lastInputIsOwnContinuation`), a non-empty `background`
 *    defers to the hook's re-fire when the work finishes, fail-open.
 *
 * Per-session state: `tool.hook("execute.after")` and the `context` hook mark
 * `sessionID` as "has a checklist". `permission.evaluate` carries `sessionID`.
 * The `todowrite` schema in the binary is `{todos:[{content, status}]}` without
 * merge (the last call replaces the list); status: pending, in_progress,
 * completed, cancelled.
 *
 * Fail-open: an error in a hook has no effect.
 *
 * Installation: ~/.config/opencode/plugins/checklist-guard.ts (auto-discovered)
 * + `"experimental": {"todo": true}` in ~/.config/opencode/opencode.json.
 * Use the bundled installer.
 */

import { closeSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// SPEC-optout.md -- name "checklist"; sources: SOHO_HOOKS_OFF and the terminal marker.
const HOOK_NAME = "checklist";
const OFF_MARKER_ID = /^t[0-9a-z]{1,16}$/;
const OFF_LIMIT = 4096;

export type OffSource = "SOHO_HOOKS_OFF" | "marker";

function splitNames(value: string | undefined): Set<string> {
	const names = new Set<string>();
	if (!value) return names;
	for (const part of value.split(/[,\s]+/)) {
		if (part) names.add(part.toLowerCase());
	}
	return names;
}

/** `~` como os guards Python o leem (`os.path.expanduser`): HOME do processo. */
function home(): string {
	return process.env.HOME || homedir();
}

/** Names in the ~/.local/state/soho-hooks/<id>.off marker; null when there is none. */
function markerNames(): Set<string> | null {
	const terminal = process.env.HC_TERMINAL_ID ?? "";
	if (!OFF_MARKER_ID.test(terminal)) return null;
	const path = join(home(), ".local", "state", "soho-hooks", terminal + ".off");
	let fd: number;
	try {
		fd = openSync(path, "r");
	} catch {
		return null;
	}
	try {
		const buffer = Buffer.alloc(OFF_LIMIT + 1);
		let total = 0;
		while (total < buffer.length) {
			const read = readSync(fd, buffer, total, buffer.length - total, null);
			if (read <= 0) break;
			total += read;
		}
		// a file larger than the limit turns nothing off (SPEC-optout.md)
		if (total > OFF_LIMIT) return null;
		const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, total));
		const names = new Set<string>();
		for (const line of text.split("\n")) {
			const name = line.trim().toLowerCase();
			if (name) names.add(name);
		}
		return names;
	} catch {
		return null; // unreadable or not UTF-8: the hook stays on
	} finally {
		closeSync(fd);
	}
}

/** Source that turns the hook off in this session, or null when it is on. */
export function hooksOff(name: string): OffSource | null {
	const env = splitNames(process.env.SOHO_HOOKS_OFF);
	if (env.has(name) || env.has("all")) return "SOHO_HOOKS_OFF";
	const marker = markerNames();
	if (marker && (marker.has(name) || marker.has("all"))) return "marker";
	return null;
}

export function logHooksOff(name: string, source: OffSource): void {
	process.stderr.write(`soho-hooks: ${name} is off for this session (${source})\n`);
}

// Same pattern as the Codex, Grok, agy and pi guards.
const PENDING =
	/pend[eê]nci|pendente|pr[oó]xim[oa]s?\s+passos?|\bfalta(m)?\b|depois\s+(eu\s+)?(vejo|fa[cç]o|confiro|abro|rodo)|quando\s+o\s+ci|aguard|esper(a|o|am)\s+(o\s+seu\s+ok|o\s+ci|a\s+revis)|fica(m)?\s+para\s+depois|follow-?up|\bTODO\b|next\s+steps?|pending/i;

const OPEN_TODO_STATUSES = new Set(["pending", "in_progress"]);

const RULE_TEXT =
	"Owner rule (_rules/workflow.md, 'No loose pending item'): keep the " +
	"`todowrite` task list up to date -- one item per decision and per acceptance " +
	"criterion of the brief, and one item for the report; mark each item in progress " +
	"when you start and completed only with the proof already run. Do not finish the " +
	"turn mentioning pending work without an open item in the list.";

const DENY_REASON =
	"Soho worker without a native checklist. Before editing, open the checklist with " +
	"the `todowrite` tool: one item per decision and per acceptance criterion of the " +
	"brief and one item for the report; mark each item in progress when you start and " +
	"completed only with the proof already run. Then repeat this edit. If `todowrite` " +
	"is not available or not recognized in this build, do not work around it and do " +
	"not stop: record the pending items in `<report>.notes.txt` (in this dispatch's " +
	"report folder) and continue the task. Global rule 'No loose pending item' " +
	"(_rules/workflow.md).";

export const CONTINUATION_TEXT =
	"The response mentions pending work, but this session's `todowrite` list has " +
	"no open item. Global rule (_rules/workflow.md, 'No loose pending item'): " +
	"register every pending item with `todowrite` (one item per pending item, with " +
	"the reason/blocker in content, status pending or in_progress) before finishing " +
	"the turn. If there is no real pending item, ignore this and finish.";

export function hasPending(text: string): boolean {
	return PENDING.test(text);
}

/** Only a completed `todowrite` call records the list (error/running/pending do not count). */
export function todoWriteCompleted(p: Record<string, unknown>): boolean {
	const st = p.state;
	if (!st || typeof st !== "object") return false;
	return (st as Record<string, unknown>).status === "completed";
}

/**
 * Is there a `todowrite` in the history sent to the model? Covers both forms:
 * - session part (V2, output of `session.context`): `{type:"tool",
 *   tool|name:"todowrite", state:{status:"completed"}}`;
 * - model request (`context` hook, @opencode/ai): the `tool-call` carries no
 *   status; only a `todowrite` `tool-result` with the same `id` as a
 *   `todowrite` `tool-call` and a result without failure (`result.type` other
 *   than "error" and `isFailure` other than true) counts. A call without a
 *   result does not count.
 */
function toolResultOk(p: Record<string, unknown>): boolean {
	if (p.isFailure === true) return false;
	const r = p.result;
	if (r && typeof r === "object" && (r as Record<string, unknown>).type === "error") return false;
	return true;
}

export function messagesHaveTodoWrite(messages: unknown): boolean {
	if (!Array.isArray(messages)) return false;
	const callIds = new Set<string>();
	const okResultIds: string[] = [];
	for (const message of messages) {
		if (!message || typeof message !== "object") continue;
		const record = message as Record<string, unknown>;
		for (const key of ["parts", "content"]) {
			const parts = record[key];
			if (!Array.isArray(parts)) continue;
			for (const part of parts) {
				if (!part || typeof part !== "object") continue;
				const p = part as Record<string, unknown>;
				if (p.type === "tool-call" && p.name === "todowrite" && typeof p.id === "string") {
					callIds.add(p.id);
					continue;
				}
				if (p.type === "tool-result" && p.name === "todowrite" && typeof p.id === "string" && toolResultOk(p)) {
					okResultIds.push(p.id);
					continue;
				}
				if (p.type === "tool" && (p.tool === "todowrite" || p.name === "todowrite") && todoWriteCompleted(p)) {
					return true;
				}
			}
		}
	}
	return okResultIds.some((id) => callIds.has(id));
}

/** Text of the last assistant message in the context (text parts joined). */
export function lastAssistantText(messages: unknown): string {
	if (!Array.isArray(messages)) return "";
	let text = "";
	for (const message of messages) {
		if (!message || typeof message !== "object") continue;
		const record = message as Record<string, unknown>;
		if (record.type !== "assistant") continue;
		text = "";
		const content = record.content;
		if (!Array.isArray(content)) continue;
		const parts: string[] = [];
		for (const part of content) {
			if (!part || typeof part !== "object") continue;
			const p = part as Record<string, unknown>;
			if (p.type === "text" && typeof p.text === "string") parts.push(p.text);
		}
		text = parts.join("\n");
	}
	return text;
}

/**
 * State of the last `todowrite` in the context: "open" (has a
 * pending/in_progress item), "closed" (all completed/cancelled) or null
 * (no call in the history). The last call replaces the list
 * (`todowrite` schema in the binary: `{todos:[...]}` without merge).
 */
export function lastTodoWriteState(messages: unknown): "open" | "closed" | null {
	if (!Array.isArray(messages)) return null;
	let state: "open" | "closed" | null = null;
	for (const message of messages) {
		if (!message || typeof message !== "object") continue;
		const record = message as Record<string, unknown>;
		if (record.type !== "assistant") continue;
		const content = record.content;
		if (!Array.isArray(content)) continue;
		for (const part of content) {
			if (!part || typeof part !== "object") continue;
			const p = part as Record<string, unknown>;
			if (p.type !== "tool") continue;
			if (p.name !== "todowrite" && p.tool !== "todowrite") continue;
			if (!todoWriteCompleted(p)) continue;
			const st = p.state;
			if (!st || typeof st !== "object") continue;
			const input = (st as Record<string, unknown>).input;
			if (!input || typeof input !== "object") continue;
			const todos = (input as Record<string, unknown>).todos;
			if (!Array.isArray(todos)) continue;
			const open = todos.some((todo) => {
				if (!todo || typeof todo !== "object") return false;
				const status = (todo as Record<string, unknown>).status;
				return typeof status === "string" && OPEN_TODO_STATUSES.has(status);
			});
			state = open ? "open" : "closed";
		}
	}
	return state;
}

/**
 * True when the last input message in the context (user or
 * synthetic) is the nudge itself. Synthetic is the type `session.synthetic`
 * records (`{type:"synthetic", text}`): a turn opened by the nudge cannot be
 * nudged again.
 */
export function lastInputIsOwnContinuation(messages: unknown): boolean {
	if (!Array.isArray(messages)) return false;
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		if (!message || typeof message !== "object") continue;
		const record = message as Record<string, unknown>;
		if (record.type === "user" || record.type === "synthetic") {
			return record.text === CONTINUATION_TEXT;
		}
	}
	return false;
}

/**
 * End-of-turn guard (F2): the last response mentions pending work and the last
 * `todowrite` has no open item (or there was never a `todowrite`).
 */
export function messagesNeedNudge(messages: unknown): boolean {
	const text = lastAssistantText(messages);
	if (!text || !hasPending(text)) return false;
	return lastTodoWriteState(messages) !== "open";
}

interface ChecklistState {
	/** Sessions already observed by the context hook. */
	observed: Set<string>;
	/** Sessions with at least one completed `todowrite` call (tool hook or history fallback). */
	hasTodo: Set<string>;
	/** Descarta os hooks registrados (cleanup do setup). */
	stop: () => void;
}

export interface ChecklistCtx {
	session: {
		hook: (name: string, cb: (event: never) => unknown) => Promise<unknown>;
		context?: (input: { sessionID: string }) => Promise<unknown>;
		prompt?: (input: { sessionID: string; text: string }) => Promise<unknown>;
		synthetic?: (input: {
			sessionID: string;
			text: string;
			metadata?: Record<string, unknown>;
		}) => Promise<unknown>;
	};
	permission: {
		hook: (name: string, cb: (event: never) => unknown) => Promise<unknown>;
	};
	tool?: {
		hook: (name: string, cb: (event: never) => unknown) => Promise<unknown>;
	};
}

/**
 * Evaluates a `SessionIdle {sessionID, background}` event: reads the session
 * context and, when the pending-work rule applies, sends the continuation
 * (synthetic; prompt as fallback). Returns true if it sent one. Any failure is
 * thrown to the caller (the registered callback handles it).
 */
export async function handleIdleHook(ctx: ChecklistCtx, event: unknown): Promise<boolean> {
	if (!event || typeof event !== "object") return false;
	const record = event as { sessionID?: unknown; background?: unknown };
	const sessionID = record.sessionID;
	if (typeof sessionID !== "string" || !sessionID) return false;
	// `background` lists work still running (SessionIdle doc): when the
	// session's own shell/subagent finishes, the notice wakes the session and
	// the hook runs again -- nudging now would be premature.
	if (Array.isArray(record.background) && record.background.length > 0) return false;
	const session = ctx.session;
	if (typeof session?.context !== "function") return false; // ctx without session API: guard inactive
	const messages = await session.context({ sessionID });
	if (!messagesNeedNudge(messages)) return false;
	// Cap of 1 per turn (the hook runs once per end of turn) and no loop:
	// a turn opened by the nudge itself is not nudged again.
	if (lastInputIsOwnContinuation(messages)) return false;
	if (typeof session.synthetic === "function") {
		await session.synthetic({ sessionID, text: CONTINUATION_TEXT, metadata: { source: "checklist-guard" } });
		return true;
	}
	if (typeof session.prompt === "function") {
		await session.prompt({ sessionID, text: CONTINUATION_TEXT });
		return true;
	}
	return false;
}

export function setupHooks(ctx: ChecklistCtx): ChecklistState {
	const state: ChecklistState = {
		observed: new Set(),
		hasTodo: new Set(),
		stop: () => {},
	};
	const disposers: Array<() => unknown> = [];
	// Keep successful registrations for cleanup and let unsupported hooks fail open.
	const register = (pending: unknown): void => {
		if (!pending || typeof (pending as Promise<unknown>).then !== "function") return;
		(pending as Promise<{ dispose?: () => unknown }>).then(
			(registration) => {
				if (registration && typeof registration.dispose === "function") {
					disposers.push(() => registration.dispose());
				}
			},
			(error) => {
				// An unsupported experimental hook must not bring the plugin down.
				void error;
			},
		);
	};
	state.stop = () => {
		for (const dispose of disposers.splice(0)) {
			try {
				dispose();
			} catch {
				// fail-open
			}
		}
	};

	// Edit gate: marks the session as "has a checklist" as soon as the
	// `todowrite` tool execution ends (status "completed"). The history
	// fallback (`context` hook below) covers a session created before
	// do plugin carregar.
	if (ctx.tool && typeof ctx.tool.hook === "function") {
		register(
			ctx.tool.hook("execute.after", (event: unknown) => {
				try {
					const e = event as { tool?: string; sessionID?: string; status?: string };
					if (e?.tool !== "todowrite" || e.status !== "completed") return;
					const sid = e.sessionID;
					if (typeof sid === "string" && sid) state.hasTodo.add(sid);
				} catch {
					// fail-open
				}
			}),
		);
	}

	register(
		ctx.session.hook("context", (event: unknown) => {
			const off = hooksOff(HOOK_NAME);
			if (off) {
				logHooksOff(HOOK_NAME, off);
				return;
			}
			try {
				const e = event as {
					sessionID?: string;
					messages?: unknown;
					system?: Array<Record<string, unknown>>;
				};
				const sid = e?.sessionID;
				if (typeof sid === "string") {
					state.observed.add(sid);
					if (!state.hasTodo.has(sid) && messagesHaveTodoWrite(e?.messages)) {
						state.hasTodo.add(sid);
					}
				}
				if (Array.isArray(e?.system)) {
					e.system.push({ type: "text", text: RULE_TEXT });
				}
			} catch {
				// fail-open
			}
		}),
	);

	// The summary request runs "compaction" instead of "context". Without the same system part there,
	// its prompt stops matching the conversation and the model server's prefix cache is lost.
	register(
		ctx.session.hook("compaction", (event: unknown) => {
			const off = hooksOff(HOOK_NAME);
			if (off) {
				logHooksOff(HOOK_NAME, off);
				return;
			}
			const e = event as { system?: Array<Record<string, unknown>> };
			if (Array.isArray(e?.system)) {
				e.system.push({ type: "text", text: RULE_TEXT });
			}
		}),
	);

	register(
		ctx.permission.hook("evaluate", (event: unknown) => {
			const off = hooksOff(HOOK_NAME);
			if (off) {
				logHooksOff(HOOK_NAME, off);
				return;
			}
			try {
				// Enable the edit gate explicitly after verifying todowrite detection.
				if (process.env.CHECKLIST_GUARD_OPENCODE_GATE !== "1") return;
				if (!process.env.SOHO_AGENT) return; // soho worker only
				const e = event as { action?: string; sessionID?: string; effect?: string; message?: string };
				if (e?.action !== "edit") return; // edit covers edits, writes, and patches
				const sid = e.sessionID;
				if (typeof sid !== "string") return;
				if (!state.observed.has(sid)) return; // session not observed yet: fail-open
				if (state.hasTodo.has(sid)) return; // todowrite already happened in the session
				e.effect = "deny";
				e.message = DENY_REASON;
			} catch {
				// fail-open
			}
		}),
	);

	// End-of-turn guard (F2): `session.hook("experimental.idle")` --
	// installed types and the GoalPlugin embedded in the binary use this path;
	// the `session.idle` bus via event.subscribe never fired in a real session
	// (validator 05/12/2026).
	register(
		ctx.session.hook("experimental.idle", async (event: unknown) => {
			const off = hooksOff(HOOK_NAME);
			if (off) {
				logHooksOff(HOOK_NAME, off);
				return;
			}
			try {
				await handleIdleHook(ctx, event);
			} catch {
				// fail-open: one failure does not kill the guard
			}
		}),
	);

	return state;
}

// @opencode/plugin's Plugin.define when running inside OpenCode (the
// runtime maps "@opencode/plugin"); outside it (tests), the default export is
// the plain {id, setup} object, which is what V2 reads ("reads the default
// export's id and setup()", opencode.ai/docs/build/plugins/server).
let define: ((plugin: unknown) => unknown) | null = null;
try {
	const mod = (await import("@opencode/plugin")) as {
		Plugin?: { define?: (plugin: unknown) => unknown };
	};
	if (typeof mod?.Plugin?.define === "function") define = mod.Plugin.define;
} catch {
	define = null;
}

const plugin = {
	id: "checklist-guard",
	async setup(ctx: Parameters<typeof setupHooks>[0]) {
		// setup pode retornar cleanup; aqui descarta os hooks registrados.
		const state = setupHooks(ctx);
		return () => state.stop();
	},
};

export default define ? define(plugin) : plugin;