# Narys — Source-First Semantic Discovery and Workflow Understanding

## 1. Mission

Reimplement the semantic extraction architecture of Narys so that it produces meaningful, evidence-backed software understanding from arbitrary supported repositories.

The objective is not merely to construct a valid software graph, extract computational facts or attach human-readable descriptions to source-code declarations.

The objective is to enable a software engineer to understand:

- What a software system accomplishes.
- What its principal architectural responsibilities are.
- What capabilities those responsibilities provide.
- How those capabilities are implemented.
- How software components collaborate across synchronous and asynchronous execution boundaries.
- How individual workflows accomplish their objectives.
- How high-level behaviour decomposes into precise computational constructs.
- Which source evidence establishes each material claim.

The resulting knowledge must support progressive exploration of software on one persistent architecture canvas, from the highest meaningful architectural abstraction down to individual assignments, invocations, decisions and control-flow transitions.

**Narys should understand software as an engineer would, while grounding that understanding in the precision of deterministic computational analysis.**

This is the governing intent of the assignment. All implementation decisions must be evaluated against it.

Do not optimize exclusively for schema conformance, extraction completeness, record counts or computational detail. These are necessary supporting properties, not the product's ultimate objective.

Implement the required changes, validate them and remove the superseded semantic extraction architecture.

Do not stop after producing a plan.

---

# PART I — INTENT AND SUCCESS CRITERIA

## 2. Why this change is necessary

The current Narys backend performs deterministic TypeScript analysis, constructs a structural Software Intermediate Representation (SIR), and provides that representation to a managed Codex session.

The current semantic extraction architecture has three fundamental problems.

### 2.1 Incorrect separation of responsibilities

Codex is currently treated primarily as an annotator of computational records.

It receives an extensive canonical structural representation, trusted record handles, evidence handles, identity slots and repository-specific schemas.

This forces the agent to understand the internal representation of Narys before it can effectively understand the software being analysed.

That is the wrong abstraction boundary.

Codex is capable of investigating source code directly. It should concentrate on understanding architectural responsibilities, functionality, implementation intent and cross-component behaviour.

Narys should be responsible for canonical identity, computational correctness, source verification, knowledge reconciliation and admission.

### 2.2 Insufficient semantic expressiveness

The production `describeSoftware` grant reportedly permits only a narrow subset of the knowledge already supported by the canonical model.

The current producer is primarily able to:

- Establish descriptive names.
- Propose components anchored to individual classes.
- Propose operations anchored to individual callables.
- Associate components with exposed operations.

This cannot adequately represent realistic software architecture.

A meaningful software component may span multiple files, classes and functions.

A capability may be implemented by multiple software elements.

A workflow may span browser interactions, HTTP endpoints, application services, databases, background workers and external integrations.

The agent must be able to discover and propose this knowledge without being constrained by artificial class-to-component or callable-to-operation assumptions.

### 2.3 Incorrect representation of cross-component behaviour

An application can accomplish a meaningful objective across several independently executing components.

For example, an HTTP request may create durable job state, a separate worker may claim that work later, and successful processing may eventually publish a result.

This is not an ordinary function invocation.

It is not a single callable's control-flow graph.

It is not evidence that a particular runtime work item has executed.

It is a source-defined workflow involving a durable, conditional handoff between execution responsibilities.

Narys must be able to represent this distinction accurately.

## 3. Evidence from the investigation

The current-state investigation established the following measurements for a real Narys repository revision.

| Measurement | Observed value |
|---|---:|
| Uncompressed input archive | 306.1 MiB |
| Structural SIR | 287.5 MiB |
| Semantic task and schema | 12.7 MiB |
| Repository source | 3.3 MiB |
| Canonical records | 91,041 |
| Facts | 547,940 |
| Source-span records | 38,995 |
| Provenance representation | Approximately 226 MiB |
| Preallocated subject handles | 52,045 |
| Preallocated evidence handles | 38,995 |
| Preallocated identity slots | 812 |
| Locally gzip-compressed archive | 20.8 MiB |

The hosted session could not be created using the uncompressed attachment because the file exceeded the documented provider attachment limit.

The original remote error response was not retained, and successful compressed attachment has not yet been demonstrated.

Do not overstate what the incident evidence establishes.

The investigation also established that:

- Deterministic analysis operates without Codex.
- The managed provider adapter transports artifacts and does not inherently require the SIR.
- The coupling originates primarily in the application's semantic task preparation, identity allocation and proposal validation.
- The canonical model already supports more architectural knowledge than the active producer is permitted to establish.
- A general source-anchor binding service does not yet exist.
- The static representation of durable asynchronous handoffs has a genuine modelling limitation.
- Production projection and browser navigation support are narrower than the approved contracts.

Use the actual current implementation to verify these findings.

Do not assume that historical code or reported measurements remain unchanged.

## 4. Intended product outcomes

The implementation must establish the following outcomes.

| Outcome | Acceptance intent |
|---|---|
| Source-first semantic discovery | Codex can understand software without receiving the canonical SIR. |
| Meaningful architecture | Logical components represent responsibilities rather than arbitrary classes or directories. |
| Capability discovery | Developers can understand what each component provides. |
| Workflow understanding | Developers can understand how objectives are accomplished across components. |
| Computational grounding | Semantic findings resolve to actual declarations, occurrences and source evidence. |
| Canonical integration | All admitted knowledge resides in one authoritative SIR. |
| Progressive exploration | High-level meaning decomposes into implementation and computational detail. |
| Scalability | Agent input does not grow in proportion to verbose canonical provenance or enumerated grants. |
| Reliability | Unsupported claims and unresolved relationships remain explicit. |
| Generalization | The architecture works for arbitrary supported repositories, not just Narys. |

A successful upload is not sufficient.

A successful Codex session is not sufficient.

A large, schema-valid SIR snapshot is not sufficient.

The implementation succeeds when the published software knowledge allows a developer to reconstruct meaningful architecture and workflows and verify their implementation through recursive exploration.

---

# PART II — NON-NEGOTIABLE ENGINEERING CONSTRAINTS

## 5. Preserve one canonical representation

The SIR remains the sole authoritative representation of admitted software knowledge.

The new semantic findings contract is an untrusted producer input.

It is not:

- A second canonical software model.
- A replacement for the SIR.
- An independently maintained architecture graph.
- A presentation-specific data model.
- A permanent parallel source of software truth.

After successful binding and admission, semantic knowledge must be represented using the canonical ontology and SIR.

Raw semantic findings may be retained as extraction artifacts for audit, debugging and reproducibility.

The production canvas must consume knowledge derived from the admitted SIR, not directly from the agent's semantic findings.

## 6. Simplicity first

Retain the simplest viable architecture.

Use:

- One authorized repository revision per extraction run.
- One coherent repository-wide managed Codex session.
- One deterministic structural analysis path.
- One semantic findings contract.
- One deterministic semantic binding mechanism.
- One canonical reconciliation and admission pipeline.
- One canonical persistence architecture.

The deterministic and semantic analyses are logically independent.

They do not need to execute concurrently initially.

Sequential execution within the existing durable extraction job is acceptable.

Do not introduce additional scheduling, synchronization or distributed processing merely because the architecture permits independent execution.

Explicitly defer:

- Multi-agent orchestration.
- Parallel semantic extraction partitions.
- Per-file or per-callable agent sessions.
- Vector databases.
- Graph databases.
- Additional retrieval infrastructure without demonstrated need.
- Distributed semantic reconciliation.
- Incremental extraction.
- General symbolic execution.
- General whole-program data-flow analysis.
- An independent workflow execution platform.

The application should evolve towards these capabilities only where measured requirements justify them.

## 7. No arbitrary application-imposed limits

Do not introduce arbitrary restrictions on the amount of software that can be investigated or represented.

In particular, do not introduce fixed limits on:

- Repository size.
- Source code size.
- Number of files.
- Number of findings.
- Number of workflow definitions.
- Number of workflow steps.
- Number of component members.
- Number of evidence references.
- Number of semantic relationships.
- Expansion depth.
- Number of canonical records.

Never silently truncate source code or semantic findings.

The complete authorized analysis scope must remain available to Codex.

Respect explicit repository scope, authorization, `.narysignore`, supported source policies and existing security invariants.

External provider and protocol constraints are legitimate operational constraints. They must be handled transparently and without discarding authorized source or findings.

If a new application-imposed limit is believed to be necessary, obtain explicit user approval before implementing it.

Explain:

1. The observed problem.
2. Why the restriction is necessary.
3. Alternatives.
4. The proposed value.
5. The impact on extraction quality and completeness.

Do not introduce an undocumented limit by calling it a safety threshold, default budget or temporary safeguard.

Existing explicitly requested projection budgets control presentation, not extraction or canonical persistence.

This requirement does not authorize uncontrolled retry loops, insecure archive extraction or bypassing actual infrastructure constraints.

## 8. Domain-Driven Design and clean code

Follow the repository's approved engineering standards rigorously.

Implement rich domain models with meaningful behaviour, encapsulated invariants and explicit domain policies.

Use strict TypeScript and best-practice object-oriented design.

Maintain clear separation between:

- Domain.
- Application.
- Infrastructure.
- API and transport boundaries.

Application services orchestrate use cases.

Domain objects and policies enforce domain meaning and invariants.

Infrastructure adapters handle external systems and technical mechanisms.

Do not copy procedural reference implementations into production source merely because their behaviour is correct.

Use the reference implementations as executable specifications.

Prefer cohesive responsibilities, constructor injection, discriminated unions, explicit interfaces for genuine boundaries, meaningful error types and immutable value objects.

Use static classes for genuinely stateless utility operations where appropriate.

For example, prefer `Utf8Utilities.toByteOffset(...)` over a free-floating utility function.

Do not turn stateful services or domain policies into static utility classes.

Use proper TSDoc for exported domain objects, application services, interfaces and meaningful public methods.

Do not use:

- `any`.
- Unchecked type assertions.
- Double casts.
- Arbitrary strings as domain discriminators.
- Unrestricted property bags as domain models.
- Public mutable aggregate state.
- Procedural god services.
- Anemic domain models.
- Gratuitous interfaces and wrapper classes.
- A service locator or global mutable registry.

Framework-required functions, generated code and test callbacks may retain the forms required by their tooling.

## 9. Hard-cut replacement

Replace the superseded production semantic investigation architecture.

Do not retain:

- The old repository-enumerated semantic grant as an alternative production extraction path.
- A feature flag selecting between old and new semantic architectures.
- A fallback that transmits the complete structural SIR.
- Duplicate extraction skills.
- Compatibility mappings that maintain competing semantic representations.
- Dead identity allocation mechanisms.
- Obsolete repository-specific generated proposal schemas.

Retain generic canonical fact-validation and reconciliation mechanisms where they still have a legitimate responsibility.

Do not indiscriminately delete shared fact semantics, ontology contracts, reference fixtures or validators simply because they were used by the former producer.

The hard cut concerns the superseded production investigation and binding architecture.

There must be one production source-first semantic extraction path after this assignment.

---

# PART III — PREPARATION AND AUTHORITATIVE EVIDENCE

## 10. Repository preparation

Before implementing changes, inspect the actual current repository.

Read applicable `AGENTS.md` files, repository instructions and relevant engineering skills.

Use the existing skills for:

- Architecture.
- Domain modelling.
- Ontology development.
- Specification implementation.
- TypeScript engineering.
- Testing.
- Documentation maintenance.
- Evaluation.
- Repository management.

Establish:

- Current branch.
- Commit SHA.
- Git worktree.
- Existing modifications and untracked files.
- Current production SIR implementation.
- Current ontology federation.
- Current semantic extraction skill.
- Current projection and inspector contracts.
- Concurrent frontend work.

Preserve unrelated user changes.

Do not revert, stash, clean or reset the working tree.

Do not overwrite concurrent frontend work.

Do not commit, push or create a pull request unless explicitly instructed.

## 11. Investigation materials

Use the semantic extraction current-state investigation as the principal implementation audit.

Inspect the supplied investigation report and review bundle, wherever available.

The investigation includes relevant production source files, generated contracts, ontology definitions, runtime measurements, extraction artifacts and source-backed workflow analysis.

Important investigation references include:

```text
implementation-report.md
architecture/runtime.md
contracts/analysis.md
workflow-analysis/analysis.md
measurements/structural-replay.json
artifacts/describeSoftware.task-grant.json
artifacts/describeSoftware.proposal.schema.json
artifacts/narys-structural-slice.json
artifacts/failed-run.json
projection-analysis/
```

Verify relevant conclusions against the actual working tree.

If the investigation bundle is not present in the repository, use the investigation findings included in this assignment and inspect the corresponding production source directly.

Do not reconstruct historical evidence that is unavailable.

## 12. Approved canonical contracts

Inspect the existing authoritative material under:

```text
packages/ontology/
packages/sir/
packages/sir/executable/
packages/sir/persistence/
docs/extraction/
packages/projection/
packages/projection/navigation/
packages/projection/relationships/
packages/projection/contract/
packages/projection/inspector/
packages/projection/golden/
.agents/skills/extract-semantic-model/
```

Also inspect the current:

```text
ARCHITECTURE.md
SPEC.md
DESIGN.md
EXPERIENCE.md
```

Verify actual paths and versions.

The investigation used SIR `0.1.0-draft.3` and projection and inspector contracts `0.1.0-draft.1`.

Do not assume those versions are still current.

### Authority and precedence

Apply the following precedence:

1. Explicit objectives and constraints in this assignment.
2. Approved canonical ontology and SIR semantics.
3. Approved executable canonical contracts and validation rules.
4. Approved projection and inspector semantics.
5. Golden fixtures and independently established expectations.
6. Repository engineering standards.
7. Existing implementation details.

The conceptual workflow extension in this assignment is approved in principle.

Its exact ontology and serialized representation must be designed and verified against the existing federation.

Do not silently introduce broader semantic changes.

---

# PART IV — TARGET ARCHITECTURE

## 13. Source-first semantic architecture

Implement the following conceptual architecture.

```mermaid
flowchart TD
    R["Pinned repository revision"]

    R --> I["Repository inventory"]

    I --> S["Deterministic TypeScript analysis"]
    I --> A["Repository-wide semantic discovery"]

    S --> D["Local structural SIR"]

    A --> F["Structured semantic findings"]
    F --> FV["Finding contract validation"]

    D --> B["Deterministic semantic binding"]
    FV --> B

    B --> K["Bound canonical knowledge contributions"]

    K --> C["Fact reconciliation"]
    D --> C

    C --> V["Snapshot admission"]
    V --> M["Immutable canonical SIR"]

    M --> DB["SQLite persistence and publication"]
    DB --> P["Deterministic projection"]
    DB --> E["Evidence inspector"]

    P --> U["Single-canvas exploration"]
    E --> U
```

The two producers have distinct responsibilities.

### Deterministic structural producer

Establishes computational facts, including:

- Source declarations.
- Modules.
- Callables.
- Executable occurrences.
- Lexical and behavioural containment.
- Supported control-flow transitions.
- Written references.
- Compiler-declared bindings.
- Source ranges.
- Canonical identity bases.
- Structural analysis coverage.

### Semantic producer

Discovers meaning, including:

- Software purpose.
- Architectural responsibilities.
- Logical components.
- Capabilities.
- Implementation intent.
- Behavioural abstractions.
- Workflows.
- Cross-component collaboration.
- Relevant state transitions.
- Synchronous and asynchronous handoffs.
- Qualified relationships and effects.
- Explicit uncertainty.

### Binding and reconciliation

Establishes:

- Verified source referents.
- Canonical identities.
- Logical component membership.
- Behaviour-group membership.
- Workflow participants.
- Applicable canonical relationships.
- Producer authority.
- Evidence provenance.
- Conflict and uncertainty handling.

The semantic producer must not recreate deterministic computational knowledge.

The structural producer must not be expected to establish arbitrary business or architectural meaning.

## 14. Production responsibilities

Retain the existing semantic modelling bounded context.

Do not create a new bounded context simply for semantic discovery.

The target responsibility boundaries should include:

| Responsibility | Ownership |
|---|---|
| Source acquisition and repository authorization | Existing repository integration |
| Extraction lifecycle | Existing extraction aggregate and application orchestration |
| Deterministic analysis | Language analysis infrastructure |
| Semantic findings | Semantic modelling domain and its input boundary |
| Managed Codex execution | Infrastructure provider adapter |
| Source-anchor resolution | Semantic modelling binding services |
| Logical identity allocation | Canonical identity policies |
| Workflow semantics | Canonical domain model and ontology |
| Reconciliation | Existing SIR construction and fact policies |
| Admission | Existing canonical admission architecture |
| Persistence | Existing SQLite SIR repositories |
| Projection | Existing semantic modelling read side |

Keep all of this within the existing modular architecture.

Do not introduce a separate service deployment for each responsibility.

---

# PART V — MANAGED CODEX INPUT AND OUTPUT

## 15. Remove the SIR from the agent input

The managed Codex session must no longer receive the complete structural SIR.

This is a non-negotiable requirement.

Remove the following materials from the session input package:

- Serialized structural SIR snapshot.
- Full canonical record collection.
- Canonical assertion collection.
- Full deterministic provenance.
- Enumerated canonical subject handles.
- Enumerated evidence handles.
- Preallocated canonical identity slots.
- Repository-specific schema enumerations of permitted record IDs.
- Repository-specific schema enumerations of evidence IDs.

Do not replace them with a compressed or renamed representation of the same complete SIR.

Compression addresses provider transport constraints. It does not establish architectural decoupling.

The semantic discovery input must be independent of canonical record counts.

The structural analysis result remains local to Narys.

## 16. New semantic investigation package

Use a simple input package conceptually equivalent to:

```text
workspace/
├── source/
│   └── Complete authorized repository source
├── inputs/
│   ├── run.json
│   ├── repository-inventory.json
│   ├── ontology-guidance/
│   └── semantic-findings.schema.json
└── capabilities/
    └── skills/
        └── extract-semantic-model/
```

Adapt this structure to the actual supported managed environment.

The package should contain only information with a demonstrated semantic investigation responsibility.

### Repository source

Provide the complete authorized source scope.

Include relevant manifests, configuration and source documentation where authorized and applicable.

Do not concatenate every file into the initial model prompt.

The managed harness should investigate the repository through its supported file-reading, searching and source exploration capabilities.

### Run manifest

Provide information such as:

- Repository identity.
- Pinned source revision.
- Source root.
- Applicable scope.
- Extraction contract version.
- Ontology federation version.
- Output artifact location.
- Applicable analysis policies.

Use the existing source-authority mechanisms.

Do not require Codex to establish or modify repository authorization.

### Ontology guidance

Provide concise guidance covering the supported semantic concepts, specialist ontologies, relationship meanings and evidence requirements.

The complete approved ontology definitions may remain available as reference artifacts.

Do not force all ontology definitions into the initial context.

### Findings schema

Provide a strict, versioned semantic findings schema.

The schema must be independent of the number of records, source spans and symbols in the repository.

It may depend on the approved semantic vocabulary and finding categories.

It must not enumerate repository-specific canonical identities.

## 17. Start with source-only semantic discovery

The first production implementation must investigate source code without an additional compiler intelligence artifact.

This is the simplest viable hypothesis.

Do not initially implement:

- An agent-accessible SQLite analysis database.
- A custom MCP server.
- A semantic search service.
- A graph-query tool.
- A vector index.
- A full SCIP export for the managed session.
- A compact structural SIR substitute.

The existing TypeScript compiler and applicable SCIP infrastructure can continue operating locally.

If source-only evaluation demonstrates that discovery quality or source-anchor precision is materially inadequate, investigate a compact deterministic symbol artifact.

Such an artifact may contain:

- Repository-relative paths.
- Qualified symbols.
- Declaration ranges.
- Enclosing callable identities expressed through source references.
- Relevant declared bindings.
- Applicable compiler contexts.

It must remain a disposable analysis aid, not a second canonical model.

Only introduce it after comparing evidence from source-only extraction.

Do not make it an unconditional prerequisite.

## 18. Provider transport

Implement lossless, provider-compatible artifact transport.

The prior uncompressed archive exceeded the provider attachment constraint.

Use compression supported by the actual managed environment.

Verify the relevant provider API and SDK capabilities against authoritative documentation.

Establish:

- Supported archive formats.
- Attachment mechanisms.
- Sandbox extraction mechanisms.
- Actual provider file-size constraints.
- Actual attachment-count constraints.
- Output artifact retrieval.
- Session lifecycle and recovery semantics.

Do not assume that accepting an upload through the Files API guarantees that it can be copied into a hosted environment.

Where an external provider limit requires splitting transport artifacts, preserve their integrity and reconstruct the complete authorized source within the same managed session.

Transport splitting must not become semantic investigation partitioning.

### Archive integrity and security

Verify artifact digests.

Constrain extraction to authorized workspace locations.

Prevent path traversal, unauthorized symlink access and archive entries escaping the intended root.

Preserve original source bytes.

Do not execute untrusted repository code or package lifecycle scripts as part of semantic discovery.

### Diagnostics

Replace generic provider errors with actionable diagnostics.

Retain safe information such as:

- Failing operation.
- Provider error category.
- HTTP status where available.
- Provider error code.
- Applicable parameter.
- Request or correlation identifier.
- Artifact identity and size.
- Applicable provider constraint.
- Whether submission outcome is known or uncertain.

Do not log credentials, session secrets or unauthorized source content.

Distinguish upload failure, attachment failure, session-creation failure, execution failure and artifact-retrieval failure.

Avoid duplicate paid sessions when a submission outcome is uncertain.

Reuse existing durable session receipts and recovery mechanisms where possible.

---

# PART VI — SEMANTIC FINDINGS CONTRACT

## 19. Purpose of the new contract

Replace the existing repository-bound semantic proposal interface with a source-first semantic findings contract.

Its purpose is to allow Codex to express software understanding in a natural, structured and verifiable manner.

The contract should represent domain-relevant findings, rather than require the agent to manipulate individual RDF-style assertions or canonical record handles.

The findings are not automatically true.

They remain untrusted contributions until:

1. Their transport structure is validated.
2. Their source anchors are verified.
3. Their referents are bound.
4. Their proposed canonical meaning is validated.
5. Producer-authority requirements are satisfied.
6. Applicable evidence requirements are satisfied.
7. Reconciliation and snapshot admission succeed.

## 20. Contract design requirements

Design a compact discriminated union of meaningful semantic finding categories.

Use the following conceptual categories:

| Category | Purpose |
|---|---|
| System purpose | Explain the software's principal objective |
| Architectural responsibility | Establish a meaningful logical component |
| Capability | Establish functionality exposed by software |
| Behaviour group | Abstract related implementation behaviour |
| Semantic interpretation | Establish the meaning of an existing computational element |
| Workflow definition | Describe a source-defined process accomplishing an objective |
| Qualified relationship | Establish a supported interaction, effect or handoff |
| Analysis limitation | Record material uncertainty or missing knowledge |

These categories describe the required producer capabilities.

Determine the exact transport discriminators and field names through the repository's established domain and contract conventions.

Do not automatically introduce a corresponding new canonical record kind for every finding category.

Most findings should map to existing canonical concepts.

The new producer contract may have a different shape from the canonical SIR because its responsibility is different.

### Schema requirements

Use:

- Explicit contract versioning.
- Strict discriminated unions.
- Registered concept identifiers where applicable.
- Explicit required and optional properties.
- Unambiguous local references.
- Typed source anchors.
- Explicit claim basis.
- Explicit uncertainty representation.
- Closed property sets where appropriate.
- Runtime validation compatible with the approved JSON Schema dialect.

Do not permit arbitrary relationship strings or unrestricted metadata bags.

Do not permit the agent to declare a finding verified merely by setting a status field.

Do not include fixed maximum finding counts or repository-enumerated identity lists.

Generate TypeScript types and runtime schemas through the existing contract tooling where practical.

Avoid maintaining divergent handwritten types and schemas.

## 21. Temporary finding identities

Codex may assign local identifiers to its own findings.

These identifiers are scoped to the semantic extraction artifact or run.

They exist only to allow findings to reference one another.

For example:

```json
{
  "localId": "analysis-worker",
  "kind": "architecturalResponsibility",
  "name": "Background analysis execution"
}
```

This is an illustrative fragment, not an approved final serialized schema.

The local identifier is not:

- A canonical SIR record ID.
- An ontology identifier.
- A permanent software identity.
- A valid source authority.
- A trusted database key.

Narys resolves local finding references and establishes canonical identities after analysis.

Reject duplicate or conflicting local identifiers.

Support forward references where they can be resolved deterministically.

Do not require serialization order to determine canonical identity.

## 22. Architectural responsibility findings

The semantic producer must discover coherent software responsibilities.

For example:

- Browser-based user experience.
- HTTP request handling.
- Repository authorization.
- Background work execution.
- Relational persistence.
- Event consumption.
- Command execution.
- External-system integration.

These are examples, not mandatory categories.

A repository may contain any combination of meaningful responsibilities.

Do not hardcode a frontend/backend/database/authentication architecture into the skill.

An architectural responsibility finding should establish:

- Meaningful name.
- Responsibility or purpose.
- Applicable architectural scope.
- Source-backed implementing members.
- Relevant classifications supported by the ontology.
- Supporting evidence.
- Material uncertainty.

### Multi-member components

A component must be allowed to span:

- Multiple modules.
- Multiple classes.
- Multiple functions.
- Multiple methods.
- Relevant executable declarations.
- Other existing canonical elements where permitted.

Do not require every component to have exactly one class anchor.

Do not require each class to become an architectural component.

The component's meaning is determined by its coherent responsibility, not its physical file organization.

### Example

A logical background-analysis component could include:

- Worker startup and scheduling code.
- Job acquisition logic.
- The extraction runner.
- Relevant dispatch operations.
- Publication coordination.

These elements may exist in different modules.

The agent proposes the responsibility and relevant members.

Narys verifies and admits the appropriate canonical grouping.

### Ownership versus participation

Do not represent every semantic grouping as physical structural containment.

Authentication may be a cross-cutting responsibility implemented within another application.

A callable may participate in several capabilities.

A source module may contain declarations relevant to different responsibilities.

Use the existing canonical composition and membership semantics appropriately.

If the existing vocabulary cannot represent a necessary distinction, establish the exact constraint and propose the smallest amendment.

Do not abuse `StructuralPart` to create false ownership or containment cycles.

## 23. Capability findings

A capability describes meaningful functionality offered by a software system or component.

It should answer:

**What can a user, external system or another software component accomplish through this functionality?**

Examples include:

- Retrieve account information.
- Apply account operations.
- Start repository analysis.
- Claim scheduled work.
- Publish an admitted model.
- Import a document.
- Execute a command.

Capabilities may be exposed through:

- HTTP endpoints.
- Browser interactions.
- CLI commands.
- Event handlers.
- Scheduled work.
- Public library interfaces.
- Other source-established entry points.

A capability is not necessarily identical to one callable.

The finding should establish:

- Name and purpose.
- Applicable exposing responsibility.
- Source-backed entry points.
- Implementing software elements.
- Relevant input and outcome information where established.
- Supporting evidence.
- Applicable uncertainty.

Use existing `Operation`, `ExposesOperation`, `ImplementedBy` and specialist semantics where appropriate.

Do not invent a separate canonical capability type merely to rename an existing concept.

An operation may have multiple implementing elements where permitted by the approved contract.

Do not force all capabilities to have a single callable-derived identity.

## 24. Behaviour-group findings

The agent should discover meaningful implementation stages.

For example, a method containing:

- A map initialization.
- Two counter initializations.
- An iteration region.
- A persistence condition.
- Result construction.

Might contain an established behaviour group:

`Initialize operation tracking`

That group can represent the related initialization occurrences.

The group is a semantic abstraction.

It is not:

- A new callable.
- A new executable statement.
- An invented control-flow transition.
- A replacement for its underlying members.

Use the existing `BehaviorGroup` representation where applicable.

The finding should identify:

- Governing executable scope.
- Source-backed member occurrences.
- Semantic purpose.
- Supporting evidence.

Narys verifies that membership satisfies the applicable ownership and containment constraints.

Do not group unrelated statements merely because they occur close together.

Do not create an abstraction that conceals materially different conditional execution or abrupt completion.

Do not use one behaviour group to represent an entire cross-process workflow when the existing behaviour-group semantics are restricted to one executable region.

## 25. Semantic interpretation findings

The semantic producer may establish meaningful descriptions and roles for existing computational elements.

Examples:

| Source construct | Semantic interpretation |
|---|---|
| `skipped++` | Increment skipped-operation count |
| `while (attempt < maxAttempts)` | Retry account processing |
| `repository.findById(...)` | Load account |
| `repository.save(...)` | Request account persistence |
| `if (!session)` | Check whether authentication succeeded |
| `task.complete()` | Complete task |

The agent supplies meaning.

Narys already establishes the computational kind.

A loop remains a loop.

An assignment remains an assignment.

An invocation remains an invocation.

Semantic interpretation must not overwrite established computational structure.

Do not force semantic enrichment of every trivial assignment, synthetic control point or source token.

Prioritize interpretations that materially improve software understanding and recursive exploration.

The deterministic computational representation remains available even when individual elements have not received semantic enrichment.

## 26. Qualified relationship findings

The semantic producer must be able to propose evidence-backed relationships between software elements.

These may include existing canonical concepts for:

- Architectural collaboration.
- Capability exposure.
- Implementation.
- Frontend-to-backend requests.
- Authentication.
- Authorization.
- Work admission.
- Work dispatch.
- Event production and consumption.
- SQL effects.
- Data-mediated handoffs.
- Workflow participation and progression.

Use approved ontology vocabulary and applicable producer permissions.

Do not introduce generic arbitrary relationships such as `RELATES_TO` to conceal missing semantics.

Distinguish direct source-supported relationships from inferred higher-level interpretations.

Do not infer a concrete database effect from an invocation named `save`.

Do not infer an external request target solely from a matching URL string.

Do not infer a direct invocation between independent processes that access shared state.

The finding must include evidence supporting the specific relationship, not merely evidence that its participants exist.

---

# PART VII — SOURCE ANCHORS AND LATE BINDING

## 27. Agent-facing source anchors

Codex must identify existing software elements using ordinary source information.

It should not need canonical SIR identities.

Design an explicit source-anchor representation that supports reliable deterministic binding.

Applicable anchor information should include:

- Repository-relative source path.
- Expected referent category or computational kind.
- Qualified symbol where applicable.
- Enclosing declaration or callable where applicable.
- Source location.
- Exact source excerpt where useful.
- Applicable contextual information needed to distinguish ambiguous referents.

The application already establishes the authorized source origin and pinned revision.

The agent must not invent or authorize additional source origins.

Do not require Codex to calculate:

- SHA-256 digests.
- Canonical identity hashes.
- UTF-8 byte offsets.
- Canonical evidence IDs.
- Canonical association IDs.

Narys should establish these deterministically.

### Coordinate conventions

Specify one unambiguous transport convention for source coordinates.

For example, use explicitly documented line and column coordinates with a defined base, character encoding and interval convention.

Convert those coordinates into the canonical UTF-8 byte intervals using the exact pinned source bytes.

Handle:

- Unicode characters.
- Surrogate pairs.
- Multibyte UTF-8 content.
- CRLF and LF line endings.
- Empty intervals.
- End-of-file boundaries.

An agent-provided line number is not itself verified evidence.

Verify the coordinates and applicable source text before binding.

### Referent anchors versus evidence anchors

Distinguish:

- An anchor identifying the software element being described.
- An anchor supporting a particular assertion about that element.

These may be different source locations.

For example, a workflow handoff may reference a producer declaration while requiring supporting evidence from both a database write and a worker selection predicate.

Do not require all supporting evidence to lie within the subject's own source span.

Apply claim-specific evidence policies.

## 28. Deterministic source-anchor resolver

Implement a cohesive source-anchor resolution mechanism.

A proposed responsibility name is:

`SourceAnchorResolver`

Its responsibility is to resolve an untrusted source anchor to an established canonical software referent.

The resolver should:

1. Establish the authorized source origin.
2. Normalize and validate the repository-relative path.
3. Locate the exact pinned file.
4. Verify its source bytes.
5. Convert applicable coordinates.
6. Establish the exact source interval.
7. Retrieve candidate structural records.
8. Filter by applicable computational kind.
9. Filter by enclosing declaration or callable.
10. Apply relevant analysis-context distinctions.
11. Determine whether a unique verified match exists.

Return a typed result distinguishing:

- Resolved.
- Ambiguous.
- Unresolved.
- Invalid.
- Unauthorized.
- Unsupported by structural analysis.

Do not return a guessed canonical ID.

Do not silently select the first candidate.

Do not use fuzzy text similarity as final identity verification.

A deterministic candidate-selection mechanism may present useful diagnostics or candidates, but only a verified unique correspondence is sufficient for established binding.

### Why record kind matters

One source expression may correspond to several computational records.

For example:

```typescript
WorkerEnvironmentParser.parse(process.env);
```

Could establish:

- A call-site occurrence.
- A written target reference.
- An applicable target binding.
- A source span.

An exact source interval alone may therefore not identify the intended canonical record.

The resolver must distinguish the applicable kinds.

### Why scope matters

Consider two identical statements in different functions:

```typescript
processed++;
```

Matching source text alone is insufficient.

The source path, enclosing callable and occurrence coordinates must distinguish them.

Similarly, overloaded methods, anonymous callables and multiple compiler configurations may require additional contextual information.

If the available evidence cannot establish a unique referent, record the limitation.

## 29. Local resolution index

Do not scan the entire structural SIR separately for every source anchor.

Construct a simple deterministic lookup structure from the local structural analysis.

Index applicable information by:

- Source origin.
- Canonical source path.
- Source interval.
- Record kind.
- Enclosing declaration or callable.
- Applicable compiler context.
- Qualified symbol where available.

Use an in-process read model initially, or reuse the existing canonical read-side infrastructure if it provides an equally simple implementation.

The index is derived and rebuildable.

It is not a second authoritative semantic model.

Do not introduce another database solely to implement source-anchor resolution.

Measure indexing and resolution performance.

Optimize only if measurements demonstrate a meaningful problem.

## 30. Semantic binding lifecycle

Implement deterministic binding after Codex returns its findings.

```mermaid
flowchart TD
    A["Untrusted semantic findings"]
    A --> B["Validate transport schema"]
    B --> C["Resolve local finding references"]
    C --> D["Verify source anchors"]
    D --> E["Resolve existing computational identities"]
    E --> F["Validate logical abstractions"]
    F --> G["Allocate canonical semantic identities"]
    G --> H["Construct permitted canonical contributions"]
    H --> I["Reconciliation and admission"]
```

The exact implementation may require identity registration before resolving associations between newly proposed records.

Preserve order independence.

Reject invalid findings together with their invalid dependent contributions.

Do not allow unresolved local references to produce dangling canonical relationships.

### Missing deterministic knowledge

If an agent finding identifies an actual source element that the deterministic extractor has not represented, do not fabricate the missing computational record.

Distinguish:

- Invalid source anchor.
- Valid source anchor with ambiguous canonical referent.
- Valid source anchor with no corresponding extracted record.
- Source-backed semantic abstraction that legitimately has no single computational record.

Record the appropriate analysis limitation.

Add deterministic structural support where a demonstrated requirement justifies it.

Do not silently treat an LLM-proposed computational fact as compiler-established knowledge.

## 31. Late identity allocation

Replace the existing preallocated class and callable identity-slot architecture.

Establish canonical semantic identities only after relevant source references and semantic membership have been validated.

Reuse `CanonicalIdentity` and existing identity policies wherever possible.

Introduce narrow policies for:

- Logical architectural components.
- Capabilities not represented by a single callable.
- Behaviour groups.
- Workflow definitions.
- Workflow participation.
- Qualified workflow relationships.

### Logical component identity

The identity basis should be grounded in:

- The pinned repository revision.
- Applicable architectural scope.
- Validated canonical membership or another approved source-backed boundary.

Do not use an agent-generated name as canonical identity.

Do not use array ordering.

Do not use proposal-local IDs.

Do not use canvas placement IDs.

Where membership forms part of the identity basis, normalize it deterministically.

Two equivalent proposals with different member ordering must not establish duplicate components.

Where two findings propose incompatible interpretations of the same boundary, apply explicit conflict policy.

Do not silently select whichever finding appeared last.

### Capability identity

Establish identity using the applicable canonical exposure, entry-point and implementation semantics.

Distinguish multiple capabilities implemented by one callable where the source establishes such a distinction.

Distinguish one capability implemented by several callables from several unrelated capabilities.

### Workflow identity

Establish identity through an approved, source-backed workflow boundary, including relevant trigger or entry semantics and participants where appropriate.

Do not rely solely on workflow names or narrative descriptions.

Design workflow-step identities so repeated participation of the same callable can remain distinguishable.

Do not collapse different workflow steps merely because they reference the same canonical element.

Avoid circular identity dependencies when workflow transitions form cycles.

Cross-revision continuity is a separate concern and must not be solved by weakening revision-specific identity.

---

# PART VIII — WORKFLOW MODELLING

## 32. Why workflows are required

A high-level architecture map answers:

**What is this software composed of?**

A workflow representation answers:

**How does this software accomplish a particular objective?**

Both are fundamental to Narys.

A component diagram alone cannot explain how an HTTP request, durable queue state, background worker and publication mechanism collaborate.

An intraprocedural control-flow graph cannot express arbitrary behaviour spanning several independently executing components.

A collection of call edges is insufficient when collaboration occurs through events, durable state or asynchronous scheduling.

The canonical model must represent meaningful source-defined progression across those boundaries.

## 33. Audit existing workflow-related vocabulary

Before implementing new canonical concepts, inspect the actual ontology and SIR contracts for:

- `BehaviorGroup`.
- `BehaviorPath`.
- `ControlFlowTransition`.
- `WorkDefinition`.
- `WorkAdmission`.
- `WorkHandler`.
- `WorkerBinding`.
- `WorkItem`.
- Existing request and event relationships.
- Existing SQL and data-effect semantics.
- Existing handoff concepts.
- Applicable analysis-mode restrictions.

The investigation identified a concrete mismatch:

`WorkerBinding` requires a `WorkItem`, while the existing extension registry and admission rules restrict `WorkItem` to scenario or external-observation knowledge.

The production pipeline creates repository-static snapshots.

Therefore, the current binding route cannot directly represent a static definition of how queued work can progress from a producer to a consumer.

Verify this conclusion against the current contracts.

Do not solve it by manufacturing a runtime work item.

Do not remove the static-versus-runtime distinction.

Do not misuse an intraprocedural control-flow transition to represent asynchronous progression.

## 34. Narrow canonical workflow extension

Introduce a targeted canonical extension that can represent workflow-level understanding.

The following conceptual vocabulary is approved as the design direction.

| Proposed concept | Semantic responsibility |
|---|---|
| `WorkflowDefinition` | A source-defined process accomplishing a meaningful objective |
| `WorkflowStep` | A particular participation of existing software behaviour in a workflow |
| `WorkflowTransition` | Evidence-backed possible progression between workflow steps |
| `StaticWorkHandoff` | Qualified producer-to-consumer collaboration through an established work definition and correlation mechanism |

These names are proposed ubiquitous-language terms.

Establish the exact ontology identifiers, canonical record kinds, associations, facets and serialization shapes through the existing ontology development process.

Reuse existing equivalent concepts wherever possible.

Do not introduce duplicate concepts when the existing federation already provides the necessary semantics.

Prefer foundational ownership for generic workflow concepts.

Prefer ownership in `background_work_and_events` for specialist definition-level work handoff semantics, with bridge definitions where genuinely required.

Do not create a separate large workflow ontology merely for organizational convenience.

### Design and validation sequence

For the narrow extension:

1. Define the required concepts and competency questions.
2. Establish precise definitions.
3. Distinguish concepts from neighbouring existing terms.
4. Establish ontology ownership.
5. Define appropriate relationships and qualifiers.
6. Define identity policies.
7. Establish applicable static and runtime analysis-mode constraints.
8. Update executable canonical mappings.
9. Generate affected types and schemas.
10. Update RDF codecs, SHACL shapes and integrity queries.
11. Establish positive and negative fixtures.
12. Execute applicable federation and canonical validation.

Use the existing ontology development skill and standards.

Preserve unrelated ontology identifiers, UUIDs, semantics and constraints.

Version and pin the amended contracts.

Do not modify dependency digests simply to bypass verification.

Regenerate them only as the explicit result of an intentional, validated contract release.

## 35. Workflow definition semantics

A workflow definition represents possible source-defined software behaviour.

It does not represent an observed runtime execution.

It should express, where established:

- Meaningful objective.
- Relevant entry or trigger.
- Participating software elements.
- Applicable workflow steps.
- Supported transitions.
- Relevant conditions.
- Supported outcomes.
- Supporting evidence.
- Analysis limitations.

A workflow may be synchronous or asynchronous.

It may contain:

- Alternative paths.
- Conditional stages.
- Repetition.
- Failure outcomes.
- Delayed execution.
- Independent or concurrent participation where supported.

Do not force every workflow into one linear happy-path list.

Do not require every workflow to contain a frontend, API endpoint or database.

A library operation or CLI command may implement a meaningful workflow.

A scheduled task may begin without a user interaction.

An event-driven process may have several independent entry points.

Only establish the semantics supported by the source.

## 36. Workflow step semantics

A workflow step references existing canonical software knowledge.

For example, a step may reference:

- An operation.
- A callable.
- A behaviour group.
- An executable region.
- An invocation.
- A work definition or handler.
- Other approved canonical behavioural concepts.

The workflow step expresses that software element's participation in a particular workflow.

It must not duplicate the underlying software element.

For example:

`Authorize repository access`

May reference an existing authorization operation or implementing callable.

Expanding that step on the canvas should reveal the underlying canonical implementation.

There must not be a second independently maintained copy of its computational structure.

Where several software elements collectively implement a meaningful step, use the approved grouping mechanisms or establish a precise canonical participation representation.

Do not invent a callable corresponding to the semantic name of the step.

## 37. Workflow transition semantics

A workflow transition expresses established or inferred possible progression between workflow steps.

Its semantics must remain distinct from:

- Ordinary structural containment.
- Generic dependency.
- Intraprocedural control flow.
- Direct invocation.
- Observed runtime execution.

Where relevant, a transition should preserve:

- Source step.
- Target step.
- Applicable relationship meaning.
- Necessary condition or qualifier.
- Supporting canonical relationships.
- Source evidence.
- Claim basis.
- Material limitations.

Do not infer progression from array order.

Do not infer progression merely because both steps appear in the same source file.

Do not infer causation merely because two components use the same resource.

Preserve branches, loops and alternative outcomes where established.

A workflow graph may contain valid cycles.

That does not authorize cycles in canonical structural containment.

## 38. Static durable handoff semantics

The static handoff concept is particularly important.

Consider:

```mermaid
flowchart LR
    A["Request handler"]
    A --> B["Create job"]

    B -->|Writes queued work| Q[("Durable job state")]

    Q -->|Eligible work| C["Worker claim"]

    C --> D["Dispatch work"]
```

This diagram does not mean the database invokes the worker.

It describes a potential progression mediated through durable state.

The canonical representation must preserve:

- The producer-side work admission.
- The consumer-side claim or reception.
- The associated work definition.
- The mediating resource or channel.
- Applicable identity correlation.
- Relevant eligibility or dispatch conditions.
- Evidence from both sides.
- The conditional and asynchronous nature of the relationship.

Use existing specialist concepts for participants and resource effects wherever possible.

Do not duplicate SQL, work-definition or handler knowledge within the workflow extension.

### Correlation requirements

A static handoff may only be established when sufficient evidence connects the producer and consumer.

For a database-backed queue, relevant evidence may include:

- The actual inserted or updated record.
- Work type or discriminator.
- Job identity.
- Relevant business or revision identity.
- Claim selection predicates.
- Eligibility conditions.
- State transitions.
- Dispatch logic.
- The consumer's actual use of the claimed data.

For event-mediated collaboration, relevant evidence may include:

- Event type.
- Topic or channel.
- Publisher configuration.
- Subscriber configuration.
- Payload or correlation identity.
- Handler dispatch.

These are examples of generic correlation mechanisms.

Do not hardcode SQLite queue columns or Narys-specific work types into the ontology or generic binding implementation.

### Negative example

Component A writes a record to a database table.

Component B independently reads the same table for reporting.

This alone does not establish a workflow handoff.

There must be evidence that B consumes or acts upon work or state produced by A under the relevant correlation and eligibility semantics.

If correlation cannot be established, retain the independently supported read and write relationships and disclose the unresolved handoff.

## 39. Claims and evidence

The existence of a source-defined workflow may be inferred through repository analysis.

Do not automatically classify every workflow interpretation as deterministically established.

Distinguish:

- Verified source evidence.
- Deterministically established computational facts.
- Deterministically established specialist facts.
- Evidence-backed semantic interpretations.
- Inferred cross-component progression.
- Unresolved or withheld claims.

A source citation proves that the cited source exists.

It does not prove that every semantic interpretation of it is correct.

Use the existing canonical claim-basis and provenance mechanisms.

Introduce claim-specific verification policies for workflow and handoff assertions.

Where the evidence supports an inferred relationship but not a proven concrete execution, retain the inference qualification through persistence, projection and inspection.

Never present static repository analysis as runtime telemetry.

---

# PART IX — REWRITE THE EXTRACTION SKILL

## 40. Skill objective

Replace the current `extract-semantic-model` skill.

The rewritten skill should guide one repository-wide managed Codex session to discover the software's meaning from source.

Its central instruction should be:

**Investigate this repository as a software architect. Discover the software's purpose, responsibilities, capabilities and source-defined workflows. Ground your findings in precise source evidence. Do not construct the canonical SIR or recreate compiler analysis.**

The skill must be repository-agnostic.

Do not embed product-specific Narys knowledge, reference questions, expected component names or predetermined workflow recipes in production extraction instructions.

The Narys evaluation examples belong in evaluation datasets.

## 41. Investigation methodology

The skill should establish a coherent investigation methodology.

These stages occur within one managed Codex session.

They are not independently scheduled jobs.

### Stage A — Understand the software

Investigate:

- Project documentation.
- Manifests.
- Application configuration.
- Entry points.
- Public interfaces.
- Relevant deployment and integration configuration.
- Principal source organization.
- Business vocabulary.

Establish the software's purpose and relevant analysis context.

Treat documentation as supporting context.

Verify material implementation claims against actual source.

### Stage B — Discover architecture

Identify meaningful architectural responsibilities.

Determine:

- What each responsibility accomplishes.
- Which software elements implement it.
- How it relates to other responsibilities.
- Which resources it uses.
- Which interfaces it exposes.

Do not equate classes, packages or directories with architecture automatically.

Do not assume a universal layered architecture.

### Stage C — Discover capabilities

Investigate what the software allows users, external systems and internal consumers to accomplish.

Identify relevant entry points and implementing elements.

Use the repository's actual vocabulary.

Distinguish public functionality from incidental utility functions.

### Stage D — Trace workflows

Identify meaningful source-defined workflows from the discovered entry points and capabilities.

Follow applicable:

- Calls.
- Dispatch.
- Request handling.
- Domain behaviour.
- Data reads and writes.
- State transitions.
- Background work.
- Event publication and consumption.
- Scheduling.
- External integrations.
- Outcomes and error handling.

Trace behaviour across files and components.

Do not stop at the first application service when the capability continues through another execution boundary.

Investigate the actual source mechanisms connecting workflow stages.

### Stage E — Establish meaningful implementation abstractions

Identify semantic behaviour groups and interpretations that help the developer understand implementation.

For example:

- Validate input.
- Establish identity.
- Initialize processing state.
- Process requested operations.
- Evaluate persistence conditions.
- Publish result.

Ground each abstraction in the source constructs that implement it.

Do not produce generic stage names unsupported by source.

Do not label every trivial computational occurrence merely to maximize enrichment coverage.

### Stage F — Establish evidence

For every material finding:

- Identify the relevant source referent.
- Provide accurate source anchors.
- Establish supporting evidence.
- Distinguish direct implementation facts from inferred interpretations.
- Preserve uncertainty where source information is incomplete.

For cross-component relationships, inspect all necessary participants and relevant mediating mechanisms.

### Stage G — Review findings

Before producing the final artifacts, review:

- Consistency of architectural boundaries.
- Consistency of business vocabulary.
- Capability coverage.
- Workflow coherence.
- Source-anchor accuracy.
- Relationship support.
- Conditional and asynchronous semantics.
- Unresolved or contradictory knowledge.

Do not claim complete repository understanding merely because the session finishes.

## 42. Ontology selection

Retain ontology selection within the same managed session.

Always include the foundational `software` ontology.

Determine applicable specialist and bridge ontologies from the actual source and relevant configuration.

Use the existing federation registry.

Distinguish:

- An ontology authorized for investigation.
- An ontology established as applicable.
- An ontology included as a dependency.

Applicability does not itself establish that particular specialist relationships exist.

The semantic producer should use the approved domain vocabulary when expressing findings.

Narys determines the exact canonical representation and verifies ontology conformance.

## 43. Skill conciseness and progressive reference material

Keep the principal `SKILL.md` focused on objective, investigation methodology, evidence requirements and output responsibilities.

Move detailed contract references and specialist semantics into appropriately organized reference documents.

Do not create an enormous procedural manual that dominates the agent's repository context.

Do not repeat rules already enforced by schemas, domain objects or admission services.

Do not include repository-enumerated canonical identity instructions.

Do not require the agent to understand the internal implementation of `SirDraft`, assertion support or canonical identity generation.

The agent should know what findings it must produce and what evidence those findings require.

Narys should enforce the remaining mechanics.

## 44. Generic workflow discovery

The skill must discover workflows without being asked specific questions about a repository.

For example, the following are valid generic investigation dimensions:

- User-facing actions.
- HTTP operations.
- Public library entry points.
- CLI commands.
- Scheduled work.
- Background processing.
- Event handlers.
- State-driven transitions.
- Data import and export.
- External-system interactions.
- Meaningful outcomes.

These dimensions guide discovery without prescribing what the repository must contain.

Do not hardcode evaluation questions such as:

- What happens when I start an analysis?
- How does Narys prevent stale publication?
- How does Narys compare pull requests?

Those questions may be used to evaluate Narys itself, but must never become part of the generic production extraction skill.

The agent should discover meaningful workflows independently.

---

# PART X — TARGET DOMAIN AND APPLICATION DESIGN

## 45. Retain the existing aggregate boundaries

The investigation established that the current backend already includes meaningful aggregate responsibilities.

Retain and adapt:

| Aggregate or domain object | Responsibility |
|---|---|
| `ExtractionRun` | Extraction lifecycle and valid transitions |
| `SirDraft` | Construction of candidate canonical knowledge |
| `SirSnapshot` | Immutable admitted software knowledge |
| `WorkspaceModelHead` | Publication eligibility and active snapshot |
| Existing canonical records and assertions | Software knowledge and supporting provenance |

Do not introduce a second extraction-run aggregate.

Do not introduce a second snapshot model.

Do not turn each semantic finding into an independently persisted aggregate.

The semantic findings are contributions to the existing modelling lifecycle.

## 46. New and adapted domain responsibilities

Introduce cohesive domain responsibilities equivalent to the following.

| Concept or service | Responsibility |
|---|---|
| `SourceAnchor` | Immutable, validated source referent description |
| `SemanticFindingBatch` | Validated collection of findings and local references |
| `SourceAnchorResolver` | Resolve source anchors to existing canonical referents |
| `SemanticBindingService` | Coordinate deterministic binding and semantic identity allocation |
| `LogicalBoundaryIdentityPolicy` | Establish valid logical-component identity bases |
| `WorkflowEvidencePolicy` | Enforce applicable workflow and handoff evidence requirements |
| `SemanticFindingReconciler` | Convert bound, permitted findings into canonical contributions |
| `DiscoverSoftwareSemanticsService` | Application orchestration of the managed session |

These names describe responsibilities.

Adapt the names to the repository's established ubiquitous language.

Do not mechanically create unnecessary classes.

Combine responsibilities where they genuinely belong to the same cohesive abstraction.

### SourceAnchor

Implement as an immutable value object or equivalent rich domain abstraction.

It should enforce:

- Valid source-path representation.
- Applicable coordinate semantics.
- Supported referent distinctions.
- Appropriate optional context.
- Invalid-state prevention.

It should not read files or calculate repository authorization itself.

### SemanticFindingBatch

Represent the validated finding collection and its proposal-local reference graph.

It should enforce relevant batch-level invariants, including reference consistency and identity uniqueness.

Do not allow arbitrary untrusted JSON to enter the domain unchecked.

Do not make the batch a second canonical software graph.

### SemanticBindingService

Coordinate domain binding operations.

It should not contain managed provider calls, database orchestration or archive handling.

Use focused collaborators for source resolution, applicable identity allocation and claim validation.

### WorkflowEvidencePolicy

Express meaningful workflow evidence requirements.

Do not implement it as a collection of generic checks that merely confirm the presence of evidence IDs.

It must distinguish the evidence requirements for different semantic relationships.

For example, an asynchronous handoff requires more than the existence of its producer, consumer and shared resource.

## 47. Application services

Refactor extraction orchestration into the application layer.

The investigation reported that `CanonicalAnalysisRunner` resides in infrastructure and is coupled to concrete source, analysis and persistence implementations.

Correct this separation as part of the targeted redesign.

The application layer should orchestrate:

1. Authorized source acquisition.
2. Inventory construction.
3. Deterministic structural analysis.
4. Source-first semantic investigation preparation.
5. Managed semantic discovery.
6. Finding retrieval and validation.
7. Semantic binding.
8. Canonical reconciliation.
9. Coverage assessment.
10. Admission.
11. Persistence and publication.

The extraction aggregate governs legal lifecycle transitions.

The application service decides when to invoke external operations.

The domain determines whether the resulting knowledge and lifecycle transitions are valid.

Avoid a new procedural god service.

Use explicit application ports for meaningful boundaries such as:

- Repository source acquisition.
- Deterministic software analysis.
- Semantic discovery provider.
- Extraction artifact storage.
- Canonical snapshot persistence.
- Publication.

Use existing ports where appropriate.

Do not create new interfaces merely to wrap every class.

## 48. Expected replacement boundaries

Inspect the actual implementation before applying these changes.

| Existing implementation | Intended action |
|---|---|
| `SirSemanticNaming` | Replace narrow production naming workflow |
| `SirSemanticBoundaries` | Replace class/callable-only allocation assumptions |
| `SirFactProposalSchema` | Remove repository-enumerated agent-facing schema generation |
| `SirSemanticArtifacts` | Adapt or replace for the findings artifact contract |
| `CanonicalAnalysisRunner` | Refactor orchestration and remove SIR transport dependency |
| `ManagedSirSession` or equivalent | Retain provider mechanism; adapt transport and diagnostics |
| `CanonicalIdentity` | Retain and extend applicable identity policies |
| `PinnedEvidence` | Retain |
| `SirFactReconciliation` | Reuse applicable authority, conflict and provenance rules |
| `SirDraft` | Retain and extend for approved canonical knowledge |
| `SirSnapshot` | Retain |
| Existing SQLite repositories | Retain and adapt for the narrow canonical extension |
| Existing projection engine | Extend after real semantic knowledge is available |

The exact class names and paths may differ.

Do not remove useful generic canonical infrastructure merely because the old semantic producer depended on it.

Remove obsolete responsibilities after their replacement is complete.

---

# PART XI — RECONCILIATION, VALIDATION AND ADMISSION

## 49. Convert findings into canonical contributions

The semantic binding layer should convert validated findings into permitted canonical contributions.

For example:

```mermaid
flowchart TD
    A["Architectural responsibility finding"]
    A --> B["Resolve implementing declarations"]
    B --> C["Validate logical membership"]
    C --> D["Establish canonical component"]
    D --> E["Establish permitted associations"]
    E --> F["Attach assertion support"]
    F --> G["Reconcile into SirDraft"]
```

The agent's finding shape does not need to match the canonical fact shape.

The binder performs the controlled translation.

Use the existing canonical fact and assertion mechanisms.

Do not bypass them by directly inserting semantic JSON payloads into SQLite.

## 50. Producer authority

Retain strict producer authority.

The semantic producer may propose:

- Meaningful responsibilities.
- Architectural groupings.
- Capabilities.
- Semantic descriptions.
- Behaviour groups.
- Evidence-backed specialist interpretations.
- Workflows.
- Qualified relationships.

It must not override established:

- Canonical source identity.
- Source location.
- Computational kind.
- Compiler-declared binding.
- Deterministic control flow.
- Registered ontology semantics.

The new findings contract should be substantially more expressive than the old `describeSoftware` grant.

That does not authorize unrestricted assertion creation.

Enforce authority through repository-independent domain policies and approved vocabulary.

Do not reintroduce a repository-enumerated grant into the agent input.

The authority policy belongs to Narys.

## 51. Conflict handling

Preserve deterministic reconciliation.

Required outcomes include:

| Situation | Outcome |
|---|---|
| Equivalent findings | Deduplicate canonical knowledge and retain independent support |
| Conflicting semantic names | Apply the established conflict policy |
| Contradiction of structural fact | Reject unsupported contribution |
| Invalid component membership | Reject affected abstraction or membership |
| Ambiguous source referent | Withhold affected finding |
| Unsupported workflow progression | Withhold transition and record limitation |
| Unsupported handoff | Preserve established participants without fabricating the connection |
| Unknown ontology term | Reject |
| Unauthorized assertion | Reject |

Do not use last-write-wins.

Do not arbitrarily choose between incompatible logical boundaries.

Do not permit one invalid finding to leave dangling relationships.

The same set of compatible findings must produce equivalent canonical knowledge regardless of artifact serialization order.

## 52. Mandatory validation

Preserve all applicable canonical admission gates.

These include:

- JSON Schema validation.
- Canonical identity validation.
- Producer-authority validation.
- Reference integrity.
- Structural containment integrity.
- Behavioural ownership integrity.
- Control-flow integrity.
- Ontology conformance.
- SHACL validation.
- Source evidence integrity.
- Applicable claim-specific evidence verification.
- Coverage assessment.
- Publication eligibility.

Reuse the existing Ajv, Jena and canonical validation architecture.

Update applicable gates for the approved workflow extension.

Do not weaken mandatory validators to accommodate the new producer.

Do not bypass static-mode constraints.

Do not substitute a generic custom validation routine for an existing standards-compliant validation mechanism.

Passing schema validation is not proof of semantic correctness.

## 53. Partial knowledge and failure handling

The deterministic structural model must remain independent of semantic discovery success.

When semantic discovery fails, preserve the available structural knowledge and relevant diagnostics.

Where the existing publication policy permits a valid structural-only snapshot, allow partial publication with explicit semantic limitations.

However, do not treat such publication as successful semantic extraction.

Distinguish:

- Source acquisition failure.
- Structural analysis failure.
- Semantic provider failure.
- Invalid findings artifact.
- Partial binding success.
- Semantic reconciliation failure.
- Mandatory admission failure.
- Stale publication.
- Successful complete or limited publication.

The investigation identified that an early session-creation failure currently bypasses the structural fallback path.

Correct this where consistent with the approved publication policy.

If submission status is uncertain, reconcile the provider operation before creating another paid session.

A failed or stale publication must leave the previous admitted workspace snapshot available.

## 54. Coverage

Calculate coverage from actual admitted knowledge and analysis results.

Preserve separate dimensions for:

- Inventory coverage.
- Structural coverage.
- Semantic coverage.
- Specialist coverage.

Additionally, ensure that material workflow discovery and binding limitations remain inspectable through the existing coverage and analysis-gap mechanisms, extending them only where necessary.

Distinguish:

- A workflow that was not discovered.
- A workflow that was discovered but cannot be fully bound.
- A workflow whose relationship semantics cannot be established.
- A workflow that was admitted successfully.

Do not claim global semantic completeness from the number of findings.

Do not invent a global confidence score.

Do not introduce arbitrary semantic coverage thresholds.

Use independent evaluation expectations to assess discovery completeness.

---

# PART XII — PERSISTENCE AND PERFORMANCE

## 55. Retain canonical SQLite persistence

Do not replace the current persistence architecture.

The investigation established that SQLite already separates canonical record payloads, associations, assertions, producer runs, support and evidence relationships.

Retain the existing physical design.

Integrate the narrow workflow extension through existing registered-record and association persistence mechanisms wherever possible.

Do not create a new relational table for every semantic finding category.

Do not create a separate authoritative workflow graph store.

All admitted workflow knowledge must belong to the canonical SIR.

Ensure:

- Snapshot isolation.
- Workspace isolation.
- Immutable admitted content.
- Reference integrity.
- Exact serialization round trips.
- Content-digest verification.
- Rebuildable derived indexes.
- Atomic publication.

## 56. Structural checkpointing

The investigation reported that the structural model is rebuilt during the extraction lifecycle rather than retained as a durable intermediate checkpoint.

Do not automatically introduce elaborate checkpoint infrastructure.

First establish the actual cost and reliability implications of rebuilding it.

Measure:

- Structural extraction duration.
- Memory usage where practical.
- Artifact generation duration.
- Reconciliation preparation duration.
- Retry behaviour.
- Deterministic reproducibility.

Where necessary, introduce a simple content-addressed structural checkpoint using existing artifact storage.

A checkpoint must be pinned to the correct:

- Repository revision.
- Analysis scope.
- Structural extractor configuration.
- Compiler version and applicable contexts.
- SIR contract version.
- Ontology federation version.

It must not become an independently published canonical model.

Verify its integrity before reuse.

Do not introduce speculative distributed caching or checkpoint orchestration.

## 57. Provenance amplification

Do not make provenance compaction the primary objective of this assignment.

The observed canonical representation is large partly because intrinsic typed record properties are also materialized through explicit assertions and support.

Once the SIR is no longer transmitted to Codex, this amplification is primarily a local storage, serialization and admission-performance concern.

Measure its actual impact.

Where later optimization is justified, investigate lossless normalization or deterministic reconstruction of intrinsic facts and common support information.

Do not remove:

- Independent supporting analyses.
- Semantic assertion provenance.
- Context-dependent facts.
- Qualified relationship evidence.
- Conflicting findings.
- Canonical traceability.

Any provenance optimization must preserve the approved logical semantics.

Do not change canonical digest semantics without explicit versioned design and verification.

Defer significant physical representation changes unless the current implementation prevents a successful end-to-end ingestion.

---

# PART XIII — INTENDED FIVE-LEVEL SOFTWARE EXPLORATION

## 58. Governing product requirement

The admitted software knowledge must support the following developer experience.

These levels describe progressive abstraction.

They are not a rigid canonical hierarchy.

They are not five separate graphs.

They are not five pages.

They are not five distinct data models.

They are projections of the same canonical software knowledge.

The developer should ultimately remain within one persistent canvas while navigating between increasingly detailed representations.

The backend must provide sufficient canonical knowledge and projection semantics to support that experience.

## 59. Level 1 — System architecture

At the highest abstraction, expose the principal responsibilities of the software system.

For a conventional web application, the representation might be:

```mermaid
flowchart LR
    F["Frontend"]
    B["Backend"]
    D[("Database")]
    A["Authentication"]

    F --> B
    B --> D
    B --> A
```

For another repository, the principal responsibilities might be:

- CLI interface.
- Document processing.
- Model gateway.
- Background execution.
- Event consumption.
- Object storage.

Discover the actual architecture.

Do not impose a universal component taxonomy.

### Canonical knowledge required

- Logical components or applications.
- Established responsibilities.
- Relevant resources.
- Applicable membership.
- Meaningful cross-component relationships.
- Supporting evidence.

The initial canvas should not show every class, file or callable.

## 60. Level 2 — Component capabilities

Expanding a responsibility reveals its meaningful capabilities.

For example:

```text
Backend
├── Create bank account
│   POST /accounts
├── Retrieve bank account
│   GET /accounts/:id
└── Process account operations
    POST /accounts/:id/operations
```

These are exposed capabilities, not an execution sequence.

The canonical knowledge should establish:

- Exposing responsibility.
- Capability identity.
- Applicable HTTP or other specialist semantics.
- Implementing software elements.
- Source evidence.

The frontend should eventually arrange these capabilities as a compact collection rather than an arbitrary execution graph.

The backend must not encode presentation geometry.

## 61. Level 3 — Capability implementation

Expanding a capability reveals its meaningful implementation.

For example:

```mermaid
flowchart TD
    A["Validate request"] --> B{"Valid?"}

    B -->|No| R1["Return validation error"]
    B -->|Yes| C["Authorize account access"]

    C --> D{"Authorized?"}

    D -->|No| R2["Return forbidden"]
    D -->|Yes| E["Process bank account"]

    E --> F["Return processing result"]
```

The exact representation depends on the underlying source.

The projection may initially expose meaningful semantic stages and collapsed regions.

It must preserve the ability to reveal actual conditions, alternatives, control transfers and implementation details.

Do not invent a callable for each semantic stage.

Do not imply unconditional execution of a stage that is conditional.

The operation and its implementing callable remain distinct canonical concepts.

## 62. Level 4 — Application service and workflow behaviour

Following an invocation should allow exploration of its referenced implementation.

For example:

```text
BankAccountApplicationService.execute()
└── Retry account processing
    ├── Load bank account
    ├── Process requested operations
    ├── Determine persistence
    └── Return result
```

The projection may use meaningful behaviour groups, executable regions and invocation components.

The application service is not structurally contained in its caller merely because the caller invokes it.

Preserve invocation, implementation and lexical containment distinctions.

### Cross-component workflow behaviour

Level 4 must also support meaningful workflows that cannot be represented as one callable body.

For example:

```mermaid
flowchart TD
    A["Request repository analysis"]
    A --> B["Authorize request"]
    B --> C["Pin source revision"]
    C --> D["Create analysis job"]

    D -->|Write queued work| Q[("Durable job state")]

    Q -.->|Conditional asynchronous progression| E["Claim eligible work"]

    E --> F["Acquire pinned source"]
    F --> G["Extract computational knowledge"]
    G --> H["Discover semantic knowledge"]
    H --> I["Admit and publish software model"]
```

This is an illustrative workflow derived from the investigation.

Verify exact source behaviour before admitting equivalent knowledge for any actual revision.

Do not treat this example as a fixed extraction recipe.

The developer should be able to expand each workflow step into its underlying implementation.

A workflow should retain the architectural identities of its participants.

## 63. Level 5 — Individual computational constructs

The developer should be able to recursively expand relevant executable regions.

For example:

```mermaid
flowchart TD
    A["Find referenced account operation"]
    A --> B{"Frozen account withdrawal?"}

    B -->|True| C["Increment skipped counter"]
    C --> D["Continue iteration"]

    B -->|False| E["Select operation type"]

    E -->|DEPOSIT| F["Deposit funds"]
    E -->|WITHDRAW| G["Withdraw funds"]
    E -->|FREEZE| H["Freeze account"]
    E -->|UNFREEZE| I["Unfreeze account"]
```

This is a simplified conceptual specimen.

The actual projection must preserve applicable canonical:

- Sequence semantics.
- Loop destinations.
- Short-circuit evaluation.
- Switch cases and unmatched alternatives.
- Break and continue transfers.
- Return and throw.
- Exception handling.
- Await semantics.
- Finally completion.

The developer must be able to reach individual source-backed elements such as:

```typescript
skipped++;
```

The inspector must be able to identify the actual canonical occurrence and its supporting source evidence.

The semantic agent is not responsible for reconstructing this control-flow graph.

Deterministic structural analysis remains authoritative for supported computational facts.

## 64. Recursive exploration is not a fixed depth hierarchy

Do not implement an arbitrary maximum of five expansion levels.

Some software can be understood in fewer levels.

Other software may contain deeper executable regions, nested conditionals, invoked implementations or additional meaningful abstractions.

The five levels are acceptance milestones.

Navigation must follow the actual canonical relationships and containment structure.

Preserve distinctions between:

- Structural composition.
- Capability exposure.
- Implementation.
- Callable-body ownership.
- Behaviour-group membership.
- Invocation target traversal.
- Workflow participation.
- Workflow progression.
- Supporting evidence.

Do not force these different semantics into one canonical parent-child hierarchy.

The canvas may use visual containment and reference placements to create a coherent exploration experience, provided the underlying software semantics remain intact.

---

# PART XIV — PROJECTION BACKEND

## 65. Projection is a deterministic read-side responsibility

The canonical SIR is the sole source of admitted software knowledge.

The projection engine determines which knowledge is useful at a particular abstraction and exploration state.

It must not perform an LLM call to interpret individual canvas requests.

It must not construct software facts from presentation geometry.

It must not consume unadmitted semantic findings.

Retain the approved separation:

```mermaid
flowchart LR
    A["Canonical SIR"] --> B["Projection policy"]
    B --> C["Typed projection scene"]
    C --> D["Frontend layout"]
    D --> E["Canvas renderer"]
```

Backend projection owns semantic selection and abstraction.

Frontend layout owns geometry.

The renderer displays the resulting representation.

## 66. Architecture and workflow perspectives

Support two complementary perspectives over the same canonical software model.

### Architecture perspective

Answers:

- What are the principal responsibilities?
- What capabilities do they provide?
- How are they implemented?
- How do they relate to other responsibilities?

### Workflow perspective

Answers:

- How is a particular objective accomplished?
- Which software elements participate?
- How does work progress between them?
- Which conditions and handoffs apply?
- What outcomes are possible?

These perspectives must reference the same canonical software identities.

Do not persist independent architecture and workflow graphs as separate authoritative models.

Inspect the current projection contract to establish how these perspectives can be represented.

Prefer existing perspective and navigation mechanisms.

Introduce the smallest necessary versioned projection amendment where workflow-specific semantics cannot otherwise be expressed.

Do not redesign unrelated projection contracts.

Coordinate any breaking shared frontend contract changes before applying them.

## 67. Responsibility-oriented projection

Extend the production projection engine to support the newly admitted semantic knowledge.

At the system level, select meaningful responsibilities and resources.

At the component level, select exposed capabilities and relevant major members.

At the operation level, select implementing behaviour.

At the callable level, select meaningful behaviour groups and executable regions.

At deeper levels, expose individual computational constructs.

At the workflow level, select meaningful steps, applicable progression and handoffs.

Do not hardcode repository-specific component names or paths.

Do not reproduce the source directory tree by default.

Use canonical identity, grouping, ownership, capability and implementation semantics.

## 68. Relationship visibility and abstraction

Preserving canonical knowledge does not require rendering every canonical relationship simultaneously.

This is an important product invariant.

The previous Storybook experiments demonstrated that indiscriminately displaying relationships from several abstraction levels produces an unreadable graph.

Establish an explicit relationship selection policy.

For example:

| Knowledge | Default presentation intent |
|---|---|
| Structural containment | Nested or grouped representation |
| Capability exposure | Contained capability collection |
| Implementation | Expandable implementation navigation |
| Invocation | Applicable reference relationship |
| Local control flow | Execution arrows within the governing behaviour |
| Cross-component collaboration | Relevant architectural relationship |
| Data effect | Qualified resource relationship |
| Asynchronous handoff | Distinct workflow relationship |
| Supporting facts | Inspector or deeper detail |

These are projection conventions, not instructions to discard canonical associations.

Preserve the ability to inspect supporting relationships and evidence.

### Collapsed regions

A collapsed region must preserve applicable boundary semantics.

Do not infer that every incoming transition can reach every outgoing transition.

Do not create transitive control-flow edges without applicable supported derivation.

### Cross-component relationships

When a component is collapsed, an applicable relationship may connect to its established visible boundary.

When expanded, the projection may expose the more precise visible descendant.

Preserve canonical witnesses and semantic endpoint ownership.

Do not attach relationships to arbitrary visible elements.

### Parallel transitions

Do not deduplicate distinct relationships solely because their visible endpoints coincide.

Preserve different:

- Conditions.
- Completion tokens.
- Relationship meanings.
- Evidence witnesses.
- Workflow participation contexts.

## 69. Canonical versus visual placement identity

Maintain the approved identity distinction.

A canonical software element may participate in multiple capabilities or workflows.

The projection may therefore require multiple visual reference placements.

Do not duplicate the canonical software record.

Do not arbitrarily attach a shared implementation to whichever caller was expanded first.

Preserve the reference context of visual placements.

Do not infer structural containment from visual nesting.

Use the approved projection identity and navigation mechanisms.

## 70. Navigation support

Ensure the production projection service supports the required typed navigation actions.

These should include applicable existing mechanisms for:

- Structural expansion.
- Capability exploration.
- Implementation exploration.
- Callable-body exploration.
- Behavioural expansion.
- Behaviour-group exploration.
- Invocation reference traversal.
- Workflow-step implementation exploration.
- Supported relationship inspection.

The production backend should provide the information necessary for one persistent canvas.

It must not require page-to-page navigation to represent different abstraction levels.

Frontend navigation and geometry remain frontend responsibilities.

Do not automatically unfold invocation cycles recursively.

Preserve explicit reference navigation semantics.

## 71. Inspector integration

Extend the existing inspector contract only where the new canonical workflow knowledge requires additional supported inspection.

The inspector should provide applicable information about:

- Workflow objective.
- Participating software elements.
- Workflow-step responsibility.
- Underlying canonical implementation.
- Progression conditions.
- Handoff mechanism.
- Supporting source evidence.
- Correlation evidence.
- Claim basis.
- Unresolved knowledge.

Reuse the existing selection-bound inspector architecture and assertion-level provenance.

Do not create an LLM-generated inspector response on demand.

Do not imply that source verification proves semantic correctness.

A workflow relationship should be inspectable with the evidence that supports the relationship itself, not only the source declarations of its participants.

---

# PART XV — REAL SOURCE ACCEPTANCE CASE

## 72. Use Narys itself as a real evaluation repository

The most important acceptance test is a real extraction of Narys.

Do not create another manually authored software architecture fixture and present it as proof that extraction works.

Retain existing golden fixtures for deterministic and canonical contract regression testing.

However, the principal new acceptance case must originate from actual semantic discovery and deterministic analysis.

## 73. Correct the revision mismatch

The investigation identified an important discrepancy.

The failed live ingestion analysed committed revision:

`84f4d3eb95254e53902496a1d6b0a66125e66f71`

That committed revision contains the former managed-extraction architecture.

The new canonical backend and its implementation were present in the working tree.

Therefore:

- The measured structural SIR describes an older committed implementation.
- Parts of the investigated workflow describe the newer working-tree implementation.
- Those two sources must not be treated as the same software revision.

For the next meaningful acceptance test, establish an immutable analysis target containing the implementation being evaluated.

Use an existing authorized committed revision if one is available.

If the intended implementation exists only in an uncommitted working tree, identify the issue explicitly.

Do not commit or push user work without authorization.

Do not assign a Git commit SHA to different source bytes.

For local verification, use a properly identified immutable fixture or source artifact if supported by the existing source-origin contract.

Clearly distinguish it from a production Git revision.

Complete unrelated implementation and deterministic testing while awaiting any required source-publication decision.

## 74. Independently establish expected workflow knowledge

Use the real repository source to establish an independently reviewed reference workflow.

The initial Narys evaluation should investigate the behaviour associated with starting repository analysis.

Potential relevant stages include:

- User or external entry point.
- Setup request.
- Repository authorization.
- Revision pinning.
- Workspace or analysis configuration.
- Job creation.
- Durable work state.
- Worker claim.
- Source acquisition.
- Deterministic analysis.
- Semantic discovery.
- Reconciliation.
- Admission.
- Publication.

Verify the exact stages against the selected immutable revision.

Correct this hypothesis wherever the source differs.

### Durable handoff

The reference should establish the actual source-backed connection between job submission and worker execution.

Inspect the actual:

- Job creation implementation.
- Database schema and constraints.
- Job identity.
- Revision identity.
- Eligibility predicates.
- Claim implementation.
- Lease or concurrency semantics.
- Dispatch implementation.
- Publication identity and fencing.

Require evidence of the relevant correlation.

Do not establish an asynchronous handoff merely because the producer and consumer interact with the same database table.

### No evaluation contamination

Keep these expected workflow stages exclusively in evaluation materials.

Do not insert them into the production extraction skill.

Do not supply the expected workflow to the managed semantic discovery session.

The agent must discover the workflow independently from source.

---

# PART XVI — EVALUATION WITH PROMPTFOO

## 75. Evaluation objective

The evaluation suite must establish whether Narys actually understands software in a useful and evidence-backed manner.

Continue using Promptfoo as the established evaluation framework.

Do not introduce a custom evaluation runner, dashboard, results database or experiment-tracking service.

Reuse the current provider, assertion and recorded-output infrastructure where appropriate.

Separate evaluation of:

- Semantic discovery.
- Source-anchor binding.
- Canonical admission.
- Architectural projection.
- Workflow projection.
- Computational correctness.

A successful result in one stage must not conceal a deficiency in another.

## 76. Evaluation must use admitted canonical knowledge

For software-comprehension evaluations, the principal input should be the admitted SIR and applicable deterministic queries or projections.

The original repository source may be consulted to verify the correctness of individual findings.

Do not simply ask another LLM to read the entire repository and answer the evaluation questions independently.

That would test the evaluator's code-reading ability rather than whether Narys successfully extracted and retained the required knowledge.

Where a judge is used, provide the extracted knowledge and appropriate independent expectations.

Use deterministic assertions for established computational facts and mandatory semantic relationships wherever possible.

LLM judges may assess:

- Semantic usefulness.
- Architectural coherence.
- Meaningful capability naming.
- Quality of behavioural abstractions.
- Whether a workflow description captures the expected purpose.

They must not override deterministic correctness failures.

## 77. Evaluation datasets

Retain and extend a small, meaningful dataset.

| Dataset | Purpose |
|---|---|
| Bank account source | Computational correctness and meaningful behavioural enrichment |
| Small integrated Next.js application | Architectural responsibilities, capabilities and synchronous collaboration |
| Narys itself | Real-world architecture, durable work handoffs and publication workflows |
| Simple independent supported repository | Generalization beyond the Narys domain |

Use existing verified reference material wherever available.

Do not build an extensive artificial corpus before the first real extraction succeeds.

The independent repository should not merely repeat Narys's architecture with different names.

Prefer a repository exposing a different software pattern, such as a CLI, library, scheduled application or event-driven service.

## 78. Evaluation dimensions

Measure independently:

| Metric | Purpose |
|---|---|
| Architectural responsibility coverage | Are meaningful responsibilities discovered? |
| Architectural grouping correctness | Do the proposed members form coherent responsibilities? |
| Capability coverage | Are relevant exposed capabilities discovered? |
| Workflow coverage | Are independently expected workflows and meaningful steps represented? |
| Workflow transition correctness | Are progression, conditions and relationships supported? |
| Handoff correctness | Is cross-component correlation established accurately? |
| Semantic usefulness | Do names and abstractions improve understanding? |
| Anchor-resolution success | Can findings be bound deterministically? |
| Ambiguous anchors | Which referents cannot be distinguished? |
| Unsupported claims | Which findings exceed their evidence? |
| Admission outcome | Which contributions survive validation? |
| Projection sufficiency | Can admitted knowledge support intended exploration? |
| Extraction duration | Operational performance |
| Model usage and cost | Operational efficiency |
| Input package size | Transport scalability |
| Local structural analysis cost | Remaining computational overhead |

Do not combine all measurements into one arbitrary quality score.

Do not treat the number of admitted records as a proxy for usefulness.

## 79. Source-only versus optional symbol intelligence

First establish the source-only baseline.

If evaluation reveals material discovery or binding deficiencies, compare against a source-plus-compact-symbol-intelligence configuration.

Keep constant where practical:

- Pinned repository revision.
- Analysis scope.
- Model.
- Extraction instructions.
- Findings contract.
- Canonical semantics.
- Evaluation expectations.
- Relevant execution configuration.

Change only the analysis aid being evaluated.

Measure whether the compact artifact materially improves:

- Discovery completeness.
- Source-anchor accuracy.
- Cross-file understanding.
- Correct relationship establishment.
- Binding success.
- Cost and duration.

Do not maintain two production semantic extraction architectures.

The comparison is an evaluation experiment.

Adopt an additional analysis aid only if its measured value justifies its implementation and operational complexity.

The complete structural SIR remains excluded from the agent input in all cases.

---

# PART XVII — TEST-DRIVEN IMPLEMENTATION

## 80. Testing methodology

Use test-driven development wherever practical.

For each material domain behaviour:

1. Establish the expected invariant.
2. Write a failing test.
3. Implement the minimum correct behaviour.
4. Refactor for clarity.
5. Verify the complete integration slice.

Do not write tests that simply mirror internal implementation details.

Do not change independent expected outcomes merely to make tests pass.

Use the established repository testing infrastructure.

## 81. Semantic findings contract tests

Verify:

- All approved finding variants.
- Required and optional properties.
- Rejection of unknown fields.
- Rejection of unknown discriminators.
- Local identifier uniqueness.
- Local reference resolution.
- Forward-reference handling.
- Rejection of invalid reference graphs.
- Source-anchor validation.
- Explicit uncertainty.
- Artifact version handling.

Demonstrate that the schema does not enumerate repository-specific record IDs, evidence IDs or identity slots.

Verify that its size does not grow with structural record counts.

## 82. Source-anchor binding tests

Test at minimum:

| Scenario | Expected behaviour |
|---|---|
| Unique qualified method and valid source range | Resolve |
| Two methods with identical names in different classes | Distinguish by scope |
| Repeated identical source expression | Distinguish by occurrence |
| Anonymous callable | Resolve when sufficient positional evidence exists |
| Overloaded declaration | Resolve only when sufficiently distinguished |
| One source interval supporting multiple record kinds | Use expected kind and context |
| Wrong source revision | Reject |
| Path traversal | Reject |
| Unauthorized source origin | Reject |
| Incorrect source excerpt | Reject or withhold |
| Unicode source offsets | Resolve correct canonical byte interval |
| Ambiguous matching records | Withhold |
| Unsupported structural occurrence | Record explicit limitation |
| No matching canonical referent | Do not fabricate one |

Use actual TypeScript source fixtures.

Test the resolver against representative records from the real structural extraction.

## 83. Logical identity and grouping tests

Verify:

- One component can span several declarations.
- A component does not require one class anchor.
- Equivalent member ordering produces equivalent identity.
- Agent-local identifiers do not determine canonical identity.
- Changing a descriptive name does not change canonical identity.
- Invalid structural membership is rejected.
- Behaviour-group members belong to the applicable executable scope.
- One capability can have multiple implementing elements where permitted.
- Different capabilities sharing an implementation remain distinguishable.
- Conflicting membership is handled explicitly.
- Unsupported canonical relationships are withheld.

## 84. Workflow and handoff tests

Create source-backed positive and negative reference cases.

At minimum, test:

| Scenario | Expected behaviour |
|---|---|
| Synchronous request invokes application behaviour | Supported workflow progression |
| A workflow crosses an established call boundary | Preserve invocation semantics |
| Producer queues work and consumer claims matching work | Supported static handoff |
| Two unrelated components use the same table | No automatic handoff |
| Producer and consumer use incompatible work discriminators | Reject claimed correlation |
| Consumer claim requires eligibility conditions | Preserve conditions |
| Source defines delayed execution | Do not imply immediate invocation |
| Workflow contains alternatives | Preserve distinct paths |
| Workflow contains repeated participation | Preserve distinct step identities |
| Workflow contains a supported cycle | Preserve workflow semantics without creating containment cycles |
| Runtime `WorkItem` appears in a repository-static snapshot | Reject under applicable constraints |
| Static workflow lacks sufficient correlation evidence | Withhold affected transition |
| Source defines a potential outcome | Do not label it observed runtime execution |

Execute applicable canonical schema, graph-integrity, RDF, SHACL and ontology validation.

Do not bypass the established static analysis-mode restrictions.

## 85. Transport regression tests

Explicitly establish that the managed semantic input no longer contains:

- The structural SIR.
- Canonical assertion collections.
- Complete provenance.
- Enumerated trusted subject handles.
- Enumerated evidence handles.
- Identity-slot enumerations.

Use the actual package builder and provider request preparation code.

Do not merely assert that the initial prompt omits these artifacts.

Verify the complete staged workspace.

Test:

- Lossless compressed transport.
- Archive reconstruction.
- Source integrity.
- Provider-compatible file preparation.
- Handling of external transport constraints.
- Safe archive extraction.
- Actionable provider diagnostics.
- Uncertain submission recovery.
- Absence of the previous 400 KB source truncation.
- Absence of arbitrary semantic output truncation.

Use deterministic provider doubles for transport regression tests.

Do not initiate unnecessary live paid sessions solely to test local packaging.

## 86. Reconciliation and admission tests

Verify:

- Source-first findings become valid canonical contributions.
- Existing structural facts remain unchanged.
- Semantic producer authority is enforced.
- Duplicate facts retain independent support.
- Invalid findings do not corrupt the draft.
- Invalid dependent relationships are rejected.
- Partial valid knowledge remains representable.
- Unsupported workflow claims remain withheld.
- Mandatory admission failures prevent publication.
- Existing admitted snapshots remain immutable.
- Stale publication is rejected.
- Canonical knowledge survives SQLite round-trip persistence.
- Workflow evidence remains inspectable after reload.

## 87. Projection tests

Use admitted canonical knowledge as the input.

Verify:

- System architecture exposes meaningful responsibilities.
- Component capabilities can be explored.
- Operations reveal applicable implementations.
- Callables reveal supported executable regions.
- Behaviour groups reveal their actual members.
- Invocation targets retain their established identities.
- Workflow steps reference existing canonical software elements.
- Static handoffs remain distinct from direct calls.
- Conditional relationships remain conditional.
- Collapsed regions preserve applicable boundary semantics.
- Parallel transitions retain distinct identities.
- Supporting evidence remains accessible.
- Projection does not fabricate missing semantic facts.

Retain existing bank account and TaskBoard fixtures for regression testing.

Do not make new manually authored projection scenes the principal acceptance evidence.

The production projector must derive its result from admitted canonical knowledge.

---

# PART XVIII — IMPLEMENTATION ROADMAP

## 88. Delivery strategy

Execute the work through a small number of cohesive vertical slices.

Do not decompose the project into hundreds of narrowly scoped tickets.

Do not build extensive scaffolding before demonstrating useful behaviour.

Use the existing software-factory skills and repository engineering process.

### Vertical slice 1 — Source-first semantic boundary

Implement:

- Source-first investigation package.
- Repository-independent semantic findings contract.
- Lossless provider-compatible transport.
- Provider diagnostics.
- Removal of SIR and enumerated grant artifacts from the managed session input.

Acceptance:

The package contains the complete authorized repository and required guidance, but no structural SIR or repository-enumerated identity schema.

Deterministic transport tests pass.

### Vertical slice 2 — Semantic binding and architectural knowledge

Implement:

- Source-anchor value objects.
- Source verification and resolution.
- Local resolution index.
- Finding-local reference resolution.
- Late canonical identity allocation.
- Multi-member component discovery.
- Capability binding.
- Behaviour-group binding.
- Semantic interpretation binding.

Acceptance:

Source-first findings can be converted into admitted canonical architectural and behavioural knowledge without any preallocated agent-facing canonical identities.

Use independently authored test findings to validate binding mechanics.

These tests do not establish live semantic discovery quality.

### Vertical slice 3 — Canonical workflow extension

Implement:

- Verified ontology expressiveness audit.
- Narrow workflow vocabulary.
- Static durable handoff semantics.
- Applicable identity policies.
- Workflow evidence policies.
- Canonical mappings and schemas.
- RDF and SHACL integration.
- Positive and negative fixtures.

Acceptance:

A source-defined cross-component workflow can be represented in a repository-static snapshot, including a supported asynchronous handoff, without fabricating runtime work items or direct invocation relationships.

### Vertical slice 4 — Complete semantic discovery lifecycle

Implement:

- Rewritten generic extraction skill.
- Managed Codex source-first execution.
- Findings artifact retrieval.
- Finding validation.
- Deterministic binding.
- Reconciliation.
- Coverage.
- Admission.
- Partial and failure handling.
- Atomic publication.

Acceptance:

The actual extraction lifecycle can produce and publish an immutable SIR containing source-first semantic knowledge.

The old repository-bound semantic producer is no longer used.

### Vertical slice 5 — Real extraction and evaluation

Implement or extend:

- Promptfoo integration.
- Independent workflow expectations.
- Source-anchor metrics.
- Architectural grouping evaluation.
- Workflow and handoff evaluation.
- Recorded-output replay.
- Operational measurements.

Run the new pipeline against an appropriate immutable Narys revision where live execution is authorized and available.

Acceptance:

The resulting admitted SIR can establish meaningful architecture, capabilities and the independently expected workflow knowledge, with supporting evidence and explicit limitations.

If it cannot, identify the exact stage responsible.

Do not substitute manually authored semantic results.

### Vertical slice 6 — Projection and frontend handoff

Implement:

- Responsibility-oriented production projection.
- Capability and implementation navigation.
- Behavioural abstraction.
- Workflow perspective.
- Static handoff projection.
- Relevant inspector support.
- Typed single-canvas navigation contracts.

Use actual admitted extraction results as the primary integration evidence.

Acceptance:

The backend can derive the representations needed for the five-level developer journey from real canonical knowledge.

Produce reproducible scene and inspector examples.

Do not start a broad frontend redesign.

## 89. Working methodology

Proceed autonomously through the approved implementation scope.

For each slice:

1. Inspect relevant current code.
2. Establish the exact domain and contract responsibilities.
3. Define failing acceptance tests.
4. Implement the minimum correct solution.
5. Verify applicable invariants.
6. Execute integration tests.
7. Remove superseded code.
8. Update relevant documentation.
9. Report material findings.

Do not stop at placeholder interfaces, empty adapters or TODO-driven architecture.

Do not require user approval for ordinary implementation decisions governed by this assignment.

Request an explicit decision only when:

- A genuinely necessary application-imposed limit is proposed.
- A material expansion beyond the approved workflow and semantic modelling scope is required.
- An unrelated breaking contract change is unavoidable.
- A destructive operation or new external expenditure requires authorization.
- A genuine blocker cannot be resolved through available source and contracts.

Continue unaffected work when a specific requirement is blocked.

---

# PART XIX — FRONTEND SCOPE AND INTEGRATION

## 90. Backend-first delivery

The previous Storybook experiments demonstrated that we should not optimize the frontend against invented or unrepresentative semantic data.

Do not create another comprehensive frontend experiment before real source-first extraction has been evaluated.

The priority is:

1. Correct canonical software understanding.
2. Correct semantic binding and admission.
3. Real extraction.
4. Meaningful production projection.
5. Subsequent canvas refinement using actual extracted data.

Retain the existing Narys design system.

Do not create another component library.

Do not undertake speculative layout redesign.

## 91. Existing browser adapter limitations

The investigation identified that parts of the current browser adapter filter valid server navigation actions or discard applicable witness and route state.

Verify those issues against the actual implementation.

Treat them as frontend integration deficiencies, not SIR deficiencies.

Document the exact affected files, actions and required behaviour.

Do not change concurrent frontend work.

Where necessary, prepare a minimal integration handoff describing how the existing frontend must consume the corrected projection contracts.

Actual frontend changes should occur only after the backend produces appropriate real data and the relevant file-ownership boundary is coordinated.

Do not preserve obsolete backend contracts solely to accommodate superseded frontend assumptions.

Do not fabricate compatibility projection data.

---

# PART XX — DOCUMENTATION AND VERIFICATION

## 92. Maintain the existing documentation system

Update applicable repository documentation to reflect the actual implementation.

Relevant locations include:

```text
ARCHITECTURE.md
SPEC.md
packages/ontology/
packages/sir/
packages/sir/executable/
docs/extraction/
packages/projection/
.agents/skills/extract-semantic-model/
```

Use the existing documentation-maintenance and ontology-development skills.

Do not establish a second competing architecture documentation system.

Document:

- Source-first extraction architecture.
- Semantic findings contract.
- Source-anchor coordinate conventions.
- Binding and identity policies.
- Workflow semantics.
- Static durable handoff semantics.
- Producer authority.
- Claim evidence requirements.
- Admission.
- Persistence.
- Provider transport.
- Evaluation methodology.
- Projection and frontend integration requirements.

Include meaningful Mermaid diagrams.

Document actual implementation and material limitations rather than aspirational future architecture.

## 93. Canonical model verification

Execute all applicable canonical contract and ontology checks.

Verify:

- Updated vocabulary ownership.
- Federation dependencies.
- Approved ontology identifiers.
- Generated type consistency.
- Generated schema consistency.
- Registered identity policies.
- RDF codec behaviour.
- SHACL conformance.
- Static-mode restrictions.
- Positive and negative workflow fixtures.
- Canonical persistence round trips.
- Snapshot content integrity.

Do not simply regenerate expected validation results without executing the relevant checks.

Do not claim that reference-fixture validation proves production semantic discovery.

## 94. Operational verification

Record actual measurements before and after the redesign.

Where the same source scope and applicable configuration can be used, compare:

| Measurement | Previous architecture | Source-first architecture |
|---|---|---|
| Uncompressed semantic input size | Measure | Measure |
| Compressed input size | Measure | Measure |
| Agent-facing schema size | Measure | Measure |
| Canonical records transmitted | Measure | Verify zero |
| Preallocated subject handles transmitted | Measure | Verify zero |
| Preallocated evidence handles transmitted | Measure | Verify zero |
| Semantic discovery duration | Measure where available | Measure |
| Source-anchor resolution duration | Not applicable | Measure |
| Binding success | Not applicable | Measure |
| Canonical admission duration | Measure | Measure |
| Total extraction duration | Measure where available | Measure |
| Model usage and cost | Measure where available | Measure |
| Published workflow knowledge | Evaluate | Evaluate |

Do not invent a previous live-run result where no completed live run exists.

Distinguish historical replay measurements, actual provider execution and local deterministic testing.

---

# PART XXI — DEFINITION OF DONE

## 95. Architectural completion

The implementation must establish:

- One production semantic extraction architecture.
- Complete separation between source-first investigation and canonical SIR internals.
- No transmission of the structural SIR to Codex.
- No transmission of full deterministic provenance.
- No repository-enumerated identity grants in the agent input.
- No preallocated agent-facing canonical identity slots.
- One repository-wide managed semantic session.
- A strict, repository-independent semantic findings contract.
- Deterministic late binding.
- Rich domain policies.
- Reuse of the existing canonical modelling architecture.
- Removal of superseded production extraction code.

## 96. Semantic completion

The system must be capable of establishing:

- Meaningful architectural responsibilities.
- Components spanning multiple implementing elements.
- Exposed capabilities.
- Source-backed capability implementations.
- Behavioural abstractions.
- Meaningful computational interpretations.
- Cross-component workflows.
- Qualified workflow progression.
- Static asynchronous handoffs.
- Supporting source evidence.
- Explicit analysis limitations.

The producer must work without being told which specific workflows exist in the repository.

## 97. Correctness completion

Verify that:

- Canonical identity remains application-controlled.
- Computational facts cannot be overwritten by semantic proposals.
- Ambiguous anchors do not produce guessed bindings.
- Invalid findings cannot corrupt established knowledge.
- Unsupported relationships remain withheld.
- Workflow definitions remain distinct from observed runtime executions.
- Shared resource access does not automatically establish causal progression.
- All admitted knowledge conforms to the applicable ontology and SIR.
- Canonical snapshots remain immutable.
- Publication remains atomic.

## 98. Developer-experience completion

The backend must provide sufficient admitted knowledge to support:

1. The highest-level software architecture.
2. Meaningful component capabilities.
3. Capability implementation.
4. Application-service behaviour and cross-component workflows.
5. Recursive computational exploration.

Every meaningful element must be traceable to canonical knowledge.

Every material relationship must preserve applicable semantic witnesses.

Every source-backed claim must remain inspectable.

The backend must not require the renderer to invent software facts or maintain a second semantic model.

The primary evidence must include real extraction results wherever live execution is authorized and available.

## 99. Verification completion

Execute and report:

- Strict TypeScript compilation.
- Linting.
- Domain tests.
- Application-service tests.
- Findings contract tests.
- Source-anchor binding tests.
- Logical identity tests.
- Workflow tests.
- Static handoff tests.
- Ontology federation validation.
- SHACL validation.
- Canonical SIR validation.
- Persistence integration tests.
- Transport regression tests.
- Projection tests.
- Inspector tests.
- Promptfoo evaluations.
- Applicable backend builds.

Do not report unexecuted tests as passing.

Do not declare end-to-end semantic discovery complete if no real semantic extraction has successfully produced and published the relevant knowledge.

If external provider execution is unavailable or unauthorized, distinguish verified implementation from outstanding live acceptance.

---

# PART XXII — FINAL IMPLEMENTATION REPORT

## 100. Required final report

Provide a concise, evidence-backed implementation report.

### A. Executive summary

Explain:

- What architectural problem was solved.
- How the new separation of responsibilities works.
- What is now implemented.
- What remains unverified.

### B. Actual program architecture

Describe the implemented:

- Aggregates.
- Entities.
- Value objects.
- Domain policies.
- Domain services.
- Application services.
- Infrastructure adapters.
- Relevant repository interfaces.

Provide a Mermaid diagram of the actual implementation.

Explain material differences from this specification.

### C. Managed session inputs

Provide the actual staged workspace tree.

Confirm the absence of the full SIR, canonical provenance, enumerated subject and evidence handles, and preallocated identity slots.

Report actual package measurements.

### D. Semantic findings

Provide representative real findings from an actual extraction where available.

Demonstrate:

- A multi-member architectural responsibility.
- A capability.
- A behaviour group.
- A semantic interpretation.
- A workflow.
- A qualified asynchronous handoff.

Distinguish real extracted findings from test fixtures.

### E. Binding and canonical integration

Explain how representative findings were resolved.

Provide examples of:

- Successful binding.
- Ambiguous anchor handling.
- Unresolved referent handling.
- Logical identity allocation.
- Rejected unsupported relationship.
- Preserved independent evidence.

Demonstrate how the resulting knowledge appears in the admitted SIR.

### F. Ontology and SIR changes

List the exact approved canonical amendments.

For each amendment, identify:

- Semantic requirement.
- Why existing concepts were insufficient.
- Owning ontology.
- Canonical representation.
- Identity policy.
- Constraints.
- Validation evidence.
- Version changes.

Demonstrate that unrelated canonical semantics remain intact.

### G. Real workflow understanding

Provide the actual workflow discovered from the evaluated repository.

Show:

- Architectural participants.
- Entry point.
- Meaningful stages.
- Supported transitions.
- Applicable asynchronous handoff.
- Correlation evidence.
- Conditions.
- Outcomes.
- Known uncertainty.

Do not present the independently authored expected workflow as the extracted result.

Compare the actual admitted knowledge against the independent reference.

### H. Five-level exploration

Provide actual schema-valid projection and inspector examples demonstrating:

1. System architecture.
2. Component capabilities.
3. Capability implementation.
4. Application behaviour or workflow progression.
5. Individual computational constructs.

Show how canonical relationships connect these representations.

Do not use handwritten React Flow graphs as evidence.

### I. Evaluation results

Provide actual Promptfoo results and applicable deterministic checks.

Report discovery, binding, admission and projection outcomes separately.

Identify any quality failures.

Report actual duration, cost and transport measurements where available.

### J. Legacy removal

List superseded production files, services, schemas and extraction mechanisms removed.

Demonstrate that no production semantic extraction path transmits the complete SIR or depends on the old repository-enumerated grant architecture.

### K. Frontend handoff

Provide:

- Relevant projection contracts.
- API or integration entry points.
- Workflow perspective semantics.
- Applicable navigation actions.
- Inspector requirements.
- Required frontend adapter corrections.

Do not perform an unrelated frontend redesign.

### L. Remaining limitations

Explicitly identify:

- Unsupported source constructs.
- Semantic discovery limitations.
- Binding limitations.
- Unverified relationships.
- Workflow expressiveness limitations.
- Provider constraints.
- Outstanding live verification.
- Measured performance concerns.
- Required approvals or genuine blockers.

Distinguish observed problems from speculative future scaling concerns.

### M. Repository integrity

List material files created, modified and deleted.

Confirm that unrelated user work and concurrent frontend changes have been preserved.

---

# FINAL GOVERNING INSTRUCTION

The intended result is not a larger software graph.

It is a substantially better representation of software understanding.

A valid SIR containing hundreds of thousands of computational facts is not useful by itself if a developer cannot understand why the software exists, what functionality it exposes and how its components collaborate.

Likewise, an attractive architecture map is not useful if its claims cannot be traced to actual software and verified source evidence.

The architecture must combine both properties.

Codex should investigate software as an engineer would.

Deterministic analysis should establish the computational foundation.

Narys should bind these two forms of knowledge into one authoritative, immutable representation.

The projection engine should enable progressive understanding, not indiscriminately expose every available record.

Build the simplest correct implementation that achieves this objective.

Do not introduce speculative complexity.

Do not fabricate software knowledge.

Do not retain the superseded semantic extraction architecture.

Establish correctness through independent evidence, deterministic tests and real repository evaluation.