#!/usr/bin/env python3
"""Conversion helper for --mode=convert: prove the move between formats, convert nothing.

Usage (run from anywhere):

    python3 dwconvert.py attrs       --root DIR
    python3 dwconvert.py expand      --file F[.adoc] [--out G] [--root DIR]
    python3 dwconvert.py snapshot    --root DIR [--out F.json]
    python3 dwconvert.py verify      --root DIR --snapshot F.json

`--mode=convert` moves a documentation tree between AsciiDoc and Markdown
without changing what it says. The prose conversion is the toolchain's job
(Asciidoctor's DocBook output and `pandoc`; references/convert.md holds the
recipe); this script does only the mechanical half, and `verify` proves
exactly two things — with the checkers that guard the tree every day — and
claims nothing more:

* the RESOLVED citation set: what `check-cites.py --json` reports for the
  tree (the count and the `path:ranges` pairs every citation resolves to),
  identical to the recorded snapshot. Resolved, so `{src}` shortcuts and
  short `:NNN` forms compare at what they name, not at their spelling; a
  lost, added or redirected citation is a failed conversion, never a note in
  the delivery text. The resolution runs through `check-cites.py` itself:
  one citator, never a second one;
* the daily gate: `verificar.sh` runs over the DESTINATION tree with
  `--require-mermaid --require-render` — the policy the CI templates in
  `templates/ci/` publish — and must be green: the citation checker, the
  structure lint (indexes, references, Markdown anchors), the Mermaid parser
  and the render step decide, and a parser or renderer the CI would miss is a
  failed conversion, not a warning the local run gets to hide. The
  conversion inherits that verdict, never a private approximation of it.

Everything else about the move is INVENTORY, not proof. `snapshot` records
the explicit anchors and the internal links (keyed by the WRITING document
and the normalized destination, `(origin, destination)` counted per pair —
through `check-lint.mjs --inventory`, the lint's own reader, the same skips
and the same slug rules the gate judges by: a link shared by the index and a
chapter keeps one entry per origin, so removing one origin's copy shows as
removed), the title of every document that has one — the AsciiDoc `=
doctitle` from the lint's reader, and each Markdown title the `meta.title`
pandoc itself produces with the same filter the conversion recipe runs
(`pandoc -f gfm -t json --lua-filter templates/pandoc-md-title.lua`, read
here): one decision, one place, so the inventory cannot disagree with the
conversion about what a title is. A tree holding Markdown without `pandoc`
on PATH reports `titles: not inventoried (pandoc missing)` instead of the
zero a regex of ours would fake — and the Mermaid block contents through
`check-mermaid.mjs --dump`, the checker's own extraction (node is required
for both). `verify` prints the inventories side by side and marks every
difference a human-review item: a title the toolchain dropped, an anchor it
dropped, a re-pointed cross-reference or a diagram that stopped being a
fence is shown as removed/added for the reviewer to repair or to accept —
the proof does not fail on it, because the gate already decides whether the
destination tree is coherent on its own, and no second parser here knows
better. So: exit 0 when the citation set is identical and the strict gate is
green, with inventory differences printed; exit 1 when the citations diverge
or the gate fails (including a missing Mermaid parser or Asciidoctor under
the CI policy); exit 2 on a setup error (no conf, unreadable file, missing
snapshot, node missing).

`expand` rewrites the short `` `:125` `` forms inside AsciiDoc footnote
regions to the full path they inherit at that point in the note, because
Markdown footnotes have no note-scoped inheritance and a carried-over short
form would silently resolve against the wrong file. The inheritance is the
CHECKER's, imported from `check-cites.py` as one implementation (never a
second citator): the same antecedents qualify (a line-less path only when
it names an existing file or a ROOT_FILES name; `status:200` never), and
the same spellings are written back (attributes kept as the document wrote
them, since the target tree resolves them from the same conf). It is a
mechanical, text-only expansion.

`attrs` prints the document attributes of the project conf as asciidoctor
arguments, so a conversion resolves `{NAME}` shortcuts exactly as the checkers
do without anyone retyping (or leaking) the paths.

The Markdown -> AsciiDoc title step is not here: it is `templates/
pandoc-md-title.lua`, a pandoc Lua filter the recipe passes with
`--lua-filter`, and pandoc decides what is a title. Over the AST its own GFM
reader built, the filter promotes the leading, unique `# T` to the metadata
title — the `= T` doctitle, emphasis, code and links preserved, a leading
anchor `<a id=…></a>` or comment a transparent prefix that does not block
the promotion — and moves the other headings up one level; with another
level-1 heading anywhere (a later `#`, a Setext heading, an ATX indented
1-3 spaces), prose before the first heading, or no heading, it changes
nothing: every heading becomes a section at its own level (`#` -> `==`,
`##` -> `===`), and the `titles:` inventory line is what shows a title the
conversion dropped to the reviewer. The same filter decides the Markdown
titles OF THE INVENTORY (see `markdown_titles` below): the inventory reads
pandoc's own `meta.title`, so it can never claim a title the conversion
would not recognize. No heading syntax is parsed by this script, and no
regex of ours decides what a heading is: the reader that produced the AST is
the only reader, so the conversion can never disagree with pandoc about the
document's shape.
"""
import argparse, importlib.util, json, os, shutil, subprocess, sys, textwrap

DIR = os.path.dirname(os.path.abspath(__file__))
if DIR not in sys.path:
    sys.path.insert(0, DIR)
import dwconf


def _import(name, fname):
    """Load a sibling checker as a module (the hyphenated filenames are not
    importable by path): the ONE implementation of a mechanism, in-process."""
    spec = importlib.util.spec_from_file_location(name, os.path.join(DIR, fname))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


check_cites = _import("check_cites", "check-cites.py")

# --- the Markdown titles of the inventory ---------------------------------------
# One decision, one place: what a Markdown document's title is belongs to
# pandoc — the same reader the conversion runs over the file, with the same
# filter (templates/pandoc-md-title.lua) the recipe passes with --lua-filter.
# A line regex of ours cannot see the GFM heading shapes that filter promotes
# (a Setext H1, an ATX indented 1-3 spaces), so the lint's reader decides the
# AsciiDoc titles only and this reads pandoc's own meta.title for every `.md`:
# the inventory cannot disagree with the conversion about what a title is.
# Titles stay out of verify's approval criteria either way — the inventory is
# a diff for review, never a second proof.

TITLE_FILTER = os.path.join(DIR, "..", "templates", "pandoc-md-title.lua")
TITLES_UNINVENTORIED = "not inventoried (pandoc missing)"


def _inline_text(inlines):
    """Display text of pandoc's own inlines: a serialization of the meta the
    filter set (or a GFM YAML title), never a parse of heading syntax — the
    decision was pandoc's, this only spells it out for the inventory line.
    Each shape is read the way pandoc's JSON emits it: Code and RawInline
    carry the pair [attr, text], Link and Image the triple [attr, inlines,
    [url, title]] whose text is the visible inlines, and Math carries its
    InlineMath/DisplayMath tag beside the text."""
    out = []
    for el in inlines:
        t = el.get("t")
        if t == "Str":
            out.append(el["c"])
        elif t in ("Space", "SoftLineBreak", "LineBreak", "HardLine"):
            out.append(" ")
        elif t == "Emph":
            out.append("*" + _inline_text(el.get("c", [])) + "*")
        elif t == "Strong":
            out.append("**" + _inline_text(el.get("c", [])) + "**")
        elif t == "Strikeout":
            out.append("~~" + _inline_text(el.get("c", [])) + "~~")
        elif t == "Code":
            # Code.c is the pair [attr, text] pandoc emits.
            pair = el.get("c")
            text = pair[1] if isinstance(pair, list) and len(pair) > 1 and isinstance(pair[1], str) else ""
            out.append("`" + text + "`")
        elif t == "Math":
            # Math.c is [tag, text]: the InlineMath/DisplayMath tag beside the formula.
            pair = el.get("c")
            tag = pair[0].get("t") if isinstance(pair, list) and pair and isinstance(pair[0], dict) else ""
            text = pair[1] if isinstance(pair, list) and len(pair) > 1 and isinstance(pair[1], str) else ""
            out.append("$$" + text + "$$" if tag == "DisplayMath" else "$" + text + "$")
        elif t == "RawInline":
            # RawInline.c is the pair [format, text]: raw HTML is not visible
            # text, so it contributes nothing to the title.
            continue
        elif t in ("Link", "Image"):
            # Link/Image.c is the triple [attr, inlines, [url, title]]: the
            # text comes from the visible inlines, the url from the target.
            triple = el.get("c")
            triple = triple if isinstance(triple, list) else []
            inner = triple[1] if len(triple) > 1 and isinstance(triple[1], list) else []
            target = triple[2] if len(triple) > 2 and isinstance(triple[2], list) else []
            url = target[0] if target and isinstance(target[0], str) else ""
            out.append(("[" if t == "Link" else "![") + _inline_text(inner) + "](" + url + ")")
        else:
            # Any other inline pandoc produced: keep the inlines it carries,
            # in order — the flat list shape or the nested container shape —
            # and skip anything else rather than guess at a shape this reader
            # did not emit.
            for key in ("c", "d"):
                v = el.get(key)
                if not isinstance(v, list):
                    continue
                if v and all(isinstance(x, dict) for x in v):
                    out.append(_inline_text(v))
                    continue
                for child in v:
                    if isinstance(child, list) and child and all(isinstance(y, dict) for y in child):
                        out.append(_inline_text(child))
    return "".join(out)


def _meta_title_text(meta):
    """The title text pandoc's meta carries for one document, or None when it
    carries none. The filter sets MetaInlines (a GFM YAML `title:` reads as
    the same shape); any other shape is a toolchain surprise to refuse, not a
    value to guess at."""
    if "title" not in meta:
        return None
    v = meta["title"]
    t = v.get("t")
    if t == "MetaInlines":
        return _inline_text(v.get("c", []))
    if t == "MetaString":
        return v.get("c", "")
    die(f"meta.title of unexpected shape {t!r}: the title inventory reads the MetaInlines/MetaString pandoc itself emits")


def markdown_titles(root, abs_files, lint_titles):
    """The `titles` inventory for this tree. The lint's reader decides the
    AsciiDoc `= doctitle`s (the AsciiDoc side stays as it is); every `.md`
    title is pandoc's own `meta.title` over the AST its GFM reader built, with
    the same filter the conversion recipe runs. A tree with no Markdown keeps
    the lint's view untouched; a tree WITH Markdown and no pandoc on PATH
    reports TITLES_UNINVENTORIED instead of the zero a regex of ours would
    fake. A document pandoc gives no title is absent from the map — the
    conversion would not promote it either."""
    md_files = [f for f in abs_files if f.lower().endswith(".md")]
    if not md_files:
        return lint_titles
    pandoc = shutil.which("pandoc")
    if not pandoc:
        return TITLES_UNINVENTORIED
    if not os.path.exists(TITLE_FILTER):
        die(f"the title filter is missing: {TITLE_FILTER} (the conversion recipe and the title inventory read the same one)")
    titles = dict(lint_titles)
    for f in md_files:
        r = subprocess.run(
            [pandoc, "-f", "gfm", "-t", "json", "--lua-filter", TITLE_FILTER, f],
            capture_output=True,
        )
        if r.returncode != 0:
            die(f"pandoc failed reading {f} for the title inventory ({r.returncode}): {r.stderr.decode(errors='ignore').strip()}")
        try:
            meta = json.loads(r.stdout.decode(errors="utf-8")).get("meta", {})
        except (json.JSONDecodeError, UnicodeDecodeError) as e:
            die(f"pandoc printed no usable JSON for {f}: {e}")
        text = _meta_title_text(meta)
        key = os.path.splitext(os.path.relpath(f, root))[0]
        if text:
            titles[key] = text
        else:
            titles.pop(key, None)
    return titles

parser = argparse.ArgumentParser(prog="dwconvert.py")
sub = parser.add_subparsers(dest="cmd", required=True)

pa = sub.add_parser("attrs", help="asciidoctor -a arguments for the conf's document attributes")
pa.add_argument("--root", default=".")
pe = sub.add_parser("expand", help="expand short `:NNN` forms inside AsciiDoc footnotes")
pe.add_argument("--file", required=True)
pe.add_argument("--out", default=None, help="where to write (default: stdout)")
pe.add_argument("--root", default=".", help="project root the conf and the cited files resolve against")
ps = sub.add_parser("snapshot", help="record the resolved citation set, the anchor/link inventory and the Mermaid blocks")
ps.add_argument("--root", default=".")
ps.add_argument("--out", default=None, help="where to write the JSON (default: stdout)")
pv = sub.add_parser("verify", help="fail unless a tree matches a recorded snapshot's citations and passes the gate")
pv.add_argument("--root", default=".")
pv.add_argument("--snapshot", required=True)
args = parser.parse_args()


def die(msg):
    print(f"dwconvert: {msg}", file=sys.stderr)
    sys.exit(2)


# --- the citation snapshot and the navigation/diagram inventory ------------------

def snapshot_of(root):
    """(citations JSON from check-cites on the project conf, the anchor/link/
    title inventory from check-lint --inventory, Mermaid blocks from the
    checker's own --dump). The snapshot's PROOF fields are `count` and `set`;
    `anchors`, `links`, `titles` and `mermaid` are the inventory verify prints
    side by side for the human review — every reader here is the checker's
    own, never a second one that could drift from the gate."""
    root = os.path.abspath(root)
    r = subprocess.run(
        [sys.executable, os.path.join(DIR, "check-cites.py"), "--root", root, "--json"],
        capture_output=True,
    )
    out = r.stdout.decode(errors="ignore")
    if r.returncode not in (0, 1):  # 1 is citations failing to resolve: a usable snapshot to compare
        die(f"check-cites.py failed ({r.returncode}): {r.stderr.decode(errors='ignore').strip()}")
    cites = json.loads(out)
    sel = dwconf.resolve(root)
    node = shutil.which("node")
    if not node:
        die("node is required: anchors and links come from check-lint.mjs --inventory and Mermaid blocks from check-mermaid.mjs --dump, the checkers' own readers")
    lint = subprocess.run(
        [node, os.path.join(DIR, "check-lint.mjs"), "--inventory", "--root", root],
        capture_output=True,
    )
    if lint.returncode != 0:
        die(f"check-lint.mjs --inventory failed ({lint.returncode}): {(lint.stderr or lint.stdout).decode(errors='ignore').strip()}")
    inventory = json.loads(lint.stdout.decode(errors="utf-8"))
    abs_files = [f if os.path.isabs(f) else os.path.join(root, f) for f in sel["files"]]
    m = subprocess.run(
        [node, os.path.join(DIR, "check-mermaid.mjs"), "--dump", "--root", root] + abs_files,
        capture_output=True,
    )
    if m.returncode != 0:
        die(f"check-mermaid.mjs --dump failed ({m.returncode}): {(m.stderr or m.stdout).decode(errors='ignore').strip()}")
    diagrams = json.loads(m.stdout.decode(errors="utf-8"))
    keys_list = sorted(f"{c['path']}:{c['ranges']}" for c in cites["citations"] if c["status"] == "ok")
    return {
        "count": len(keys_list),
        "set": keys_list,
        "mermaid": [d["body"].strip() for d in diagrams],
        "problems": cites["problems"],
        "skipped": cites["skipped"],
        "anchors": inventory["anchors"],
        "links": inventory["links"],
        "titles": markdown_titles(root, abs_files, inventory["titles"]),
    }


def normalized_blocks(snapshot):
    """Diagram contents compared as the prose tool may reflow them: dedented,
    edges and labels intact, line order kept."""
    out = []
    for b in snapshot["mermaid"]:
        lines = [ln.rstrip() for ln in textwrap.dedent(b).splitlines()]
        while lines and not lines[0].strip():
            lines.pop(0)
        while lines and not lines[-1].strip():
            lines.pop()
        out.append("\n".join(lines))
    return out


if args.cmd == "attrs":
    sel = dwconf.resolve(args.root)
    print(" ".join(f"-a {k}={v}" for k, v in sorted(sel["attrs"].items())))
    sys.exit(0)

if args.cmd == "snapshot":
    snap = snapshot_of(args.root)
    payload = json.dumps(snap, indent=1)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(payload + "\n")
        if isinstance(snap["titles"], str):
            print(
                f"snapshot: {snap['count']} citations, {len(snap['mermaid'])} diagrams, "
                f"{len(snap['anchors'])} anchors, {len(snap['links'])} links recorded in {args.out} — titles: {snap['titles']}"
            )
        else:
            print(
                f"snapshot: {snap['count']} citations, {len(snap['mermaid'])} diagrams, "
                f"{len(snap['anchors'])} anchors, {len(snap['links'])} links, "
                f"{len(snap['titles'])} titles recorded in {args.out}"
            )
    else:
        print(payload)
    sys.exit(0)

if args.cmd == "verify":
    try:
        before = json.load(open(args.snapshot, encoding="utf-8"))
    except OSError as e:
        die(f"cannot read snapshot {args.snapshot}: {e}")
    after = snapshot_of(args.root)
    lost = sorted(set(before["set"]) - set(after["set"]))
    gained = sorted(set(after["set"]) - set(before["set"]))
    problems = []
    if lost:
        problems.append("lost citations: " + ", ".join(lost))
    if gained:
        problems.append("new citations: " + ", ".join(gained))
    if before["count"] != after["count"]:
        problems.append(f"count changed: {before['count']} -> {after['count']}")
    # The strict gate over the destination tree is the second proof: the
    # daily lint, citation check, diagram parse and render decide whether the
    # converted tree is coherent, and verify applies the SAME policy the CI
    # templates publish (--require-mermaid --require-render), so a parser or
    # renderer absent from the machine cannot turn the local proof green
    # while the daily CI job would fail on the very tree. The conversion
    # inherits that verdict, never a private approximation of it.
    gate = subprocess.run(
        ["sh", os.path.join(DIR, "verificar.sh"), "--root", os.path.abspath(args.root), "--require-mermaid", "--require-render"],
        capture_output=True,
    )
    if gate.returncode != 0:
        problems.append(
            "gate failed: verificar.sh exited "
            f"{gate.returncode} over the destination tree (--require-mermaid --require-render, the CI policy of templates/ci/; "
            "a missing Mermaid parser is installed with `npm install` in the directory holding the scripts, a missing Asciidoctor with your package manager)"
        )
    if problems:
        print("convert verify: FAILED")
        for p_ in problems:
            print(f"  {p_}")
        if gate.returncode != 0:
            for ln in (gate.stdout + gate.stderr).decode(errors="ignore").strip().splitlines():
                print(f"    gate: {ln}")
        sys.exit(1)
    # The inventories, side by side. Differences are review items: a title
    # the toolchain dropped, an anchor it dropped or a re-pointed link is
    # REAL damage to fix (or a deliberate change to accept) — it just is not
    # something a second parser gets to certify, only the reviewer and the
    # gate do. Links carry their writing document, so a destination another
    # document still points at does not hide one origin's removal.
    b_di, a_di = normalized_blocks(before), normalized_blocks(after)
    diffs = []
    b_an, a_an = set(before.get("anchors", [])), set(after.get("anchors", []))
    if b_an != a_an:
        removed, added = sorted(b_an - a_an), sorted(a_an - b_an)
        diffs.append(
            f"anchors: {len(b_an)} -> {len(a_an)}"
            + "".join(f"; removed: {x}" for x in removed)
            + "".join(f"; added: {x}" for x in added)
        )
    b_ti, a_ti = before.get("titles", {}), after.get("titles", {})
    if isinstance(b_ti, str) or isinstance(a_ti, str):
        # At least one side could not decide the Markdown titles (no pandoc on
        # PATH): the dimension is shown as it stands, never as a zero a regex
        # of ours would fake, and no removed/added detail is claimed across the
        # two shapes. The same marker on both sides is no difference.
        if b_ti != a_ti:
            b_desc = b_ti if isinstance(b_ti, str) else f"{len(b_ti)} titles"
            a_desc = a_ti if isinstance(a_ti, str) else f"{len(a_ti)} titles"
            diffs.append(f"titles: {b_desc} -> {a_desc}")
    elif b_ti != a_ti:
        ti = sorted(f"; removed: {k} ({b_ti[k]})" for k in set(b_ti) - set(a_ti))
        ti += sorted(f"; added: {k} ({a_ti[k]})" for k in set(a_ti) - set(b_ti))
        ti += sorted(f"; changed: {k}: {b_ti[k]!r} -> {a_ti[k]!r}" for k in set(b_ti) & set(a_ti) if b_ti[k] != a_ti[k])
        diffs.append(f"titles: {len(b_ti)} -> {len(a_ti)}" + "".join(ti))
    b_lk, a_lk = before.get("links", {}), after.get("links", {})
    if b_lk != a_lk:
        lk = sorted(f"; removed: {k}" for k in set(b_lk) - set(a_lk))
        lk += sorted(f"; added: {k}" for k in set(a_lk) - set(b_lk))
        lk += sorted(f"; count: {k} {b_lk[k]} -> {a_lk[k]}" for k in set(b_lk) & set(a_lk) if b_lk[k] != a_lk[k])
        diffs.append(f"links: {len(b_lk)} -> {len(a_lk)}" + "".join(lk))
    if sorted(b_di) != sorted(a_di):
        diffs.append(
            f"diagrams: {len(b_di)} -> {len(a_di)}"
            + "".join(f"; removed: {b!r}" for b in b_di if b not in a_di)
            + "".join(f"; added: {a!r}" for a in a_di if a not in b_di)
        )
    print(f"convert verify: ok — {after['count']} citations, same resolved set; strict gate green over the destination tree (--require-mermaid --require-render, the CI policy)")
    if diffs:
        print("inventory differs — human review items, not proved by this run:")
        for d_ in diffs:
            print(f"  {d_}")
    else:
        if isinstance(a_ti, str):
            # Both sides carried the not-inventoried marker: the marker is
            # never counted as titles, and the line says so instead of
            # claiming an identical inventory over a dimension that was
            # never compared (titles compare only when both sides were
            # inventoried).
            print(
                f"titles: {a_ti} — the dimension was not compared; "
                f"no difference on the dimensions compared: {len(set(after['anchors']))} anchors, "
                f"{len(a_lk)} links, {len(a_di)} diagrams"
            )
        else:
            print(
                f"inventory identical: {len(set(after['anchors']))} anchors, {len(a_lk)} links, "
                f"{len(a_ti)} titles, {len(a_di)} diagrams"
            )
    sys.exit(0)

# --- expand: short forms inside footnote regions --------------------------------
# The antecedent rules are imported from check-cites.py (resolve_citations),
# never re-implemented here: one citator decides what a short form inherits,
# whether a checker reads the document or the converter rewrites it.


def expand(text, env):
    """Rewrite each short `` `:NNN` `` inside a footnote to the path the note
    inherited for it, exactly as the checker resolves it, keeping the spelling
    the document used (attributes and all)."""
    tokens = check_cites.resolve_citations(text, env)[0]
    edits = [
        (tok["orig_start"], tok["orig_end"], f"{tok['path_written']}:{tok['ranges']}")
        for tok in tokens
        if tok["form"] == "short" and tok["alvo"] is not None and tok["in_note"] and tok["path_written"] is not None
    ]
    for start, stop, new in sorted(edits, key=lambda e: e[0], reverse=True):
        text = text[:start] + new + text[stop:]
    return text


try:
    src = open(args.file, encoding="utf-8").read()
except OSError as e:
    die(f"cannot read {args.file}: {e}")
try:
    sel = dwconf.resolve(args.root)
except dwconf.ConfError as e:
    die(str(e))
done = expand(src, check_cites.make_env(sel))
if args.out:
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(done)
    print(f"expand: {args.file} -> {args.out}", file=sys.stderr)
else:
    sys.stdout.write(done)
