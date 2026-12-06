# Source-first extraction implementation report

The worker sent repository source and investigation guidance to one managed session for Narys at `84f4d3eb95254e53902496a1d6b0a66125e66f71`. It bound the returned findings locally and published an immutable canonical SIR in a disposable evaluation workspace. The sealed result describes architecture, capabilities and three workflows. Live acceptance is still open for branch publication and two types of implementation meaning. [Specification](SPEC.md) · [Evaluation record](EVALUATION.md) · [Progress](PROGRESS.md)

## Architecture

```mermaid
flowchart TD
  Pin["Pinned repository and complete inventory"] --> Package["Authorized source package"]
  Package --> Compiler["Local TypeScript compiler"]
  Package --> Hosted["Managed investigation"]
  Hosted --> Findings["Validated source-anchored findings"]
  Compiler --> Bind["Resolve anchors and reconcile canonical facts"]
  Findings --> Bind
  Bind --> Admit["Verify schema, pinned bytes, ontology and reproduction"]
  Admit --> Seal["Seal the SIR and advance the eligible SQLite head"]
  Seal --> Read["Serve authorized projections and evidence"]
```

| Responsibility | Implementation |
| --- | --- |
| Extraction lifecycle and publication eligibility | `ExtractionRun` governs phase changes and artifact references. `WorkspaceModelHead` checks the target generation and coverage for advancement. [Run](../../../apps/worker/src/feature/semantic-model/domain/extraction-run.ts) · [Head](../../../packages/workspace/src/feature/semantic-model/domain/workspace-model-head.ts) |
| Canonical candidates and admission | `SirDraft` collects candidate knowledge. `SirSnapshot` admits it after mandatory validation. Canonical records, contexts and evidence retain their identities. [Draft](../../../packages/workspace/src/feature/semantic-model/domain/sir-draft.ts) · [Snapshot](../../../packages/workspace/src/feature/semantic-model/domain/sir-snapshot.ts) |
| Deterministic binding | `SourceAnchor` describes a source occurrence. `SourceAnchorResolver` verifies it against the pinned bytes and compiler index. `WorkflowEvidencePolicy` checks handoff mechanics. `SirFactReconciliation` reconciles compatible assertions and their independent support. [Anchor](../../../apps/worker/src/feature/semantic-model/domain/source-anchor.ts) · [Resolver](../../../apps/worker/src/feature/semantic-model/domain/source-anchor-resolver.ts) · [Handoff policy](../../../apps/worker/src/feature/semantic-model/domain/workflow-evidence-policy.ts) · [Reconciliation](../../../apps/worker/src/feature/semantic-model/domain/sir-fact-reconciliation.ts) |
| Application and infrastructure | `CanonicalAnalysisRunner` uses the pinned source, managed session and job ports. `SemanticBindingService` allocates verified contributions. The Git, SDK and SQLite adapters handle acquisition, investigation and publication. [Runner](../../../apps/worker/src/feature/architecture/application/canonical-analysis-runner.ts) · [Binding](../../../apps/worker/src/feature/semantic-model/application/semantic-binding.ts) · [Job port](../../../apps/worker/src/feature/semantic-model/application/canonical-analysis-jobs.ts) · [SQLite jobs](../../../apps/worker/src/feature/semantic-model/infrastructure/persistence/sqlite-sir-jobs.ts) |

## Managed inputs

The original run restored 323 files beneath `/workspace/investigation`. The source consisted of 306 pinned files and configuration with 3,448,579 bytes. The entire staged payload was 3,705,134 bytes. A single gzip attachment used 833,031 bytes. The complete 1,822-entry tracked inventory stayed local. [Package construction and paths](../../../docs/extraction/README.md) · [Transport comparison](EVALUATION.md#transport-comparison)

```text
/workspace/investigation/
  source/<authorized repository path>
  inputs/run.json
  inputs/repository-inventory.json
  inputs/semantic-findings.schema.json
  inputs/ontology-guidance/index.json
  inputs/ontology-guidance/<module>/ontology.ttl
  capabilities/skills/extract-semantic-model/SKILL.md
  capabilities/skills/extract-semantic-model/references/runtime.md
  capabilities/skills/extract-semantic-model/references/semantics.md
```

The input contains zero structural SIR records, canonical assertions, full provenance, enumerated subject or evidence handles, or identity slots. The worker verified the exact input fingerprint before reusing the completed receipt. [Transport tests](../../../apps/narys/tests/unit/sir-managed-session.test.ts) · [Findings contract](../../../apps/worker/src/feature/semantic-model/contract/semantic-findings-contract.ts)

The job retains a private digest for the source scope. The completed Narys replay reconciled all 306 included files and 1,516 excluded entries against the pinned tree and verified input package. [Retained source scope](EVALUATION.md#retained-source-scope)

## Findings and binding

- **Architecture.** “Repository onboarding and analysis admission” links five modules covering workspace commands, repository analysis, extraction admission, checked evidence and GitHub access. Its component participation links refer to existing elements. [Admitted examples](EVALUATION.md#representative-admitted-findings)
- **Capability.** “Configure a repository or repository area” has evidence from the setup route and connects to `WorkspaceCommands.configure`, `WorkspaceCommands.configureBranch`, and the SQLite configuration writer. [Admitted examples](EVALUATION.md#representative-admitted-findings)
- **Implementation meaning.** A local replay with supplied anchors sealed the group that orders runnable work and selects a due scope. The protected view opened both members, the interpretation of the due-selection call, and the bound `runnable` body. Hosted discovery of these findings remains open. [Implementation meaning evidence](EVALUATION.md#protected-implementation-meaning-replay)
- **Anchor outcomes.** All 153 distinct hosted evidence anchors verified. Initial resolution matched 79 of 85 distinct typed referents. When a full line matches several expressions, the resolver withholds the referent until the range and expected kind identify one. Unsupported typed anchors remain gaps. [Resolution evidence](EVALUATION.md#source-anchor-resolution) · [Ambiguity regression](../../../apps/narys/tests/unit/sir-source-anchor-binding.test.ts)
- **Identity and support.** Verified members and occurrences determine canonical identity. Reordering members and renaming finding aliases preserve identity. Compatible assertions retain independent support. An unproved transition stays out of the workflow, and its verified evidence remains inspectable on the gap. [Identity checks](../../../apps/narys/tests/unit/sir-semantic-binding.test.ts) · [Reconciliation checks](../../../apps/narys/tests/unit/sir-reconciliation.test.ts) · [Workflow gap](EVALUATION.md#workflow-gap-verification)
- **Qualified invocations.** A verified proposal supports the exact compiler-established call and target binding. A different target or a contextual target without an established ingress stays withheld. [Pinned invocation proof](EVALUATION.md#qualified-invocation-findings)
- **HTTP registrations.** The TypeScript producer derives receiving applications, method-specific operations and their exact handlers for checked Next.js App Router routes. It found four such operations on the pinned Narys revision using the existing canonical vocabulary. [Route registration evidence](EVALUATION.md#nextjs-route-registrations)
- **Specialist coverage.** The SIR records coverage for each checked route operation, HTTP receiver and durable handoff. An unresolved assessment links to the affected subject and a source-backed gap. [Coverage behavior](../../extraction/README.md)
- **Browser requests.** A verified rendered browser action can bind a request to an operation owned by its application. The TaskBoard replay preserved the nonblank-title condition. The Narys replay kept both setup form guards and reached the registered POST through the supplied callback and the exact mutation options. [TaskBoard evidence](EVALUATION.md#browser-request-workflow) · [Narys setup evidence](EVALUATION.md#narys-browser-setup)

## Canonical amendments

The software ontology and Background Work and Events ontology both released `0.1.0-draft.4` for the amended definitions. SIR writes use draft.4. The SQLite reader validates previously sealed draft.3 rows against their stored contract and verifies their original digest. Projection and inspector use the draft.2 wire contracts. [Software vocabulary](../../../packages/ontology/software/ontology.ttl) · [Work vocabulary](../../../packages/ontology/background_work_and_events/ontology.ttl) · [Generated SIR schema](../../../packages/sir/executable/generated/snapshot.schema.json) · [Snapshot version dispatch](../../../packages/workspace/src/feature/semantic-model/infrastructure/serialization/sir-snapshot-schema.ts)

| Canonical addition | Meaning, identity and invariant |
| --- | --- |
| `WorkflowDefinition` | Identifies a source-defined objective by scope, verified entry participants and occurrences, and supported outcomes. |
| `WorkflowStep` | Identifies one existing participant at a verified occurrence within that workflow. |
| `WorkflowTransition` | Identifies two steps, a progression mechanism and exact witness. It preserves applicable conditions and claim basis. |
| `StaticWorkHandoff` | Reuses the work admission, definition, handler and mediator. Its identity includes the claim and dispatch sites and proven keys. The witness represents possible work under source conditions. An individual `WorkItem` remains restricted to its existing runtime analysis modes. |
| `ComponentParticipation` and `semanticDescription` | The software ontology records cross-cutting participation and evidence-backed meaning. Participation has its own association between the canonical component and participant. Descriptions remain assertions on an existing subject. |

ROBOT/HermiT and Jena verified the ten module manifests. The executable contract, federation equivalence, SHACL, SQLite round trips and static-mode rejection cases passed. [Verification record](PROGRESS.md#verification) · [Workflow constraints](../../../packages/ontology/software/relationships.md#source-defined-workflows) · [Handoff constraints](../../../packages/ontology/background_work_and_events/relationships.md#static-work-handoff)

## Observed workflows

The branch workflow starts at the setup POST. Its evidence follows the configuration call, the saved branch pin, a qualified handoff into the indexing worker, and a second qualified handoff into extraction. Those handoffs correlate the same `commit`, `id`, and `workspace_id`. The claims preserve the readiness and lease predicates, and the invocation path reaches `ExtractionAdmission.check`. The proposed branch publication step is unconnected in the hosted seal. The independent expectation requires a subsequent qualified claim and a connected publication decision. [Qualified replay](EVALUATION.md#qualified-handoff-replay) · [Independent expectations](EVALUATION.md#independent-expectations-for-the-live-source)

The selected-area workflow has a complete path from setup and authorization through the fenced `analysis_job` claim to the atomic publication writer. Its correlation keys include the job ID, selected path, repository, revision and workspace. A separate offline probe with supplied anchors sealed the ten-step receipt-to-publication workflow from the same Git revision. Its repeat and exhaustion transitions preserve the exact saved position and the later lease. [Selected-area workflow](EVALUATION.md#selected-area-onboarding) · [Receipt cursor replay](EVALUATION.md#receipt-cursor-resumption)

The local batched-worker workflow starts with the direct checkpoint write. It follows the later lease to the exact `stageOrPublish` invocation. A replay of the archived worker with in-process verification and composition reopened SQLite after the fenced save, then published one map using the saved scope. [Direct checkpoint evidence](EVALUATION.md#direct-checkpoint-continuation)

## Five-level exploration

The protected scenes derive from retained-receipt seal `6f74c490`. Opening the branch pin from the workflow and opening it from the capability resolve to the same `configureBranch` callable. The inspector returns the selected handoff's canonical witness, claim, correlation keys, conditions and source. [Projection examples and API requests](PROJECTIONS.md#narys-browser-setup)

| Level | Observed selection | Returned scene |
| --- | --- | --- |
| System architecture | Narys private architecture workspace and its admitted responsibilities | 10 nodes and 4 edges |
| Component capabilities | Repository onboarding and analysis admission | 12 nodes and 9 edges |
| Capability implementation | Configure a repository or repository area | 5 nodes and 4 edges |
| Workflow collaboration | Build the first map for a selected repository branch | 11 nodes and 8 transitions |
| Computational occurrence | The referenced `configureBranch` implementation, including its writer invocation | 113 nodes |

The default production build served the same seal through the protected HTTP routes. It reopened the qualified handoff and exact writer invocation, returned all 1,822 tracked entries from pinned Files, and rejected both the signed-out request and subsequent requests after role revocation. GitHub responses came from a local fixture backed by the pinned Git source. [Production HTTP evidence](PROJECTIONS.md#production-http-replay)

## Evaluation

| Check | Observed result |
| --- | --- |
| Hosted discovery | One completed turn, 21 findings, 6,582,884 tokens and 11 cents. |
| Deterministic binding | 14 accepted findings. The sealed graph contains five capabilities, two components, three workflows, 21 workflow steps, and 13 transitions. |
| Canonical admission | Jena validated 1,147,914 assertions in the retained-receipt replay with specialist coverage. SQLite published generation 1. The final compiler independently reproduced the exact seal with Node's default heap. [Worker replay](EVALUATION.md#specialist-coverage-in-the-sealed-replay) |
| Protected projections | All five levels and the pinned handoff and source reads passed. |
| Recorded Promptfoo | Bank Account, Next.js TaskBoard and Tinybench passed. Narys passed seven of ten checks. Publication progression, behaviour grouping and due-work interpretation remain open. |

The measured comparison uses the same pinned source files in both paths. The local historic provider double received 319,808,537 staged bytes including 301,419,235 bytes of structural SIR. The actual hosted path used the 833,031-byte gzip attachment. Regression fixture findings, replay of the retained hosted artifact, and a fresh hosted run establish different parts of acceptance. [Comparison and evaluation results](EVALUATION.md)

## Cutover and maintained files

- The application coordinator and source package replaced the old infrastructure runner and structural-SIR input. The managed semantic session and the strict findings decoder replaced `managed-sir-session.ts`, `fact-proposals.ts`, `sir-fact-proposal-schema.ts`, and `sir-semantic-artifacts.ts`. The cutover removed repo-enumerated identity allocation in `sir-semantic-naming.ts` and `sir-semantic-boundaries.ts`, along with the old ontology-selection, advisory-coverage and provider proposal schemas. [Active runtime](../../../apps/worker/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts) · [Cutover tests](../../../apps/narys/tests/integration/sir-worker-cutover.test.ts)
- The SQLite migration records the canonical job outcome. It rolls back if earlier-format submitted work is still queued and preserves terminal receipts. Generated SIR, ontology, projection and inspector definitions feed the same canonical pipeline. Promptfoo keeps revision-specific expectations in the evaluation boundary. [Migration verification](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-002-atomic-publication.md) · [Evaluation harness](../../../apps/narys/evals/extraction/README.md)
- The production canvas remains under frontend ownership. The backend handoff identifies the action filters, discarded route witness and missing relationship citation handling. It describes the typed changes needed in the existing adapter. [Frontend handoff](PROJECTIONS.md#browser-integration)

## Open evidence and decisions

- **Workflow expressiveness.** Draft.4 cannot witness the checked outcome crossing the two awaited returns before receipt persistence. The exact return path and the absent canonical witness were verified on the pinned source. A versioned witness is pending approval. [Return-boundary evidence](EVALUATION.md#direct-checkpoint-continuation)
- **Hosted acceptance.** The original receipt omits the required implementation meaning. A fresh hosted submission needs authorization. A reported live success requires the resulting findings to meet all three open checks in the sealed snapshot. [Promptfoo evidence](EVALUATION.md#implementation-meaning-checks)
- **Read cost.** Reuse of the verified graph reduced later projections to 0.46–0.60 seconds and inspector requests to 3.2–3.7 seconds on the hosted seal. The first architecture scene still took 22.7 seconds. The process reached 5,238 MiB resident memory. A cold read or an invalidated graph still requires a full restore. [Read measurements](PROJECTIONS.md#reusing-verified-snapshots)
- **Release continuity.** The source-first worker replay retained the prior map through an earlier retry and an independently supported comparison. It recovered and activated the already sealed later map. The protected comparison endpoint returns completed pairs. Pending merge disclosure and verification against an immutable integration candidate remain open. Any outstanding earlier-format provider receipt must be reconciled with its existing worker before deployment. [Continuity evidence](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/verification/PROP-003-contiguous-map-advancement.md) · [Cutover notes](../../../docs/extraction/README.md)
