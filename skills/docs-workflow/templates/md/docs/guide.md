# Order System — Writing guide

These are the writing rules for this documentation. They start as a copy of the
`docs-workflow` skill's project-neutral guide; extend them here with this
project's own attributes, chapter list, and check command. The rules that do
not depend on the project (chapter model, citation discipline, secrets,
diagrams, style, how to extend the docs) live once in the skill, at
`references/writing-guide.md` of the installed skill, and are not restated
here.

## Project-specific settings

Path shortcuts used in citations are the prefixes `{src}` and `{res}`, resolved
by the checkers from `ATTRS` in `tools/docs-workflow.conf` and listed in
`README.md`. Markdown footnotes carry no note-scoped path inheritance: a short
colon-and-number form falls back to the last path cited earlier in the file, so
repeat the path whenever a note changes file. Run the checks from the project
root:

```sh
sh docs/tools/verificar.sh
```

When the documentation gains a second repository of its own, declare a sibling
prefix and add the matching `NAME=PATH` pair to `ATTRS` in
`tools/docs-workflow.conf`.
