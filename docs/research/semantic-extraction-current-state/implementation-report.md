---
title: "Narys semantic extraction architecture investigation"
date: 2026-12-05
scope: technology
status: complete
---

# Narys semantic extraction architecture investigation

## 1. Executive summary

Narys can build the computational model independently of Codex. The current pipeline makes that model a prerequisite for semantic extraction because the application constructs a repository-wide grant from canonical records before the session starts. The grant assigns each record and evidence span a task-local handle, allocates trusted slots, and generates a schema that accepts only the granted choices. The provider adapter transports files and never interprets SIR records. Source-first extraction therefore changes the application’s investigation input and binding order. The existing managed session mechanism can still carry source and retrieve structured findings. [Runtime and dependency audit](architecture/runtime.md)

The failed live run reached session creation with a **306.1 MiB** attachment. The local replay reproduced the exact upload size and saved submission fingerprint. A **287.5 MiB** structural snapshot and **12.7 MiB** task and schema accounted for nearly all of the upload. The original OpenAI response was discarded. The observed request exceeds the provider’s published **50 MiB per copied file** limit. Local gzip gave **20.8 MiB**. The production adapter still uses an uncompressed tar. [Failed-run record](artifacts/failed-run.json) · [Local replay measurements](measurements/structural-replay.json) · [OpenAI file limits](https://developers.openai.com/api/docs/guides/agents-api/environments/files#file-limits)

The redesign has three independent questions. **Discovery** needs the complete authorized source and a tractable investigation contract. **Binding** needs strict source anchors that resolve after extraction. **Representation** needs enough canonical meaning to carry the result to the canvas. A lossless transport change addresses the incident. A source-first finding contract and an anchor resolver address the first two redesign questions. A static, evidence-backed asynchronous handoff remains a contract question. Existing work definitions, admissions, handlers, effects and behavior paths express parts of it. The current source-scenario worker binding cannot serve as its static repository equivalent. [Expressiveness and binding audit](contracts/analysis.md)

Start the design review with the source-only hypothesis and an independently scored repository workflow. The comparison should determine whether compact compiler intelligence materially improves binding or semantic quality. Architectural changes, provider spend and live retries were outside this investigation.

## 2. Scope and baseline

| Item | Inspected value |
|---|---|
| Workspace | Main working tree at `/Users/matej/Desktop/projects/narys` |
| Branch and base | `feat/managed-extraction-first-map` at `84f4d3eb95254e53902496a1d6b0a66125e66f71` |
| Failed live input | Same Git commit, read through the authorized GitHub onboarding path. Its committed `narys.toml` selects `apps/narys`. The current worker code comes from the working tree and analyzes that older committed source. |
| Working tree at inspection | 161 modified, 284 deleted and 1,135 untracked paths by porcelain status. The base still represents the former managed-extraction architecture. The working tree includes the SIR replacement, ontology and contract packages, two canonical migrations, and concurrent Storybook work. The manifest records file-level working-tree provenance for included sources. |
| SIR | `0.1.0-draft.3` |
| Federation | `software-foundation-integration-draft`, SHA-256 `5a9f6c71a578a2af83e132c9845421e063c1a088f5967bba8136aa6028824357` |
| Foundational mapping | SHA-256 `c9f887be2350c791c1600a8eb48b808a758258c8144c5de5782d90cc46feeaa5` |
| Specialist extension registry | SHA-256 `fa3e81275bcdf76587fcdddd388cbe5bc4cec94884bf5153835b71922269537d` |
| Extraction skill | `extract-semantic-model`. The inspected file has no numeric version field. The manifest pins its bytes and all five companion files. |
| Projection and inspector wire contracts | `0.1.0-draft.1` for both |
| Runtime versions | TypeScript `5.9.3`, Ajv `8.20.0`, OpenAI JavaScript SDK `7.65.0`, Drizzle `0.45.4`, `better-sqlite3` `13.2.0`, local Apache Jena `6.3.0` |

Classification in this report uses **established** for a directly inspected or measured result, **inferred** for a consequence or feasibility assessment, and **undetermined** for missing evidence. The archived pinned inputs are distinct from the current source implementation and the authored golden fixture. References under `source/` resolve inside the review ZIP. They preserve original repository-relative paths.

| Authoritative source | Use in this investigation |
|---|---|
| Approved executable SIR, ontology and projection packages | Evaluate canonical expressiveness and serializer constraints. [Generated SIR types](source/docs/sir/executable/generated/model.ts) · [Federation](source/docs/ontology/federation.json) · [Projection types](source/docs/design/projection/contract/generated/model.ts) |
| JSON Schema Draft 2020-12 | Interpret the contract dialect used by the production Ajv boundaries. [Specification](https://json-schema.org/draft/2020-12) |
| W3C SHACL | Interpret admission-time RDF graph validation. Jena executes the pinned shapes plus applicable integrity queries. [Recommendation](https://www.w3.org/TR/shacl/) |
| OpenAI Agents API and JavaScript SDK | Establish file, session, environment and artifact constraints. The deployed integration uses the beta client in the pinned SDK. [Create session](https://developers.openai.com/api/reference/resources/beta/subresources/agents/subresources/sessions/methods/create) · [Files and artifacts](https://developers.openai.com/api/docs/guides/agents-api/environments/files) |

The investigation covers the code in the working tree. It makes no claim that local code is deployed. The new path ran live through source preparation and upload. Local tests and a provider replay cover more of the pipeline. Golden reference code under documentation is useful contract evidence and differs from proof of source-to-scene production equivalence. The former StartingMap path remains historical in the committed base and prior report. [Earlier audit](https://github.com/matejpalenik/narys/tree/84f4d3eb95254e53902496a1d6b0a66125e66f71) · [Working-tree implementation report](source/docs/sir/backend-implementation.md)

## 3. Actual production architecture and lifecycle

```mermaid
sequenceDiagram
    participant UI as Signed-in setup client
    participant API as Next.js setup route
    participant DB as Local SQLite
    participant W as Canonical worker
    participant G as Authorized GitHub source
    participant O as OpenAI Files and Agents
    participant J as Jena and admission
    UI->>API: Repository and branch
    API->>G: Resolve authorized pinned commit
    API->>DB: Save workspace, maintainership and initial revision job
    W->>DB: Synchronize and claim a due job
    W->>G: Acquire exact Git revision and inventory
    W->>W: Compile TypeScript and build structural SIR
    W->>W: Allocate handles, slots and proposal schema
    W->>O: Upload archive and create one hosted session
    O-->>W: Session receipt, then output artifacts
    W->>W: Decode artifacts and reconcile validated proposals
    W->>J: Verify source, schema, graph and ontology conformance
    J-->>W: Admitted immutable snapshot
    W->>DB: Seal, activate if current and complete the job atomically
    UI->>API: Read an authorized projection or inspection
    API->>DB: Resolve the admitted snapshot and exact selection
```

In the failed run the boundary between the two OpenAI operations was reached. The worker saved submission intent after full Files upload and before requesting the session. There was no matching hosted session in the lookup and no receipt or publication. The remaining arrows describe the implemented path assessed through local code and tests.

`ExtractionRun` governs domain milestones. `SirDraft` reconstructs and validates canonical candidate consistency. `SirSnapshot.admit` controls the immutable result, and `WorkspaceModelHead` controls eligibility and generation. `CanonicalIdentity`, `PinnedEvidence`, ontology selection, and reconciliation protect identity, source integrity, authority and conflicts. The durable SQL job handles lease, recovery and completion. It is an execution record with coarse state, distinct from domain milestones. The worker currently binds its orchestration to concrete SQLite jobs and source/provider composition in infrastructure. The managed provider uses domain path and digest helpers but carries opaque bytes. The domain aggregate boundaries exist, while application ports and intermediate checkpoints are uneven. [Domain, dependency and lifecycle inventory](architecture/runtime.md)

## 4. Canonical contract and deterministic extraction

The canonical Snapshot contains an immutable revision reference, analysis mode, pinned ontology digests and modules, typed records, associations, contexts, coverage, and the producer runs and assertion support. Registered association identity derives from kind and canonical endpoints. Source occurrence and span identity depends on the pinned source origin and identity basis. Visual placement IDs are created by the projection layer. The ZIP provides the complete generated `Snapshot` type and schemas, the foundation and extension definitions, and the proposal and projection contracts. [Canonical contract and production differences](contracts/analysis.md) · [Snapshot JSON Schema](source/docs/sir/executable/generated/snapshot.schema.json)

The current worker creates TypeScript programs from the pinned project inputs, then establishes modules, selected declarations, callables and executable occurrences. The adapter models supported intraprocedural transitions and preserves gaps for unsupported constructs. Compiler bindings establish a declared target, with no promise of concrete runtime dispatch through dependency injection or dynamic dispatch. Cross-file compiler resolution applies where both relevant declarations are available in the staged program. SCIP is supplementary in the intended architecture. Inspection found no SCIP invocation or accepted SCIP input in this production extraction path. [Extractor](source/apps/narys/src/feature/semantic-model/infrastructure/analysis/typescript-sir-analysis.ts) · [Project construction](source/apps/narys/src/feature/semantic-model/infrastructure/analysis/typescript-projects.ts) · [Coverage and anchor matrix](contracts/analysis.md)

The extractor derives the structural candidate with no semantic output. Production prepares a candidate before session submission and rebuilds it for reconciliation when a receipt becomes terminal. Inventory and source artifacts can survive the run through the artifact store. The intermediate full structural snapshot is not a sealed publication or a durable post-structural checkpoint in the inspected worker. A terminal provider result or invalid retrieved semantic artifact can still lead to an admitted structural snapshot with limitations if all gates pass. The observed session-creation failure took the terminal job-failure branch before this fallback. [Runner](source/apps/narys/src/feature/architecture/infrastructure/runtime/canonical-analysis-runner.ts) · [Worker failure behavior](source/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts)

## 5. Structural SIR size and storage

| Actual replay measurement | Result |
|---|---:|
| Pinned tracked inputs selected | 306 files, 3,448,579 bytes |
| Structural SIR | 301,419,235 bytes |
| Records | 91,041 across the measured record kinds |
| Ordinary associations | 3,619 |
| Facts with producer support | 547,940 |
| Association witnesses | 3,619 |
| Source span records | 38,995 |
| Total support entries | 551,559 |
| Analysis contexts | 0 |
| Coverage entries | 1,021 |
| Provenance JSON section | 236,744,245 bytes |
| Fact JSON section within provenance | 235,300,002 bytes |
| Exact task plus schema | 13,355,745 bytes |
| Tar and local gzip | 320,994,816 bytes and 21,762,681 bytes |

The replay generated the same transport fingerprint as the saved failure. The detailed artifact tabulates record and association kinds, assertions by registered predicate and subject kind, independent support counts, byte sizes by section and byte counts per transport file. The report bundle keeps a small structural slice, exact production task grant, generated schema and selected handle mappings. [Measurements](measurements/structural-replay.json) · [Actual structural slice](artifacts/narys-structural-slice.json) · [Replay](measurements/replay.mjs)

The largest amplification is the explicit assertion and support representation. The same record information appears in typed payloads and in statements derived from those payloads. Nearly half of the 547,940 fact subjects describe source spans. A source span stores file path, revision, digest and byte range once as a record. Separate statements and support entries repeat identifiers while expressing registered properties. Each deterministic fact in this run has a single support. Additional independent supports, qualifiers, explicit evidence, inferred facts and registered exceptions carry distinct information. Some intrinsic statements can be re-derived deterministically under the pinned mapping. Preserving the exact digest still requires regenerating the same content, including support assignments and any independent facts. [Statement derivation](source/apps/narys/src/feature/semantic-model/domain/sir-rdf-statements.ts) · [Structural provenance assembly](source/apps/narys/src/feature/semantic-model/domain/structural-knowledge.ts)

SQLite separates typed record payloads, associations, contexts, coverage, assertions, producer runs and support rows with snapshot-scoped keys. Support-to-evidence links are normalized into their own rows. Assertion objects and typed record content keep JSON where used by the physical design. The reader reconstructs the canonical content and verifies its digest. Traversal and classification indexes are derived and rebuildable. This physical normalization neither requires a second semantic model nor implies the complete serialized snapshot belongs in the model workspace. [DDL](source/apps/narys/src/feature/architecture/infrastructure/migrations/sqlite/0001_canonical_semantic_model.sql) · [Row codec](source/apps/narys/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-rows.ts)

## 6. Managed inputs, production proposal surface and skill

The session begins with a short instruction that points to the mounted skill and run manifest. It can read the entire authorized source through its local workspace. The staging tree also contains an inventory, pinned ontology definitions and constraints, a full structural snapshot, a task document with every record and evidence handle, and an exact schema with the enumerated subject, evidence and slot choices. The package is available to tools. There is no initial prompt concatenating the repository. The large snapshot is one JSON document and the current application supplies no separate SIR query or symbol lookup product. [Input tree and removal-impact matrix](architecture/runtime.md) · [Actual run manifest](artifacts/run-manifest.json)

| Contract layer | What it establishes |
|---|---|
| Shared proposal union | `proposeRecord`, `attachFacet`, `assertLiteral`, `assertReference`, `assertVocabulary`, `assertAssociation`, `withhold`. Every variant uses a granted or null context and nonempty granted evidence. |
| Actual `describeSoftware` grant | The generated schema exposes `proposeRecord` for exact `Component` and `Operation` slots, `assertLiteral` for `descriptiveName`, `assertAssociation` for `ExposesOperation`, and `withhold`. Facet, reference, vocabulary and context grants are empty. |
| Domain checks after schema | An allocated component has a class anchor. An operation has a supported callable anchor. Exposure requires the checked class-to-callable ownership pair. Evidence must support the exact selected subject or anchor. Reconciliation preserves established values, merges compatible support, and records withholding of disputed or unauthorized proposals. |
| Applicable ontology and admission | The selection manifest and dependency closure are validated. Importing an ontology makes its constraints available and leaves producer grants unchanged. Jena, source and graph checks still govern a candidate that passed proposal validation. |

[Production union](source/apps/narys/src/feature/semantic-model/domain/fact-proposals.ts) · [Grant factory](source/apps/narys/src/feature/semantic-model/domain/sir-semantic-naming.ts) · [Exact generated schema for this run](artifacts/describeSoftware.proposal.schema.json) · [Accepted and rejected schema probes](artifacts/proposals.probes.json)

The skill asks for a coherent repository-wide investigation, entry points and business vocabulary first, subsequent capability and behavior discovery, and explicit gaps or abstention. It discourages paraphrasing each trivial assignment. Coupling enters through the requirement to navigate structural SIR and cite caller-issued handles and slots in every applicable proposal. The deliverable is a granted fact artifact even when the discovery describes a cross-component workflow. The complete current skill and references ship in the ZIP. [Skill](source/.agents/skills/extract-semantic-model/SKILL.md) · [Runtime contract](source/.agents/skills/extract-semantic-model/references/runtime.md) · [Detailed skill audit](architecture/runtime.md)

The measured grant lists 52,045 subjects, 38,995 evidence handles and 812 allocation slots. Code review found no arbitrary former proposal or source cap on the full-source preparation path. Canonical source authorization, Git path confinement and regular-blob checks still apply. The 4,096-byte onboarding JSON bound protects a selector request. The source window adapter limits individual window requests to 1 MiB, and the inspector wire bounds excerpt length to 4,096 Unicode scalar values. The worker acquires full in-scope blobs through a different path. The default initial scene asks for 24 primary nodes, 48 total nodes and 80 edges. These limits contribute no cap on the amount of software knowledge persisted. [Setup route](<source/apps/narys/src/app/api/workspaces/[workspaceId]/setup/route.ts#L11>) · [Pinned source window](source/apps/narys/src/feature/architecture/infrastructure/analysis/pinned-git-source.ts#L117) · [Inspector schema](source/docs/design/projection/inspector/schemas/inspector-response.schema.json) · [Projection defaults](source/apps/narys/src/feature/semantic-model/application/projection/sir-workspace-reads.ts#L154)

## 7. Source anchors and binding after extraction

The source revision and canonical repository-relative path establish the file to inspect. A file digest plus a verified half-open UTF-8 byte interval establishes the referenced bytes. Compiler positions are converted from JavaScript and TypeScript offsets to UTF-8. Human line and column coordinates require their coordinate convention and conversion against those same bytes. An exact span can still support several record kinds. In the Narys sample, one call gives a `CallSite`, a `WrittenCallTargetReference`, and a `TargetBinding`; source alone supplies the evidence while the expected occurrence kind and applicable context identify the intended referent. File path alone generally resolves a source module only when exactly one applicable module is established. A name can be ambiguous across modules, overloads and scopes. Repeated text and anonymous symbols require context and position. [Source evidence policy](source/apps/narys/src/feature/semantic-model/domain/source-evidence.ts) · [Actual Narys records and excerpts](artifacts/narys-structural-slice.json) · [Anchor-resolution matrix](contracts/analysis.md)

The current SQLite indexes support graph, record, classification and evidence access by existing IDs. They do not expose a production service that accepts arbitrary source anchors and resolves them to a canonical subject. A pre-admission binder could use the in-process structural draft to find candidates and reject zero or ambiguous matches. Canonical PinnedEvidence verifies source bytes. CanonicalIdentity can allocate checked software and association identities after a finding is bound. Producer grants, conflict handling and admission still apply. Temporary finding-local IDs could join findings during this operation. Existing facts in the canonical model already use resolved IDs and require no change merely because resolution happened later. Material new semantics or allocation rules remain a separate decision. [Binding and rejection responsibilities](contracts/analysis.md)

## 8. Ontology expressiveness and the Narys workflow

The foundation expresses applications, logical components, membership, operations, exposure and implementation. Ordinary canonical associations can carry more than one relationship across declarations or implementing elements where the applicable constraints permit it. The production allocator currently binds one component identity to one class and one operation identity to one callable. That is narrower than the canonical representation. The background work, frontend/backend, SQL and authentication profiles contain relevant typed roles and findings. An applicable profile, a valid wire shape, a producer grant and a projected edge are separate checks. [Expressiveness table with exact kinds, ontology terms and constraints](contracts/analysis.md)

The handoff in Start analysis is evidenced by the **same workspace and revision key** across durable submission and claim, and the claimant’s eligibility and publication checks. The browser need not call the worker. Setup validates the selected repository, resolves the branch to a commit and creates the workspace, access grant and job in one transaction. `SqliteSirJobs.claim` selects due queued work with an absent or expired lease, and returns that exact revision. The worker reconstructs its run from the claimed revision and the saved repository. Publication uses the live lease and desired generation, and finishes the exact job with the corresponding snapshot. Earlier admitted revisions remain available if a new publication fails or is stale. [Exact code and stage ranges](workflow-analysis/analysis.md)

Work definitions, admissions, handlers, SQL effects and verified source anchors can describe participants and parts of the handoff. The pinned background-work shape for `WorkerBinding` requires one `WorkItem` and one `WorkHandler`. The extension registry marks `WorkItem` as scenario or external-observation knowledge. The graph integrity rules reject it in a static repository snapshot, and production stores only repository-static analysis for this worker. That is a genuine cross-contract constraint for this exact binding route. Ordinary call edges, the synchronous `DataAccessHandoff` and an intraprocedural `ControlFlowTransition` carry different semantics. A `BehaviorPath` continuation alone does not establish an asynchronous durable handoff with job correlation. [Detailed compatibility analysis](contracts/analysis.md)

The locally replayed structural slice describes the **committed input at 84f4d3e**. It records real worker and setup-related callables and the compiler-declared worker environment parser binding. The live orchestration investigation describes the **current working tree**. These sources describe different implementations of the product. Current `CanonicalAnalysisRunner` calls and canonical queue writes cannot be inferred from records extracted from the older committed implementation. The workflow analysis uses the current complete source files for those claims. [Pinned structural slice](artifacts/narys-structural-slice.json) · [Current workflow evidence](workflow-analysis/analysis.md)

## 9. Projection across five levels

| Level | Evidence in production | Remaining gap for the real workflow |
|---|---|---|
| Software architecture | Architecture perspective, application or component candidates, and inventory-backed fallback | Current structural extraction supplies no application-wide onboarding responsibility map. The semantic grant has narrower anchors than cross-file responsibilities. |
| Component capabilities | `ExposesOperation` with witnessed scope, separate from `ImplementedBy` | Specialist browser, HTTP, auth, SQL and work views require admitted records, semantic grouping and projection support. |
| Capability implementation | `ImplementedBy` and callable-body routes with checked evidence | The production browser adapter filters some valid server actions and discards witnesses. |
| Application service or workflow | Reference navigation through a declared target, behavior-group membership when present | The actual durable handoff needs semantic proof and a supported workflow relationship or composition. A declared target lookup only follows a call. |
| Individual constructs | Typed occurrences, exact relationships and ports for supported transitions, explicit gaps, source evidence | Unsupported TypeScript behavior is still partial. Active browser inline expansion support is narrower than the projector contract. |

The projector can open an admitted application or unique exposed boundary, a root body when unambiguous, or the inventory. It creates placement and port IDs separately from canonical identities. It can allocate visible endpoints and report omitted or hidden behavior under explicit display budgets. Current general relationship selection admits `DependsOn`, `ExposesOperation` and `ImplementedBy`; registry entries for other witnesses by themselves do not cause production edges. The browser action adapter independently filters action lenses and clears route or expansion state in cases documented in the workflow audit. The active Storybook uses canonical response fixtures and the shared canvas. A fixture rendering validates the interface and rendering behavior for those fixtures. The report bundle includes a schema-checked production projector response from the actual locally replayed structural snapshot, labeled with fixture source status because it was not published. [Workflow and projection audit](workflow-analysis/analysis.md) · [Local replay projection](projection-analysis/local-replay-reference.scene.json)

## 10. Classified gaps

| Category | Observed behavior and basis | Required capability and change boundary |
|---|---|---|
| Ontology or SIR, static async handoff | Work-definition and handler vocabulary is available. The WorkerBinding and WorkItem constraints conflict with repository-static admission for that route. [Audit](contracts/analysis.md) | Establish correlated schedule or enqueue and claim or dispatch as static, conditional implementation knowledge without fabricating a runtime item. Test a valid composition of existing relations. A targeted ontology or SIR amendment is necessary if existing semantics cannot express the correlation without loss. |
| Structural extraction | Compiler contexts and declared bindings are available. Runtime DI, complete control flow and specialist SQL or background work derivation remain partial. [Extractor audit](contracts/analysis.md) | Add only evidence-backed producer capabilities required for a journey. Preserve explicit gaps. A missing fact in extraction does not establish a canonical type gap. |
| Semantic extraction | Skill asks for whole-repository responsibilities. The failed run never produced a hosted result and local fixtures only establish permitted mechanics. [Runtime audit](architecture/runtime.md) | Measure real workflow extraction. Quality and omission rates remain undetermined. |
| Proposal contract | The generated graph proposals require preissued handles and limit kinds and values for the active grant. [Actual grant](artifacts/describeSoftware.task-grant.json) | Accept source-first findings and explicit uncertainty through a reviewed input boundary. Only change the canonical SIR for evidenced representation gaps. |
| Identity binding | Current grants resolve approved handles before session submission. Component allocation derives its key from one class anchor. [Audit](contracts/analysis.md) | Resolve anchors after extraction, preserve uniqueness and adapt the identity policy for checked multi-declaration abstractions where needed. |
| Admission | Actual Jena, schema, source and graph checks run, with profile and static-mode restrictions. Early hosted submission failure bypasses structural fallback. [Runtime audit](architecture/runtime.md) | Preserve fail-closed checks. Decide how verified partial outcomes and uncertain provider submissions should behave before reattempts. A contract change applies if current admitted modes preclude a required static concept. |
| Persistence | Canonical facts, independent support and sealed snapshots survive row reload. The structural intermediate is rebuilt during the extraction lifecycle and source-anchor lookup is absent. [Row codec](source/apps/narys/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-rows.ts) | Keep one authoritative model and verify retry equivalence. Add checkpoint or lookup infrastructure only where an observed need justifies it. |
| Projection | Production direct edges and scopes are narrower than the federation and registry. [Workflow audit](workflow-analysis/analysis.md) | Select and summarize an admitted workflow with witnessed endpoints and uncertainty. Different semantics may require a new approved projection lens or an explicit use of an existing one. |
| Rendering | Shared workspace provider filters valid actions for structure, implementations and inline expansion, and strips route state in tested cases. [Workflow audit](workflow-analysis/analysis.md) | Preserve supported typed actions and history in the production integration. This is separate from semantic discovery or ontology authoring. |
| Provider transport and diagnostics | Single uncompressed tar exceeds attachment limit, and the terminal error drops the underlying provider response. [Failed-run evidence](artifacts/failed-run.json) | Use a lossless provider-compatible staging strategy and retain safe status, code, parameter and request identifiers. Packaging changes do not expand semantic authority. |

## 11. Source-first alternatives

| Criterion | A. Source and structured findings | B. Source plus compact symbol intelligence | C. Source plus queryable analysis index |
|---|---|---|---|
| Reuse and complexity | Keeps source acquisition, sandbox, artifact transport and canonical admission. Moves identity binding later and replaces the grant as the investigation contract. | Adds a deterministic export of compiler paths, symbols, applicable contexts and selected bindings. Same later binder. | Adds index build, query interface, version/capability packaging, integrity and monitoring. Reuses proven read structures where possible. |
| Expressiveness | Determined by the findings contract, binding and canonical semantics. | Same. More precise navigation can make some supported findings easier to discover. | Same. Queryable structural facts help investigation without creating a semantic producer. |
| Identity and evidence | Model supplies exact pinned source anchors and proposal-local references. Binder verifies and selects or rejects. | Candidate symbol and span hints assist the model and remain subject to the same binder. | Stable lookup results can expose exact candidates. Final acceptance still validates evidence and authority locally. |
| Context and transport | Source, guidance and findings only. Smaller than the measured package. Search effort and quality remain to be tested. | Small deterministic metadata supplements natural source exploration. Exact size depends on fields and coverage. | Tool responses consume context in proportion to queries. Index transfer or remote access has operational cost. |
| Failure and scale | Ambiguous anchors and missed cross-file paths are visible failure modes. Whole repository stays available. | Incomplete or stale compiler indexes can bias exploration. Keep fallback source exploration and record coverage. | Query failures, stale indexes, visibility and confinement require explicit handling. Add only if measured demand justifies it. |
| Domain impact | Add a findings boundary and narrow deterministic binder. Reuse snapshot identity and evidence. | Define index as a derivative artifact, with no second authoritative domain model. | Keep CQRS read models derivative and separate from authoritative SIR. Protect complete authorized source access independently. |

The smallest **validation experiment** is A on a pinned workflow with an explicit reference and strict post-binding, then B with the same model, source authority, output expectations and declared budget. A is a hypothesis, since there is no completed live evidence that source alone gives adequate discovery coverage. B is a plausible addition when unambiguous location or cross-file resolution drives errors. C needs evidence that file or compact-index exploration repeatedly fails. None resolves the canonical durable handoff question by itself.

An illustrative source-first finding can say that the setup writer creates queued work and a separate worker claims it using the same workspace and revision. It should cite the request-side write, worker selection predicate and runner dispatch, distinguish delayed eligibility from immediate execution, and leave the runtime status unknown. Proposal-local steps can name and link these participants. The binder can verify source revision, exact ranges and unique canonical declarations. Selecting the workflow boundary and intended responsibility remains an evidenced interpretation. Existing work and SQL terms capture part of the result. The progression and correlation need the explicit architectural decision above. [Worked finding and category mapping](contracts/analysis.md) · [Actual workflow evidence](workflow-analysis/analysis.md)

## 12. Outstanding decisions and evaluation

| Decision for architecture review | Evidence needed |
|---|---|
| Scope of the first source-first finding contract | Show a single pinned, end-to-end Narys workflow with implementation, evidence and uncertainty. Keep production instructions generic and put Narys-specific expectations in evaluation. |
| Static handoff semantics | Decide whether registered relationships and qualifiers can preserve identity, eligibility and causal progression in a static repository snapshot. Establish a checked counterexample where unrelated readers and writers use the same table. |
| Post-analysis identity policy | Decide how to identify a logical multi-member component or stage, and what to do when two proposals disagree about membership. Require deterministic evidence and non-guessing outcomes. |
| Optional symbol artifact | Measure the effect on ambiguous bindings, unsupported relationships, correct source citations, time and model usage at matched source scope. |
| Repository-level navigation | Establish an admitted architecture overview and workflow perspective with evidence-backed drill-down. Independently validate projector action semantics and mounted frontend behavior. |

The repository includes Promptfoo live and recorded configurations, a provider that uses published canonical data and local assertions. The current tests establish deterministic structural fixture checks, schema rejection, authority and binding fences, source and SQLite integrity, and projection and inspector parity on approved authored inputs. The Narys and Next.js specialist expectations exceed the active production naming grant. The existing evaluations do not establish completeness for architectural grouping, cross-process workflow reconstruction or async correlation from real extracted snapshots. No paid run was executed for this investigation. [Evaluation plan](source/docs/extraction/evaluation.md) · [Current evaluator](source/apps/narys/evals/extraction/) · [Evaluation audit](architecture/runtime.md)

The comparison should score admitted canonical observations against a human-verified workflow trace, including required stages, exact source spans, supported inter-stage relationships, absence of false direct calls, conservative outcomes and explicit abstentions. Compare retrieval, binding, admission and projection separately so one success cannot obscure a missing link elsewhere. Record run configuration, duration and usage. Replay recorded outputs locally and use the same producer and evidence gates for prospective live trials.

## 13. Mandatory conclusions

| # | Question | Answer and evidence status |
|---:|---|---|
| 1 | Why does the current semantic pipeline require SIR? | **Established.** It uses the structural candidate to determine authorized subjects, evidence, slots and allowed proposal values before investigation. It also supplies the full candidate as investigation input. |
| 2 | Which code establishes the dependency? | **Established.** `CanonicalAnalysisRunner.prepare/inputs`, `SirSemanticNaming.task/handles`, `SirSemanticBoundaries`, and `SirFactProposalSchema`. The provider transports opaque bytes. |
| 3 | Why is the task about 12.7 MiB? | **Established.** The 12,301,237-byte task includes grants and exact handle-to-record/evidence maps. The 1,054,508-byte schema enumerates permitted choices. |
| 4 | What does Codex require? | **Established today.** Source, scope/pins, skill, ontology guidance, exact grant, schema and handles are supplied by the contract. **Inferred for source-first.** Source, investigation guidance and an evidence-backed output boundary suffice to attempt discovery. |
| 5 | What can remain local? | **Inferred.** Canonical raw assertions, supports, full graph, derived indexes, final identity policy, reconciliation, admission, persistence and projection. Current handle-dependent output must change first. |
| 6 | Can the federation express logical responsibilities? | **Established.** Core components, applications, operation exposure, implementation and behavior abstractions express substantial parts of this. |
| 7 | Can components span declarations? | **Established at contract level.** Membership is expressible. Active allocation anchors one component to a class and does not grant general multi-declaration grouping. |
| 8 | Can capabilities span implementations? | **Established at contract level.** Ordinary relationships have canonical endpoints and can describe multiple implementation links where allowed. Active operation issuance has one callable anchor. |
| 9 | Can SIR express end-to-end workflows? | **Established in part.** Existing operations, paths, work roles and references are useful building blocks. Complete static, evidence-backed progression across a durable boundary is undetermined beyond the identified binding gap. |
| 10 | Can SIR represent durable async handoffs? | **Established in part.** Participants and relevant state effects are expressible. The exact WorkItem/WorkerBinding route conflicts with static admission. Generic static enqueue-to-claim correlation remains a design question. |
| 11 | Is progression distinct from control flow? | **Established.** Behavioral paths, ordinary relationships, work objects and transitions have different constraints. An intraprocedural transition has a callable owner. A chain of path continuations alone supplies no durable correlation. |
| 12 | Which concepts are unavailable to current proposals? | **Established.** General architectural relationship and membership proposals, rich specialist effects and facets, explicit inter-process handoff or workflow construction, behavior group allocation and alternative implementation witnesses. |
| 13 | Can Codex investigate source without seeing SIR? | **Inferred.** Current hosted tools can explore authorized files. Quality and coverage of the proposed output are undetermined until evaluated. |
| 14 | Can Narys bind by source anchors? | **Established prerequisites, inferred architecture.** Pins, exact byte evidence, typed records and identities exist. A general late binder is absent. |
| 15 | Which anchors resolve uniquely? | **Established conditionally.** Pinned origin, canonical path and exact span plus record kind, owner and context where necessary. Require a single verified candidate. File name, bare symbol or excerpt alone is insufficient in general. |
| 16 | Can identities be established afterward? | **Inferred.** Existing policies can compute identities as soon as the application verifies the domain identity basis. Multi-member abstractions need an agreed allocation policy. |
| 17 | Which code can be reused? | **Established.** Pinned source and inventory, TypeScript analysis, `CanonicalIdentity`, `PinnedEvidence`, `SirDraft`, reconciliation, `SirSnapshot`, Jena, canonical repositories and projection. The current grant resolver is reusable only at its matching boundary. |
| 18 | Smallest viable change? | **Inferred hypothesis.** Source and existing metadata to one session, narrow findings output, late exact-anchor binding, and reuse of authority and admission. Measure a compact symbol artifact only where needed. |
| 19 | Does the model support the five-level journey? | **Established in part.** Composition, capability, implementation, executable scopes and reference navigation exist. Architecture discovery, cross-component modeling and renderer parity leave the complete journey unverified. |
| 20 | Can extraction establish architecture grouping? | **Established in part.** It can allocate class-backed components and expose their operations. Multi-declaration grouping across process boundaries is unavailable through the current task. |
| 21 | Can workflows connect to computational detail? | **Inferred, with established primitives.** Source evidence and typed canonical references can connect supported stages. The durable correlation/progression contract and producer need closure. |
| 22 | Where do the gaps belong? | **Established.** Different gaps occur in structural extraction, proposal authority, binding, static admission semantics, projection selection and browser action handling. See §10 for classification. |
| 23 | What would prevent the single-canvas experience? | **Established blockers.** A generic static durable handoff has no demonstrated canonical route in current code. A second issue is frontend loss of some valid server navigation witnesses. |
| 24 | Can the entire SIR remain local? | **Inferred.** Approved admission and projection use a complete local snapshot. Current transport dependency can move behind finding binding without adding another canonical store. |
| 25 | Is source-only sufficient initially? | **Undetermined for quality.** It can support a bounded, meaningful first comparison with a manually verified workflow. A successful answer needs measured attribution and admissibility. |
| 26 | Would compact symbol intelligence add value? | **Inferred.** It may improve resolver precision and discovery of cross-file references. Incremental value remains to be measured with matched cases and budget. |
| 27 | Which provider constraints remain? | **Established.** 50 creation attachments, 50 MiB per copied file, inline and output file constraints, cost and sandbox capabilities. Documented details and incident evidence are in the runtime audit. |
| 28 | Which restrictions need attention? | **Established.** No former fixed grant counts or 400 KB cap on this path. One uncompressed attachment is a transport choice. Temporary upload TTL, lease and recovery windows govern operations and require evidence for slow runs. Projection budgets are request behavior. Supported languages, grant and static modes are implementation boundaries. [Operational limits](architecture/runtime.md) |

## 14. Verification and unavailable evidence

Read [verification results](measurements/verification.md) for exact commands, execution results, and what each check establishes. This report is an evidence-backed investigation and provides planning input. It grants no implementation approval.

- The original provider error body and request ID were discarded. The measured file and documented attachment ceiling establish a concrete incompatibility. An exact remote error string, successful compressed attachment and provider-side execution remain unavailable.
- The replay verified the old committed source through the current extractor and staging double. The structural slice was not published or admitted by the failed live job. The generated projection is an offline, schema-checked reference traversal. It does not show production onboarding after publication.
- The actual runtime path can build and validate proposal syntax and preserve structural integrity. Architectural quality, supported generic handoff inference, effect provenance at scale and exact source-to-golden fidelity are still empirical questions.
- The ZIP contains scoped evidence and complete included modules at their original paths. It omits credentials, browser/session state, live database content beyond selected diagnostic fields, the full large snapshot, and unrelated working-tree data.
