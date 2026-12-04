#!/usr/bin/env python3
"""Resolve the single docs-workflow configuration into one selection.

The conf file — `<root>/docs/tools/docs-workflow.conf`, with no alternative
path — is the one source of checker configuration for a project, read as DATA
and never sourced or evaluated: the checkers may run against a checkout
(`--root`) that the user only wants to inspect, and no byte of that checkout
may reach the user's shell. `resolve()` is the only reader of the file and the
only resolver of the selection. There is no second input: no environment
variable and no checker command line re-points the conf or overrides its
values, so no consumer can read a different tree than the resolver returned.

Format: one `KEY=value` assignment per line, `#` comment lines of their own,
CRLF accepted. Values are taken literally (matching surrounding single or
double quotes removed; everything else is the value). Supported keys:
DOCS_DIR (the one documentation directory, default `docs`), ATTRS (document
attributes as `NAME=PATH` pairs, space separated; a name declared twice is a
setup error — there is no last-value-wins), ROOT_FILES (names without an
extension that count as paths, space separated), EXT (the path-extension
regex), SKIPS (root-relative substrings to exclude, space separated),
REQUIRE_MERMAID, REQUIRE_RENDER. An unknown key or a malformed line is a
setup error (exit 2), not a silently ignored line. Every path inside the file
resolves against `--root`.

Consumers run on the resolved selection, not on the file: verificar.sh calls
`resolve` once, writes the JSON to a temporary file, and hands that path to
every consumer (`--selection FILE`); a consumer run alone resolves once itself
and hands the same JSON to the child it spawns. `load_selection()` reads such
a JSON back; nothing re-reads the conf.

The CLI:

    python3 dwconf.py resolve --root R [--json | --print all]
    python3 dwconf.py show --file SEL.json [--print all]

`resolve` reads the conf once and prints the selection; `show` reads a
selection JSON produced earlier (never the conf) and prints the same view,
so the shell wrapper needs no parser of its own. `--print all` prints one
KEY=value line per scalar and, after a `FILES` marker, the absolute document
paths one per line.

The selection carries no policy hash: the conf is versioned with the
repository, so a configuration change is a code change that shows up in the
diff, and the stamp (`<DOCS_DIR>/.verified-at`) records only the verified
commit — it certifies "the citations matched the code at this commit", under
whichever configuration is checked out then. Adding, renaming or removing a
chapter is normal flow and never invalidates a stamp or hides a drift report.

A selected path containing a newline is a setup error: one path per argument
is the contract between the resolver and its consumers."""
import json
import os
import shlex
import sys

DEFAULT_REL = os.path.join("docs", "tools", "docs-workflow.conf")
KEYS = ("DOCS_DIR", "ATTRS", "ROOT_FILES", "EXT", "SKIPS", "REQUIRE_MERMAID", "REQUIRE_RENDER")
DOC_EXT = (".adoc", ".md")
BASE_SKIP = ["node_modules", "AGENTS.md", "CLAUDE.md"]


class ConfError(Exception):
    """A malformed or unsupported conf line, or a broken selection."""


def load(root):
    """Read the conf as data: returns `(values, path, error)` — a dict (empty
    when no file), the path consulted, and an error string for a malformed
    line or an unsupported key (consumers treat that as a setup failure)."""
    path = os.path.join(root, DEFAULT_REL)
    parsed = {}
    if not os.path.isfile(path):
        return parsed, path, None
    try:
        with open(path, encoding="utf-8", errors="ignore") as f:
            text = f.read()
    except OSError as e:
        return parsed, path, f"cannot read conf {path}: {e}"
    for lineno, line in enumerate(text.splitlines(), 1):
        s = line.lstrip()
        if not s.strip() or s.startswith("#"):
            continue
        nome, sep, valor = s.partition("=")
        if not sep or not _is_key(nome):
            return parsed, path, f"{path}:{lineno}: not a KEY=value assignment: {line}"
        if nome not in KEYS:
            return parsed, path, f"{path}:{lineno}: unsupported key: {nome} (supported: {', '.join(KEYS)})"
        if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in "\"'":
            valor = valor[1:-1]
        parsed[nome] = valor
    return parsed, path, None


def _pairs(values, key):
    """Space-separated plain words from a conf value."""
    try:
        out = shlex.split(values.get(key, ""))
    except ValueError as e:
        raise ConfError(f"{key}: {e}")
    return out


def _attr_map(values):
    """ATTRS as one canonical name -> path map. A name declared twice is a
    setup error, never a last-value-wins order effect: the citator and every
    consumer must see one answer for one conf file."""
    try:
        out = shlex.split(values.get("ATTRS", ""))
    except ValueError as e:
        raise ConfError(f"ATTRS: {e}")
    result = {}
    for item in out:
        if "=" not in item:
            raise ConfError(f"ATTRS: '{item}' is not a NAME=PATH pair")
        nome, _, valor = item.partition("=")
        nome = nome.lstrip("{").rstrip("}")
        if nome in result:
            raise ConfError(f"ATTRS: attribute name '{nome}' declared twice (one path per name; drop the dead entry)")
        result[nome] = valor
    return result


def resolve(root="."):
    """Return the one selection every consumer runs on (see the module
    docstring). The conf file is the only input besides `root`."""
    root = os.path.abspath(root)
    values, path, error = load(root)
    if error:
        raise ConfError(error)
    docs_dir = os.path.normpath(os.path.join(root, values.get("DOCS_DIR") or "docs"))
    skips = _pairs(values, "SKIPS")
    attrs = _attr_map(values)
    root_files = _pairs(values, "ROOT_FILES")
    files = sorted(_walk(root, [docs_dir], BASE_SKIP + skips))
    for f in files:
        if "\n" in f:
            raise ConfError(f"selected document path contains a newline: {f!r}")
    master = os.path.relpath(os.path.join(docs_dir, "README.adoc"), root)
    sel = {
        "conf": path,
        "root": root,
        "docsDir": os.path.relpath(docs_dir, root),
        "files": files,
        "attrs": attrs,
        "rootFiles": root_files,
        "skip": skips,
        "ext": values.get("EXT") or None,
        "master": master if os.path.isfile(os.path.join(root, master)) else None,
        "requireMermaid": "1" if values.get("REQUIRE_MERMAID") == "1" else "0",
        "requireRender": "1" if values.get("REQUIRE_RENDER") == "1" else "0",
    }
    return sel


def load_selection(path):
    """Read a selection JSON written by `resolve --json` (the handoff between
    the wrapper and its consumers): validated shape, never a re-read of the
    conf."""
    try:
        with open(path, encoding="utf-8") as f:
            sel = json.load(f)
    except OSError as e:
        raise ConfError(f"cannot read the selection file {path}: {e}")
    except ValueError:
        raise ConfError(f"{path} is not a selection JSON from dwconf.py resolve --json")
    if not isinstance(sel, dict) or any(k not in sel for k in ("root", "files", "docsDir")):
        raise ConfError(f"{path} is not a selection JSON from dwconf.py resolve --json")
    if not isinstance(sel.get("attrs", {}), dict):
        raise ConfError(f"{path} is not a selection JSON from dwconf.py resolve --json (attrs is not a name->path map)")
    return sel


def _walk(root, docs_dirs, skips):
    out = []
    for d in docs_dirs:
        if not os.path.isdir(d):
            continue
        for dirpath, _dirnames, filenames in os.walk(d):
            for fn in filenames:
                if not fn.endswith(DOC_EXT):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, fn), root)
                if not any(s in rel for s in skips):
                    out.append(rel)
    return list(dict.fromkeys(out))


def _is_key(s):
    if not s or not ("A" <= s[0] <= "Z" or s[0] == "_"):
        return False
    return all("A" <= c <= "Z" or c == "_" or c.isdigit() for c in s)


def _print(sel, mode):
    if mode == "all":
        root = sel["root"]
        out = [
            f"CONF={sel['conf']}",
            f"DOCS_DIR={os.path.join(root, sel['docsDir'])}",
            f"MASTER={os.path.join(root, sel['master']) if sel.get('master') else ''}",
            f"ADOCS={sum(1 for f in sel['files'] if f.endswith('.adoc'))}",
            f"REQUIRE_MERMAID={sel['requireMermaid']}",
            f"REQUIRE_RENDER={sel['requireRender']}",
            f"COUNT={len(sel['files'])}",
            "FILES",
        ]
        out += [f if os.path.isabs(f) else os.path.join(root, f) for f in sel["files"]]
        print("\n".join(out))
        return 0
    print("dwconf: --print expects all (or pass --json)", file=sys.stderr)
    return 2


def main(argv):
    if not argv[1:] or argv[1] not in ("resolve", "show"):
        print(
            "usage: python3 dwconf.py resolve --root R [--json | --print all]\n"
            "       python3 dwconf.py show --file SEL.json [--print all]",
            file=sys.stderr,
        )
        return 2
    cmd, args = argv[1], argv[2:]
    root, selfile, print_mode, json_mode = ".", None, None, False
    i = 0
    while i < len(args):
        a = args[i]
        if cmd == "resolve" and a == "--root":
            root = args[i + 1]
            i += 2
        elif cmd == "show" and a == "--file":
            selfile = args[i + 1]
            i += 2
        elif a == "--print":
            print_mode = args[i + 1]
            i += 2
        elif a == "--json" and cmd == "resolve":
            json_mode = True
            i += 1
        else:
            # No selector flag survives here: the old path and value overrides
            # are gone. An argument from an older command line is a setup
            # error, never a silently dropped flag.
            print(f"dwconf: unsupported argument: {a}", file=sys.stderr)
            return 2
    try:
        sel = load_selection(selfile) if cmd == "show" else resolve(root)
    except ConfError as e:
        print(f"dwconf: {e}", file=sys.stderr)
        return 2
    if json_mode and cmd == "resolve":
        print(json.dumps(sel))
        return 0
    if selfile is not None and cmd == "show" and print_mode is None:
        print_mode = "all"
    return _print(sel, print_mode)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
