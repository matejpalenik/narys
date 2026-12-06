# Initial reference model — bank account application service

**Golden reference candidate; manually constructed scoped model.** `fixtures/bank-account.ts` is the snippet supplied during the Narys design conversation. It is not a standalone runnable application (the repository, logger, domain types and errors are not provided). Its revision is a SHA-256 content pin, not a claimed Git commit. All fixture source spans use inclusive one-based lines. `fixtures/bank-account.ttl` is a scoped golden reference candidate and is not the output of an extraction agent.

## Expected decomposition

| Source occurrence | Canonical type | Semantic interpretation |
|---|---|---|
| `BankAccountApplicationService` | Class declaration | Application-service role claim; expandable class. |
| `execute` | Callable | Expandable body. `Process bank account` is the operation contract, not a duplicate method. |
| `while (attempt < maxAttempts)` | Loop | Pre-test loop, inferred retry role, condition. |
| `try/catch/finally` | Exception boundary | Protected region, catch clause, finally clause. |
| `const account = await ...` | Assignment containing Await containing Call site | Load bank account; written invocation without concrete target. |
| `if (!account)` | Decision | True alternative throws; false goes on to counters. |
| `for (const operation of command.operations)` | Collection iteration | Iteration source `command.operations`. |
| Frozen-account withdrawal predicate | Decision | True branch increments skipped then continues the collection loop. |
| `switch (operation.type)` | Multi-way selection | Four case branches. Each case call and switch break has its own occurrence. No default is written. |
| `processed++` | Assignment | Executes after switch join, not after skipped-withdrawal continue. |
| `if (processed === 0)` / `else if (command.dryRun)` | Nested Decision | No-op log, dry-run log, or save. |
| `await this.repository.save(account)` | Await containing Call site | Inferred persistence role on call; no concrete DB effect. |
| `return {...}` | Return with nested selection for status | Pending normal completion; finally runs before return. |
| Concurrency exception predicate | Decision | Retry branch logs and continues outer loop; otherwise error is logged and rethrown. |
| `finally` logger | Call site within Finally clause | Shared cleanup, correlated contexts for retry, return, rethrow and handler exceptions; logger exception may override pending completion. |
| Final throw after loop | Throw | Syntactic exit path preserved; no proof of feasibility or unreachability is asserted. |

## Scope and gaps

The graph covers the explicit statements in `execute`, explicit calls (including two constructor expressions), both short-circuit guards, the return-status conditional, switch alternatives, and the cleanup contexts for return, retry, rethrow and an exception in the catch handler. It includes an explicit exception route from the finally logger that overrides a pending completion. It is not a full ECMAScript CFG: implicit property/getter evaluation, iterator acquisition/advancement/IteratorClose, argument evaluation, parameter-property initialization and other implicit exceptions are not exhaustively modeled. A typed union does not prove runtime exhaustiveness of the switch. No interprocedural effects or path-feasibility proof is asserted.

The repository implementation is absent, so the fixture has no concrete target bindings and no actual SQL read or write claim. The text “Persist bank account” is an inferred semantic role and not a durability guarantee. The grouping “Load bank account” is a summary referencing existing elements and does not change containment.

## Verification corpus

`queries/cq-037-structure.rq` through `queries/cq-042-group.rq` assert the six draft competency examples. `fixtures/invalid-overlay.ttl` introduces a containment cycle, a conflicting flow owner and an unqualified true branch. The merged negative fixture is provided for SHACL review. Five additional `golden-*.rq` assertions cover both short-circuits, status evaluation, cleanup, switch cases and dry-run routing. Five isolated negative fixtures exercise the approved constraint amendments. These are scoped reference tests, not exhaustive tests of language semantics or extraction correctness. See `validation-report.md` for actual results.

## Independent source inventory

The TypeScript 5.8.3 compiler parser reported zero parse diagnostics for the 101-line fixture. Its AST was independently enumerated for if statements and conditional expressions, while loops, for-of loops, switch statements, try/catch/finally, return, throw, break, continue, await, call and new expressions, variable statements and postfix updates. The resulting 47 occurrences match the reference graph by type, start line and (for calls and new expressions) written target text. This is a finite syntactic coverage check, not type checking, expression-level equivalence or control-flow verification. A loop's implicit binding, iterator operations and other implicit effects are excluded. The standalone snippet does not provide declarations for the repository, logger, bank account or errors.

The first golden model is deliberately limited to the agreed behavioural scope; contrast with a second implementation/language and the domain ontology fixtures before federation migration.
