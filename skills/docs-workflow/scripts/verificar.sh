#!/bin/sh
# Run the documentation lint over one repository. Usage (from the project root):
#
#   sh <skill>/scripts/verificar.sh [--root DIR] [--stamp]
#                                  [--require-mermaid] [--require-render]
#
# Configuration comes from one file and one place: <root>/docs/tools/
# docs-workflow.conf, read as DATA by dwconf.py — never sourced, so linting an
# inspected checkout cannot execute its bytes. There is no path or value
# override on any command line or environment: the file the resolver reads is
# decided by --root alone. The wrapper resolves the selection ONCE into a
# temporary JSON and hands that file to every consumer (the citation checker,
# the structure lint, the Mermaid checker, the render step and the stamp); no
# consumer re-reads the conf, so nothing can disagree about which tree was
# checked. Supported conf keys: DOCS_DIR, ATTRS, ROOT_FILES, EXT, SKIPS,
# REQUIRE_MERMAID, REQUIRE_RENDER; an unknown key or a malformed line is a
# setup failure (exit 2).
#
# Gate (nonzero exit on failure): the resolved selection holds at least one
# document (a gate that read no tree certifies nothing), every citation
# resolves (check-cites.py), the structure, indexes and Markdown anchors are
# coherent and AsciiDoc files and reference shapes exist (check-lint.mjs —
# AsciiDoc anchor ids are decided by the renderer, not re-derived here), every
# Mermaid diagram parses (check-mermaid.mjs — a parse error fails; only a
# missing parser, exit 2, is a warning, and under --require-mermaid it fails
# too; any other status is a checker failure in every mode), and the AsciiDoc
# master of the selected documentation directory renders with Asciidoctor
# --verbose --failure-level WARN when it exists (any render warning fails the
# gate; a missing Asciidoctor is a warning, under --require-render a failure).
# A tree holding AsciiDoc without the README.adoc master cannot render: under
# --require-render that fails the gate; a Markdown-only tree has no render
# step at all, and REQUIRE_RENDER there vacuously passes with a warning — a
# CI setup shared between a Markdown tree and an AsciiDoc one must not fail
# on the tree that simply has nothing to render.
#
# With --stamp, a passing run records the verified commit (the SHA, the file's
# only line) in <DOCS_DIR>/.verified-at, the baseline check-drift.py reads.
# The stamp certifies that the citations matched the code at that commit, not
# that a particular gate ran: --require-mermaid and --require-render (and the
# REQUIRE_* conf keys) decide what a run accepts and never change what the
# stamp records, and the conf is versioned with the repository, so a policy
# change is a code change visible in the diff. Adding, renaming or removing a
# chapter never invalidates it. Without the flag nothing is written, so a CI
# lint keeps the tree clean.
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=.
STAMP=0
FLAG_MERMAID=0
FLAG_RENDER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT=$2; shift 2 ;;
    --stamp) STAMP=1; shift ;;
    --require-mermaid) FLAG_MERMAID=1; shift ;;
    --require-render) FLAG_RENDER=1; shift ;;
    *) echo "usage: sh verificar.sh [--root DIR] [--stamp] [--require-mermaid] [--require-render]" >&2; exit 2 ;;
  esac
done

# One resolver pass: the selection JSON is the only configuration any consumer
# sees. The scalar view is a rendering of that same JSON, so the wrapper parses
# no JSON and reads no conf of its own.
SELFILE=$(mktemp "${TMPDIR:-/tmp}/dwconf-selection.XXXXXX")
VIEWFILE=$(mktemp "${TMPDIR:-/tmp}/dwconf-view.XXXXXX")
trap 'rm -f "$SELFILE" "$VIEWFILE"' EXIT
python3 "$DIR/dwconf.py" resolve --root "$ROOT" --json > "$SELFILE"
python3 "$DIR/dwconf.py" show --file "$SELFILE" --print all > "$VIEWFILE"
DOCS_DIR="" MASTER="" ADOCS=0 REQUIRE_MERMAID=0 REQUIRE_RENDER=0 COUNT=0
IN_FILES=0
while IFS= read -r ln || [ -n "$ln" ]; do
  if [ "$IN_FILES" = 1 ]; then set -- "$@" "$ln"; continue; fi
  if [ "$ln" = "FILES" ]; then IN_FILES=1; continue; fi
  case $ln in
    DOCS_DIR=*) DOCS_DIR=${ln#DOCS_DIR=} ;;
    MASTER=*) MASTER=${ln#MASTER=} ;;
    ADOCS=*) ADOCS=${ln#ADOCS=} ;;
    REQUIRE_MERMAID=*) REQUIRE_MERMAID=${ln#REQUIRE_MERMAID=} ;;
    REQUIRE_RENDER=*) REQUIRE_RENDER=${ln#REQUIRE_RENDER=} ;;
    COUNT=*) COUNT=${ln#COUNT=} ;;
  esac
done < "$VIEWFILE"
if [ "$FLAG_MERMAID" = 1 ]; then REQUIRE_MERMAID=1; fi
if [ "$FLAG_RENDER" = 1 ]; then REQUIRE_RENDER=1; fi

if [ "$COUNT" = 0 ]; then
  echo "no documents found under $DOCS_DIR (check DOCS_DIR in $ROOT/docs/tools/docs-workflow.conf): refusing to certify an unread tree" >&2
  exit 1
fi

python3 "$DIR/check-cites.py" --selection "$SELFILE"
node "$DIR/check-lint.mjs" --selection "$SELFILE"

# One selected file per argument: a path with spaces (or glob characters)
# reaches the checker whole, because the list came from the resolver, not a
# word-split scalar. Mermaid dependencies load by explicit path from the
# node_modules beside this script, never from the inspected checkout.
MERMAID_EXIT=0
node "$DIR/check-mermaid.mjs" --root "$ROOT" "$@" || MERMAID_EXIT=$?
if [ "$MERMAID_EXIT" = 1 ]; then
  echo "mermaid check failed: fix the diagrams above" >&2
  exit 1
fi
if [ "$MERMAID_EXIT" = 2 ]; then
  if [ "$REQUIRE_MERMAID" = 1 ]; then
    echo "mermaid check is required (--require-mermaid) but unavailable (exit 2): install its dependencies in the directory holding this script (it carries a package.json), e.g. npm install --no-audit --no-fund --prefix ." >&2
    exit 1
  fi
  echo "mermaid check skipped (exit 2): install its dependencies in the directory holding this script (it carries a package.json), or pass --require-mermaid to fail instead" >&2
elif [ "$MERMAID_EXIT" != 0 ]; then
  # Only the missing parser (exit 2) may warn: any other status — a crash, a
  # signal, an unexpected code — means the diagrams were not verified.
  echo "mermaid checker failed with status $MERMAID_EXIT: the gate cannot certify unchecked diagrams" >&2
  exit 1
fi

# Render gate: the master of the selected documentation directory (the one
# directory the selection verifies), so no verified directory is left
# unrendered. Asciidoctor with --verbose --failure-level WARN turns every
# renderer warning — an unclosed block, an unbalanced macro, a missing include
# — into a failed gate. A macro the renderer leaves literal (no warning) is
# caught by the structure lint's unclosed-footnote detector instead; the
# renderer does not warn for an unresolved xref target, so AsciiDoc anchor
# validity sits with the review round, not this gate. An AsciiDoc tree without
# the README.adoc master cannot render at all: requiring the render there is
# a gate failure; requiring it in a Markdown-only tree passes vacuously with a
# warning (shared CI setups must not fail on the tree that has nothing to
# render).
if [ -n "$MASTER" ]; then
  if command -v asciidoctor >/dev/null 2>&1; then
    if ! asciidoctor --verbose --failure-level WARN -o /dev/null "$MASTER"; then
      echo "asciidoctor render failed: fix the warnings above" >&2
      exit 1
    fi
  elif [ "$REQUIRE_RENDER" = 1 ]; then
    echo "render step is required (--require-render) but asciidoctor is not installed" >&2
    exit 1
  else
    echo "render skipped: asciidoctor not installed (pass --require-render to make the render a gate)" >&2
  fi
elif [ "$ADOCS" != 0 ]; then
  if [ "$REQUIRE_RENDER" = 1 ]; then
    echo "render is required but the selected tree holds $ADOCS AsciiDoc files with no master at $DOCS_DIR/README.adoc: nothing can render; add the master document (it includes the parts) or drop REQUIRE_RENDER" >&2
    exit 1
  fi
  echo "render skipped: no AsciiDoc master at $DOCS_DIR/README.adoc" >&2
else
  if [ "$REQUIRE_RENDER" = 1 ]; then
    echo "warning: REQUIRE_RENDER set on a Markdown-only tree: the requirement passes vacuously (remove REQUIRE_RENDER from a Markdown-only setup, or convert the tree to AsciiDoc)" >&2
  fi
  echo "render does not apply: the selected tree holds no AsciiDoc" >&2
fi

if [ "$STAMP" = 1 ]; then
  SHA=$(git -C "$ROOT" rev-parse HEAD) || { echo "documentation ok; stamp not written (not a git repository)" >&2; exit 1; }
  printf '%s\n' "$SHA" > "$DOCS_DIR/.verified-at"
fi
echo "documentation ok"
