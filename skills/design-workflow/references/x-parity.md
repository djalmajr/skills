# `x-parity` — parity-gate configuration

Optional root `DESIGN.md` front-matter block (extended key; Google DESIGN.md consumers ignore unknown keys). ONLY scripts' config source — nothing project-specific in skill.

```yaml
x-parity:
  # check-classes.ts
  include: ["src"]                # scanned dirs, relative to the root
  exclude:                        # ignored path patterns
    - "**/renderer/**"            # e.g. user-app output
    - "src/locales/**"            # translated strings
  forbidden:                      # regex (g flag) of forbidden BASE utilities
    - "text-(sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?![-\\w])"
    - "text-\\[[0-9.]+(px|rem)\\]"
  allowed:                        # exact BASE matches released (owner exceptions)
    - "text-xs"
    - "text-[11px]"
    - "text-[0.625rem]"
    - "text-[0.5625rem]"

  # check-tokens.ts — exact value IN the exact scope (string shortcut = ":root")
  cssFile: "src/index.css"
  cssVars:
    colors.primary: { selector: ":root", var: "--primary" }
    colors.border: "--border"
    darkColors.primary: { selector: ".dark", var: "--primary" }
    typography.body-md.fontFamily: { selector: "@theme inline", var: "--font-sans" }
```

Rules:

- Every `include` must be an existing directory relative to root; missing path or file = config error (exit 2), never a green gate.
- Fixed scanner hygiene (not configurable): `node_modules`, dot-directories, `*.test.*`/`*.spec.*` not scanned.
- `forbidden`/`allowed` = project's closed vocabulary; every `allowed` entry corresponds to an owner-indicated `DESIGN.md` prose exception (exceptions / Do's & Don'ts). Candidates = string-literal contents (single/double/template quotes; template `${…}` expressions scanned recursively), split on whitespace — reaches JSX `className`, `cn()`/`clsx()` arrays, object keys, templates, ternaries. Leading bracket group = arbitrary variant only when followed by `:` (`[&_p]:text-sm`); bare JS `[` never one. Other variants stripped by bracket-aware `:` splitting outside brackets, so `dark:text-[13px]` is checked as `text-[13px]`; text inside arbitrary-variant brackets (`[&_[data-value='text-[13px]']]`) is a selector. `forbidden` regexes anchored at BASE start, `allowed` compares whole base — utility-like suffix in URL/test ID/CSS text is not a class. Tailwind important marker (`!` after variants or at end: `dark:!text-[13px]`, `text-[13px]!`) removed from base before both checks; never turns another utility into an allowlist match.
- `cssVars`: EXACT value (whitespace/case-normalized) of LAST declaration across ALL TOP-LEVEL blocks normalizing to indicated selector (last-wins) — never "anywhere": alternate theme same value can't mask broken `:root`. Later differently-spelled same list (quoted/unquoted, wraps) still wins.
- Selector lists: conservative tokenizer — whitespace/newlines collapse to ONE descendant combinator (never deleted); `> + ~`, attribute operator/value/modifier kept; comma-item order significant; quoted/unquoted attribute values equivalent ONLY when decoded value is a valid CSS identifier (`[data-theme=dark]` ≡ `[data-theme="dark"]` ≡ `[data-theme='dark']`, but `[data-theme=dark i]` ≠ `[data-theme="dark i"]`, `[data-theme=dark]` ≠ `[data-theme="dark "]`). Anything that cannot be parsed confidently is compared literally; multi-line selector heads are supported. Distinct lists (`.dark` vs `.dark, [data-theme=dark]`) NOT merged.
- Mapping selector may name a top-level at-rule block EXACTLY as written: `@theme` or `@theme inline` (whitespace normalized), same last-wins/exact-value rules. Other at-rules (`@layer`, `@media`, …) and targets nested inside them REJECTED with explicit error — scanner does not resolve at-rule context. Move mapped vars to top level or swap in a real CSS parser. For `@theme`/`@theme inline` mappings: var read across ALL top-level `@theme`, `@theme inline`, `@theme <modifiers>` blocks; two distinct normalized headers declaring it rejected with `competing @theme declarations` naming both headers (scanner does not resolve Tailwind precedence); repeats under same header keep CSS last-wins.
- Comments/strings masked only for STRUCTURAL scanning/declaration lookup; VALUE and selector heads read from original CSS quote-aware (quoted `;`/`{` do not cut early). Comparison lexically EXACT after trim/case/whitespace: `serif` ≠ `"serif"`. CSS quotes → token value includes them — YAML: `fontFamily: '"Inter"'` (YAML delimiters don't count; inner quotes do).
- Var name anchored at declaration boundary (block start or `;`/`{`/`}`): `--alias--primary:` never satisfies `--primary`. Only relative depth 0 counts: nested `--primary` (`:root { .child { … } }`) is not a declaration of the target scope.
- Mismatch → CSS or token wrong; owner decides, align them.
- Runtime: **Bun >= 1.2.21** (native `Bun.YAML`). Consumer scripts VENDORED into `scripts/design/` by bootstrap; CI uses those copies (runner has no access to private skills checkout).
