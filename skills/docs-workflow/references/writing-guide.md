# Writing guide (project-neutral)

Writing rules for documenting an existing system from its code. Copy into the
target as `docs/guide.adoc` (or `.md`); extend with the project's attributes,
chapter list, and check command. This file says what to write and how;
`review-checklist.md` says what a reviewer checks.

## What the documentation is

A book for someone arriving at the project: per chapter, *why* that part
exists, *how* it works in practice, *which rules* hold, through one concrete
example. Not a rule inventory, not a file index.

Code/external references live in footnotes (or a reference list in Markdown);
the main text reads without them. Sole exception: `adr/` — evidence beside
the claim, citations inline in text and points-of-application list.

## Chapter model

1. **Motivation.** The problem, in its users' language. Link back where useful.
2. **Who takes part.** Roles and what each does.
3. **Concepts.** Short tables translating code terms into practical meaning
   ("status in the system | what it means for the user").
4. **One end-to-end example.** Story with names/numbers through every step;
   rules inside it, at the moment they apply, with reasons. Tell it straight —
   never warn that names are illustrative. Names may be invented; rules/flows
   may not: only what the system supports today, confirmed in code, no flow
   the platform cannot sustain.
5. **Rules outside the example**, prose or short explained lists.
6. **Strange code**, warning block: odd/dead/self-contradictory code with
   `file:line` evidence. No invented "requirements vs code" section without a
   requirements repo; no "planned changes" — this book describes today.
7. **FAQs** from the user's/newcomer's viewpoint ("what happens if…?").

Developer chapters: same model, example = one real request's or code
change's path. Operations: why each step exists, what each command outputs.

## Sources, in order of precedence

1. The code — decides today's behavior.
2. This documentation.

Unconfirmed-in-code material stays out. Code-only-and-looks-wrong: say so in
the warning block, with evidence — the fact, not an apology.

## Citations

One footnote per important claim, not per sentence. Each must be right twice:
file exists, and those lines sustain the sentence. You opened and read them.

- Code: `path/to/File.java:120-131`, root-relative, with the guide's declared
  shortcuts (AsciiDoc attributes like `{be}`, or a Markdown prefix table).
- Sibling repos: relative path (`../frontend/src/...`) declared as attribute.
  Sibling not cloned beside the root → checker skips + reports the count;
  check those by hand then.
- Outside-world claims (vendor, law, third-party product, stack technology):
  official source, URL opened and confirmed to say what you claim. In an
  AsciiDoc footnote write the URL bare: a linked form (`https://…[text]`)
  closes the footnote early at its `]` and the rest leaks into the body.
- Short forms (`:125`, `:120-131`, "line 120") inherit the last path cited
  before them in the same note. Repeat the path on any file change —
  inheritance turns a silent switch into a wrong citation: when in doubt,
  write the path again.

## Secrets and machine-local noise

Cite variable/file *names*, never values (config holds passwords/tokens).
Hosts/IPs only in operations chapters. No real people's names, absolute
machine paths, or internal work labels (task codes, batch ids, slice names)
in final text.

## Diagrams

Mermaid in chapters: renders on the forge, stays text beside prose, checker
parses it. One sentence before says what it shows; it sits where it helps.

- AsciiDoc: `[mermaid]` with `----`, never `[source,mermaid]`. Markdown:
  ```` ```mermaid ```` fence.
- Types: `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`,
  `classDiagram`. ~15 nodes max; split bigger.
- Quote labels with accents, parentheses, slashes, colons. No `;` in
  `sequenceDiagram` messages: Mermaid reads it as a separator; diagram breaks.
- State diagrams reflect code: states from the enum, transitions from the
  services changing status, both cited in the introducing sentence.

## Style

Short sentences, active voice, user's language unless asked or a documented
project rule wins. Explain acronyms at first use; identifiers in backticks.
Protect a glob in code (`+{be}/rest/**+` in AsciiDoc) or the renderer bolds
it. Every paragraph, list item, term, and table cell on one line, no manual
wrapping — a line-joining formatter belongs in project tools (pasted text
arrives wrapped).

No screen narration ("the user clicks X and sees Y"): the reader is not
watching the screen. Interface sentences earn their place only stating a
business rule ("only a holder of the edit permission changes the contract")
or explaining what the reader needs about the system.

## Extending the docs

- **New chapter:** part + number by reading order; renumber neighbors, fix
  the part index. Anchor + title, follow the model, new business terms to the
  glossary chapter. Update master part descriptions and the index.
- **Code change:** citations age with code. Rule changed → update its chapter
  and run checks in the same change; an outside-the-file citation points at
  text left behind.
- **Parallel agents:** split by chapter, one owner per file; the brief points
  at this guide and forbids editing outside owned files. On return, read code
  behind a footnote sample: checks prove lines exist, not that they sustain
  sentences.
