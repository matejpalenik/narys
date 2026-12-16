# Narys projection

`@narys/projection` turns admitted SIR snapshots into canvas scenes and inspector responses. It owns the projection engine, wire validation, schemas, mapping registry, and verification fixtures. The Narys app authorizes workspace reads and supplies the snapshot and evidence. The UI package renders the resulting scenes.

From the monorepo root, run the package checks.

```sh
pnpm --filter @narys/projection typecheck
pnpm --filter @narys/projection test
```

Run `pnpm --filter @narys/projection generate` to regenerate the projection and inspector schemas. The checks verify the pinned registry, navigation and relationship rules, reference scenes, inspector responses, and golden journey. The subdirectories also contain the original reference notes and validation records.

The [development guide](DEVELOPMENT.md) covers the scoped draft.3 contracts, offline fixtures, relationship rules, pinned evidence, and PostgreSQL measurements.

## Open an architecture overview

Use `ArchitectureOverview.read(reader, query, control, paging)` inside an authorized snapshot read. Start with `scope: { kind: 'overview' }` and the selected snapshot and context. Follow the returned destinations. To continue a page, repeat the original request with its `nextCursor`. An overview can return a source module index when the snapshot has no architectural roots. The index preserves separate module references and declarations.

[Run the overview on a pinned repository and verify each page](../../docs/extraction/architecture-overview.md)

## Find direct callers

`DirectCallers` in `@narys/projection/engine` takes a snapshot ID, an analysis context, and a canonical callable record ID. Use `DirectCallers.read(reader, query, budget)` inside an authorized scoped read. For a complete snapshot or a checked fixture, use `DirectCallers.project(snapshot, query)`. Both return callers grouped by callable. Each site retains its evidence, binding level, qualifiers and support. An applicable `ImplementedBy` association can identify the operation that contains a caller.

An empty result means no supported direct calls were found in that scope. An unavailable snapshot, invalid selection or exhausted read budget is a failed read. Never display a failed read as zero callers. The lookup excludes indirect dependencies and does not establish that a call executed.

Run `pnpm --filter @narys/storybook verify:callers` to compare the recorded examples with both reads and the inspector. [Storybook generator](../../apps/storybook/scripts/generate-callers.mts)

## Find possible reads and writes

Select the canonical ID of a table, view or named relation. Pass `{ snapshotId, context, targetId }` to `SqlAccess.read(reader, query, budget)` in an authorized scoped read or `SqlAccess.project(snapshot, query)` on a complete snapshot. Both use the [SQL effect rule](src/projection-sql-effects.ts). Each result keeps the statement ID and source evidence, the qualified effect, its target reference, and the supporting facts. Statements with identical text at different sites stay separate. Use the statement ID to open its own source in the data perspective.

The two lists describe known SQL reads and possible inserts, updates and deletes. A prepared statement can exist even if no request executes it. Backend attribution needs its own [operation evidence](src/projection-backend-writes.ts). Keep the selected relation's and database's SQL gaps visible. An empty list means no known matches in this scope. A failed read supplies no list.

The TypeScript producer recognizes a limited set of literal statements on identified `node:sqlite` connections. It requires a table declaration on the same connection. It supports direct named imports, including aliases, and simple readonly constructor injection with a consistent allocation. Dynamic SQL, joins and ambiguous bindings can leave gaps. Other producers can supply the same SIR records.

Run `pnpm --filter @narys/storybook verify:sql-access` to exercise the [Warehouse example](../../apps/storybook/fixtures/warehouse/src) in SQLite and check both recordings against the engine and inspector. [Capture a snapshot](../../apps/storybook/scripts/capture-sql-access.mts)

## Trace a workflow to its possible data access

Pass `{ snapshotId, context, targetId }` to [WorkflowAccess](src/workflow-access.ts). Use `WorkflowAccess.read(reader, query, budget)` in an authorized scoped read or `WorkflowAccess.project(snapshot, query)` for the complete reference result. Select a callable, an operation with one supported implementation, or a workflow definition with one such entry. The result retains the definition's basis. A workflow name or an inferred step sequence cannot establish a call.

The engine starts at each callable's root control point. It keeps one static control witness per reachable call, follows implementation bindings and stops at unresolved calls. A contextual binding must cite a matching earlier call on the same path. A contextless read excludes those bindings. The engine never combines alternative receiver contexts. It preserves separate paths to a repeated SQL site. An entry with more than 512 call paths exceeds the traversal limit. Treat a failed read as unavailable.

The last call must have a supported `sql_database.HasStatementInvocation` link to the statement. The existing statement effect rule then identifies the target. For example, a prepared UPDATE can have a definition on one line and a guarded `run` on another. Inspect each call by its call ID and the SQL by its statement ID under the returned context and snapshot. The TypeScript subset covers literal `exec` and direct or locally held `prepare` statements issued with `get`, `all` or `run`.

Show the gaps and unresolved calls with the known results. Branch outcomes describe one path through the control graph. The analysis does not prove that the branch conditions are jointly satisfiable, expand recursive cycles, follow unmatched cleanup resumes, infer remote handoffs or establish a commit. See the [Storybook capture](../../apps/storybook/scripts/capture-workflow-access.mts) for a comparison of both reads with the SQL projection and source inspector.

## Summarize a callable and trace its controls

Pass the authorized snapshot ID, context and callable ID to [ControlStructure.read](src/control-structure.ts) with a scoped reader and budget. Use `ControlStructure.project` for the same query on the complete snapshot. The result counts each supported decision, loop and switch once in this body and once in each enclosing control. It retains the ordered placement IDs, evidence, coverage and gaps. A switch counts explicit case regions separately from its default. [BranchNavigation](src/branch-navigation.ts) supplies the paths. Several cases can share a destination and a switch without a default can have a no-match path.

Start a lineage at the selected callable. Use the operation only with its matching `ImplementedBy` witness. Cross a call only when the particular placement has a supported implementation binding to the next owner in the same scope. Keep its counts separate. A declared target alone cannot supply this step. Lexical nesting does not establish reachability.

The callable inventory includes decisions inside expressions. For a [canvas summary](../../apps/storybook/fixtures/projection/control-summaries.ts), count controls with their own nodes on the selected map. Count a switch once in the switch total. Show case and outcome counts on the switch itself. When a step contains an expression check, use the placement IDs to associate its paths and source with that step in the inspector. Only an exact placement can be revealed on the map.

## Follow a decision or switch

Pass a snapshot ID, context and the record ID of a `Decision` or `MultiWaySelection` to [BranchNavigation](src/branch-navigation.ts). Use `BranchNavigation.read(reader, query, budget)` in an authorized scoped read. Compare it with `BranchNavigation.project(snapshot, query)` on the same complete draft.4 snapshot.

The engine finds a supported route from the callable entry to the selected test or dispatch. Each path retains the ordered transitions, source and target IDs, guards or case expressions, evidence, cleanup tokens and possible exception transfers. The destination is one reached action or region on that path. It can have intermediate steps. Paths with the same destination stay distinct. At a subsequent choice, select the last step's `recordId` to continue in that scope.

A switch with no default can have a separate unmatched transition. A fallthrough requires a transition into the next case. A cleanup resume requires a matching pending completion. The engine stops at a loop boundary, an exit or missing support. It reports partial coverage and gaps with the supported paths. An empty result cannot establish that an outcome is impossible. A failed read requires a smaller or available scope. Static paths do not prove that the inputs can occur together or that a call succeeded.

### Expand a branch on a map

Pass the authorized result and the map selection to [InlineBranches.project](src/inline-branches.ts). The selection contains the snapshot, context, callable and choice IDs and the set of displayed record IDs for that callable. The engine returns one row per path in the same order. Each link carries the ordered transition IDs between its endpoints. A displayed control point takes precedence over its region. An empty row can mean that the path ends without another displayed record. Keep the original trace for the exit, intermediate tests, exceptions and coverage.

Resolve each record within the selected implementation placement. Highlight a control edge only when both endpoints and a transition witness match the same path. Several tests can reach the same return. Several cases can reach the same invocation. Keep these paths separately selectable even when the map draws one arrow.

The [Storybook adapter](../../apps/storybook/fixtures/projection/branches.ts) groups decision paths by the last supported guard result before the next choice. A path that stops at a gap can lack the final test. Keep that path available without inferring an outcome. For a switch, use the entry dispatch transition to distinguish cases, default and no match. The inspector retains every evaluation path and the exact condition when available. Show a single branch step directly. A disclosure can reveal more steps in a group or the case destinations of a switch. Selecting a decision or a path keeps visible steps in place.

### Trace a local value

Pass [SirLocalOrigins](../semantic-model/src/domain/sir-local-origins.ts) as the last argument to both `BranchNavigation.project(snapshot, query, origins)` and `BranchNavigation.read(reader, query, budget, origins)`. It needs the acquired source for the authorized primary revision and a [TypeScript local binding analyser](../../apps/worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-values.ts). The opt-in result has a separate scope key. Existing requests and saved SIR snapshots remain unchanged.

The analyser resolves references in an `if` condition or `switch` expression with the TypeScript compiler. The model checks the exact file, callable, choice, guard and declaration spans. A parameter requires a supported `CallableHasInput` association. A constant can lead to a local alias or method receiver. A synchronous `for…of` variable can lead to its collection. The trace stays within the callable. It cannot establish the last write to a field or which value a particular execution used.

Read `references[].steps` in order, then show the selected use. Use `sourceId` and `sourceEvidenceId` to inspect each step. A parameter retains its input ID and opens the owning callable. Expression offsets are UTF-8 bytes within the verified step excerpt. Highlight only existing placements of the matching records. With missing support, keep the known steps, disclose a partial trace and leave references without steps as plain text. Without the matching source bytes the reader can still return branch paths.

For a mutable local or parameter, inspect `references[].changes` when available. The compiler resolves each direct write by symbol. The SIR checks its exact `Assignment` and the control point of the operand that reads it. The [branch walker](src/branch-traces.ts) follows admitted transitions from entry. A successful `=` replaces the previous definition. Prefix and postfix `++` and `--` and simple `+=` and `-=` consume the prior value. The latter two support a local identifier or numeric literal on the right. A throwing write does not update the binding.

Each item in `writes` has an entry route and one possible continuation (`toUse`) to the test or dispatch. Two writes can be alternatives. A loop exit can show how an update reaches a later test. The `unchanged` and `continued` routes retain the initial binding, including a possible bypass through `continue`. They do not predict loop counts or guarantee a branch result. With a captured write, an unsupported expression, a missing assignment or an unverified route, keep the known declaration. Use the same evidence checks for a restricted read.

### Interpret a path label

With local origins enabled, `predicates` can describe a check on a path. Match its `pointId`, `guardId` and `expression` to the step. Compare `positiveOn` with the transition kind to interpret negation. For example, the false edge of `!settings.testMode` means the typed flag is enabled. The source span and local reference identify the check. A name match alone cannot establish its meaning.

The [TypeScript analyser](../../apps/worker/src/feature/semantic-model/infrastructure/analysis/typescript-local-tests.ts) recognizes a limited set of tests, including Boolean flags, nullable objects, strict comparisons and checks for empty collections. To interpret `count > 0` as a counter, the engine requires a zero initializer and a route to this read for every write, all increments. A trim check requires a string type or a matching prior string check on each route. These are static interpretations. They cannot establish runtime values or prove that repeated field reads return the same value.

Keep the exact guard results available in evaluation order. Without a supported interpretation, use the expression and its polarity. Never create or combine paths from their labels.

Use [captureBranches](../../apps/storybook/scripts/capture-branches.mts) with the snapshot and matching source bytes to record a Storybook example. Supply an existing map to bind its placements, or use [callableScene](../../apps/storybook/fixtures/projection/inline-branches.ts) for a repository with only callable evidence. Run `pnpm --filter @narys/storybook verify:branches` to verify the two examples against both readers and the inspector. [Browser checks](../../apps/storybook/design-qa.md#branch-navigation)

### Label an execution step

Use [SemanticNodeLabels](src/semantic-node-labels.ts) once per authorized snapshot and context. Supply the acquired primary source, a [TypeScript syntax adapter](../../apps/worker/src/feature/semantic-model/infrastructure/analysis/typescript-node-syntax.ts) and the results of branch navigation with local origins. Call `project` with the selected placement and its source inspection. The inspector must identify the same scene, result, record and evidence. The adapter matches an exact compiler node in the pinned file. A file over 2 MB, a mismatched inspection or unsupported syntax can leave the caption absent. Keep the original node label as the fallback.

The title describes a step. For example, **Call saveAll** describes the invocation. A possible write needs its own evidence. HTTP titles describe literal status arguments on unshadowed `Response` syntax in the file. They cannot establish a runtime response. A decision needs matching guards to summarize its condition. A counter also needs a witnessed local origin and updates. If interpretation stops, the title can retain a short expression or say **Check condition**. Keep the exact expression in the inspector.

For a collapsed branch, first project the member titles. Pass the decision, branch region and ordered member IDs to `branchSummary`. It checks that each route through the region has those consecutive steps. Missing links, a different order or an unavailable title prevent the combined caption.

Use the caption only for display. Keep the node, its canonical label, the inspector binding and the paths intact. The [branch verification](../../apps/storybook/scripts/generate-branches.mts) compares the execution titles in the example map with a separate extraction using only the source files.

## Mapping registry

Translate admitted software knowledge into a finite, recognizable vocabulary of canvas components. Preserve computational classification, source evidence, context, uncertainty, and canonical identity. Keep the SIR independent of presentation.

The registry pins the SIR release used for projection. The verifier checks the record, facet, association, and semantic role mappings against that release. [Policy pins](contract/generated/policy-pins.json)

**Normative mapping:** [mapping-registry.json](mapping-registry.json).  
**Complete readable catalogue:** [mapping-catalogue.md](mapping-catalogue.md).  
**Reference specimen links to the fixture:** [diagram-index.json](diagram-index.json).

## 1. Standardized projection components

![Fifteen projection component kinds](assets/diagrams/component-catalogue.svg)

| Projection kind     | Purpose                                        | Default representation                              |
| ------------------- | ---------------------------------------------- | --------------------------------------------------- |
| StructuralComponent | Source or logical structural boundary          | Compact card or expandable region                   |
| Resource            | Data or infrastructure resource                | Specialized card or region                          |
| Operation           | Exposed or defined capability                  | Capability card                                     |
| Callable            | Executable declaration                         | Method/function card, expandable body               |
| Sequence            | Ordered executable containment                 | Region, optionally transparent                      |
| Loop                | Repeated executable region                     | Recognizable loop card or region                    |
| Decision            | Conditional executable region                  | Decision glyph and branch regions                   |
| Selection           | Multi-way dispatch                             | Selection glyph/card and case regions               |
| BranchRegion        | Branch, case, catch, finally                   | Region with qualified branch identity               |
| ExceptionBoundary   | Protected behaviour and cleanup                | Expandable exception region                         |
| Action              | Individual source-backed executable occurrence | Compact typed action                                |
| ControlTransfer     | Return, throw, break, continue                 | Distinct completion action                          |
| Summary             | Grouped software knowledge                     | Explicit abstraction, expandable                    |
| BoundaryReference   | Reference outside current scope                | Navigation alias, never a new software identity     |
| ControlPoint        | Synthetic execution endpoint                   | Minimal junction/test glyph, not a source statement |

The base projection kind owns the interaction contract. The variant provides presentation-specific terminology and illustrations. The icon is a recognizable computational marker, not a substitute for the kind or semantic role. A semantic role must never manufacture a resource or change a call into a write effect.

### SVG icon library

![Original editable SVG icon library](assets/diagrams/icon-library.svg)

Individual files are in [`assets/icons/`](assets/icons/). All 43 icons are original, standalone SVGs with `viewBox="0 0 24 24"`, `stroke="currentColor"`, 1.65 stroke width, rounded caps and joins. Render inline at 16–24 CSS px and inherit the theme color. If used as a standalone image, set the color through the SVG or use an appropriate CSS mask; an external `<img>` does not inherit the parent's `currentColor`. Icons are decorative by default (`aria-hidden="true"`); supply an accessible visible label or accessible control name at the usage site. Do not rely on color alone for kind, branch or evidence status.

Queue, storage and other infrastructure icons are available assets. Their availability does **not** establish ontology classifications or add new registered record types. Use the existing Resource or StructuralComponent renderer with a specialized illustration only when the classification is grounded in the SIR. Otherwise use the generic icon.

The drawings use a light neutral grid, cobalt reference accent, violet loop/cleanup accent, ochre decisions, and distinct labels. Treat these as design specimens, not a new theme or a final design-token specification. Reuse the existing Narys card, region, illustration and navigation conventions wherever they are compatible. No screenshot-derived icon art, vendor logos or external font dependencies are included.

## 2. Deterministic classification

Evaluate the registry against one admitted snapshot, an explicit projection perspective, detail policy, and applicable analysis context.

1. Resolve the exact record discriminator. Reject an unknown kind or an incompatible registry version; do not generate a fallback semantic classification.
2. Apply the registered disposition. Component means eligible as a primary component, not necessarily visible in every scope. Conditional means eligible only when its explicit scope/detail/evidence rule is satisfied. Contributor, inspector and relationship records do not become independent primary canvas nodes in default views.
3. Choose the base projection kind and variant. Use the registered facet only if its primary kind is permitted, the assertion is admitted and the applicable context is established. Facets may refine variants but never change the base kind or create a competing identity.
4. Apply registered semantic roles as annotations, descriptive labels or secondary illustrations, preserving their assertion basis. Do not infer classifications by matching words in names. Keep the computational type visible, including when a specialized illustration is used.
5. Attach supporting records through their established SIR references. Do not attach by nearest source range or similar name alone. If the attachment is unresolved, retain the knowledge in the inspector or scope disclosure instead of inventing a host.
6. Select nodes and edge candidates using the perspective, scope, coverage, and budget. Detailed traversal, aggregation and budget rules are the next design exercise.

When several compatible facets apply, keep all applicable classifications in deterministic ontology-IRI order. If they propose incompatible display variants, use the base variant and show the applicable labels; do not arbitrarily pick a winner. Never erase conflicting evidence, or silently combine facts from incompatible contexts. Use the exact canonical descriptive name when supported; otherwise display the declared signature or written expression, then the registered kind. No additional LLM call is required to classify components.

### Dispositions

| Disposition  | Meaning                                                          | Example             |
| ------------ | ---------------------------------------------------------------- | ------------------- |
| component    | Candidate for a primary node                                     | `Callable`          |
| conditional  | Candidate requiring explicit selection/condition                 | `BehaviorGroup`     |
| contributor  | Enrich an established primary representation or disclose context | `SemanticRoleClaim` |
| relationship | Supplies qualified relationship or resolution evidence           | `TargetBinding`     |
| inspector    | On-demand knowledge; not an independent primary node by default  | `SourceSpan`        |

For typed associations, `containment` contributes membership, `edge-candidate` supplies a direct relationship candidate, `contributor` supplies context/qualified evidence, and `inspector` supplies supporting detail. These are separate from record dispositions. Not all typed references in a record are displayable relationships: evidence references, identity references, selected path references, and guard references have different meanings. There is deliberately no blanket rule that projects all references as graph edges.

### Identity and projection roles

- A primary visual representation refers to exactly one canonical primary record when one exists. Projection identity is scoped by snapshot and placement; it is not a new canonical software identity.
- Facets and semantic claims remain independent knowledge about the same primary record. Do not copy their fields into the canonical record or discard their provenance.
- The view may fuse an invocation and its enclosing await when the represented member set, entry/exit semantics, all applicable exception transitions, and evidence are retained. The invocation is the primary record. If the equivalence cannot be established, render the two actions separately.
- A `BehaviorGroup` can represent a supported summary. An ad hoc grouping requires an explicitly projection-only identity, exact represented members, and a registered grouping rule. Do not imply it is a source callable or execution region.
- A boundary alias references a known record or control endpoint outside the current projection scope; it is never a fabricated external resource. Boundary aliases and repeated cleanup lanes can repeat a view of the same identity without adding software records.
- Distinguish composition from navigation to an implementing callable, binding or other referenced element. Never treat a call target as a nested structural child of its call site.
- A test diamond may display a `ControlPoint` or conditional evaluation at the relevant execution endpoint. It must not be misclassified as a new canonical `Decision`. Expanded decision/selection regions preserve their actual primary identity and the points through which control flows.

## 3. Semantic and specialist examples

| Primary knowledge     | Facet or finding                          | Projection                                             |
| --------------------- | ----------------------------------------- | ------------------------------------------------------ |
| `Operation`           | `backend.HttpOperation`                   | HTTP endpoint variant of Operation; same identity      |
| `DataResource`        | `sql_database.SqlDatabase`                | Database variant of Resource; same identity            |
| `CallSite`            | Inferred Persistence role                 | Invocation with a persistence annotation               |
| `Loop`                | Inferred Retry role                       | Loop with a retry annotation                           |
| SQL statement effect  | Source-supported resolved target          | Qualified effect edge candidate, not an observed write |
| Outbound HTTP request | Resolved receiver assessment              | Context-qualified request-to-operation edge candidate  |
| `SourceSpan`          | Independently authorized immutable source | Inspector evidence, not a node                         |

A bridge finding does not automatically produce an edge. Require matching scope, established source and destination, the actual outcome of the assessment, and an admitted assertion with the necessary support. If those requirements are missing, disclose the gap. A runtime-scenario-only record must not become an observed live component or event on a static repository map. Authored scenarios may be inspected as scenarios; a future runtime perspective would need its own observation and projection contract.

## 4. Worked visual references

All bank-account diagrams below are curated design specimens based on the generated SIR and its source fixture. Run `pnpm --filter @narys/semantic-model generate:fixtures` to produce the SIR for inspection. The fixture has deliberately partial control-flow coverage and no concrete repository target. The specimens illustrate the expected UI, not executable output of a completed projection engine. They are editable SVG documents, and their record/transition references are in `diagram-index.json`.

### 4.1. Recursive decomposition

![Bank account source module and service, with drill-down into execute](assets/diagrams/bank-account-hierarchy.svg)

The module declares the class and input types. The class contains the constructor and execute method and exposes the process operation. The operation-to-execute link is an implementation reference, not lexical containment. The right view shows the callable's root sequence; lexical order must not imply unconditional execution of the trailing throw. The fixture contains no inferred banking system, repository implementation or database.

### 4.2. Expandable retry region

![Retry region and exception boundary](assets/diagrams/bank-account-retry-region.svg)

The retry loop has a guard and an executable body. The protected region, catch handler and finally region retain their respective identities. Their arrangement describes composition, not the order in which they all execute. The inferred retry role is an annotation, not a new loop type.

### 4.3. Iteration and multi-way selection

![Detailed normal-flow iteration with short circuit and switch cases](assets/diagrams/bank-account-iteration.svg)

Preserve short-circuit evaluation: only evaluate the frozen-state invocation on the withdrawal path. The continue action bypasses selection and returns to the iteration test. Every case includes its break, and the unmatched case remains a separate possible transition in the fixture. The exhaustion path leads to persistence. The shown control endpoints are not additional source-level decisions. Implicit iterator exceptions, other exceptional routes, and path feasibility are excluded from this particular normal-flow specimen, not asserted absent.

### 4.4. Exception cleanup and completion

![Four token-qualified cleanup routes](assets/diagrams/bank-account-cleanup.svg)

A pending return, retry, propagated error or handler exception enters cleanup and resumes according to its completion token. The lanes intentionally show the same finally actions multiple times to illustrate token-qualified execution; these are view aliases, not separate source occurrences. A throw from cleanup overrides the pending completion. The handler-exception lane depicts one example entry among the recorded handler-exception sources. The cleanup depiction does not claim exhaustive implicit exception coverage.

### 4.5. Conditional persistence

![Persistence normal flow with unresolved save invocation](assets/diagrams/bank-account-persistence.svg)

The no-operations and dry-run paths log rather than save. Save plus await are visually fused in this normal-flow-only specimen. The complete model retains their separate exceptional transitions. The persistence classification is inferred, and the concrete target is unresolved. A target boundary or database-write edge would be misleading here.

### 4.6. Invocation and inspector

![Persist bank account invocation and evidence inspector](assets/diagrams/bank-account-invocation-inspector.svg)

The primary record is a `CallSite`; the `Await`, semantic role claim, written reference, gap and source span contribute to the view. Show the written target, role basis, resolution status, source origin and evidence. Keep navigation to a concrete target unavailable until there is an applicable binding. The fixture uses a content-hash revision rather than a GitHub URL.

## 5. Runtime boundaries

The projector derives scene identities, navigation, and disclosure from the admitted SIR. The inspector binds a selection to its scene and canonical evidence. Narys supplies the workspace access decision and verified source reader. Storybook consumes the same contracts and can exercise the pinned fixture scenes without a repository connection.

For the scoped source-module pilot, `VerifiedStructureFacts` uses the in-memory or PostgreSQL reader to collect the complete canonical inputs for an exact request. `SirProjection.forStructure` applies the existing draft.2 policy and cursor binding. The same engine and inspector also accept complete snapshots for the compatible routes. PostgreSQL verifies the exact seal and all origin access before a scoped result can be served. A reader limit returns a failure when the reader cannot prove an exact set. [Pilot operation](../../docs/how-to/postgresql.md#enable-the-protected-structure-pilot)

Run the unit and PostgreSQL scope tests with the existing app test commands. The PostgreSQL cases admit deterministic TypeScript through the pinned Jena harness. No model credentials are needed. [Local PostgreSQL verification](../../docs/how-to/postgresql.md#verify-persistence-locally)

## 6. Registry verification

Run `pnpm --filter @narys/projection verify:registry` from the repository root. The verifier checks content digests, discriminator coverage, ontology UUIDs, association endpoint kinds, facet compatibility, and references to assets and fixture records. To check a different SIR bundle, pass its absolute executable directory as the first argument. [Original validation record](validation-results.json)
