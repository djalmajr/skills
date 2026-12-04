#!/usr/bin/env python3
"""Report the doc citations whose cited code drifted between the stamp and HEAD.

Usage (run from anywhere; pass --root or cd to the repository root):

    python3 check-drift.py [--root DIR] [--stamp FILE] [--selection FILE]

`--mode=update` tool. `verificar.sh --stamp` records the verified commit (the
SHA, and nothing else) in `<DOCS_DIR>/.verified-at`; this script answers
"what has the code changed under the docs since that moment". The selection is
the one the resolver returns from the single configuration file: pass
`--selection FILE` (what verificar.sh resolves once and hands around) or let
this script resolve once itself and hand the same JSON to the citation checker
it spawns. Nothing re-reads or re-interprets the configuration twice, and no
command-line flag overrides a value: an argument the tool does not know is a
setup error. The report always runs against the SHA the stamp holds, whatever
the current configuration is: the conf is versioned with the repository, so a
policy change is a code change visible in the diff, and flipping a policy
never blocks the drift report — it never sends the user to restamp without a
report. Adding, renaming or removing a chapter changes nothing about the stamp
either, and never hides this report. The conf file is itself treated as cited
by every citation (its ATTRS and EXT decide what path each citation resolves
to): when the diff shows the conf itself changed between the stamp and HEAD,
every citation appears as `config changed` and the review of all of them is
mandatory before the stamp moves — a redirected citation must not be able to
hide behind "no drift".

This tool only reports; it never edits a document. For each citation it
decides, from `git diff -M STAMP..HEAD`, and prints, grouped by chapter (the
doc file that cites), one entry per citation:

* the cited file was deleted -> `removed`; renamed -> `renamed` (with the new
  path);
* the cited file was modified -> `changed` when the citation's own lines were
  touched (a range that overlaps a changed hunk, or has lines inserted inside
  it). A file that merely changed elsewhere does NOT list its intact
  citations;
* the cited content survived intact at new line numbers -> `moved?`, with the
  probable new numbers — a hypothesis from the diff, not a verdict;
* when the configuration file changed between the stamp and HEAD, EVERY
  citation additionally gets a `config changed` entry (alongside its normal
  classification): the conf is treated as cited by every citation, so a
  redirect like `ATTRS src=a` -> `src=b` cannot surface as "no drift". The
  entry shows the cited lines at HEAD under the CURRENT configuration — the
  file the citation resolves to today, which may not be the file it named at
  the stamp. A `skipped` citation (sibling repository absent) is no exception:
  the conf decides whether it is checked and against which file, so it joins
  the review with the skip reason stated, never hidden behind "no drift".
  When NO citation resolves under the changed conf (zero targets), the change
  is still reported — `config changed: 0 citations affected` — and still
  exits 1: the status is read from the conf's diff, never from the count of
  today's citations.
* every `changed`, `moved?` and `renamed` entry quotes, below it, the cited
  lines as they read at the stamp, the lines at HEAD under the number WRITTEN
  in the document (`at head written`), and, for `moved?`, the lines at HEAD
  under the mapped candidate numbers (`at head candidate`) (up to 120
  characters each). Read the claim and the code at HEAD before editing: the
  stamp and candidate texts reading the same only shows the content shifted —
  it does NOT prove the written number is wrong. A citation added or already
  renumbered in the same change that moved the code must NOT be shifted again.

The flow the report serves: read the report, review and edit the chapters (by
hand: text and numbers), then run the lint with `--stamp`. Do not run this
detector again between editing and stamping — the report is always relative to
the stamp, and after the edit the stamp is what moves.

Citation paths are normalized to the git-relative key before the diff is
consulted (`./x` and `dir/../x` name the file `x`); the report keeps the
spelling the document wrote. A file added after the stamp produces nothing
(the docs are already newer there).

Exit 0 with no drift and no moved citations AND no configuration change, 1 with
drift to review (moved citations count: restamping over them leaves the text
pointing somewhere else), 2 on a setup error (no stamp, stamp is not a commit,
no git repository, empty configured tree). A configuration change is never a
setup error here: the stamp certifies the commit, not the configuration. And a
configuration change is never invisible: the conf's own diff decides the exit
and the `config changed` report, not the number of citations resolving today —
a tree where every citation has already gone still lists the conf change with
`0 citations affected` and exits 1, because the configuration edit itself is
the change the next stamp must be reviewed against.
"""
import argparse, json, os, re, subprocess, sys, tempfile

DIR = os.path.dirname(os.path.abspath(__file__))
if DIR not in sys.path:
    sys.path.insert(0, DIR)
import dwconf

parser = argparse.ArgumentParser(add_help=True)
parser.add_argument("--root", default=".")
parser.add_argument("--stamp", default=None, metavar="FILE")
parser.add_argument("--selection", default=None, metavar="FILE",
                    help="selection JSON from dwconf.py resolve --json (the conf is not read then)")
args = parser.parse_args()

try:
    if args.selection:
        SEL = dwconf.load_selection(args.selection)
        SELFILE = args.selection
    else:
        SEL = dwconf.resolve(args.root)
        fd, SELFILE = tempfile.mkstemp(prefix="dw-drift-selection.", suffix=".json")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(SEL, fh)
        import atexit

        atexit.register(lambda: os.path.exists(SELFILE) and os.unlink(SELFILE))
except dwconf.ConfError as e:
    print(f"check-drift: {e}", file=sys.stderr)
    sys.exit(2)

ROOT = SEL["root"]
CONF_PATH = SEL["conf"]
STAMP_FILE = args.stamp or os.path.join(SEL["root"], SEL["docsDir"], ".verified-at")


def die(msg):
    print(f"check-drift: {msg}", file=sys.stderr)
    sys.exit(2)


def git(*cmd, check=True):
    r = subprocess.run(["git", "-C", ROOT, *cmd], capture_output=True)
    if check and r.returncode != 0:
        die(f"git {' '.join(cmd)} failed: {r.stderr.decode(errors='ignore').strip()}")
    return r.stdout.decode(errors="ignore")


if not os.path.isfile(STAMP_FILE):
    die(f"no stamp at {STAMP_FILE}: run the lint with --stamp first")
with open(STAMP_FILE) as f:
    linhas_carimbo = [ln.strip() for ln in f.read().splitlines()]
stamp = linhas_carimbo[0] if linhas_carimbo else ""
if not stamp:
    die(f"stamp file {STAMP_FILE} is empty")
if not SEL["files"]:
    die(f"the configured documentation tree holds no documents (DOCS_DIR from {CONF_PATH})")
# The first line is the verified commit and the whole identity of the stamp;
# later lines are inert (a stamp written by an older verificar.sh carries a
# `selection <hash>` second line). The report runs against the SHA whatever
# the current configuration is.
git("rev-parse", "--git-dir")
git("cat-file", "-e", f"{stamp}^{{commit}}")

# Load the citation list through the shared parser (on the frozen selection,
# never a fresh conf read) before any early exit: a run that read no documents
# checked no tree, and that is a setup error even when HEAD still equals the
# stamp (which would otherwise print a false "no drift").
r = subprocess.run(
    [sys.executable, os.path.join(DIR, "check-cites.py"), "--root", ROOT, "--json",
     "--selection", SELFILE],
    capture_output=True,
)
if r.returncode not in (0, 1):  # 0 and 1 both carry the JSON: problems are the report's product
    die(f"check-cites.py failed: {r.stderr.decode(errors='ignore').strip()}")
relatorio = json.loads(r.stdout)
cites = relatorio["citations"]
if not relatorio.get("docs"):
    die(f"the configured documentation tree holds no documents (DOCS_DIR from {CONF_PATH})")

head = git("rev-parse", "HEAD").strip()
if head == stamp:
    print(f"no drift: documentation verified at HEAD ({head[:12]})")
    sys.exit(0)


def chave(p):
    """The git-relative key of a citation path; sibling paths keep their form."""
    return p if p.startswith("../") else os.path.normpath(p)


# --- what changed between stamp and HEAD, per file ---

deleted, renamed, modified, added = set(), {}, set(), set()
raw = git("diff", "-M", "--name-status", "-z", stamp, head).split("\0")
i = 0
while i < len(raw) and raw[i]:
    status, path = raw[i], raw[i + 1]
    i += 2
    kind = status[0]
    if kind in "RC":
        renamed[path] = raw[i]
        i += 1
        if kind == "C":
            added.add(raw[i - 1])
    elif kind == "D":
        deleted.add(path)
    elif kind == "A":
        added.add(path)
    elif kind == "M" or kind == "T":
        modified.add(path)

at_stamp = set(git("ls-tree", "-r", "--name-only", "-z", stamp).split("\0")) - {""}

# --- the configuration file is cited by every citation -------------------------
# The conf resolves what path each citation means (ATTRS, EXT, ROOT_FILES,
# DOCS_DIR). If it changed between the stamp and HEAD, every citation resolved
# at the stamp may now name a different file, and a report that classified
# ranges under the NEW configuration alone would call the redirect "no drift".
# So the conf counts as a cited file of every citation: when the diff touches
# it, every citation is listed as `config changed` with the cited lines under
# the CURRENT configuration, and the review of all of them is mandatory before
# the stamp moves (references/update.md).
CONF_KEY = os.path.relpath(CONF_PATH, ROOT).replace(os.sep, "/")
conf_mudou = (
    CONF_KEY in modified
    or CONF_KEY in deleted
    or CONF_KEY in added
    or CONF_KEY in renamed
    or CONF_KEY in set(renamed.values())
)

hunk_cache = {}
HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def hunks(path):
    if path not in hunk_cache:
        out = git("diff", "-U0", "--no-color", stamp, head, "--", path)
        hunk_cache[path] = [
            (int(m[1]), int(m.group(2) or 1), int(m.group(4) or 1))
            for m in (HUNK.match(line) for line in out.splitlines())
            if m
        ]  # (old_start, old_len, new_len)
    return hunk_cache[path]


def parts(ranges):
    out = []
    for parte in ranges.split(","):
        a, _, b = parte.partition("-")
        out.append((int(a), int(b or a)))
    return out


def touches(h, x, y):
    """Did old-side hunk h=(a,b,d) alter old range [x,y]?"""
    a, b, d = h
    if b == 0:
        return x <= a < y  # insertion inside the range changes what the range is
    return a <= y and x <= a + b - 1


def shift(hs, x):
    """New position of untouched old line x."""
    return x + sum(d - b for (a, b, d) in hs if a < x)


def fmt_novo(hs, ranges):
    out = []
    for (x, y) in parts(ranges):
        nx, ny = shift(hs, x), shift(hs, y)
        out.append(f"{nx}" if x == y else f"{nx}-{ny}")
    return ",".join(out)


# --- the cited lines, at the stamp and at HEAD ---

BLOB_CACHE = {}
LIMITE = 120


def texto(rev, path, ranges):
    """The cited lines of `path` as they read at `rev`, one string, capped at
    LIMITE characters; None when the file is not in that tree."""
    chave_blob = (rev, path)
    if chave_blob not in BLOB_CACHE:
        r = subprocess.run(["git", "-C", ROOT, "show", f"{rev}:{path}"], capture_output=True)
        BLOB_CACHE[chave_blob] = (
            r.stdout.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n").split("\n")
            if r.returncode == 0
            else None
        )
    blob = BLOB_CACHE[chave_blob]
    if blob is None:
        return None
    colhidas = []
    for (x, y) in parts(ranges):
        for n in range(x, y + 1):
            if 1 <= n <= len(blob):
                colhidas.append(blob[n - 1].strip())
    t = " | ".join(colhidas)
    return (t[: LIMITE - 1] + "…") if len(t) > LIMITE else t


# --- classify every citation ---


def diagnostico(c, path):
    base = f"{path}:{c['ranges']}"
    if path != c["path"]:  # the document wrote the path in an equivalent form
        base += f" (written as '{c['path']}:{c['ranges']}')"
    return base


groups = {}
moved = []


def aponta(doc, kind, what, rev_textos):
    groups.setdefault(doc, []).append((kind, what, rev_textos))


skipped = [c for c in cites if c["status"] == "skipped"]
for c in cites:
    raw_path, doc, ranges = c["path"], c["doc"], c["ranges"]
    if raw_path is None:
        continue
    if c["status"] == "skipped":
        # A skipped citation (sibling repository absent) is resolved by the
        # conf too: a conf change can make it checked again or point it
        # somewhere else, so under conf_mudou it must join the review, with
        # the skip reason stated — never hide behind "no drift".
        if conf_mudou:
            aponta(doc, "config changed",
                   f"{raw_path}:{ranges} (skipped: sibling repository absent, resolved by the conf)",
                   [])
        continue
    path = chave(raw_path)
    diag = diagnostico(c, path)
    if conf_mudou:  # the file that resolves this citation changed since the stamp
        aponta(doc, "config changed", diag, [("at head", texto(head, path, ranges))])
    if path in renamed:
        aponta(doc, "renamed", f"{path}:{ranges} -> {renamed[path]}",
               [("at stamp", texto(stamp, path, ranges)), ("at head written", texto(head, renamed[path], ranges))])
    elif path in deleted:
        aponta(doc, "removed", f"{path}:{ranges} (file deleted)",
               [("at stamp", texto(stamp, path, ranges))])
    elif c["status"] == "missing" and path not in at_stamp:
        aponta(doc, "broken", f"{path}:{ranges} (no such file in the tree)", [])
    elif c["status"] == "missing" and path in at_stamp and path not in added:
        aponta(doc, "removed", f"{path}:{ranges} (file deleted)",
               [("at stamp", texto(stamp, path, ranges))])
    elif path in modified:
        hs = hunks(path)
        if any(touches(h, x, y) for h in hs for (x, y) in parts(ranges)):
            aponta(doc, "changed", diag,
                   [("at stamp", texto(stamp, path, ranges)), ("at head written", texto(head, path, ranges))])
        else:
            novo = fmt_novo(hs, ranges)
            if novo != ranges:
                moved.append(diag)
                aponta(doc, "moved?", f"{diag} -> {novo} (hypothesis)",
                       [("at stamp", texto(stamp, path, ranges)),
                        ("at head written", texto(head, path, ranges)),
                        ("at head candidate", texto(head, path, novo))])
    elif c["status"] == "outside":
        aponta(doc, "broken", f"{path}:{ranges} (range beyond the file)", [])

n = sum(1 for v in groups.values() for kind, _, _ in v
        if kind not in ("moved?", "config changed"))
nconf = sum(1 for v in groups.values() for kind, _, _ in v if kind == "config changed")
for doc in sorted(groups):
    print(f"{doc}:")
    for kind, what, textos in groups[doc]:
        print(f"  {kind:<8} {what}")
        for etiqueta, t in textos:
            if t is not None:
                print(f"      {etiqueta}: {t}")
if n:
    print(f"drift: {n} citations in {len(groups)} chapters ({stamp[:12]}..{head[:12]})")
if conf_mudou:
    if nconf:
        print(f"config changed: {nconf} citations listed above — the file that resolves them "
              f"({CONF_KEY}) changed in {stamp[:12]}..{head[:12]}, so every citation counts as cited "
              f"by it: review each one against the lines shown under the current configuration "
              f"before restamping (references/update.md)")
    else:
        # The status comes from the conf's own diff, never from how many
        # citations happen to resolve today: a tree whose citations are all
        # gone can still hide a redirected or gutted configuration, and the
        # review of that change is exactly what the report exists to force.
        print(f"config changed: 0 citations affected — the file that resolves citations "
              f"({CONF_KEY}) changed in {stamp[:12]}..{head[:12]} while no citation resolves under it: "
              f"review the configuration itself before restamping (references/update.md)")
if skipped:
    print(f"skipped: {len(skipped)} citations not checked (sibling repository absent: listed here, "
          f"checked only when the sibling is cloned next to the root)")
if moved:
    print(f"possible stale numbers: {len(moved)} citations whose content survived at shifted numbers. "
          f"The mapping is a hypothesis, not a verdict: for each, read the claim and the code at HEAD at the "
          f"WRITTEN number ('at head written') before editing — identical texts at the stamp and the candidate "
          f"do NOT prove the written number is wrong. Renumber only what no longer holds; then sh verificar.sh "
          f"--stamp; do not run this detector again between the edit and the stamp (the report is relative to "
          f"the stamp) ({stamp[:12]}..{head[:12]})")
if n or moved or conf_mudou:
    sys.exit(1)
print(f"no drift: no cited range changed ({stamp[:12]}..{head[:12]})")
sys.exit(0)
