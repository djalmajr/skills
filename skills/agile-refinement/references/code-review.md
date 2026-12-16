# Code review checklist

Applied by `/agile-refinement` (code-review mode). Every finding: file + line + concrete failure (input/state → wrong result).

## Correctness

- [ ] Meets the story's acceptance criteria, edge cases too (empty, huge, unicode, concurrent, retried)
- [ ] No silent behavior change outside stated scope
- [ ] Errors handled at system boundaries; no swallowed exceptions
- [ ] One source of truth for state; no display bug "fixed" by duplicating data

## Security

- [ ] Inputs validated/sanitized at trust boundaries
- [ ] No SQL injection, XSS, command injection, path traversal, SSRF
- [ ] No hardcoded secrets; sensitive data kept out of logs/responses
- [ ] AuthN/authZ and tenant/scope isolation correct, when applicable

## Tests

- [ ] Each acceptance criterion: a test or recorded proof
- [ ] New tests verify observable behavior, name the mutation killed
- [ ] No rejected shapes: "is defined" without assertion, "was called" without effect, "renders" without DOM assertion, oversized unexplained snapshots, mocking the unit under test
- [ ] Bug fix + regression test failing without the fix

## Project coherence

- [ ] Follows repo patterns/conventions; no new variant of an existing pattern without reason
- [ ] Uses existing components/utilities/helpers; naming/imports consistent
- [ ] Visible text through the project's localization mechanism, when it has one

## Scope and size

- [ ] Only what was requested; no unrelated refactors/extra features
- [ ] No premature abstraction, impossible-scenario handling, or generalization for hypothetical needs
- [ ] Formatter churn limited to files the project already formats

## Completeness

- [ ] Diff read in full
- [ ] Author's verification results exist for applicable contract items (verdicts recorded at closure)
- [ ] Docs updated when public behavior/API changed
