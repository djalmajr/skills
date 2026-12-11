# agile-release

Writes the release record of one version for whoever receives it: a client, an internal product owner, or the users of an open-source project. It starts from the `/agile-reconcile` artifact of the release range and separates the planned scope from what entered during the work: fixes to planned stories (QA returns and regressions), pre-existing defects found and fixed, and technical and test improvements. It also lists impediments with third parties and business decisions still open. Every item carries its card and change request (MR or PR).

The record is neutral: it says what was done and where each item came from, never who proposed it. It follows the project's documentation format and folder, is reviewed through a merge or pull request like code (or, when the project keeps release text only on the host, reviewed as the release page body), and the release page on the tag points to it.

## When to use

- A version was tagged, or is about to be, and needs its release record
- The client asks what a version contains beyond the stories it requested
- Release notes on the hosting platform should point to a reviewed document

## When NOT to use

- Reconciling a cycle for the team, with missing cards and tracker hygiene -- use `/agile-reconcile`
- Sprint demo and metrics -- use `/agile-review`
- Closing one delivery against its acceptance criteria -- use `/agile-status` (closure mode)

## How to use

```
/agile-release 1.1.0
```

## End-to-end example

A project ships version 1.1.0 at the end of a sprint whose stories were requested by the client.

1. Run `/agile-reconcile` over the range `v1.0.0` → `v1.1.0`, with the sprint as the planned scope.
2. Run `/agile-release 1.1.0`. The skill reads the reconciliation and maps its groups: planned stories (delivered or not), fixes to planned work, pre-existing defects, technical and test improvements, pending on third parties, open business decisions.
3. It reads the project's documentation convention, writes the record in that format and folder (for a new project, `docs/releases/1.1.0.md`), one row per story with all of its MRs or PRs, leaves out internal items (proposed cards, work in flight), and checks the wording for neutrality. Optional sections cover known defects not fixed, evidence by layer, and deployed environments.
4. The record goes through a merge or pull request, on the release branch when the project uses one. After the merge, the skill proposes the release page on the tag with a link to the record; it creates it only after approval.

A version tagged but never deployed keeps its own record; when it ships with the next version, the next record links to it instead of repeating its items.

## Related skills

- `/agile-reconcile` -- the working record of the range, which this skill consumes
- `/agile-review` -- sprint review with demo and metrics
- `/agile-sprint` -- plans the next cycle with the open decisions and impediments
