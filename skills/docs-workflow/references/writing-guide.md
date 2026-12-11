# Writing guide (project-neutral)

Rules for writing documentation of an existing system from its code. Copy this
file into the target as `docs/guide.adoc` (or `.md`) and extend it with the
project's own attributes, chapter list, and check command. It states what to
write and how; `review-checklist.md` states what a reviewer checks.

## What the documentation is

A book for someone arriving at the project. A reader opens a chapter and
understands *why* that part exists, *how* it works in practice, and *which
rules* hold, through one concrete example. It is not an inventory of rules and
not a file index.

Code and external references live in footnotes (or in a reference list, in
Markdown). The main text must read without them. The exception is `adr/`: a
decision record is read with its evidence next to the claim, so citations there
sit inline, in the text and in the points-of-application list.

## Chapter model

1. **Motivation.** The problem this part solves, in the language of the people
   who use it. Link to the previous chapter where it helps.
2. **Who takes part.** Roles and what each one does.
3. **Concepts.** Short tables that translate code terms into practical meaning
   ("status in the system | what it means for the user").
4. **One end-to-end example.** A story with names and numbers, passing through
   every step. Rules appear inside the story, at the moment they apply, with
   the reason. Tell the example straight: do not warn the reader that names are
   illustrative. Names may be invented; rules and flows may not — the example
   uses only what the system supports today, confirmed in the code, and no
   flow the platform cannot sustain.
5. **Rules outside the example**, in prose or short explained lists.
6. **Strange code**, in a warning block: where the code is odd, dead, or
   self-contradictory, record the fact with its `file:line` evidence. Do not
   invent a "requirements vs code" section when there is no requirements
   repository; do not write "planned changes" — this book describes today.
7. **Frequently asked questions** from the user's or the newcomer's point of
   view ("what happens if…?").

Developer chapters follow the same model, with the example being the real path
of one request or one code change. Operations chapters explain why each step
exists and what each command outputs.

## Sources, in order of precedence

1. The code. It decides how the system behaves today.
2. This documentation.

What you could not confirm in the code stays out of the chapter. Where the code
is the only source and it looks wrong, say so in the warning block with the
evidence — the reader needs the fact, not the apology.

## Citations

One footnote per important claim, not per sentence. Each citation must be
right on both counts: the file exists, and those lines sustain the sentence.
You opened and read them.

- Code: `path/to/File.java:120-131`, paths relative to the project root, with
  the per-project shortcuts the guide declares (AsciiDoc attributes such as
  `{be}` for a long package root, or a fixed prefix table for Markdown).
- Sibling repositories: a relative path (`../frontend/src/...`) declared as an
  attribute. When the sibling is not cloned next to the root, the checker skips
  those citations and reports how many it skipped: check them by hand in that
  case.
- Outside-world claims (what the vendor is, the law, the third-party product,
  the technology in the stack) cite the official source, with the URL you
  opened and confirmed says what you claim. Inside an AsciiDoc footnote, write
  the URL bare: a linked form (`https://…[text]`) closes the footnote early with
  its `]` and the rest leaks into the body.
- Short forms (`:125`, `:120-131`, "line 120") inherit the last path cited
  before them in the same note. Repeat the path whenever a note changes file;
  inheritance is what turns a silent switch into a wrong citation, so the rule
  is: when in doubt, write the path again.

## Secrets and machine-local noise

Config files hold passwords and tokens. Cite the *name* of the variable or the
file, never the value. Environment addresses (hosts, IPs) appear only in
operations chapters. No real people's names. No absolute machine paths. No
internal work labels (task codes, batch ids, slice names) in the final text.

## Diagrams

Use Mermaid inside chapters: it renders on the forge, it stays text next to the
prose, and the checker parses it. One sentence before the diagram says what it
shows; the diagram sits where it helps.

- AsciiDoc: the `[mermaid]` block with `----` delimiters, never
  `[source,mermaid]`. Markdown: a ```` ```mermaid ```` fence.
- Types: `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`,
  `classDiagram`. About 15 nodes maximum; split anything bigger.
- Labels with accents, parentheses, slashes or colons go in quotes. Do not use
  `;` inside a `sequenceDiagram` message: Mermaid reads it as a separator and
  the diagram breaks.
- A state diagram reflects the code: states come from the enum, transitions
  from the services that change the status, both cited in the sentence that
  introduces the diagram.

## Style

Short sentences, active voice, the user's language unless they ask for another or the project documents a language rule, which wins. Explain an acronym at
its first use. Code identifiers in backticks. A glob inside code needs
protection (`+{be}/rest/**+` in AsciiDoc) or the renderer turns it into bold.
Every paragraph, list item, definition term, and table cell sits on one line,
with no manual wrapping; a formatter that joins wrapped lines belongs in the
project's tools, since pasted text arrives wrapped.

No screen narration ("the user clicks X and sees Y"): the reader is not looking
at the screen. A sentence about the interface earns its place only when it
states a business rule ("only a holder of the edit permission changes the
contract") or explains something the reader needs to understand the system.

## Extending the docs

- **New chapter:** pick the part and the number by reading order; renumber the
  neighbors when needed and fix the part index. Add the anchor and title, follow
  the model, add new business terms to the glossary chapter. Update the part
  descriptions in the master document and the index.
- **Code change:** citations age with the code. When a rule changes, update the
  chapter that explains it and run the checks in the same change; a citation
  outside the file points at the text that stayed behind.
- **Parallel work with agents:** split by chapter, one owner per file. The brief
  points at this guide and forbids editing outside the owned files. When results
  arrive, read the code behind a sample of footnotes: the checks prove the line
  exists, not that it sustains the sentence.
