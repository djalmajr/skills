#!/usr/bin/env python3
"""Check the `path:line` citations in a documentation tree.

Usage (run from anywhere; pass --root for a standalone run):

    python3 check-cites.py [--root DIR | --selection FILE] [--json]

The checker configuration file (`docs/tools/docs-workflow.conf`) is the one
source of configuration, read as data by `dwconf.py` with no path or value
override anywhere: its `ATTRS` supplies the document attributes, its
`ROOT_FILES` the extension-less names that count as paths, its `EXT` the
path-extension regex, its `SKIPS` the excluded substrings and its `DOCS_DIR`
the documentation directory. With `--selection FILE` (a selection JSON from
`dwconf.py resolve --json`, which is what verificar.sh resolves once and hands
to every consumer) the checker reads that frozen selection and never opens the
conf; standalone, it resolves once itself. A malformed conf line or an
unsupported key is a setup error (exit 2). Selector flags are gone: any
`--attr`-style argument on this command line is refused, so the tree this
checker reads cannot differ from the one the stamp certifies.

With no explicit selection, it walks the conf's `DOCS_DIR` (`docs` by
default) under the root and reads each `.adoc` and `.md` file, skipping
`AGENTS.md`, `CLAUDE.md`, anything under `node_modules`, and anything whose
root-relative path matches a skip.

It exits 1 when a citation points at a file that does not exist or at a line
outside the file, when a short form appears with no path to inherit from, or
when a banned pattern appears in the text. Otherwise it prints one line per
file with the count of citations it verified.

Citations are read inside backticks. Accepted forms:

* `path:NNN`, `path:NNN-MMM` and lists `path:NNN,MMM-MMM,KKK`. The path is
  relative to the root. It counts as a path when it ends in an extension
  (default `[A-Za-z][A-Za-z0-9_]{0,19}$`, set with the conf's EXT), is listed
  by ROOT_FILES, or is a file that exists. An unknown name that looks like a
  path but exists nowhere is a citation to a missing file and fails.
* `:NNN`, `:NNN-MMM` and short lists, and the prose "line N" / "lines N-M".
  They resolve against the last path cited before them inside the same
  `footnote:[...]` region, or, when the note cites no path, against the last
  path cited earlier in the file. A backticked span naming an existing file
  (no `:NNN`) becomes an antecedent inside a note too. Repeat the path
  whenever a note changes file: inheritance is what makes a silent switch
  wrong rather than visible.
  Prose "line N" counts only in an unambiguous citation context: inside a
  `footnote:[...]` note, or directly after a path cited earlier on the same
  line with no code span in between. Anywhere else — inside an inline code
  span, a listing block or a Markdown fence, or in prose that merely mentions
  a line number — it is text, not a citation, and is not checked.

As a safety net, every `path:NNN` occurrence outside a backticked span that was
already read (a stray backtick on the line shifts the pairing) is checked as a
long form too. The net uses a character boundary, so `src` inside a word such
as `sources:12` or `resource:8080` does not become a citation.

Document attributes (spelled `{NAME}` in the docs) are resolved before
checking, which keeps long paths short in the text. An attribute or path that
points at a sibling repository (`../other-repo`) whose directory is absent
next to the root is skipped, and the run prints how many citations were
skipped: those repos are checked only when cloned side by side.

Banned patterns: machine-local paths (`/Users/`, `/home/`) and numbered
requirement lists. Both leak the author's machine or internal work labels into
documentation meant for anyone.

With `--json`, the per-file lines are replaced by one JSON object on stdout:
`{"citations": [{"doc": ..., "path": ..., "ranges": ..., "status": ...,
"written": ...}], "problems": N, "skipped": N, "docs": N}`. Every citation the
run found is listed, with status `ok`, `missing` (file absent), `outside`
(range beyond the file), `skipped` (sibling repository absent) or `no-path` (a
short form with nothing to inherit; path is null). `written` is the path in
its original spelling when one was resolved (an attribute or a `./` prefix
keeps a spelling that differs from the resolved path); `check-drift.py` quotes
that spelling in its report. `docs` counts the document files read: a run that
read none checked no tree. The exit code is the same as without the flag, so
a consumer can read the JSON on 0 and on 1 alike.

Imported (not run) by `dwconvert.py`: `make_env` and `resolve_citations` are
the citator's resolution as ONE implementation — the conversion helper rewrites
short forms with these functions and never with an inheritance rule of its own.
Importing this module has no side effects; the CLI runs only as `__main__`.
"""
import argparse, bisect, json, os, re, sys

DIR = os.path.dirname(os.path.abspath(__file__))
if DIR not in sys.path:
    sys.path.insert(0, DIR)
import dwconf

DEFAULT_EXT = r"\.[A-Za-z][A-Za-z0-9_]{0,19}$"
PROIBIDO = [
    (re.compile(r"(?<![\w.-])(/home/|/Users/|C:\\Users\\)"), "machine-local path"),
    (re.compile(r"\b[A-Z]{2,}-[A-Z]{1,4}-\d{2,}\b"), "numbered internal rule list"),
]

CAMINHO = re.compile(r"^(?P<path>.+):(?P<ranges>\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)$")
CURTA = re.compile(r"^:(?P<ranges>\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)$")
LINHA_PROSA = re.compile(r"\blines? (\d+)(?:-(\d+))?\b")
LISTING = re.compile(r"^(-{4,}|\.{4,})\s*$")
FENCE = re.compile(r"^\s*(```|~~~)")
# Safety net. The boundary keeps a path-looking stem inside a larger token from
# starting the match mid-token; URLs are masked before the net runs, because in
# `http://host:8080/a/Health.java:1` the port is a legal net start otherwise.
REDENCA = re.compile(
    r"(?<![\w./\-])(?P<path>[\w.\-][\w./\-]*)?(?P<ext>\.[A-Za-z][\w]*)?"
    r":(?P<ranges>\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)"
)
URL = re.compile(r"(?i)https?://\S+")


def substitui(t, attrs):
    """Replace the attribute spellings and return (text, chunks), where each
    chunk is (new_start, orig_start, new_len, orig_len): the map that takes a
    position in the replaced text back to a position in the original."""
    if not attrs:
        return t, [(0, 0, len(t), len(t))]
    out, chunks = [], []
    novo = 0
    i = 0
    while True:
        melhor = None
        for nome, valor in attrs.items():
            k = t.find(nome, i)
            if k >= 0 and (melhor is None or k < melhor[0]):
                melhor = (k, nome, valor)
        if melhor is None:
            break
        k, nome, valor = melhor
        if k > i:
            out.append(t[i:k])
            chunks.append((novo, i, k - i, k - i))
            novo += k - i
        out.append(valor)
        chunks.append((novo, k, len(valor), len(nome)))
        novo += len(valor)
        i = k + len(nome)
    if i < len(t):
        out.append(t[i:])
        chunks.append((novo, i, len(t) - i, len(t) - i))
    if not chunks:
        chunks.append((0, 0, 0, 0))
    return "".join(out), chunks


def para_orig(chunks, p, fim=False):
    """Original offset of a position in the attribute-replaced text. A position
    strictly inside a replacement chunk maps to the attribute's original end:
    the spelling the document really wrote is the whole attribute."""
    for ns, osr, nl, ol in chunks:
        if p == ns:
            return osr
        if ns < p < ns + nl:
            return osr + ol if nl != ol else osr + (p - ns)
        if p == ns + nl and nl != ol:
            return osr + ol
    return chunks[-1][1] + chunks[-1][3]


def caminho_sem_linha(s, root, root_files):
    """True when a backticked span without :NNN is an existing file (a property
    name, route or JNDI entry must not become the path short forms inherit)."""
    return s in root_files or os.path.isfile(os.path.join(root, s))


def irmao_faltando(p, root):
    """True when the path points at a sibling repo that is not there."""
    return p.startswith("../") and not os.path.isdir(os.path.join(root, p.split("/")[1]))


def rede_aceita(p, ext, root, root_files):
    return bool(ext.search(p)) or p in root_files or os.path.isfile(os.path.join(root, p))


def notas_rodape(t):
    """Yield (start, end) of the content of each footnote:[...], nested brackets."""
    i = 0
    while True:
        j = t.find("footnote:[", i)
        if j < 0:
            return
        k = j + len("footnote:[")
        profundidade = 1
        while k < len(t) and profundidade:
            if t[k] == "[":
                profundidade += 1
            elif t[k] == "]":
                profundidade -= 1
            k += 1
        yield (j + len("footnote:["), k - 1)
        i = k


def make_env(sel):
    """The resolution environment of one selection: the citator's identity
    rules (root, attributes, root files, extension regex) as data, so the
    checker and the conversion helper resolve on the same one conf."""
    attrs = {}
    for nome, valor in sel.get("attrs", {}).items():
        attrs["{" + nome.lstrip("{").rstrip("}") + "}"] = valor
    return {
        "root": sel["root"],
        "attrs": attrs,
        "root_files": set(sel.get("rootFiles", [])),
        "ext": re.compile(sel.get("ext") or DEFAULT_EXT),
    }


def resolve_citations(original, env):
    """The one citation-resolution pass over one document's text. Returns
    `(tokens, aceitas, substituted, chunks)`: one dict per recognized citation
    token in position order, the spans already read (for the safety net), the
    attribute-substituted text and its position map. A token is
    `{kind: span|prosa, form: full|short|bare|prosa, alvo, ranges, written,
    path_written, in_note, orig_start?, orig_end?, no_path?}` where `alvo` is
    the path the token resolves to (None when there is nothing to inherit),
    `written` the path spelling of a full span, `path_written` the spelling of
    the ANTECEDENT the token inherits (for full: its own), and `orig_start` /
    `orig_end` the span-content offsets in the ORIGINAL text (short forms carry
    no attribute, so they rewrite in place). Consumers check ranges
    (`confere_faixas`) or rewrite short forms (`dwconvert.py expand`); neither
    grows an inheritance rule of its own."""
    t, CHUNKS = substitui(original, env["attrs"])
    root, raiz_sem_ext, com_ext = env["root"], env["root_files"], env["ext"]
    notas = list(notas_rodape(t))

    def nota_de(pos):
        """Start of the note that contains pos, or None."""
        for a, b in notas:
            if a <= pos < b:
                return a
        return None

    limites = [0]
    for i, ch in enumerate(t):
        if ch == "\n":
            limites.append(i + 1)

    def linha_de(pos):
        return bisect.bisect_right(limites, pos) - 1

    blocos = set()  # lines inside a listing block or a Markdown fence
    listing = fence = False
    for idx, ln in enumerate(t.split("\n")):
        if LISTING.match(ln):
            listing = not listing
        if FENCE.match(ln):
            fence = not fence
        if listing or fence:
            blocos.add(idx)

    tokens = [(m.start(1), "span", m.group(1), m.end(1))
              for m in re.finditer(r"`([^`\n]*)`", t)]
    tokens += [(m.start(), "prosa", f"{m.group(1)}-{m.group(2) or m.group(1)}", m.end())
               for m in LINHA_PROSA.finditer(t)]
    ultimo_caminho = None
    ultimo_written = None
    nota_atual = None
    ultimo_na_nota = None
    ultimo_caminho_pos = None
    aceitas = []
    out = []
    zonas_span = [(a, b) for a, tipo, s, b in tokens if tipo == "span"]

    def em_codigo(pos):
        return linha_de(pos) in blocos or any(a <= pos < b for a, b in zonas_span)

    def em_contexto_de_citacao(pos):
        """Prose 'line N' counts only inside a citation note, or directly after
        a path cited earlier on the same line with no code span in between."""
        if nota_de(pos) is not None:
            return True
        if ultimo_caminho_pos is None:
            return False
        if linha_de(ultimo_caminho_pos) != linha_de(pos):
            return False
        return not any(ultimo_caminho_pos < x < pos for x, _ in zonas_span)

    def escrita_de(pos, fim):
        """The original-text spelling of the substituted-text slice pos:fim."""
        return original[para_orig(CHUNKS, pos):para_orig(CHUNKS, fim, fim=True)]

    for pos, tipo, s, fim in sorted(tokens, key=lambda tok: tok[0]):
        nota = nota_de(pos)
        if nota != nota_atual:
            nota_atual, ultimo_na_nota = nota, None
        if tipo == "span":
            curta = CURTA.match(s)
            mm = None if curta else CAMINHO.match(s)
            if mm and not (com_ext.search(mm.group("path"))
                           or mm.group("path") in raiz_sem_ext
                           or os.path.isfile(os.path.join(root, mm.group("path")))
                           or irmao_faltando(mm.group("path"), root)):
                mm = None
            if mm:
                ultimo_caminho = ultimo_na_nota = mm.group("path")
                pi = mm.span("path")
                ultimo_written = escrita_de(pos + pi[0], pos + pi[1])
                ultimo_caminho_pos = fim
                aceitas.append((pos, fim))
                out.append({"kind": "span", "form": "full", "alvo": ultimo_caminho,
                            "ranges": mm.group("ranges"), "written": ultimo_written,
                            "path_written": ultimo_written, "in_note": nota is not None})
            elif curta:
                alvo = (ultimo_na_nota if nota is not None else None) or ultimo_caminho
                tok = {"kind": "span", "form": "short", "alvo": alvo,
                       "ranges": curta.group("ranges"), "written": None,
                       "path_written": ultimo_written, "in_note": nota is not None,
                       "orig_start": para_orig(CHUNKS, pos),
                       "orig_end": para_orig(CHUNKS, fim, fim=True)}
                if alvo is None:
                    tok["no_path"] = f"short form with no earlier path :{curta.group('ranges')}"
                out.append(tok)
            elif nota is not None and caminho_sem_linha(s, root, raiz_sem_ext):
                ultimo_na_nota = ultimo_caminho = s
                ultimo_written = escrita_de(pos, fim)
                ultimo_caminho_pos = fim
                out.append({"kind": "span", "form": "bare", "alvo": None, "ranges": None,
                            "written": None, "path_written": ultimo_written,
                            "in_note": nota is not None})
        else:
            if em_codigo(pos) or not em_contexto_de_citacao(pos):
                continue  # 'line N' outside a citation context is text, not a citation
            alvo = (ultimo_na_nota if nota is not None else None) or ultimo_caminho
            tok = {"kind": "prosa", "form": "prosa", "alvo": alvo, "ranges": s,
                   "written": None, "path_written": ultimo_written,
                   "in_note": nota is not None}
            if alvo is None:
                tok["no_path"] = f"'line {s}' with no earlier path"
            out.append(tok)
    return out, aceitas, t, CHUNKS


# --- checker state: set by main() only, never at import time ---------------------

AS_JSON = False
CITACOES = []
DOC_ATUAL = None
ROOT = None
puladas = 0
linhas_cache = {}


def registra(p, ranges, status, written=None):
    if AS_JSON:
        CITACOES.append({"doc": DOC_ATUAL, "path": p, "ranges": ranges, "status": status,
                         "written": written})


def fixa_ultima(written):
    if AS_JSON:
        CITACOES[-1]["written"] = written


def linhas(p):
    if p not in linhas_cache:
        with open(os.path.join(ROOT, p), errors="ignore") as f:
            linhas_cache[p] = sum(1 for _ in f)
    return linhas_cache[p]


def confere_faixas(p, ranges, errs):
    """Check the ranges of a citation already resolved to file p."""
    global puladas
    if irmao_faltando(p, ROOT):
        puladas += 1
        registra(p, ranges, "skipped")
        return False
    if not os.path.isfile(os.path.join(ROOT, p)):
        errs.append(f"missing file {p}")
        registra(p, ranges, "missing")
        return False
    n = linhas(p)
    tudo_ok = True
    for parte in ranges.split(","):
        a, _, b = parte.partition("-")
        a, b = int(a), int(b or a)
        if a < 1 or b > n or a > b:
            errs.append(f"outside file {p}:{a}-{b} (has {n} lines)")
            tudo_ok = False
    registra(p, ranges, "ok" if tudo_ok else "outside")
    return tudo_ok


def check_document(rel, original, env):
    """One document through the shared resolution pass: range-check every
    citation token, run the safety net over the spans it did not read, and
    scan for banned patterns. Returns (verified_ok_count, errors)."""
    global puladas
    tokens, aceitas, t, chunks = resolve_citations(original, env)
    ok, errs = 0, []
    for tok in tokens:
        if tok["form"] == "bare":
            continue  # an antecedent only: not a citation of its own
        alvo = tok["alvo"]
        if alvo is None:
            errs.append(tok["no_path"])
            registra(None, tok["ranges"], "no-path")
            continue
        if confere_faixas(alvo, tok["ranges"], errs):
            ok += 1
        fixa_ultima(tok["written"])
    # Safety net: a path:NNN outside a span already read (a stray backtick on
    # the line shifts the pairing) is checked as a long form too.
    t_rede = URL.sub(lambda m: " " * len(m.group()), t)  # mask URLs, same length
    for m in REDENCA.finditer(t_rede):
        p = (m.group("path") or "") + (m.group("ext") or "")
        if any(a <= m.start() < b for a, b in aceitas) or not rede_aceita(p, env["ext"], env["root"], env["root_files"]):
            continue
        if confere_faixas(p, m.group("ranges"), errs):
            ok += 1
        if AS_JSON:
            ri = m.span("ranges")
            fixa_ultima(original[para_orig(chunks, m.start()):para_orig(chunks, ri[0], fim=True)])
    for rx, nome in PROIBIDO:
        if rx.search(t):
            errs.append(nome)
    return ok, errs


def _root_from_argv(argv):
    for i, a in enumerate(argv):
        if a == "--root" and i + 1 < len(argv):
            return os.path.abspath(argv[i + 1])
    return os.path.abspath(".")


def main(argv=None):
    global AS_JSON, CITACOES, DOC_ATUAL, ROOT, puladas, linhas_cache
    if argv is None:
        argv = sys.argv[1:]
    parser = argparse.ArgumentParser(add_help=True)
    parser.add_argument("--root", default=".", help="directory paths are relative to")
    parser.add_argument("--selection", default=None, metavar="FILE",
                        help="selection JSON from dwconf.py resolve --json (the conf is not read then)")
    parser.add_argument("--json", action="store_true", dest="as_json",
                        help="print one JSON object listing every citation found (see the docstring)")
    CLI = parser.parse_args(argv)  # anything else (files, --attr, --docs, …) is refused here

    try:
        SEL = (
            dwconf.load_selection(CLI.selection)
            if CLI.selection
            else dwconf.resolve(_root_from_argv(argv))
        )
    except dwconf.ConfError as e:  # malformed conf or broken selection
        print(f"check-cites: {e}", file=sys.stderr)
        return 2

    AS_JSON = CLI.as_json
    CITACOES = []
    puladas = 0
    linhas_cache = {}
    ROOT = SEL["root"]
    env = make_env(SEL)
    files = SEL["files"]  # the filtered walk of the one resolved selection

    total_bad = 0
    for f in files:
        rel = os.path.relpath(f, ROOT) if os.path.isabs(f) else f
        DOC_ATUAL = rel
        with open(f if os.path.isabs(f) else os.path.join(ROOT, f), encoding="utf-8", newline="") as handle:
            original = handle.read()
        ok, errs = check_document(rel, original, env)
        total_bad += len(errs)
        if not AS_JSON:
            print(f"{rel}: {ok} ok, {len(errs)} problems" + (f" -> {errs[:5]}" if errs else ""))
    if AS_JSON:
        print(json.dumps({"citations": CITACOES, "problems": total_bad, "skipped": puladas,
                          "docs": len(files)}))
    elif puladas:
        print(f"warning: {puladas} citations not checked (sibling repository absent)")
    return 1 if total_bad else 0


if __name__ == "__main__":
    sys.exit(main())
