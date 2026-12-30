/**
 * pi extension -- final table when the response mentions pending work.
 *
 * Owner rule (default/_global `_rules/workflow.md`, "Agents without a native
 * checklist", 05/12/2026): pi 1.8.0 has no native checklist, so the guarantee is
 * the final table. On the `agent_before_settle` event (the last actionable
 * boundary of the run -- docs/extensions.md:663-695), if the last assistant
 * response mentions pending work (same regex as
 * ~/.claude/hooks/checklist-guard.py) and does not end with the Markdown table
 * (columns `Issue`/`Card` and `Situação`), the hook asks for ONE continuation
 * with the instruction to close with the table.
 *
 * Loop guard: `askedThisTurn` (its own cap of 1 continuation per turn, reset in
 * `before_agent_start` when `messageType === "user"`). pi already grants at most
 * one continuation on `agent_before_settle` (docs/extensions.md:665); this cap is
 * the second layer.
 *
 * Fail-open: any error in the handler returns `undefined` (the session goes on).
 *
 * Installation: copy to ~/.pi/agent/extensions/checklist-table.ts (global,
 * auto-discovered -- docs/extensions.md:9,131). Use the bundled installer.
 */
import { closeSync, openSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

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

/** `~` as the Python guards read it (`os.path.expanduser`): the process HOME. */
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

// Same regex as ~/.claude/hooks/checklist-guard.py:16-22.
const PENDING =
	/pend[eê]nci|pendente|pr[oó]xim[oa]s?\s+passos?|\bfalta(m)?\b|depois\s+(eu\s+)?(vejo|fa[cç]o|confiro|abro|rodo)|quando\s+o\s+ci|aguard|esper(a|o|am)\s+(o\s+seu\s+ok|o\s+ci|a\s+revis)|fica(m)?\s+para\s+depois|follow-?up|\bTODO\b|next\s+steps?|pending/i;

export const TABLE_REASON =
	"The response mentions pending work but does not end with the required table. " +
	"Owner rule (_rules/workflow.md, 'No loose pending item'): end with a Markdown " +
	"table as the last block, columns `Issue` (or `Card`) and `Situação`, one row " +
	"per pending item:\n\n" +
	"| Issue | Situação |\n|---|---|\n| #123 | done |\n\n" +
	"If there is no real pending item, ignore this and finish.";

export function hasPending(text: string): boolean {
	return PENDING.test(text);
}

function isTableRow(line: string): boolean {
	const s = line.trim();
	return s.length >= 2 && s.startsWith("|") && s.endsWith("|");
}

function isSeparatorRow(line: string): boolean {
	const s = line.trim();
	if (!isTableRow(s)) return false;
	const cells = s.slice(1, -1).split("|");
	let dashes = 0;
	for (const cell of cells) {
		const t = cell.trim();
		if (!/^:?-+:?$/.test(t)) return false;
		dashes += t.replace(/:/g, "").length;
	}
	return dashes >= 1;
}

/**
 * Normalized cell: lowercase and without accents (F4: `Situação` = `Situacao`).
 * Same rule as `_norm_cell` in the agy Python guard.
 */
function normCell(cell: string): string {
	return cell
		.trim()
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "");
}

/**
 * True when the first column is `Issue`/`Card` and the second is `Situação` (F4).
 * Case-insensitive; accents do not matter (`Situacao` is accepted). Extra
 * columns beyond the two required ones are allowed. Same rule as
 * `has_valid_header` in the agy Python guard.
 */
export function hasValidHeader(row: string): boolean {
	const s = row.trim();
	if (!(s.length >= 2 && s.startsWith("|") && s.endsWith("|"))) return false;
	const cells = s.slice(1, -1).split("|");
	if (cells.length < 2) return false;
	const first = normCell(cells[0]);
	const second = normCell(cells[1]);
	return (first === "issue" || first === "card") && second === "situacao";
}

/**
 * `ends_with_table` (brief hooks-fix1, F4): the last non-empty lines of the text
 * form a continuous block of `|...|` lines, at least 3, with at least one
 * `|---|` separator line and a valid header on the first line of the block
 * (1st column `Issue`/`Card`, 2nd `Situação`). Same rule and same vectors as the
 * agy guard's Python test.
 */
export function endsWithTable(text: string): boolean {
	const lines = text.split("\n").filter((l) => l.trim() !== "");
	const run: string[] = [];
	for (let i = lines.length - 1; i >= 0; i--) {
		if (isTableRow(lines[i])) run.push(lines[i]);
		else break;
	}
	if (run.length < 3) return false;
	if (!run.some(isSeparatorRow)) return false;
	// run is in reverse order: run[run.length - 1] is the first line of the block
	return hasValidHeader(run[run.length - 1]);
}

/** Text of the last assistant response (session entries, current branch). */
export function lastAssistantText(ctx: ExtensionContext): string {
	const sm = (ctx as { sessionManager?: Record<string, unknown> }).sessionManager as
		| { getBranch?: () => unknown[]; getEntries?: () => unknown[] }
		| undefined;
	let entries: unknown[] = [];
	if (sm && typeof sm.getBranch === "function") entries = sm.getBranch() ?? [];
	else if (sm && typeof sm.getEntries === "function") entries = sm.getEntries() ?? [];
	const groups: string[] = [];
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i] as { type?: string; message?: Record<string, unknown> } | null;
		if (!entry || entry.type !== "message") continue;
		const msg = entry.message;
		if (!msg || typeof msg !== "object") continue;
		if (msg.role === "user") break; // a real prompt ends the scan
		if (msg.role !== "assistant") continue;
		const content = msg.content;
		if (typeof content === "string") {
			groups.push(content);
			continue;
		}
		if (Array.isArray(content)) {
			const parts: string[] = [];
			for (const block of content) {
				const b = block as { type?: string; text?: unknown } | null;
				if (b && typeof b === "object" && b.type === "text" && typeof b.text === "string") {
					parts.push(b.text);
				}
			}
			if (parts.length) groups.push(parts.join("\n"));
		}
	}
	return groups.reverse().join("\n");
}

export default function (pi: ExtensionAPI) {
	// Own cap: at most 1 continuation per user turn.
	let askedThisTurn = false;

	pi.on("before_agent_start", async (event: { messageType?: string }) => {
		if (event?.messageType === "user") askedThisTurn = false;
	});

	pi.on("agent_before_settle", async (event: { entries?: unknown[] }, ctx: ExtensionContext) => {
		const off = hooksOff(HOOK_NAME);
		if (off) {
			logHooksOff(HOOK_NAME, off);
			return;
		}
		try {
			if (askedThisTurn) return; // never blocks twice in a row
			const text = lastAssistantText(ctx);
			if (!text || !hasPending(text) || endsWithTable(text)) return;
			askedThisTurn = true;
			return {
				entries: [
					...(event?.entries ?? []),
					{
						type: "custom_message",
						customType: "checklist-table",
						content: TABLE_REASON,
						display: true, // the user sees why the turn continued
					},
				],
				continue: true,
			};
		} catch {
			return; // fail-open
		}
	});
}