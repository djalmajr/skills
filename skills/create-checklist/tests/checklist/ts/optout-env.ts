/**
 * Shared opt-out fixtures for an isolated HOME, a terminal marker, and captured stderr.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const TERMINAL = "t1test";

export interface TempHome {
	home: string;
	marker: string;
	restore: () => void;
}

/** Aponta HOME (e HC_TERMINAL_ID) para um diretório temporário do teste. */
export function useTempHome(): TempHome {
	const saved = {
		HOME: process.env.HOME,
		HC_TERMINAL_ID: process.env.HC_TERMINAL_ID,
		SOHO_HOOKS_OFF: process.env.SOHO_HOOKS_OFF,
		SOHO_AGENT: process.env.SOHO_AGENT,
	};
	const home = mkdtempSync(join(tmpdir(), "checklist-optout-ts-"));
	process.env.HOME = home;
	process.env.HC_TERMINAL_ID = TERMINAL;
	delete process.env.SOHO_HOOKS_OFF;
	delete process.env.SOHO_AGENT;
	return {
		home,
		marker: join(home, ".local", "state", "soho-hooks", TERMINAL + ".off"),
		restore() {
			rmSync(home, { recursive: true, force: true });
			for (const [key, value] of Object.entries(saved)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
		},
	};
}

export function writeMarker(path: string, body: string): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	writeFileSync(path, body, { mode: 0o600 });
}

export function markerAsDirectory(path: string): void {
	mkdirSync(join(path, "child"), { recursive: true, mode: 0o700 });
}

/** Executa `fn` com process.stderr.write capturado linha a linha. */
export async function captureStderr(fn: () => Promise<unknown>): Promise<string[]> {
	const lines: string[] = [];
	const target = process.stderr as unknown as { write: (chunk: unknown) => boolean };
	const original = target.write;
	target.write = (chunk: unknown) => {
		lines.push(String(chunk));
		return true;
	};
	try {
		await fn();
	} finally {
		target.write = original;
	}
	return lines;
}

export function offLine(source = "SOHO_HOOKS_OFF"): string {
	return `soho-hooks: checklist is off for this session (${source})\n`;
}
