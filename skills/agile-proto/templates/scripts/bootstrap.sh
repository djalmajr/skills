#!/usr/bin/env bash
# Copies the proto glue (z-proto, scenes, Figma) and injects the canonical
# HTM UI @theme block from THEMING.md — so the proto tracks HTM UI
# evolution without a frozen copy inside this skill.
set -euo pipefail

DEST="${1:?pass the target directory, e.g. <planning-root>/<initiative>/proto}"
SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
# Each prototype pins HTM UI and z-proto to the commit that is current when it
# is created, so a later push to those repositories never changes the code an
# existing prototype runs. A new prototype still starts from the latest commit.
# Set HTM_UI_REF or Z_PROTO_REF to a commit to choose another version.
resolve_ref() {
  local ref
  ref="$(git ls-remote "https://github.com/$1.git" refs/heads/main 2>/dev/null | cut -f1)"
  if [[ ! "$ref" =~ ^[0-9a-f]{40}$ ]]; then
    echo "error: could not resolve the current commit of $1; set $2 to a commit SHA" >&2
    exit 1
  fi
  printf '%s' "$ref"
}
HTM_UI_REF="${HTM_UI_REF:-$(resolve_ref djalmajr/htm-ui HTM_UI_REF)}"
Z_PROTO_REF="${Z_PROTO_REF:-$(resolve_ref djalmajr/z-proto Z_PROTO_REF)}"
for ref in "$HTM_UI_REF" "$Z_PROTO_REF"; do
  [[ "$ref" =~ ^[0-9a-f]{7,40}$ ]] || { echo "error: not a commit SHA: $ref" >&2; exit 1; }
done
# The theme comes from the same pinned commit as the components.
THEMING_URL="https://cdn.jsdelivr.net/gh/djalmajr/htm-ui@$HTM_UI_REF/THEMING.md"

mkdir -p "$DEST/routes"
cp "$SKILL_DIR/index.html" "$SKILL_DIR/index.css" "$SKILL_DIR/index.js" "$DEST/"
cp "$SKILL_DIR/routes/home.js" "$DEST/routes/"

export DEST THEMING_URL HTM_UI_REF Z_PROTO_REF
python3 - <<'PY'
import os, pathlib, re, sys, urllib.request

dest = pathlib.Path(os.environ["DEST"])
url = os.environ["THEMING_URL"]
html_path = dest / "index.html"
html = html_path.read_text(encoding="utf-8")
# Write the pins before anything that can stop early, so index.html never keeps
# a {{...}} placeholder.
html = html.replace("{{HTM_UI_REF}}", os.environ["HTM_UI_REF"])
html = html.replace("{{Z_PROTO_REF}}", os.environ["Z_PROTO_REF"])
html_path.write_text(html, encoding="utf-8")
print(f"Pinned HTM UI at {os.environ['HTM_UI_REF']} and z-proto at {os.environ['Z_PROTO_REF']}")

try:
    with urllib.request.urlopen(url, timeout=20) as response:
        theming = response.read().decode("utf-8")
except Exception as error:
    sys.stderr.write(
        f"warning: could not download {url} ({error}).\n"
        "Paste the <style type=\"text/tailwindcss\"> block from the HTM UI THEMING.md "
        "between the htm-ui-theme markers in index.html.\n"
    )
    sys.exit(0)

block = None
for fence in re.finditer(r"```html\n(.*?)```", theming, flags=re.S):
    body = fence.group(1)
    if "@theme inline" in body and "@custom-variant dark" in body:
        style = re.search(
            r'<style type="text/tailwindcss">.*?</style>',
            body,
            flags=re.S,
        )
        if style:
            block = style.group(0)
            break
if not block:
    sys.stderr.write(
        f"warning: {url} has no HTML fence with @theme inline.\n"
        "Paste the canonical block from the HTM UI THEMING.md into index.html.\n"
    )
    sys.exit(0)
updated, count = re.subn(
    r"<!-- htm-ui-theme:start -->.*?<!-- htm-ui-theme:end -->",
    "<!-- htm-ui-theme:start -->\n    " + block + "\n    <!-- htm-ui-theme:end -->",
    html,
    count=1,
    flags=re.S,
)
if count != 1:
    sys.stderr.write("warning: htm-ui-theme markers missing in index.html.\n")
    sys.exit(0)

html_path.write_text(updated, encoding="utf-8")
print(f"HTM UI theme injected from {url}")
PY
