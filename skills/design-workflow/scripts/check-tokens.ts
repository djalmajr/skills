#!/usr/bin/env bun
/**
 * Deterministic gate: every DESIGN.md front-matter token mapped in
 * `x-parity.cssVars` must be declared with the EXACT value in the indicated
 * CSS SCOPE. Intentional semantics and limits (without a real CSS parser):
 *   - only TOP-LEVEL blocks count. A target selector nested in
 *     `@layer`/`@media` is explicitly REJECTED, not ignored;
 *   - selectors are compared as normalized LISTS. Spaces and line breaks
 *     collapse to ONE descendant combinator, never disappear. Item order
 *     matters, combinators (> + ~) are preserved, and equivalent attribute
 *     values are canonicalized only for valid CSS identifiers;
 *   - a mapping may name exactly `@theme` or `@theme inline` as a top-level
 *     at-rule. Other at-rules remain rejected as nested scopes;
 *   - for an `@theme`/`@theme inline` mapping, ALL top-level `@theme`,
 *     `@theme inline`, and `@theme <modifiers>` blocks are scanned. Two
 *     DISTINCT headers declaring the same variable are explicitly rejected
 *     because the scanner does not resolve Tailwind precedence. Values come
 *     only from declarations under the designated header, and repeating the
 *     SAME header keeps last-wins;
 *   - duplicate declarations in ANY top-level block whose normalized selector
 *     is the target use the LAST declaration (CSS semantics). A value from
 *     "anywhere" never passes;
 *   - comments and strings are masked only for structure and locations.
 *     Values are read from the original CSS with quote-aware scanning, and
 *     comparison is EXACTLY lexical (trim/case/whitespace only). CSS quotes
 *     must be represented in the token value, not YAML delimiters.
 *
 * Config (DESIGN.md front matter):
 *   x-parity:
 *     cssFile: "src/index.css"
 *     cssVars:
 *       colors.primary: { selector: ":root", var: "--primary" }
 *       darkColors.primary: { selector: ".dark", var: "--primary" }
 *       colors.border: "--border"        # shortcut = selector ":root"
 *
 * Usage: bun check-tokens.ts --project <root> [--design DESIGN.md]
 * Exits 1 and lists every token → scope/variable mismatch. Without `cssVars`, no-op.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

interface VarMapping {
  selector: string;
  var: string;
}

function arg(flag: string, fallback?: string) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

if (typeof Bun === "undefined" || !("YAML" in Bun)) {
  console.error("check-tokens: Bun >= 1.2.21 is required (native Bun.YAML)");
  process.exit(2);
}

const root = arg("--project", process.cwd())!;
const designPath = join(root, arg("--design", "DESIGN.md")!);

const design = readFileSync(designPath, "utf8");
const fm = design.match(/^---\n([\s\S]*?)\n---/);
if (!fm) {
  console.error(`No front matter in ${designPath}`);
  process.exit(2);
}
const yaml = Bun.YAML.parse(fm[1]) as Record<string, unknown>;
const parity = (yaml["x-parity"] ?? {}) as {
  cssFile?: string;
  cssVars?: Record<string, string | VarMapping>;
};

const entries = Object.entries(parity.cssVars ?? {});
if (entries.length === 0) {
  console.log("x-parity.cssVars missing — nothing to check.");
  process.exit(0);
}
if (!parity.cssFile) {
  console.error("x-parity.cssVars is present but x-parity.cssFile is missing.");
  process.exit(2);
}

const rawCss = readFileSync(join(root, parity.cssFile), "utf8");
// Two views with ALIGNED INDICES (the mask preserves length):
//   structural — comments AND strings become spaces. Braces/`;` inside them
//     cannot corrupt scanning or declaration locations;
//   content — only comments are masked. Values (including quoted values) and
//     selector headers are read from here, never from the string-free copy.
const blankNonNewline = (m: string) => m.replace(/[^\n]/g, " ");
const content = rawCss.replace(/\/\*[\s\S]*?\*\//g, blankNonNewline);
const structural = content.replace(/(["'])(?:\\.|(?!\1).)*\1/g, blankNonNewline);

const cssIdentifier = /^-?[_a-zA-Z\u0080-\uFFFF][-_a-zA-Z0-9\u0080-\uFFFF]*$/;

/** End of the bracket opened at `start`, handling quotes and nested brackets. */
function matchingBracket(text: string, start: number): number {
  let depth = 0;
  let quote = "";
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) return index;
    }
  }
  return -1;
}

/**
 * Canonical form of an attribute selector, or null when parsing is unsafe.
 * Remove quotes only when the decoded value is a CSS identifier. Escapes are
 * compared literally and are not decoded here.
 */
function attributeSelector(raw: string): string | null {
  const inner = raw.slice(1, -1);
  let index = 0;
  const skipSpace = () => {
    while (index < inner.length && /\s/.test(inner[index])) index++;
  };
  skipSpace();
  let name = "";
  while (index < inner.length && !/[\s~|^$*=]/.test(inner[index])) name += inner[index++];
  if (!cssIdentifier.test(name)) return null;
  skipSpace();
  let operator = "";
  for (const candidate of ["~=", "|=", "^=", "$=", "*="]) {
    if (inner.startsWith(candidate, index)) {
      operator = candidate;
      index += 2;
      break;
    }
  }
  if (!operator && inner[index] === "=") {
    operator = "=";
    index++;
  }
  let value = "";
  if (operator) {
    skipSpace();
    if (inner[index] === '"' || inner[index] === "'") {
      const quote = inner[index++];
      while (index < inner.length && inner[index] !== quote) {
        if (inner[index] === "\\") return null;
        value += inner[index++];
      }
      if (index >= inner.length) return null;
      index++;
    } else {
      while (index < inner.length && !/\s/.test(inner[index])) value += inner[index++];
      if (!cssIdentifier.test(value)) return null;
    }
  }
  skipSpace();
  let modifier = "";
  if (index < inner.length && /[iIsS]/.test(inner[index])) {
    modifier = inner[index++].toLowerCase();
    skipSpace();
  }
  if (index !== inner.length) return null;
  const canonicalValue = cssIdentifier.test(value) ? value : JSON.stringify(value);
  return `[${name}${operator ? operator + canonicalValue : ""}${modifier ? " " + modifier : ""}]`;
}

/**
 * Normalize one selector-list item with conservative tokenization. Preserve
 * combinators and the descendant-combinator boundary, and canonicalize
 * attributes only when parsing is unambiguous.
 */
function normalizeSelectorPart(part: string): string {
  let out = "";
  let pendingSpace = false;
  let afterCombinator = false;
  let index = 0;
  while (index < part.length) {
    const char = part[index];
    if (/\s/.test(char)) {
      while (index < part.length && /\s/.test(part[index])) index++;
      if (out && !afterCombinator) pendingSpace = true;
      continue;
    }
    if (char === ">" || char === "+" || char === "~") {
      pendingSpace = false;
      out += char;
      afterCombinator = true;
      index++;
      continue;
    }
    if (pendingSpace) {
      out += " ";
      pendingSpace = false;
    }
    if (char === "[") {
      const end = matchingBracket(part, index);
      if (end < 0) {
        out += part.slice(index).replace(/\s+/g, " ");
        break;
      }
      const raw = part.slice(index, end + 1);
      out += attributeSelector(raw) ?? raw.replace(/\s+/g, " ");
      index = end + 1;
    } else {
      out += char;
      index++;
    }
    afterCombinator = false;
  }
  return out.trim();
}

/** Selector list: top-level commas separate items and order matters. */
function normalizeSelector(head: string): string {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index < head.length; index++) {
    const char = head[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "[" || char === "(") {
      depth++;
    } else if (char === "]" || char === ")") {
      depth = Math.max(0, depth - 1);
    } else if (char === "," && depth === 0) {
      parts.push(normalizeSelectorPart(head.slice(start, index)));
      start = index + 1;
    }
  }
  parts.push(normalizeSelectorPart(head.slice(start)));
  return parts.filter(Boolean).join(", ");
}

interface ScopeScan {
  blocks: Array<{ start: number; end: number }>;
  nestedHits: number;
}

/**
 * Shallow structural scan: only TOP-LEVEL blocks count as scopes.
 * A target selector found nested inside (`@layer { :root {…} }`, `@media`)
 * is recorded and REJECTED later. This scanner does not resolve at-rule
 * context. Use a real CSS parser for that.
 */
function scanScope(selector: string): ScopeScan {
  const asAtRule = selector.trim().replace(/\s+/g, " ");
  const isAtRule = asAtRule.startsWith("@");
  const themeBlock = asAtRule === "@theme" || asAtRule === "@theme inline";
  const target = isAtRule ? asAtRule : normalizeSelector(selector);
  const result: ScopeScan = { blocks: [], nestedHits: 0 };
  // Only @theme / @theme inline can be top-level scopes. Other named at-rules
  // in a mapping are rejected as nested scopes.
  if (isAtRule && !themeBlock) result.nestedHits++;
  let depth = 0;
  let headStart = 0;
  let blockStart = -1;
  let topNormalized = "";
  for (let index = 0; index < structural.length; index++) {
    const char = structural[index];
    if (char === "{") {
      const normalized = normalizeSelector(content.slice(headStart, index));
      if (depth === 0 && (!isAtRule || themeBlock)) {
        topNormalized = normalized;
        blockStart = index + 1;
      } else if (normalized === target) {
        result.nestedHits++;
      }
      depth++;
      headStart = index + 1;
    } else if (char === "}") {
      depth--;
      if (depth === 0 && topNormalized === target) {
        result.blocks.push({ start: blockStart, end: index });
      }
      headStart = index + 1;
    } else if (char === ";" && depth === 0) {
      headStart = index + 1;
    }
  }
  return result;
}

/** Top-level `@theme` blocks with their normalized header. */
function* topLevelThemeBlocks(): Generator<{ header: string; start: number; end: number }> {
  let depth = 0;
  let headStart = 0;
  let blockStart = -1;
  let header = "";
  for (let index = 0; index < structural.length; index++) {
    const char = structural[index];
    if (char === "{") {
      const normalized = normalizeSelector(content.slice(headStart, index));
      if (depth === 0 && (normalized === "@theme" || normalized.startsWith("@theme "))) {
        header = normalized;
        blockStart = index + 1;
      }
      depth++;
      headStart = index + 1;
    } else if (char === "}") {
      depth--;
      if (depth === 0 && header) yield { header, start: blockStart, end: index };
      if (depth === 0) header = "";
      headStart = index + 1;
    } else if (char === ";" && depth === 0) {
      headStart = index + 1;
    }
  }
}

/** Value from `from` in the original CSS, stopping at `;`/`}` OUTSIDE quotes. */
function readValue(from: number, until: number): string {
  let index = from;
  let quote = "";
  while (index < until) {
    const char = content[index];
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ";" || char === "}") break;
    index++;
  }
  return content.slice(from, index);
}

function tokenValue(path: string) {
  let node: unknown = yaml;
  for (const key of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === "string" || typeof node === "number" ? String(node) : undefined;
}
const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

/** Last variable declaration in one block (aligned indices across both views). */
function declarationsIn(block: { start: number; end: number }, varName: string): string[] {
  const re = new RegExp(
    `(^|[;{}])\\s*${varName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`,
    "g",
  );
  const slice = structural.slice(block.start, block.end);
  return [...slice.matchAll(re)].flatMap((match) => {
    const before = slice.slice(0, match.index);
    const boundary = match[1] === "{" ? 1 : match[1] === "}" ? -1 : 0;
    const depth =
      (before.match(/\{/g)?.length ?? 0) - (before.match(/\}/g)?.length ?? 0) + boundary;
    if (depth !== 0) return [];
    return [normalize(readValue(block.start + match.index + match[0].length, block.end))];
  });
}

const failures: string[] = [];
for (const [tokenPath, rawMapping] of entries) {
  const mapping: VarMapping =
    typeof rawMapping === "string" ? { selector: ":root", var: rawMapping } : rawMapping;
  const label = `${tokenPath} → ${mapping.selector} ${mapping.var}`;

  const expected = tokenValue(tokenPath);
  if (expected === undefined) {
    failures.push(`${label}: token is missing from the front matter`);
    continue;
  }
  const scan = scanScope(mapping.selector);
  if (scan.nestedHits > 0) {
    failures.push(
      `${label}: selector "${mapping.selector}" is NESTED (@layer/@media) in ${parity.cssFile} — nested scopes are not supported by this scanner. Move variables to the top level or use a real CSS parser`,
    );
    continue;
  }
  if (scan.blocks.length === 0) {
    failures.push(`${label}: selector "${mapping.selector}" is missing from ${parity.cssFile}`);
    continue;
  }
  // Declarations are LOCATED in the structural view (masked strings cannot
  // produce false `--x:` matches), while values are EXTRACTED from the content
  // view (intact strings) using aligned indices. The left DECLARATION boundary
  // (block start or `;`/`{`/`}`) prevents `--alias--primary:` from matching.
  // Only relative depth 0 counts, so `--primary` inside a nested rule
  // (`:root { .child { … } }`) is NOT a target-scope declaration.
  // The last declaration wins across blocks with the SAME normalized header
  // (CSS). Distinct @theme headers compete. The scanner does not resolve
  // Tailwind precedence, and only the designated header supplies the value.
  let declarations: string[];
  const scope = mapping.selector.trim().replace(/\s+/g, " ");
  if (scope === "@theme" || scope === "@theme inline") {
    const found = [...topLevelThemeBlocks()].flatMap((block) =>
      declarationsIn(block, mapping.var).map((value) => ({ header: block.header, value })),
    );
    const headers = [...new Set(found.map((declaration) => declaration.header))];
    if (headers.length > 1) {
      failures.push(
        `${label}: competing @theme declarations in ${parity.cssFile}: ${headers.map((header) => `"${header}"`).join(", ")} declare ${mapping.var}; Tailwind precedence is not resolved by this scanner`,
      );
      continue;
    }
    declarations = found
      .filter((declaration) => declaration.header === scope)
      .map((declaration) => declaration.value);
  } else {
    const re = new RegExp(
      `(^|[;{}])\\s*${mapping.var.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`,
      "g",
    );
    const declarationsLocal = scan.blocks.flatMap((block) => {
      const slice = structural.slice(block.start, block.end);
      return [...slice.matchAll(re)].flatMap((match) => {
        const before = slice.slice(0, match.index);
        const boundary = match[1] === "{" ? 1 : match[1] === "}" ? -1 : 0;
        const depth =
          (before.match(/\{/g)?.length ?? 0) - (before.match(/\}/g)?.length ?? 0) + boundary;
        if (depth !== 0) return [];
        return [normalize(readValue(block.start + match.index + match[0].length, block.end))];
      });
    });
    declarations = declarationsLocal;
  }
  const effective = declarations.at(-1);
  if (effective === undefined) {
    failures.push(`${label}: variable is missing in THIS scope`);
    continue;
  }
  if (effective !== normalize(expected)) {
    failures.push(`${label}: expected "${expected}", effective "${effective}"`);
  }
}

if (failures.length > 0) {
  console.error(`${failures.length} token↔CSS mismatch(es):`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log(`check-tokens: OK (${entries.length} mapping(s), exact scope)`);
