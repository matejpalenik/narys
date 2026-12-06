# Ontology development record for Background Work and Events

- Record format: 1
- Ontology slug: `background_work_and_events`
- Owner: Narys product owner for scope and approval. Module maintainer open.
- Working directory: `packages/ontology/background_work_and_events/`
- Current stage: 7
- Next action: Run the integrated release validation and review the software migration.
- Release: `0.1.0-draft.3` — software integration draft; previous approvals below are historical. Revalidation pending.

## Current checkpoints (previous approved snapshot)

| Step | State | Reviewed revision / digest | Approval reference | Verification |
|---|---|---|---|---|
| 1 — Domain and scope | approved | DEC-002. [Reviewed record](validation-reports/run-h0cGiX/approved-record.txt), SHA-256 `9ff332f9bd8082c36f852ddbc01b7907cea4a7c4f4454ae3e53a3ac58ee546d3`. [Reviewed manifest](validation-reports/run-h0cGiX/approved-manifest.txt), SHA-256 `572e701864bc687c3da772b859bf01de8a075cb635c465c260d64f4dc377bb09`. | DEC-003, 2026-12-02 | CHECK-001 passed |
| 2 — Reuse | approved | DEC-004. [Reviewed record](validation-reports/run-KBtCSZ/approved-record.txt), SHA-256 `25f06ba854d7c3415744c47758382fb6f9937e428da210c38845aef584aeb8b9`. [Reviewed manifest](validation-reports/run-KBtCSZ/approved-manifest.txt), SHA-256 `572e701864bc687c3da772b859bf01de8a075cb635c465c260d64f4dc377bb09`. | DEC-005, 2026-12-02 | CHECK-002 passed |
| 3 — Terms | approved | DEC-006. [Reviewed record](validation-reports/run-vUFkrk/approved-record.txt), SHA-256 `17f4bf368ceb08de742463ee797e722773015777fb6655e9be6f2256a132dec1`. [Reviewed glossary](validation-reports/run-vUFkrk/approved-glossary.txt), SHA-256 `db192567a56a25d15950314f06655131185818dd804dfa8da7526a4deecb52b7`. [Reviewed manifest](validation-reports/run-vUFkrk/approved-manifest.txt), SHA-256 `572e701864bc687c3da772b859bf01de8a075cb635c465c260d64f4dc377bb09`. | DEC-007, 2026-12-02 | CHECK-003 passed |
| 4 — Classes | approved | DEC-008. Reviewed artifact hashes in Step 4. [Reviewed record](validation-reports/run-ryOtOs/approved-record.txt), SHA-256 `3e8f16cc228a79194d986f50ff2335335f0b67d8b5f6b1e87f5ddba0d921be9a`. | DEC-009, 2026-12-02 | CHECK-004 passed |
| 5 — Properties | approved | DEC-010. Reviewed artifact hashes in Step 5. [Reviewed record](validation-reports/run-Nbpd0N/approved-record.txt), SHA-256 `cea97c15e6ce1956baf90be8359f1e3c295cf0dc395547b8ad8cd755a8866674`. | DEC-011, 2026-12-02 | CHECK-005 passed |
| 6 — Facets | approved | DEC-012. Reviewed artifact hashes in Step 6. [Reviewed record](validation-reports/run-afyYV9/approved-record.txt), SHA-256 `0f59f3daa47d8949efbe94c5ceabc45c949b5f168ab126ec7cba720bd9c47cab`. | DEC-013, 2026-12-02 | CHECK-006 passed |
| 7 — Instances | approved | DEC-014. Exact candidate under Final release checkpoint. | DEC-015, 2026-12-02 | CHECK-007 passed |

## Step 1 — Determine domain and scope

### Purpose and boundaries

| Field | Proposed scope |
|---|---|
| Domain | Source-defined background work and events. Describe how work becomes eligible, how a worker claims an attempt, how failure or lease expiry affects retries, and which outputs a successful attempt can publish. |
| Purpose and users | Engineers and coding agents should be able to follow a change from the request or event that starts work through to the worker and revision-scoped output. Readers should be able to inspect the source for each transition and identify a missing link before changing the workflow. |
| First case | In Narys at `f262cd016389982f9e8426c2d16a8650f1e5fce7`, follow successful workspace setup into the starting-map job and its leased consumer. Start at the setup writer boundary identified by the existing auth–backend work. S02, S04–S07. |
| Second case | At the same pin, follow an eligible GitHub delivery into a durable receipt, a branch scan, discovered integration work, merge analysis, and a checked comparison. Include scheduled scans as the alternative trigger. S08–S12. |
| Level of abstraction | Model a selected source-supported workflow at the level of triggers, durable work, worker responsibilities, eligibility, attempts, leases, retries, and published effects. Keep the revision of the code used as evidence distinct from the revision or interval a job analyzes. Evidence describes possible behavior under stated conditions. |
| Module ownership | Background Work and Events owns the meaning of asynchronous handoffs and work progression. SQL owns stored structure and transaction semantics. Backend owns the HTTP operation and its request path. Auth owns authorization and identities. Connect those meanings where evidence supports the handoff and preserve independent module ownership. Formal reuse and bridge decisions follow in Step 2. S01–S03. |
| External dependencies | Use GitHub and model providers as external participants with typed operations where the workflow needs them. Examples are discovering integrations, reading repository source at a revision, and proposing candidate observations. Deeper vocabulary depends on a competency question. S07, S10, S12. |
| Out of scope | General event-bus design, event sourcing, complete cron and deployment configuration, provider or GitHub authentication internals, model invocation policy, worker telemetry, live coding-agent activity, automatic extraction, and production canvas changes. The scope covers the conditions that matter to the selected traces. |
| Evidence and limits | Require evidence for each decisive trigger, eligible work item, worker binding, attempt boundary and output. A receipt can establish a wake-up while the integration interval remains unresolved. A known worker can return `processed` after a recorded failure. A source pin establishes possible behavior without establishing a deployed execution. |

### Competency questions

| ID | Question and consumer | Scope and information needed | Expected answer and case | Verification reference | Required? |
|---|---|---|---|---|---|
| CQ-033 | What starting-map work can successful setup enqueue, and where does the responsibility pass to the worker? Engineer following the setup transaction. | Select the path through `WorkspaceCommands.configure` to a successful `saveConfiguration` transaction. Identify the queued job, its workspace, repository, selected path and initial revision, and the worker wired to consume it. | The successful transaction writes workspace configuration, its grant and one due starting-map job together. The job carries the workspace, repository, selected path and resolved initial revision. `AnalysisWorker` can claim it through the configured store. Denied or conflicting setup leaves no newly enqueued job on the selected path. | Compare the exact producer, job context and consumer on the successful path with an authored denied or conflict control. Check the transaction boundary and concrete dependency wiring at the pin. S04–S06. | Yes |
| CQ-034 | When can a worker claim or retry work, and what happens when the attempt loses its lease? Engineer investigating a stalled or repeated job. | Keep the persisted work item, a particular attempt, time-based eligibility, lease ownership and source-defined failure outcomes distinct. Cover starting-map work and use merge analysis as the retry comparison. | Due queued or retry work can be claimed, as can work whose running lease has expired. Claiming starts a new attempt. Starting-map failure can requeue the same work with its next eligible time if the attempt still owns the active lease. Merge analysis has a capped delay based on the attempt. An expired or replaced lease cannot authorize its previous holder to finish or publish. | Compare due, not-yet-due, expired and replaced lease cases. Query for the eligible transition, attempt identity, retry condition and rejection of a stale commit. Use authored times when exercising thresholds. S05–S07, S10–S11. | Yes |
| CQ-035 | What does a GitHub delivery cause, and how does merge analysis start when a delivery is absent? Engineer tracing a merge from webhook or scheduled reconciliation. | Separate the accepted delivery and receipt, pending receipt scope, periodic eligibility, scan attempt, discovery result and discovered integration interval. Show the role of the initialized workspace and active scan lease. | A qualifying delivery can record a durable, deduplicated wake-up. A due scheduled scan can also run without a pending delivery. The scanner follows the tracked branch and records discovered intervals under its active lease. An eligible interval can then be claimed for analysis separately. A receipt or acknowledgement alone supplies no verified interval or checked comparison. | Compare the delivery-triggered path, the scheduled path with no receipt, and a receipt-only case with discovery evidence withheld. Require known receipt and eligibility evidence to survive while the unresolved interval link stays absent. S08–S10. | Yes |
| CQ-036 | What can a background attempt publish, and when can it advance the current map? Engineer inspecting the map revision and a missing update. | Select a starting-map attempt and a merge analysis attempt. Identify the checked revision or before/after interval, output, lease and workspace guards, and the distinction between an inspectable comparison and advancement of the current map. | Starting-map publication commits the map and job completion together under the checked lease, workspace version and revision. Merge analysis can commit a checked comparison for a pinned interval. Current-map advancement depends on a complete, continuous result checked against the applicable predecessor. A retained comparison can coexist with a retry or a stationary current map. When publication evidence is withheld, keep the known attempt and checked output candidate with publication unresolved. | Compare committed, stale and incomplete cases. Assert exact outputs, pins and guards, including an inspectable comparison without current-map advancement. Remove the decisive publication link and check the remaining known facts and absence of a supported publication edge. S02, S06–S07, S10–S12. | Yes |

Step 7 should include source-verified positive and boundary cases, an incomplete-but-legal control, and one independent authored example of a worker or event handoff. A second implementation may use a different persistence or scheduling mechanism. Its role is to test whether these questions still make sense beyond Narys. Runtime outcomes in test fixtures must be identified as authored scenarios.

### Interview and decisions

**DEC-001 — Open Background Work and Events.** On 2026-12-02, the user invoked develop-ontology for the background work and events module discussed immediately before this request. The described scope connects setup to the analysis worker and GitHub deliveries to merge processing. It keeps SQL storage separate and begins with typed operations for external dependencies.

**DEC-002 — Proposed scope checkpoint.** Cover CQ-033 through CQ-036. Use Narys at the existing setup source pin. Start with the starting-map job and include delivery-triggered and scheduled discovery as a comparison within the same module. Require evidence for job admission, lease transitions and published effects. Preserve unresolved continuations.

#### Q-001 — Scope of the first background work module

- Question — Should the first release cover both the starting-map job and the delivery-triggered or scheduled merge scan as proposed in DEC-002, or start with the starting-map job alone?
- Alternatives and example — The two cases distinguish a producer that directly enqueues a concrete job from an event receipt that can make discovery eligible. A starting-map-only release would answer direct enqueue, lease and publication questions first and would defer trigger and discovery coverage.
- Answer — The user approved both workflows and required a repository-agnostic ontology. See DEC-003.
- Evidence — S02–S12 and CHECK-001.

**DEC-003 — Approve Step 1.** On 2026-12-02, the user replied “Yes approved” and required the ontology to be reusable for repositories that handle workers and events differently. The Narys questions and expected answers in DEC-002 remain the first acceptance cases. Repository independence is a requirement of the vocabulary and its later verification. The reviewed artifacts appear in the checkpoint table.

## Step 2 — Consider reuse

### Reuse candidates

| Candidate | Inspected meaning and coverage | Proposed use and limit |
|---|---|---|
| Approved backend source evidence | Source revision identifies the repository revision used as evidence. Source span identifies a file range at that revision. The seven source properties supply repository, revision and coordinates or relate a record to a span. The source-evidence property has the Source span range and no global subject domain. Applies to CQ-033–CQ-036. S13. | Reuse the exact IRIs and declarations for the two classes and seven properties. Pin the owner release and check the subset for parity before adding it. The evidence revision scopes the checked code. A job's input revision or published revision is a separate role. |
| Approved backend, auth and SQL domain terms | Backend `Callable`, `Call site` and `Target binding` describe source invocation. SQL `Transaction scope` describes operations that can participate in one database transaction. Auth owns identities and permissions. These terms explain mechanisms and boundaries in the Narys CQs. S02–S03, S13. | Retain their owners. Use the existing terms when a later composition needs an HTTP producer, a concrete call site, a transactional write or a worker identity. The standalone module must be usable without those modules or an HTTP and SQL execution path. |
| CloudEvents 1.0.2 | The specification separates an event's identified occurrence from how it is encoded for transport. A producer scopes event identity using `source` and `id`. This helps reason about duplicates in CQ-035. S14. | Reference for event envelopes and identity when a repository actually implements CloudEvents. Keep event identity, delivery identity and deduplication scope distinct. The Narys receipt key follows its own source. CloudEvents supplies no queue, attempt or publication contract here. |
| AsyncAPI 3.0.0 | Operation actions represent sending or receiving messages. Channels and protocol bindings supply communication context. CQ-033 and CQ-035, partial match. S15. | Reference as a possible source for a declared external message operation. A matching message or channel alone leaves the consumer binding and execution consequences open. Keep local terms for eligibility, attempts, retries and their effects. |
| W3C PROV-O | `prov:Activity` describes something that occurs. `prov:wasStartedBy` and `prov:wasGeneratedBy` address trigger and generation provenance. CQ-033–CQ-036, partial match. S16. | Reference for future runtime provenance and for separating a trigger from the activity and output it can lead to. Keep source-defined work and conditional paths separate from observed executions. The first release needs no direct equivalence to a PROV activity. |
| PostHog with Temporal | The selected workflow schedules a patch-gated activity with retry and heartbeat settings. A separate coded activity receives the inputs and invokes the worker-side implementation. Temporal applies activity retry policy at the service. CQ-033 and CQ-034 portability comparison. S17–S18. | Use this independent case to test the general terms for scheduling, work ownership, retry, and configured behavior. Preserve the actual policy as source evidence. A Temporal heartbeat alone supplies no support for a Narys-style lease token or SQLite row. |

### Portability requirements

| Concern | Shared meaning and comparison |
|---|---|
| Trigger and delivery | A request, event, or schedule can start work or make it eligible. A signal can wake discovery without identifying a job or guaranteeing a downstream output. Some systems schedule work directly. Receipt and acknowledgement belong to the mechanism that supplies them. |
| Work and attempts | Track the work to be done separately from a particular attempt and its result. An application-held lease is one way to express time-bound ownership. A framework or broker can control dispatch and retry. A policy can be known while a consumer binding or worker instance remains unresolved. |
| Completion and effects | An attempt can finish, fail or retry. A commit, message publication, or update becomes a supported output only when the observed source establishes that boundary. In Narys a checked comparison can be retained without changing the displayed revision. That map behavior is an application-specific example. |
| Identity and provenance | Keep scope, source revision and evidence in each repository's instance graph. Repository names, status strings, SQLite tables and framework types supply fixture facts. The common vocabulary and constraints must work across repositories without requiring those identifiers or implementation details. |

At Step 7, exercise the same scheduling, attempt and retry vocabulary on pinned Narys and PostHog sources. Map the PostHog scheduling operation and relevant activity and policy. Include a withheld-binding variation and keep the supported facts if the selected consumer is unresolved. The comparison must work without app-owned lease, database job, HTTP operation, or Narys publication fields. Reuse shared query patterns where the examples have the same meaning and give each example its own expected answers. Narys remains the acceptance case for all four approved CQs.

### Identifiers and offline verification

- Use the existing repository pattern of Turtle and OWL 2 DL, SHACL Core, and SPARQL ASK over asserted fixtures. Apply the existing local Node runner, ROBOT 1.9.11 with HermiT, and Apache Jena 6.3.0. Assign stable UUID URNs to the new module and local terms at formal modeling, with a distinct version IRI per release. S19.
- Pin the evidence declarations to backend DEC-016, version `0.1.0-draft.2`, version IRI `urn:uuid:bff25178-6e00-4c49-a245-523dd5ba2ec5`, OWL SHA-256 `e7422e58d96ae6d241e424c6de678446446df509cc5a1731865b15ff3cc7cb56`. Include only the exact reused declarations in the standalone schema so it can validate offline. Validate optional cross-module composition separately with pinned dependencies and owner-scoped shapes. S13, S19.
- Use the repository's Apache-2.0 terms for local artifacts. CloudEvents and AsyncAPI publish Apache-2.0 licenses with the referenced releases. The external references guide semantics. The standalone model imports no third-party vocabulary and only contains local declarations and the checked shared subset. S14–S16, S20.

An application-specific model would get the first Narys fixture on the canvas quickly but would require changing the model for a different scheduler. Adopting a full event envelope or an execution history ontology would give us extra commitments beyond the four questions. The proposed reuse keeps source coordinates stable, models only shared lifecycle meanings needed by the questions, and tests portability with different implementation evidence.

### Interview and decision

**DEC-004 — Proposed reuse checkpoint.** Reuse the nine shared evidence terms, retain the module boundaries, and use the external specifications as semantic references. Verify repository independence with the pinned PostHog comparison and the missing-binding control. The formal representations and local toolchain are proposed for approval. DEC-003 records the portability requirement.

#### Q-002 — Shared lifecycle vocabulary and portability

- Question — Approve DEC-004 with an independent Temporal comparison as the first portability test, or revise the reuse boundary before glossary work?
- Alternatives and example — The two implementations schedule work and can retry attempts. Narys stores and validates its own lease. PostHog delegates activity scheduling and retry to Temporal. The proposed model can explain both without requiring the same work carrier, ownership mechanism or result.
- Answer — “approved, please continue”
- Evidence — S13–S20 and CHECK-002.

**DEC-005 — Approve Step 2.** On 2026-12-02, the user approved DEC-004. Reuse the pinned shared evidence subset with exact declarations and keep the module independent of the source repositories and of other domain modules. Use CloudEvents, AsyncAPI and PROV-O as references. Use the approved offline representations and toolchain when the formal artifacts exist. The PostHog comparison and its withheld-binding variation remain part of Step 7.

## Step 3 — Enumerate important terms

Read the [glossary](glossary.md) for term definitions, distinctions and uses across the four approved questions. The worked cases trace direct job admission, eligibility and retries, delivery-triggered discovery, and guarded publication in Narys. The independent PostHog case tests the same work, handler and retry vocabulary with framework-managed dispatch and no required application-owned lease.

**DEC-006 — Proposed glossary checkpoint.** Adopt TERM-001 through TERM-017 as the working vocabulary. Keep a trigger, its delivery and receipt, the logical work, an attempt, and any published effect separately identifiable. Keep lease, dispatch and publication details grounded in each implementation. Retain supported scheduling, input and policy facts when a handler binding is unresolved, and retain known attempts and checked candidates when publication support is missing. Class selection, relationships and validation rules remain open for Steps 4–6.

#### Q-003 — Shared lifecycle vocabulary

- Question — Approve DEC-006 as the vocabulary for Step 4, or revise a distinction first?
- Alternatives and example — A single job record can carry convenient statuses. The glossary gives the work item, each attempt and each publication independent meanings so Narys can retain a comparison while rescheduling analysis and PostHog can retry a scheduled activity without a local lease or a separately published result.
- Answer — “approved, please continue”
- Evidence — CQ-033 through CQ-036, S04–S13, S17–S18 and CHECK-003.

**DEC-007 — Approve Step 3.** On 2026-12-02, the user approved DEC-006. The approval covers the 17 working terms, their use in both repository examples, and the distinctions among the trigger, work item, attempt and published effect. The reviewed artifacts appear in the checkpoint table.

## Step 4 — Define classes and hierarchy

**DEC-008 — Proposed class checkpoint.** The standalone [OWL class snapshot](validation-reports/run-ryOtOs/approved-ontology.txt) defines 14 local classes. The [taxonomy snapshot](validation-reports/run-ryOtOs/approved-taxonomy.txt) maps them to the approved glossary and the source examples. The ontology IRI is `urn:uuid:1ee28e33-84d8-4f5b-a621-3c8d4f522773`. The version IRI for `0.1.0-draft.1` is `urn:uuid:b26b6217-78d6-43d6-9fbf-e48d4634b265`. It reuses the nine approved evidence declarations from backend DEC-016. S01, S04–S13, S17–S19.

| Class decision | Reason |
|---|---|
| Give a trigger, event, delivery and receipt distinct identities. | A due scan can become eligible without a delivery. A delivery receipt can wake discovery while the integration interval remains unknown. Event and transport roles depend on the selected path. CQ-035. |
| Give the reusable work definition, admitted work item, scheduling operation, handler, binding and attempt distinct identities. | One scheduled work item can have several attempts under one retry policy. Keep scheduling and configured inputs when the handler link is unresolved. The handler represents code and can be identified independently. CQ-033–CQ-035. |
| Use an execution lease where the implementation supplies time-bound authority. | Narys uses lease state to reject a stale completion. PostHog activity source supports a handler and retry policy alongside heartbeat settings. Each kind of evidence has its own role. CQ-034, CQ-036. |
| Distinguish the result from a published effect. | A checked comparison remains a work output if writer evidence is withheld. Its retention and advancement of the displayed map have separate conditions. CQ-035, CQ-036. |
| Keep the local hierarchy flat and express lifecycle associations in Step 5. | Eligibility and outcome qualify the selected path or attempt, and retry can change the state of the same item. Transport, scheduling, ownership and publication associations connect individuals. All types have the implicit superclass `owl:Thing`. CQ-033–CQ-036. |

| Artifact | Exact candidate |
|---|---|
| [Reviewed ontology](validation-reports/run-ryOtOs/approved-ontology.txt) | SHA-256 `18f08b851a03d19f4fd714c008ef4f62b8946baa413a3067d2acc4f28a1b2293` |
| [Reviewed taxonomy](validation-reports/run-ryOtOs/approved-taxonomy.txt) | SHA-256 `db2694688aba7639561a68c8d2b096b78bd15f7ec5cac26f8dc9d9e5c62b3e38` |
| [Reviewed validation manifest](validation-reports/run-ryOtOs/approved-manifest.txt) | SHA-256 `417e127f300e2eed2a08a6c1a36fdb3915700d4200e3e01bfaf8f9ac20a9f0a1` |

#### Q-004 — Keeping the work lifecycle and its effects distinct

- Question — Approve DEC-008 as the class model for Step 5, or revise the boundary between the work, its attempt and its published effects?
- Alternatives and example — Turning `queued`, `retry` and `complete` into classes emphasizes a particular store's lifecycle. The proposed model keeps one identity for the scheduled work and separates the effective rules and consequences from the status labels. A comparison can be available while the work remains eligible for retry, and a Temporal attempt can finish without a result artifact.
- Answer — “approved, please continue”
- Evidence — CQ-033 through CQ-036, S04–S13, S17–S19 and CHECK-004.

**DEC-009 — Approve Step 4.** On 2026-12-02, the user approved DEC-008. The approval covers the 14 local classes, the flat hierarchy, and the shared evidence declarations. The Step 4 table links to the reviewed artifacts.

## Step 5 — Define properties (slots)

**DEC-010 — Proposed relationship checkpoint.** The [ontology](ontology.ttl) adds 18 lifecycle links, four evidence-role links and 12 literal-valued properties. The [relationship contract](relationships.md) defines direction, scope, source requirements, unresolved cases and use on the canvas. Version `0.1.0-draft.2` uses version IRI `urn:uuid:db38cca1-e79e-4f9d-ae30-9e5008db8ea5`. S04–S13, S17–S19.

| Relationship decision | Reason |
|---|---|
| Trace eligibility, admission and claims independently. | A receipt can contribute to eligibility before an interval is known. The scan output and the resulting admission must agree on the discovered interval. Separate attempts belong to the same item only when the claim or retry evidence supports that identity. CQ-033–CQ-035. |
| Use the worker binding as the supported association and retain the scheduling record on its own. | Producer and consumer wiring can resolve the applicable handler. When a target is missing, keep the known admission, inputs and policy. Temporal can configure retry without an application-owned lease. CQ-033–CQ-034. |
| Attach evidence to the output and to each supported effect. | The writer can retain a checked comparison while scheduling retry. Advancement has its own scope and continuity checks. If publication evidence is missing, the known attempt and checked output remain visible. CQ-036. |
| Infer participant types and generic evidence from the evidence-role links. | Conditions and identity require a selected context. Read a canvas summary through the contributing edges and evidence. Publish each relationship only when the source supports its own endpoints and scope. CQ-033–CQ-036. |

| Artifact | Exact candidate |
|---|---|
| [Reviewed ontology](validation-reports/run-Nbpd0N/approved-ontology.txt) | SHA-256 `340994ffc1b1871c5f4e33baab66cea570d26842fba646688eccb2469610775c` |
| [Reviewed relationship contract](validation-reports/run-Nbpd0N/approved-relationships.txt) | SHA-256 `f600f970862b44bdc70873144e3a7522b3bc766570a44e197520c3edee05f2da` |
| [Reviewed validation manifest](validation-reports/run-Nbpd0N/approved-manifest.txt) | SHA-256 `417e127f300e2eed2a08a6c1a36fdb3915700d4200e3e01bfaf8f9ac20a9f0a1` |
| [Reviewed taxonomy projection](validation-reports/run-Nbpd0N/approved-taxonomy.txt) | SHA-256 `5a353b3e66aa903f5865bd146592be42c4388de9eb41b59c39b2e01de8752a8f` |

#### Q-005 — Evidence for a lifecycle link

- Question — Approve DEC-010 as the relationship model for Step 6, or revise when a supported effect can appear?
- Alternatives and example — A single link from attempt to result can show that a checked comparison exists. A separately supported publication effect explains whether the writer can make it available and whether the current map can move. A visual summary can still show both from their contributing evidence.
- Answer — “approved”
- Evidence — CQ-033 through CQ-036, S04–S13, S17–S19 and CHECK-005.

**DEC-011 — Approve Step 5.** On 2026-12-02, the user approved DEC-010. The approval covers the lifecycle links, evidence roles, literal-valued properties and rules for keeping partial records. The Step 5 table links to the reviewed artifacts.

## Step 6 — Define facets (constraints)

**DEC-012 — Proposed constraints checkpoint.** The [validation rules](constraints.md) and [SHACL Core shapes](shapes.ttl) check identifiers, endpoint types, literal values, bounded cardinalities and evidence roles on asserted data. The shapes use the approved OWL model at `0.1.0-draft.2`. S04–S13, S17–S19.

| Validation decision | Reason |
|---|---|
| Require an explicit item and handler when a binding is asserted. | A known schedule, input or policy can stand while the handler association is unresolved. A bound attempt must refer to the same work item as the binding. CQ-033–CQ-035. |
| Check publication at the effect and at the attempt link. | A checked output can retain its evidence and an unresolved detail. A supported effect needs its precise destination and transition evidence in addition to the selected path and scope. CQ-036. |
| Keep lease, retry and transport requirements conditional on the claims made. | A source-backed attempt can operate under a framework-managed context. Issuing or using a local lease carries separate evidence requirements. A scan can be eligible without a pending delivery. CQ-034–CQ-035. |
| Check the structure of source evidence and use exact source when deciding sufficiency. | Positive line coordinates and a pinned revision support navigation. A cited span and its assigned role still need inspection to establish the assertion. CQ-033–CQ-036. |

| Artifact | Exact candidate |
|---|---|
| [Reviewed ontology](validation-reports/run-afyYV9/approved-ontology.txt) | SHA-256 `340994ffc1b1871c5f4e33baab66cea570d26842fba646688eccb2469610775c` |
| [Reviewed SHACL Core shapes](validation-reports/run-afyYV9/approved-shapes.txt) | SHA-256 `59af7350f557b76aa45184c120decb33f6415b4f723f29b44de937b5750980b2` |
| [Reviewed validation rules](validation-reports/run-afyYV9/approved-constraints.txt) | SHA-256 `6e6b4a9b126d13458c3e6038814ace74e9350a12a232322279cac031908ab800` |
| [Reviewed validation manifest](validation-reports/run-afyYV9/approved-manifest.txt) | SHA-256 `af2d58cae9e35622a395c997008206516041e88c868ac9735744fd818940b57f` |
| [Reviewed conforming probe](validation-reports/run-afyYV9/approved-positive-probe.txt) | SHA-256 `e805756bd137d126ec2b9b5a71bef19f61cc4a88da16882d2b14e318a81ca099` |
| [Reviewed invalid probe](validation-reports/run-afyYV9/approved-negative-probe.txt) | SHA-256 `eba592e66661d71565912898dfa302dfa291a40b3d82b3bb31c9fdcbec08c4e8` |
| [Reviewed expected violation query](validation-reports/run-afyYV9/approved-violation-query.txt) | SHA-256 `20f9e6cc1fc549c2a06050eef90ae1340180908ec2d3f554f8bf812b96cbccd2` |

#### Q-006 — Valid partial records and supported links

- Question — Approve DEC-012 as the validation rules for the pinned fixtures, or revise when an assertion should require explicit evidence?
- Alternatives and example — A rule that requires a handler for every scheduled activity would reject a supported PostHog schedule with the handler link withheld. The proposed rules retain the schedule and policy, and require both participants and role-specific evidence when a binding is asserted. An output whose publication is unresolved follows the same case-specific treatment.
- Answer — “approved”
- Evidence — CQ-033 through CQ-036, S04–S13, S17–S19 and CHECK-006.

**DEC-013 — Approve Step 6.** On 2026-12-02, the user approved DEC-012. The approval covers the asserted-data shapes, evidence conditions, cardinalities and positive and targeted invalid probes. The Step 6 table identifies the reviewed artifacts.

## Step 7 — Create instances and verify

**DEC-014 — Proposed release candidate.** The [fixture guide](instances.md) describes the pinned Narys cases and PostHog portability comparison. The [evidence index](fixtures/representative/source-evidence.json) identifies the cited spans and their excerpt digests. The [manifest](validation.json) runs the full set of executable checks. The graphs use the approved class, relationship and shape model.

| Verification scope | Acceptance boundary |
|---|---|
| Narys CQ-033 through CQ-036 | Cover setup and its refusals, claim and retry conditions, receipt and scheduled discovery, checked outputs, and independent publication effects. The withheld graph keeps the supported parts of each handoff with the applicable gap. |
| PostHog comparison | The same admission and retry queries find the supported associations without requiring any Narys-specific entities or lease. The withheld graph preserves the activity schedule, input and configured policy. |
| Interoperability and reuse | The candidate uses the approved nine shared declarations. The schema and shapes run independently. Source identities remain pinned to their own repositories. |
| Scope of evidence | The case set checks pinned source and authored scenarios. Extraction coverage and observed executions require separate verification. |

#### Q-007 — Release candidate

- Question — Approve DEC-014 at the exact candidate hashes below, or revise one of the source-backed cases before release approval?
- Alternatives and example — The checked map and the current map can have different revisions while merge analysis retries. This candidate lets the engineer inspect the selected comparison, publication conditions and the retained effect independently. If a necessary transition is missing, the corresponding edge remains unresolved.
- Answer — “approved”
- Evidence — CQ-033 through CQ-036, S04–S13, S17–S20 and CHECK-007.

### Final release checkpoint

**DEC-015 — Background Work and Events release candidate approved.** On 2026-12-02, the user approved DEC-014. The approval covers the standalone module and its pinned Narys and PostHog fixtures for CQ-033 through CQ-036. All 31 entries in the release candidate checksum manifest matched the reviewed artifacts before approval was recorded. The [reviewed record](validation-reports/run-iqAXw1/approved-record.txt), SHA-256 `7137a09c7adb715258d39d08ee67d82d0911f643df6df3f8a078fa8d28813b5b`, preserves the exact checkpoint. CHECK-007 covers the pinned source paths and authored scenarios.

| Item | Value |
|---|---|
| Ontology and version IRI | `urn:uuid:1ee28e33-84d8-4f5b-a621-3c8d4f522773` and `urn:uuid:db38cca1-e79e-4f9d-ae30-9e5008db8ea5` |
| Release version | `0.1.0-draft.2`, approved |
| Source pins | Narys `f262cd016389982f9e8426c2d16a8650f1e5fce7` and PostHog `b177f55cc7715a5248a55a989a2032b16d49754b` |
| Candidate artifacts | [Release candidate checksum manifest](validation-reports/run-iqAXw1/release-candidate.sha256), SHA-256 `94e45c3af0c14f351a6cecd71ad08c0878b46696022020f0f867d7bbb3258191`. Its 31 entries cover the schema, guides, fixtures, queries, source index and verification reports. |
| Verification | CHECK-007 passed for CQ-033 through CQ-036, including the independent PostHog comparison and withheld-binding variation. |
| Approval | DEC-015 |

## Validation history

| ID | Stage | Tool and version / command | Input digest or exact revision | Result and limitations | Report |
|---|---|---|---|---|---|
| CHECK-001 | 1 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 1`. Python `3.14.3` checked traceability and used `git show` for the pinned source ranges. | Pre-check input digest `e7fd98046704d548c8ea860ac63082369c8a7eb7c98edd610c088100b5d3d030`. Both reports record individual input hashes. | Record and input stability passed. Checked 20 pinned source ranges and markers, seven local links, and four new competency question IDs with expected answers and verification cases. The approved auth–backend checkpoint and release checksum manifest matched. Formal and fixture checks follow in later steps. | [Record report](validation-reports/run-h0cGiX/report.json), SHA-256 `515f580ba469898067ce86d508591853c10089a1c7fc3b9948e11397160da384`. [Source and scope check](validation-reports/run-h0cGiX/scope-check.json), SHA-256 `1f4ccdfd02f89b304bc0906be81090a94c03d040f07d3997f75833b61b120b85`. |
| CHECK-002 | 2 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 2`. Python `3.14.3`, Jena `6.3.0` and GitHub's file fetch checked shared evidence declarations and the pinned comparison. | Pre-check input digest `67d645db5b34fc4af9bbcac26affbac108a67036df74c295963e778bf8fd7e05`. Both reports record exact inputs. | Record and input stability passed. Checked nine identical evidence declarations against the two owners, 18 local links, and three pinned PostHog spans for scheduling, activity entry and retries. All four Narys questions match the approved record. Source inspection supports the comparison design. Portable ontology conformance follows in Step 7. | [Record report](validation-reports/run-KBtCSZ/report.json), SHA-256 `27c816e93280974d487f4cce63a92203a79e5bc6d8b1a876a350800b65480296`. [Reuse check](validation-reports/run-KBtCSZ/reuse-check.json), SHA-256 `4e4e36f32a9344a5a8210d0873bafcd413b520b0121c6964ad6242989b3f8996`. |
| CHECK-003 | 3 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 3`. Python `3.14.3`, Git and GitHub's exact-revision file fetch checked glossary traceability, links and the source spans. | Pre-check input digest `96db93de9e95094fd0f0859397a7e07cc3e9f89ff3e5ae9b583360c708223ad8`. The glossary check records the glossary hash and exact reuse inputs. | Passed. Traced 17 terms to four unchanged questions. Matched nine shared labels, 20 pinned Narys spans and three pinned PostHog spans. The checks cover vocabulary and cited source. Executable fixtures and formal validation follow in later steps. | [Record report](validation-reports/run-vUFkrk/report.json), SHA-256 `5f687f29315197abc21eca41bbb5900a3ab678c8ed28cb862eaca793d99afc21`. [Glossary check](validation-reports/run-vUFkrk/glossary-check.json), SHA-256 `7aebcf91d0ea4b27ac19d9147b3f9354816aa35e382397a891bb93fa85c94c89`. |
| CHECK-004 | 4 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 4`. Jena `6.3.0`, ROBOT `1.9.11` with HermiT, Temurin `25.0.2+10-LTS` and Python `3.14.3`. The ROBOT jar and Jena archive matched the published digests recorded in S19. | Pre-check input digest `a6c3d6532059a1cf0b45c776cb43b010021b47827d86fb339a10883e15dad8e9`. The taxonomy check records the taxonomy, glossary, pinned reuse inputs and reasoned artifact hash. | RDF syntax, OWL 2 DL profile and HermiT coherence passed. Matched all nine shared declarations to the pinned subset and traced the class model to all 17 terms and four unchanged questions. The 16 named classes each infer only the top superclass, with no named class equivalences. Executable competency and portability checks follow in Step 7. | [Runner report](validation-reports/run-ryOtOs/report.json), SHA-256 `0290957f3c0cedba2aad04ae7ab0d0af111d7efb23888e2af4e85df109facf31`. [Taxonomy check](validation-reports/run-ryOtOs/taxonomy-check.json), SHA-256 `5b6e5d50ccfbe0b17baffc9bb3135f4cd2967c5bbca1e6a40929962018397f75`. |
| CHECK-005 | 5 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 5`. Jena `6.3.0`, ROBOT `1.9.11` with HermiT, Temurin `25.0.2+10-LTS`, Git and Python `3.14.3`. | Pre-check input digest `f775ba4af6371bc5e97b86842ad00c353fcd8ed68677426d144eb528fd83fb13`. The relationship check records the contract hash, approved inputs, illustrative data, and exact SPARQL ASK queries and outcomes. | RDF syntax, OWL 2 DL profile and HermiT coherence passed. Matched 34 contract properties, four evidence subproperties and the approved class and reuse axioms. Rechecked 20 Narys source spans and the reviewed PostHog provenance record. All six illustrative traversal probes produced their expected results. Pinned instance fixtures and complete competency checks follow in Step 7. | [Runner report](validation-reports/run-Nbpd0N/report.json), SHA-256 `ad04a6aa44e6a50930ca6b6782187d1dd52061962c543de6850cfe9b56e9d616`. [Relationship check](validation-reports/run-Nbpd0N/relationship-check.json), SHA-256 `06f5672964ab104a589962e7ab480afc08c146c3bd9396d5b4595e924b89ed63`. |
| CHECK-006 | 6 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 6`. Jena `6.3.0`, ROBOT `1.9.11` with HermiT, Temurin `25.0.2+10-LTS` and Python `3.14.3`. | Pre-check input digest `9a70696b9c1e2062de1d76220daf3969e489f981488fa10d7641fe66decb70d7`. The constraints check records exact inputs, the supplemental positive queries, and the digest of the invalid SHACL report. | RDF, OWL 2 DL profile, HermiT and SHACL checks passed on applicable inputs. All 34 approved property paths have shapes. Four legal cases passed, including three unresolved cases and resolved effects without a lease. The invalid graph produced the expected violations in nine targeted cases. The coordinates and inputs are authored probes. Pinned fixtures and executable competency checks follow in Step 7. | [Runner report](validation-reports/run-afyYV9/report.json), SHA-256 `3dbffc7b2a251249c6305e31ee8ebc0e25ac8ac320934e81923df2c1860de98e`. [Constraints check](validation-reports/run-afyYV9/constraints-check.json), SHA-256 `37e71626535bfb1136b3635fed7f489542a0c6c7dced7763630b1cb9bbd49147`. |
| CHECK-007 | 7 | Node `v26.10.0`. `node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts --manifest packages/ontology/background_work_and_events/validation.json --stage 7`. Jena `6.3.0`, ROBOT `1.9.11` with HermiT, Temurin `25.0.2+10-LTS`, Python `3.14.3`, Git and the exact-revision GitHub file fetch. | Pre-check input digest `c60efd00584792e6549ea4282e0dd05f8a8f608040e801ae7c4870d4cea423dd`. The reports retain exact fixture and query digests, source index digest and the supplemental proof inputs. | Passed RDF, OWL 2 DL, HermiT, SHACL and Stage 6 regression checks. All 16 ASK checks returned the expected answers. Verified 24 Narys source ranges, three PostHog source ranges and their RDF coordinates. Four removed-link mutations failed their previously passing queries. Four HermiT consistency controls verified evidence-role entailment and demonstrated non-entailment of specific unsupported associations. Scope is the pinned code and authored scenarios. | [Runner report](validation-reports/run-iqAXw1/report.json), SHA-256 `289df834c66aa16b9f6327b7cf5944adbd8790cf7ea946f0729556bdae1661a8`. [Instance check](validation-reports/run-iqAXw1/instance-check.json), SHA-256 `6ecfe702fd7b49dd2e6e58565a9755bba8a3f955504b75d0acc588d942928213`. |

## Source register

| ID | Source and owner | Version or revision | Use |
|---|---|---|---|
| S01 | Narys develop-ontology skill [methodology](../../../.agents/skills/develop-ontology/references/methodology.md) and [evidence-backed modeling](../../../.agents/skills/develop-ontology/references/evidence-backed-modeling.md) | Local working skill | Scope the questions and distinguish evidence of possible behavior from evidence of execution. |
| S02 | Narys [auth–backend release](../auth_backend_bridge/development.md#final-release-checkpoint), [automated map requirement](https://github.com/matejpalenik/narys/blob/84f4d3eb95254e53902496a1d6b0a66125e66f71/docs/requirements/v1-automated-map.md#release-acceptance), and [merge detection decision](../../../docs/adr/adr-0005-merge-detection.md#decision) | DEC-015 and the accepted V1 records | Align with the existing setup boundary, automatic starting-map publication and recovery of missed deliveries. |
| S03 | Narys [standalone SQL release](../sql_database/development.md#final-release-checkpoint) and [standalone backend release](../backend/development.md#final-release-checkpoint) | SQL DEC-020 and backend DEC-016 | Identify ownership boundaries for transactions, persistence and HTTP. Formal reuse remains a Step 2 decision. |
| S04 | Narys [setup resolves the area and calls the writer](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/workspace-commands.ts#L66-L101), [writer rechecks setup and handles conflict](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite.ts#L23-L69) and [workspace, grant and job writes](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite.ts#L70-L109) | Narys pin | Confirm enqueue occurs within the successful setup transaction and identify the initial job context. |
| S05 | Narys [initial worker and merge worker wiring](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/runtime/analysis-worker-runtime.ts#L42-L85) and [claim and requeue the starting job](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/job-store-sqlite.ts#L15-L93) | Narys pin | Confirm the selected consumer, eligibility, attempt increment and lease-guarded retry. |
| S06 | Narys [starting worker result and retry paths](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/analysis-worker.ts#L119-L153) and [starting-map transaction and guards](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite.ts#L112-L184) | Narys pin | Explain version and revision guards, atomic publication and completion, and why a lost lease or conflict is different from a published result. |
| S07 | Narys [starting worker reads and checks a pinned revision](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/analysis-worker.ts#L68-L106) | Narys pin | Connect one leased attempt to source reading, model proposal and source checks. |
| S08 | Narys [webhook route and durable writer callback](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/app/api/github/webhook/route.ts#L11-L40) and [qualifying signals and acknowledgement](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/api/github-webhook.ts#L43-L113) | Narys pin | Distinguish accepted event, stored signal and acknowledgement. |
| S09 | Narys [delivery deduplication and scan eligibility](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L24-L76) and [scan completion and failure](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L122-L175) | Narys pin | Show durable wake-up and scheduled eligibility, initialized workspace requirement, and recording of intervals under the scan lease. |
| S10 | Narys [scan and analysis dispatch](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/merge-analysis-worker.ts#L48-L78), [claim a due interval](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L178-L240) and [store discovered intervals](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L278-L295) | Narys pin | Show separate scan and analysis attempts and their respective roles. |
| S11 | Narys [analysis retry transition](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L263-L275) and [retry delay and active lease conditions](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/stores/merge-store-sqlite.ts#L319-L342) | Narys pin | Confirm capped delay and the selected job and active lease guards. |
| S12 | Narys [check and commit the merge comparison](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/application/merge-analysis-worker.ts#L137-L162), [commit comparison and work outcome](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/writers/merge-publication-writer-sqlite.ts#L21-L91) and [advance only a coherent map](https://github.com/matejpalenik/narys/blob/f262cd016389982f9e8426c2d16a8650f1e5fce7/apps/narys/src/feature/architecture/infrastructure/writers/merge-publication-writer-sqlite.ts#L118-L162) | Narys pin | Distinguish the comparison write from progression of the displayed workspace map through continuous checked intervals. |
| S13 | Narys [backend release record](../backend/development.md#final-release-checkpoint), [backend OWL](../backend/ontology.ttl), [auth OWL](../auth/ontology.ttl) and [SQL OWL](../sql_database/ontology.ttl) | Approved backend DEC-016 at `0.1.0-draft.2`, auth DEC-016 at `0.1.0-draft.3` and SQL DEC-020 | Review shared evidence axioms and existing domain boundaries. Auth demonstrates offline reuse of the same evidence identifiers. |
| S14 | CNCF CloudEvents [specification](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md#id) and [license](https://github.com/cloudevents/spec/blob/v1.0.2/LICENSE) | Tagged release 1.0.2 | Compare producer-scoped event identity and duplicate envelopes. |
| S15 | AsyncAPI Initiative [specification](https://www.asyncapi.com/docs/reference/specification/v3.0.0#operationObject) and [license](https://github.com/asyncapi/spec/blob/v3.0.0/LICENSE) | Tagged release 3.0.0 | Compare interface declarations for send, receive and channel context. |
| S16 | W3C [PROV-O](https://www.w3.org/TR/2013/REC-prov-o-20130430/#description-starting-point-terms), indexed by [Linked Open Vocabularies](https://lov.linkeddata.es/dataset/vocabs/prov) | Recommendation, 30 April 2013 | Compare activity, trigger and result provenance with source-defined behavior. |
| S17 | PostHog [activity dispatch](https://github.com/PostHog/posthog/blob/b177f55cc7715a5248a55a989a2032b16d49754b/posthog/temporal/delete_teams/workflows.py#L119-L126), [retry policy](https://github.com/PostHog/posthog/blob/b177f55cc7715a5248a55a989a2032b16d49754b/posthog/temporal/delete_teams/workflows.py#L43-L47) and [activity entry](https://github.com/PostHog/posthog/blob/b177f55cc7715a5248a55a989a2032b16d49754b/posthog/temporal/delete_teams/activities.py#L40-L48) | `b177f55cc7715a5248a55a989a2032b16d49754b` | Confirm a separately scheduled activity and framework-managed retry settings. The cited application source supplies no deployed worker identity. |
| S18 | Temporal [retry policy documentation](https://docs.temporal.io/encyclopedia/retry-policies) | Official documentation, accessed 2026-12-02 | Confirm service-managed retries and creation of a new activity task execution. The comparison uses the policy configured at the PostHog source pin. |
| S19 | Narys [ontology verification protocol](../../../.agents/skills/develop-ontology/references/verification.md), [runner](../../../.agents/skills/develop-ontology/scripts/validate-ontology.mts) and [commissioned verification tools](../sql_database/development.md#local-verification-tools) | Local skill and prior module verification | Keep checks reproducible and offline. |
| S20 | Narys [repository license](../../../LICENSE) | Apache-2.0 | Keep applicable reuse and authorship terms. |

## Change history

| Change | Prior decision / approval | Reason | Impact and invalidated steps | Replacement / reapproval |
|---|---|---|---|---|
| 2026-12-02 — Open Background Work and Events | DEC-001 | Model source-defined background work for the Narys repository. | DEC-002 proposes CQ-033 through CQ-036 and corresponding cases. | Step 1 awaits review. |
| 2026-12-02 — Approve scope and propose portable reuse | DEC-002, DEC-003 | The user requires the ontology to work across repositories. | Adds the shared evidence reuse plan and required independent comparison. Preserves CQ-033 through CQ-036. | DEC-004 awaits Step 2 approval. |
| 2026-12-02 — Approve reuse and draft the glossary | DEC-004, DEC-005 | Use a shared lifecycle vocabulary across different implementations. | Adds TERM-001 through TERM-017 and uses the approved Narys and PostHog cases to test the distinctions. | DEC-006 awaits Step 3 approval. |
| 2026-12-02 — Approve the glossary and draft the class model | DEC-006, DEC-007 | Preserve the lifecycle distinctions as reusable class identities. | Adds the first standalone OWL schema and taxonomy with the approved shared evidence declarations. | DEC-008 awaits Step 4 approval. |
| 2026-12-02 — Approve classes and draft the relationships | DEC-008, DEC-009 | Describe supported lifecycle links and preserve partial information. | Adds lifecycle, evidence-role and literal-valued properties. The taxonomy points to the exact approved class snapshot. | DEC-010 awaits Step 5 approval. |
| 2026-12-02 — Approve relationships and draft the validation rules | DEC-010, DEC-011 | Require evidence for each supported link while retaining valid partial data. | Adds SHACL Core shapes, validation rules and authored positive and invalid probes. | DEC-012 awaits Step 6 approval. |
| 2026-12-02 — Approve constraints and build pinned fixtures | DEC-012, DEC-013 | Test the agreed source cases and scheduler portability. | Adds the Narys and PostHog instance graphs, evidence index and competency queries. | DEC-014 awaits release-candidate approval. |
| 2026-12-02 — Approve the standalone release candidate | DEC-014, DEC-015 | Accept the verified pinned scenarios and portability comparison. | Records approval of the exact 31-artifact candidate for CQ-033 through CQ-036. | All seven steps approved. |


## Software federation integration — 2026-12-04

The requested foundation migration is applied in the working ontology. See [integration notes](software-integration.md) and [federation integration record](../software/development.md#federation-integration). Historical approval references and report files remain unchanged. The new ontology version and composed schema require fresh release validation.
