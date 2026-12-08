# Narys projection

`@narys/projection` turns admitted SIR snapshots into canvas scenes and inspector responses. It owns the projection engine, wire validation, schemas, mapping registry, and verification fixtures. The Narys app authorizes workspace reads and supplies the snapshot and evidence. The UI package renders the resulting scenes.

From the monorepo root, run the package checks.

```sh
pnpm --filter @narys/projection typecheck
pnpm --filter @narys/projection test
```

Run `pnpm --filter @narys/projection generate` to regenerate the projection and inspector schemas. The checks verify the pinned registry, navigation and relationship rules, reference scenes, inspector responses, and golden journey. The subdirectories also contain the original reference notes and validation records.

The [development guide](DEVELOPMENT.md) covers the scoped draft.3 contracts, offline fixtures, relationship rules, pinned evidence, and PostgreSQL measurements.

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
