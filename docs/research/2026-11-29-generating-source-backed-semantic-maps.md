---
title: "Can Narys generate source-backed semantic maps at scale?"
date: 2026-11-29
scope: feature
status: complete
---

# Can Narys generate source-backed semantic maps at scale?

## 1. Summary

The hybrid canvas is feasible as a view of one checked behavior across a small set of components. Narys already has the worker, revision pins, a narrow checker, and evidence publication. The Storybook views encode the questions, steps, and boundaries by hand. Automatic coverage across a large repository remains untested. [S01](#s01) · [S02](#s02)

Use a source index to find relevant code and bounded checks to establish the behavior. Use an LLM where it helps select a question, request missing context, or explain checked facts. The smallest experiment is a generated Flask handoff and Narys dispatch walkthrough, followed by one browser-to-server handoff in Next.js with source discovery enabled. This is a research recommendation.

## 2. Research question and scope

Can a merge reviewer open a component, expand a local control-flow region, follow a handoff, and verify what changed without a hand-authored fixture? The assessment covers static analysis of pinned Python and TypeScript and the cost of discovering evidence across files. It draws on existing pinned replays and a review of the current checkout and upstream analysis methods.

## 3. Standards and authoritative guidance

| Source | Status and applicability | Relevant guidance |
|---|---|---|
| Narys ADR-0019 and ADR-0020 | Accepted project decisions | Claim-specific source checks establish support. Change claims need separate Before and After evidence at immutable pins. [S01](#s01) |
| SCIP | Open code-index protocol and candidate reference | A shared symbol representation supports definitions, references, and implementations across files. [S03](#s03) |
| GitHub CodeQL documentation | First-party implementation reference | Local flow is cheaper and more precise for many queries. Cross-program flow takes more resources and can be scoped by source and destination. [S04](#s04) |
| Reps, Horwitz, and Sagiv, POPL 1995 | Primary program-analysis research | Composable summaries for a defined class of problems preserve which call a return belongs to. The result depends on the modeled language behavior and analysis problem. [S05](#s05) |
| Rust Compiler Development Guide | First-party implementation reference | Record query dependencies. Reuse results when the relevant dependencies are unchanged. [S06](#s06) |

## 4. Findings

| Case | Established | Implication |
|---|---|---|
| Flask #4692 | Given the retained pinned fixture, the checker established delegation, the application binding, and the default serializer. | Generate the handoff from these facts. Preserve the configured-provider qualification. Check the provider's internal validation and formatting separately if shown. [S02](#s02) |
| Narys #5 | The reader found the decisive files. A replay flipped the dispatch guard while keeping the call targets and observed zero behavior findings. | Add a check for the tested result binding, branch and early return. Also check which worker outcomes reach the guard. [S02](#s02) |
| PostHog #115657 | The fixture cites the Python context manager, read, conditional delete, and following batch check. | A local check can start with the context manager, the cursor binding, and the branch. A claim about commit or rollback behavior also depends on the framework contract and applicable configuration. The scoped checkout review did not test generation for this case. [S07](#s07) |
| Next.js #81088 | The package had 1,487 supported files per pin and exceeded the reader's 80-file cap. The narrower read missed four decisive files. Five hand-selected files yielded 45 classified structural changes and zero behavior findings. | Measure discovery and claim checking independently. Unchanged consumers can be necessary evidence. [S02](#s02) |

### How to generate a view without losing context

1. **Pin and index.** Start from the target branch integration pair. Index build or package boundaries, definitions, imports, and references for supported languages. Give symbols identities apart from their line ranges. Keep structural ownership, calls, and protocol handoffs as separate relationships. Resolve a symbol with the compiler or language tooling where it has enough context. Treat a source index as a navigation aid. [S01](#s01) · [S03](#s03)
2. **Find the evidence for one question.** Start at changed symbols and follow incoming or outgoing dependencies where they affect the outcome. Bring in unchanged consumers, configuration, tests, and boundary definitions as needed. Give the search file, depth, and time limits. A stopped search produces a visible coverage gap with the reason at the affected link.
3. **Analyze whole declarations and compose structured facts.** Keep lexical bindings, conditions, loop exits, arguments, returns, and side effects in the extracted representation. Join facts by resolved symbol and call site, or by a checked protocol binding. Reopen both ends and nearby context when a conclusion crosses chunks. Cache a structured result for a supported query when useful. A prose summary is a display aid. [S04](#s04) · [S05](#s05)
4. **Verify and project.** Record each material claim with its condition, decisive file ranges, revision, and supporting checks. A handoff can require several excerpts. Compare checked facts at both pins. Render nodes, edges, and labels from those facts. Keep a candidate with a missing binding, unsupported dynamic dispatch, or incomplete coverage unconfirmed. Tests and traces can support a specific configuration or run. Keep recorded rationale attributable to its own source. [S01](#s01)

For Next.js, a browser chunk can establish that the Runtime strategy writes prefetch mode `2`. A renderer chunk can establish that the server reads the same header and dispatches to Runtime. The composed claim needs both snippets, the shared header identity and the branch under the applicable configuration. A follow-up navigation request needs additional evidence from the response marker, cache and navigation consumer. A complete first handoff can stand on its own when the follow-up is unresolved. [S02](#s02)

### Cost at large repository sizes

Separate cold indexing from warm merge analysis. Cold indexing reads the supported repository scope and may require build context. For a warm comparison, reuse parse results by content and language tool version. Reuse a checked claim only while its relevant bindings, configuration, code dependencies and checker version remain valid. A changed shared header or build configuration can invalidate many results. Track what each claim read and attach fresh locations at the new pin when reusing a result. Keep early experiments inside the existing source access and evidence retention boundaries. [S01](#s01) · [S06](#s06)

## 5. Alternatives and trade-offs

| Approach | Benefit | Constraint |
|---|---|---|
| LLM summaries of file chunks | Fast to prototype and useful for ranking questions | A summary can lose a branch, confuse same-named symbols, or miss an unchanged receiver. It is difficult to replay a material claim against exact source. |
| Deterministic view for supported patterns | Reliable baseline for Flask delegation and the Narys guard experiment | Coverage grows as the required checks and framework models grow. |
| Indexed discovery with bounded checking and optional LLM help | Separates repository navigation, claim verification, and readable explanations | Demand-driven discovery can miss evidence. Index quality, cold cost, and update fan-out need measurement. |

## 6. Conclusions and recommendations

Run one feasibility spike with a frozen set of questions and reference answers. Use source and integration metadata as generator inputs. Reserve the Storybook graphs and known decisive lines for judging output.

- Generate the Flask provider handoff and the Narys #5 dispatch outcome at both pins. Rebind Flask's configured provider in a test and flip the Narys guard with the call list held fixed.
- Test the PostHog inline transaction as a bounded extension. Move the conditional delete outside the atomic block in a fixture and require the checked boundary to change.
- For Next.js, start from changed entry points and repository metadata. Require discovery of the browser writer, shared header and server reader and branch without the curated file list. Replay with different file batching or retrieval order and the same available input. Track factual disagreements, missing evidence, and legitimate abstentions separately.
- Report decisive evidence found, required claims established, false **Supported by source** labels, and unresolved gaps. Time cold indexing and warm analysis separately. Record files read and any model tokens. Compare engineer comprehension and time to evidence against a concise source-linked explanation before deciding whether the hybrid view merits production work.

The decision criterion is whether the generator can establish the required claims with useful coverage and acceptable cost. Any falsely supported material claim fails the reviewed case. A controlled abstention shows where coverage ends. Set cost and coverage targets before running the larger evaluation.

## 7. Limitations and open questions

| Limitation | Effect | How to resolve |
|---|---|---|
| Replays are bounded and views are hand-authored | They establish examples and gaps, with no throughput or repository-wide coverage benchmark. | Replay held-out merges at cold and warm states. Include edits with high dependency fan-out. |
| Dispatch can depend on dynamic bindings or runtime state | Source can establish the default or a conditional path. A deployed configuration may take another path. | Add explicit configuration evidence or observed runs with their own provenance. Test abstention when neither is available. |
| The value of an LLM for these patterns is unmeasured | Model use may improve ranking or explanations and may add cost or errors. | Compare deterministic candidate discovery with model-assisted ranking under the same source and checking budgets. |

## 8. Sources

### S01

Narys accepted evidence decisions, November 28, 2026, and current checker and worker at revision `f262cd016389982f9e8426c2d16a8650f1e5fce7`. [Revision-bound evidence](../adr/adr-0019-revision-bound-evidence.md#decision) · [Bounded source checks](../adr/adr-0020-first-slice-source-checks.md#decision) · [Merge worker](../../apps/narys/src/feature/architecture/application/merge-analysis-worker.ts) · [Source reader](../../apps/narys/src/feature/architecture/infrastructure/github/github-api.ts) · [Integration checker](../../apps/narys/src/feature/architecture/infrastructure/analysis/integration-source-checker.ts)

### S02

Narys pinned merge-view feasibility and CAD research, November 29, 2026. Section 4 of each report records the replay inputs and results. The feasibility report links the exact upstream writer, reader, dispatch, and navigation source. [Pinned merge-view feasibility](2026-11-29-pinned-merge-view-feasibility.md#4-findings) · [CAD navigation and controlled upkeep replay](2026-11-29-cad-inspired-software-navigation.md#controlled-upkeep-replay)

### S03

SCIP project, *SCIP Code Intelligence Protocol*, live upstream documentation and protocol definition, accessed November 29, 2026. [Protocol purpose](https://github.com/scip-code/scip#scip-code-intelligence-protocol) · [Protocol definition](https://github.com/scip-code/scip/blob/main/scip.proto)

### S04

GitHub, *Analyzing data flow in Python*, local and global data flow sections, accessed November 29, 2026. [CodeQL data flow documentation](https://codeql.github.com/docs/codeql-language-guides/analyzing-data-flow-in-python/#global-data-flow)

### S05

Thomas Reps, Susan Horwitz, and Shmuel Sagiv, *Precise Interprocedural Dataflow Analysis via Graph Reachability*, POPL 1995, Sections 3 and 4, accessed November 29, 2026. [Original paper](https://www.cs.odu.edu/~cmo/classes/old/cs791sp05/readings/RepsHorwitzSagiv95.pdf)

### S06

Rust Compiler Development Guide, *Incremental compilation*, dependency tracking and the red-green algorithm, accessed November 29, 2026. [Rust query invalidation](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation.html)

### S07

PostHog #115657, landed source at `b177f55cc7715a5248a55a989a2032b16d49754b`, and the local Storybook projections. [Purge implementation](https://github.com/PostHog/posthog/blob/b177f55cc7715a5248a55a989a2032b16d49754b/products/event_definitions/backend/logic/event_property_purge.py#L30-L42) · [PostHog and Flask hybrid fixtures](../design/prototypes/canvas-storybook/src/HybridNavigation.stories.tsx) · [Next.js hybrid fixture](../design/prototypes/canvas-storybook/src/next-navigation-experiments.ts)
