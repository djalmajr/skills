# Output toolchain for the client proposal

The deliverable format is a project parameter, asked at closing (see the Prompting table). The AsciiDoc source (`.adoc`) stays the editable master; the send artifact is a build output, never edited by hand, and the regeneration command is documented in a comment inside the document.

| Format | Toolchain | Notes |
|---|---|---|
| `.docx` (Word) | `asciidoctor -b docbook proposal.adoc` + `pandoc -f docbook -t docx -o proposal.docx` | Tables survive the chain (verified in the webstore pilot). Mermaid blocks do not render in Word: hide them with the conditional attribute `ifndef::no-mermaid[]` and let the fallback table (schedule, totals) take over — build with `-a no-mermaid`. |
| Markdown + mermaid | edit directly | The reference visualization ships as mermaid blocks. |
| AsciiDoc | edit directly | Master source; renders through asciidoctor. |
| PDF / HTML | asciidoctor (`-b pdf` / `-b html5`) or the docx chain | Depends on the toolchain available in the project. |

Rules:

- One master source; artifacts are builds of it.
- In a build that cannot render a block, hide it with a conditional attribute and provide a fallback (usually a table), so information never disappears.
- Document the regeneration command inside the document (comment in the `.adoc`).
- The client document itself stays free of toolchain noise: no parameter lists the client does not need (see the closing rules in `SKILL.md`).

## Build gotchas (asciidoctor → docbook → pandoc → docx)

- A table total row ending with an extra pipe (`|*19.620*|`) creates a ghost cell and asciidoctor errors with "dropping cells from incomplete row"; always end the line at the last content character.
- Replacing a table with a nested list: remove the orphan opening marker (`[options="header"]` + `|===")`, or the table swallows the following content.
- Nesting by indentation (spaces) flattens in this chain; use `*`, `**`, `***` markers, which nest robustly.
- `pandoc -t plain` flattens levels, but the docx preserves them — verify nesting via gfm, not plain.