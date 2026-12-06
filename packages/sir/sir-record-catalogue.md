# Narys — SIR foundational record catalogue

Status: approved logical contract; specialist extension contract pending. Not a JSON Schema, database migration, extraction prompt or implementation.

## 1. Purpose and source of truth

The SIR is the canonical, normalized, revision-pinned model of software. The ontology federation governs its meaning. This catalogue maps the foundational `software` ontology into records, reference fields, associations, vocabulary entries and shared type families. It deliberately does not define the nine specialist modules' extension contracts yet.

Source: `narys-ontology-federation.zip`, `packages/ontology/software/ontology.ttl`, version `0.1.0-draft.3`, and its glossary, taxonomy, relationships, SHACL, constraints and bank account fixture. The adjacent JSON mapping pins the authored ontology SHA-256 and exact term IRIs. The current-state audit establishes why `StartingMap` is being replaced; no legacy presentation property is retained here.

## 2. Logical envelope

- One immutable snapshot of one repository revision; the envelope references the source-revision record. A distinct snapshot identifies a new interpretation of the same commit.
- `records`: instances indexed by canonical record ID within the snapshot.
- `associations`: typed binary relationship instances for the ten independent relationship kinds listed below.
- `coverage`: run/scope coverage metadata and references to AnalysisGap records. A coverage summary is not a second software graph.
- `provenance`: analysis run, producer/version, input artifact and context metadata, bound to accepted facts. Evidence is not identical to provenance or proof of correctness.
- Registered class/role/effect vocabularies are pinned to the ontology digest, not duplicated in every snapshot. Role claims reference individual IRIs.

Each record has a stable SIR discriminator `kind`, canonical `id`, and `evidenceIds` where required. `descriptiveName` is optional; it must not determine identity or imply a runtime fact. A source-declared callable name is distinct from a descriptive label. Preserve label attribution in provenance when it is generated. `writtenExpression` is verbatim source where applicable, not a generated interpretation. SourceRevision and SourceSpan are independently identified evidence records; neither needs a recursive reference to its own evidence. The two written callable reference kinds require source anchoring under the stricter SIR admission policy even where the existing SHACL shape does not explicitly require it.

Record IDs reference other records in the same snapshot. Typed reference endpoints are validated after parsing; a TypeScript brand or a JSON string does not prove that a target exists. Use readonly discriminated unions for serialization, class-based domain aggregates/value objects and validators for runtime invariants. No raw ontology labels or arbitrary metadata maps as discriminators. The primary SIR kind chooses a structural record contract, not the complete OWL type set. Preserve additional compatible asserted classes through registered typed facets; infer inherited types rather than storing duplicates. The extension contract will specify how this works. Reject unsupported assertions explicitly rather than silently dropping them.

## 3. Representation rules

### Structural and contract associations

Ten kinds of independent binary relationship are represented as typed associations with `id`, `kind`, `sourceId`, `targetId`, `evidenceIds`. An association is not a new OWL class; its kind maps to an existing object property. Qualified semantic claims and control transitions instead have independent ontology-backed records. For direct RDF edges, the codec emits the mapped triple; per-association evidence and context are SIR provenance metadata, not falsely attributed to the endpoint's ontology subject. If lossless export of association provenance is required, define a separate provenance encoding, not an invented core predicate. Association identity includes applicable context where relevant; within one context, merge duplicate assertions and supporting evidence. Structural composition must be acyclic; dependencies may be cyclic. Multiple structural parents are allowed. Contract associations can be shared and do not imply execution or ownership of source occurrences.

### Executable composition

Store behavioral containment from child to parent, with a discriminated placement: `root` (a region, tied to its owner callable), or `child` (`parentId`, positive `sourceOrder`, and optional exception role). A partial extraction may have no placement when the source-supported occurrence cannot yet be located within a modeled body; record a gap. Each complete callable has at most one modeled root region; declaration-only callables can have none. Regions require `ownerId`; complete actions also require it. A known standalone call site can be admitted before its body graph is available; retain `callerId` and explicit coverage gaps. When `callerId` and `ownerId` are both recorded, they must agree. Their two ontology predicates are not interchangeable. `parentId` can identify a region or an action with nested evaluated expressions. Children are derived, not stored a second time. Exception roles on direct children derive protected/catch/finally relations; role and child class must agree; enforce protected region and cleanup cardinalities. Control points have one region and one owner. They are never represented as source actions. A sequence's source order is not execution order.

### Flow and trace

A control-flow transition has an owning callable, typed endpoints (Action or ControlPoint), transition kind and evidence. Regions cannot be endpoints. Conditional true/false transitions require a guard. Case transitions require their written case expression. Cleanup entry/resume transitions carry boundary, pending completion kind and matching token; a new abrupt completion may override the token. Cross-callable calls are represented by invocation resolution, not by inserting interprocedural edges into this intra-callable graph. The selected BehaviorPath concept remains representable for domain-specific traces but is not a second extraction pipeline or authority on general execution. A finite source-supported trace may be derived from the canonical graph; its continuation is acyclic even when the underlying CFG is cyclic. Do not equate possible paths with observed runtime execution.

### Semantic claims, references and evidence

A source-backed call occurrence, its written reference, each applicable target binding, and a semantic interpretation are separate facts. Preserve declared vs implementation binding. Resolution may depend on compiler project/configuration; record that context as SIR provenance. An unresolved binding is not a fabricated Callable. Claims use `source-supported` or `inferred`; neither establishes observed execution. An inferred persistence role is not a database write effect. A BehaviorGroup references existing descendants of one region and never rewrites containment or flow.

Store source-revision identity once. Preserve the existing one-based inclusive line and optional column convention, and add verified file digest and UTF-8 byte offsets (`startByte` inclusive, `endByteExclusive` exclusive) as SIR operational metadata. For a line-only span, the byte interval covers the selected lines according to a documented codec convention and is not misrepresented as an exact AST span. Never invent missing columns. Exact range conversion and identity policy need a source-aware codec; JavaScript/TypeScript UTF-16 offsets cannot be used directly as UTF-8 bytes. Coverage is explicit and bounded by analyzed construct/scope; absence of a claim is not negation.

## 4. Core instance and type-family catalogue

`?` means optional, `[]` means set-like references unless source order is semantically meaningful. These are logical contracts; required fields, union alternatives, exact schemas and runtime validation will be finalized in the schema phase. The original ontology constraints still apply. The generic written-expression/name properties remain extensible only through registered typed contracts.

### Structure

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `System` | Software system | Common fields; explicit source-backed system boundary. |
| `Application` | Software application | Common fields; application boundary, not a deployment claim. |
| `Component` | Software component | Common fields; source-supported logical implementation boundary. |
| `Resource` | Software resource | Common fields; resource identity supported in context. |
| `DataResource` | Data resource | Common fields; specializes Resource. |
| `SourceModule` | Source module | Common fields; canonical file path derived from verified source and identity anchor, not an extra ontology path property. |
| `TypeDeclaration` | Type declaration | Common fields; declared type identity. |
| `ClassDeclaration` | Class declaration | Common fields; specializes TypeDeclaration. |
| `InterfaceDeclaration` | Interface declaration | Common fields; specializes TypeDeclaration. |
| `Callable` | Callable | callableName?, callableKind?; body derived from root placement; declared contracts via associations. |

### Region

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `Sequence` | Sequence | Behavior fields; lexical ordering derived from child placement. |
| `Loop` | Loop | loopKind, guardId?; conditional pre/post-test loops require guardId; collection is represented by CollectionIteration. |
| `CollectionIteration` | Collection iteration | loopKind = collection, iterationSource; optional guard only when source-supported. |
| `Decision` | Decision | guardId?; writtenExpression?; missing required source guard is a coverage gap, not invented truth. |
| `MultiWaySelection` | Multi-way selection | writtenExpression?; alternatives represented by BranchRegion children and transitions. |
| `BranchRegion` | Branch region | branchKind, caseExpression when kind=case. |
| `ExceptionBoundary` | Exception boundary | Protected, catch and finally regions derived from direct-child placement role; protected region required, finally at most one. |
| `CatchClause` | Catch clause | Behavior fields; direct child of applicable ExceptionBoundary for an admitted handler. |
| `FinallyClause` | Finally clause | Behavior fields; direct child of applicable ExceptionBoundary for admitted cleanup. |

### Action

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `CallSite` | Call site | targetReferenceId, callerId?, applicableBindingIds[]; ownerId/placement when graph is modeled; written reference required. |
| `Assignment` | Assignment | writtenExpression?; source occurrence, not runtime value. |
| `Evaluation` | Evaluation | writtenExpression?; expression evaluation relevant to graph. |
| `Return` | Return | writtenExpression?; transfer modeled separately, not proof callable exits immediately. |
| `Throw` | Throw | writtenExpression?; transfer modeled separately. |
| `Break` | Break | Behavior fields; applicable exit target on transitions. |
| `Continue` | Continue | Behavior fields; applicable loop target on transitions. |
| `Await` | Await | Behavior fields; nested invocation/evaluation by placement; no implied concurrency. |

### Flow

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `ControlPoint` | Control point | ownerId, regionId, pointKind; synthetic, governed by source region. |
| `ControlFlowTransition` | Control-flow transition | ownerId, sourceId, targetId, transitionKind, guardId?, caseExpression?, cleanup? {boundaryId, completionKind, token}. |
| `GuardCondition` | Guard condition | guardExpression?, checkedInputIds[]; predicate, not a control-flow endpoint. |

### Contract

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `Operation` | Operation | Common fields; inputs, outcomes, implementing callables and exposure via associations. |
| `OperationInput` | Operation input | inputName?, declaredInputTypeId?; owning operation/callable via associations. |
| `DeclaredOutcome` | Declared outcome | Common fields; owning operation/callable via associations. Not an executed return. |
| `DataField` | Data field | Common fields; declared shape via association. No invented runtime value. |

### Reference

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `WrittenCallableReference` | Written callable reference | writtenReferenceText; source occurrence, not binding. |
| `WrittenCallTargetReference` | Written call target reference | writtenReferenceText; specializes WrittenCallableReference. |
| `TargetBinding` | Target binding | referenceId, callableId, bindingLevel; SIR resolution context where relevant. |
| `WrittenModuleReference` | Written module reference | moduleId, moduleSpecifier, writtenLocalName, referencedExportName, moduleReferenceKind, moduleReferenceUsage?; static import/re-export binding. |
| `ModuleReferenceResolution` | Module reference resolution | referenceId, outcome, locatedModuleId (required when resolved; optional otherwise), nextResolutionId?; generic configuration context when established; checked application is a Next.js facet. |

### Semantics

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `SemanticRoleClaim` | Semantic role claim | subjectId, roleIri, basis; evidence-backed interpretation. |
| `EffectClaim` | Effect claim | subjectId, effectKind, effectTargetId?, basis; evidence-backed possible effect, not runtime observation. |
| `BehaviorGroup` | Behavior group | regionId, memberIds[1..*], basis; existing descendants only, never executable containment. |

### Evidence

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `SourceRevision` | Source revision | repositoryIdentifier, revisionIdentifier; one authoritative analyzed revision record per single-repo snapshot; internal identifiers in envelope reference this record. |
| `SourceSpan` | Source span | revisionId, path, startLine, endLine, startColumn?, endColumn?; SIR verified file digest and UTF-8 byte interval; preserve line-only granularity. |

### Coverage

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `AnalysisGap` | Analysis gap | subjectId, reason; evidence on known subject; not negation. |

### Trace

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `BehaviorPath` | Behavior path | callableId?, requiredTrueGuardIds[], requiredFalseGuardIds[], leadingCallSiteId?, selectedBindingIds[0..2], nextPathId?, outcomeId?; optional selected-trace segment, never the canonical CFG. |

### Family

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `StructuralElement` | Software structural element | Shared structural classification; not a new instance. |
| `BehaviorElement` | Behavior element | Shared occurrence contract: ownerId, placement, evidence; may contain evaluated child expressions. |
| `BehaviorRegion` | Behavior region | Shared region contract; classified as executable behavior, not a flow endpoint. |
| `ControlFlowEndpoint` | Control-flow endpoint | Union of Action and ControlPoint, not of regions. |
| `Action` | Action | Behavior fields; may be a control-flow endpoint and contain evaluated child expressions. |

### Vocabulary

| SIR kind | Ontology class | Logical contract |
|---|---|---|
| `SemanticRole` | Semantic role | Ontology-defined individual IRI; registry label/definition. No source-instance identity or evidence required. |

## 5. Controlled values

| Field | Values |
|---|---|
| `Callable.callableKind` | function, method, constructor, accessor, lambda, other |
| `Loop.loopKind` | pre-test, post-test, counted, unconditional; collection through CollectionIteration |
| `BranchRegion.branchKind` | true, false, case, default |
| `ControlPoint.pointKind` | entry, exit, exception-exit, test, dispatch, join, resume |
| `ControlFlowTransition.transitionKind` | normal, true, false, case, default, case-unmatched, iteration-next, iteration-exhausted, exception, return, throw, break, continue, finally-enter, finally-resume |
| `cleanup.completionKind` | normal, return, throw, break, continue |
| `TargetBinding.bindingLevel` | declared, implementation |
| claim `basis` | source-supported, inferred |
| `WrittenModuleReference.moduleReferenceKind` | import, re-export |
| `WrittenModuleReference.moduleReferenceUsage` | value, type-only (absence = unknown) |
| `ModuleReferenceResolution.outcome` | resolved, unresolved |

Module-reference values and cardinalities are governed by `packages/ontology/software/shapes.ttl`. A resolved finding requires a located module, not a Next.js application. Module-reference usage is optional. Next.js-specific checked-application constraints apply only to its own context. Dynamic imports and other source languages are not automatically represented by a static import/re-export binding.

### Semantic role registry

- Persistence — `urn:uuid:2bfe3822-856c-5f84-966c-8e7e5b7948e2`: Responsibility for making data durable; a role claim alone does not establish a database write.
- Retry — `urn:uuid:6609e827-fe27-56da-ac40-82a42e845bb6`: Responsibility for repeating an attempt after a relevant failure.
- Application service — `urn:uuid:7c5125dd-df1e-5f49-bebf-7c48760d42a3`: Responsibility for coordinating application-level behavior.
- Logging — `urn:uuid:7f2ef617-625e-5599-96b3-da315ec4d334`: Responsibility for emitting diagnostic information.
- Validation — `urn:uuid:9c30617c-1732-5456-8ad4-981d91a09513`: Responsibility for checking admissibility or correctness.
- Domain operation — `urn:uuid:a35c41d9-941c-5603-a6ae-0a92a3bec43a`: Responsibility for performing domain-specific behavior.

## 6. Complete ontology property mapping

This table accounts for all 80 properties. Exact class IRIs, property IRIs, declared domains/ranges, direct property-shape metadata and the six core role individuals are available in `ontology-mapping.json`.

| Ontology property | Representation | Logical mapping |
|---|---|---|
| is in callable | reference | `BehaviorPath.callableId` |
| checks operation input | reference | `GuardCondition.checkedInputIds[]` |
| requires guard true | reference | `BehaviorPath.requiredTrueGuardIds[]` |
| requires guard false | reference | `BehaviorPath.requiredFalseGuardIds[]` |
| has leading call site | reference | `BehaviorPath.leadingCallSiteId` |
| continues with behavior path | reference | `BehaviorPath.nextPathId` |
| has call site caller | reference | `CallSite.callerId` |
| has call target reference | reference | `CallSite.targetReferenceId` |
| has selected call binding | reference | `BehaviorPath.selectedBindingIds[]` |
| binding has reference | reference | `TargetBinding.referenceId` |
| binding has callable | reference | `TargetBinding.callableId` |
| reaches declared outcome | reference | `BehaviorPath.outcomeId` |
| has source evidence | reference | `Record.evidenceIds[] (including applicable SIR claims)` |
| is at source revision | reference | `SourceSpan.revisionId` |
| has input name | field | `OperationInput.inputName` |
| has guard expression | field | `GuardCondition.guardExpression` |
| has callable name | field | `Callable.callableName` |
| has written reference text | field | `WrittenCallableReference.writtenReferenceText (inherited by WrittenCallTargetReference)` |
| has binding level | field | `TargetBinding.bindingLevel` |
| has repository identifier | field | `SourceRevision.repositoryIdentifier` |
| has revision identifier | field | `SourceRevision.revisionIdentifier` |
| has source path | field | `SourceSpan.path` |
| has start line | field | `SourceSpan.startLine` |
| has end line | field | `SourceSpan.endLine` |
| is written in module | reference | `WrittenModuleReference.moduleId` |
| assesses module reference | reference | `ModuleReferenceResolution.referenceId` |
| has located module | reference | `ModuleReferenceResolution.locatedModuleId` |
| continues with resolution | reference | `ModuleReferenceResolution.nextResolutionId` |
| has module specifier | field | `WrittenModuleReference.moduleSpecifier` |
| has written local name | field | `WrittenModuleReference.writtenLocalName` |
| has referenced export name | field | `WrittenModuleReference.referencedExportName` |
| has module reference kind | field | `WrittenModuleReference.moduleReferenceKind` |
| has module reference usage | field | `WrittenModuleReference.moduleReferenceUsage` |
| has module resolution outcome | field | `ModuleReferenceResolution.outcome` |
| has descriptive name | field | `Record.descriptiveName (non-identity; semantic labels carry attribution)` |
| has structural part | association | `StructuralPart(source: StructuralElement, target: StructuralElement)` |
| declares structural element | association | `Declares(source: SourceModule, target: StructuralElement)` |
| depends on structural element | association | `DependsOn(source: StructuralElement, target: StructuralElement)` |
| exposes operation | association | `ExposesOperation(source: StructuralElement, target: Operation)` |
| is implemented by callable | association | `ImplementedBy(source: Operation, target: Callable)` |
| has operation input | association | `OperationHasInput(source: Operation, target: OperationInput)` |
| has declared outcome | association | `OperationHasOutcome(source: Operation, target: DeclaredOutcome)` |
| has callable input | association | `CallableHasInput(source: Callable, target: OperationInput)` |
| has callable outcome | association | `CallableHasOutcome(source: Callable, target: DeclaredOutcome)` |
| has declared input type | reference | `OperationInput.declaredInputTypeId` |
| declares data field | association | `DeclaresField(source: TypeDeclaration, target: DataField)` |
| has callable kind | field | `Callable.callableKind` |
| has body | derived | `Callable -> BehaviorRegion whose ownerId is that callable and placement.kind = root` |
| contains behavior | inverse | `BehaviorElement.placement.parentId (child -> parent; emit parent -> child)` |
| has source order | field | `BehaviorElement.placement.sourceOrder when placement.kind = child` |
| has flow owner | reference | `BehaviorElement.ownerId; ControlPoint.ownerId; ControlFlowTransition.ownerId` |
| has control point | inverse | `ControlPoint.regionId (point -> region; emit region -> point)` |
| has control point kind | field | `ControlPoint.pointKind` |
| has flow source | reference | `ControlFlowTransition.sourceId` |
| has flow target | reference | `ControlFlowTransition.targetId` |
| has flow kind | field | `ControlFlowTransition.transitionKind` |
| has flow guard | reference | `Applicable region.guardId; ControlFlowTransition.guardId` |
| has case expression | field | `BranchRegion.caseExpression; ControlFlowTransition.caseExpression` |
| has branch kind | field | `BranchRegion.branchKind` |
| has loop kind | field | `Loop.loopKind (inherited by CollectionIteration)` |
| has iteration source | field | `CollectionIteration.iterationSource` |
| has protected region | derived | `ExceptionBoundary -> direct child with placement.exceptionRole = protected` |
| has catch clause | derived | `ExceptionBoundary -> direct CatchClause child with placement.exceptionRole = catch` |
| has finally clause | derived | `ExceptionBoundary -> direct FinallyClause child with placement.exceptionRole = finally` |
| has pending completion | field | `ControlFlowTransition.cleanup.token` |
| has cleanup boundary | reference | `ControlFlowTransition.cleanup.boundaryId` |
| has pending completion kind | field | `ControlFlowTransition.cleanup.completionKind` |
| has written expression | field | `Applicable Record.writtenExpression (source text only)` |
| has start column | field | `SourceSpan.startColumn` |
| has end column | field | `SourceSpan.endColumn` |
| has applicable call binding | reference | `CallSite.applicableBindingIds[]` |
| has claim subject | reference | `SemanticRoleClaim.subjectId; EffectClaim.subjectId` |
| has semantic role | reference | `SemanticRoleClaim.roleIri (ontology individual)` |
| has effect kind | field | `EffectClaim.effectKind (registered vocabulary value)` |
| has effect target | reference | `EffectClaim.effectTargetId` |
| has claim basis | field | `SemanticRoleClaim.basis; EffectClaim.basis; BehaviorGroup.basis` |
| groups behavior | reference | `BehaviorGroup.memberIds[]` |
| has group region | reference | `BehaviorGroup.regionId` |
| has gap subject | reference | `AnalysisGap.subjectId` |
| has gap reason | field | `AnalysisGap.reason` |

## 7. Verification and limits

- **mappedClasses:** 52
- **mappedProperties:** 80
- **representationCounts:** {'type-family': 5, 'instance-record': 46, 'vocabulary-entry': 1}
- **associationKinds:** 10
- **fixtureDistinctClasses:** 35
- **fixtureDistinctProperties:** 53
- **fixtureTriples:** 1974
- **checkedCallableRoots:** 1
- **checkedBehaviorParentLinks:** 69
- **checkedExceptionRoleLinks:** 3
- **checkedControlPointRegionLinks:** 16
- **limitations:** Mapping inventory and selected placement feasibility only; no serialization round trip, JSON Schema, complete SHACL, source CFG verification, or federation extension validation.

## 8. Next decision

Define the specialist ontology extension contract before finalizing discriminated unions, runtime schema, and the fixture codec. Preserve one identity when a specialized concept refers to an existing foundational element; a qualified domain finding may still need its own record. Determine exact coverage of all nine modules against their authored definitions, rather than inventing generic metadata fields. Do not implement the extraction pipeline, database or canvas against this draft alone.
