# SIR-to-component mapping catalogue

Version `0.1.0-draft.1`. Normative machine-readable mapping: [`mapping-registry.json`](mapping-registry.json). See [design reference](README.md) for the application rules and SVG specimens.

## Record kinds

| SIR kind | Representation | Projection kind / variant | Rule |
|---|---|---|---|
| `System` | component | StructuralComponent / system | Render the actual declaration or logical boundary; reveal established composition only. |
| `Application` | component | StructuralComponent / application | Render the actual declaration or logical boundary; reveal established composition only. |
| `Component` | component | StructuralComponent / component | Render the actual declaration or logical boundary; reveal established composition only. |
| `Resource` | component | Resource / resource | Use generic resource until supported classification establishes a variant. |
| `DataResource` | component | Resource / data-resource | Data resource is not necessarily a database; use generic resource until classified. |
| `SourceModule` | component | StructuralComponent / module | Render the actual declaration or logical boundary; reveal established composition only. |
| `TypeDeclaration` | component | StructuralComponent / type | Render the actual declaration or logical boundary; reveal established composition only. |
| `ClassDeclaration` | component | StructuralComponent / class | Render the actual declaration or logical boundary; reveal established composition only. |
| `InterfaceDeclaration` | component | StructuralComponent / interface | Render the actual declaration or logical boundary; reveal established composition only. |
| `Callable` | component | Callable / callable | Show declaration and signature; expand modeled body or disclose unavailable body. |
| `Operation` | component | Operation / operation | Show capability and contract; implementing callables are reference navigation, not invented containment. |
| `OperationInput` | inspector | — / contract-detail | Expose in contract panel; never infer a Return occurrence from a declared outcome. |
| `DeclaredOutcome` | inspector | — / contract-detail | Expose in contract panel; never infer a Return occurrence from a declared outcome. |
| `DataField` | inspector | — / contract-detail | Expose in contract panel; never infer a Return occurrence from a declared outcome. |
| `Sequence` | component | Sequence / sequence | May be transparent if containment and flow semantics survive; never imply execution from source order. |
| `Loop` | component | Loop / loop | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `CollectionIteration` | component | Loop / collection-iteration | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Decision` | component | Decision / decision | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `MultiWaySelection` | component | Selection / selection | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `BranchRegion` | component | BranchRegion / branch | Expose branch label/condition and children; no invented join. |
| `ExceptionBoundary` | component | ExceptionBoundary / exception-boundary | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `CatchClause` | component | BranchRegion / catch | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `FinallyClause` | component | BranchRegion / finally | Cleanup region; preserve pending completion and override semantics. |
| `CallSite` | component | Action / invocation | Render occurrence, not callee; navigation requires established binding. |
| `Assignment` | component | Action / assignment | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Evaluation` | component | Action / evaluation | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Return` | component | ControlTransfer / return | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Throw` | component | ControlTransfer / throw | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Break` | component | ControlTransfer / break | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Continue` | component | ControlTransfer / continue | Render source-backed executable occurrence or region; use actual containment and transition facts. |
| `Await` | component | Action / await | May be fused into a sole nested invocation only with entry/exit and exception semantics preserved; otherwise render independently. |
| `ControlPoint` | conditional | ControlPoint / junction | Show synthetic junction only when needed to preserve execution meaning; never label it as a source statement. |
| `ControlFlowTransition` | relationship | — / control-flow | Project only established transition; preserve guard, case, cleanup token and completion kind. |
| `GuardCondition` | contributor | — / predicate | Attach predicate to the exact decision/transition; do not create new decision occurrence. |
| `BehaviorPath` | inspector | — / selected-trace | Selected trace filter/evidence only; never substitute a selected path for the full control-flow graph. |
| `SemanticRoleClaim` | contributor | — / semantic-role | Attach role and basis to subject; never upgrade inferred role to proven effect. |
| `EffectClaim` | relationship | — / effect | Only registered admitted effects with established endpoints and context; generic effect admission remains gated. |
| `BehaviorGroup` | conditional | Summary / behavior-summary | Render only if supported grouping is selected and its member mapping/flow remains faithful; explicitly inferred when applicable. |
| `WrittenCallableReference` | inspector | — / written-reference | Show written designation; not proof of resolved target. |
| `WrittenCallTargetReference` | inspector | — / written-reference | Show written designation; not proof of resolved target. |
| `TargetBinding` | relationship | — / target-resolution | Contribute a resolved-reference candidate only for applicable established resolution; unresolved stays inspector. |
| `SourceRevision` | inspector | — / evidence | Source evidence, not software components; maintain authorized origin and revision. |
| `SourceSpan` | inspector | — / evidence | Source evidence, not software components; maintain authorized origin and revision. |
| `AnalysisGap` | contributor | — / analysis-gap | Attach gap to subject or scope-level disclosure; not a fabricated software component. |
| `WrittenModuleReference` | inspector | — / written-reference | Show written designation; not proof of resolved target. |
| `ModuleReferenceResolution` | relationship | — / target-resolution | Contribute a resolved-reference candidate only for applicable established resolution; unresolved stays inspector. |
| `backend.DataAccessHandoff` | relationship | — / data-access-handoff | Selected path finding; requires established call binding and applicable path. |
| `backend.MountContext` | contributor | — / route-registration | Contribute registered route, method/path and context to HTTP operation; do not invent endpoint from declaration alone. |
| `backend.RouteDeclaration` | contributor | — / route-registration | Contribute registered route, method/path and context to HTTP operation; do not invent endpoint from declaration alone. |
| `backend.RouteRegistration` | contributor | — / route-registration | Contribute registered route, method/path and context to HTTP operation; do not invent endpoint from declaration alone. |
| `frontend.EventHandlerBinding` | relationship | — / event-handler | Binding can support invokes/handles edge when applicable target and event are established. |
| `frontend.OutboundHttpRequest` | conditional | Action / http-request | Represent source-described request; fold into proven identical call occurrence for view only; never imply delivery or receiver. |
| `frontend.OutboundRequestInput` | inspector | — / request-detail | Expose inputs or written destination; not a resolved address. |
| `frontend.ResolvedRequestDestination` | contributor | — / request-destination | Attach resolved address/pattern in matching context; endpoint linkage requires receiver evidence. |
| `frontend.UserAction` | component | Operation / user-action | Source-described interaction/capability, not an observed click; inspect selected behavior and binding. |
| `frontend.UserInterfaceElement` | conditional | StructuralComponent / ui-element | Show relevant UI structure; omit fine DOM details at architecture level. |
| `frontend.WrittenRequestDestination` | inspector | — / request-detail | Expose inputs or written destination; not a resolved address. |
| `sql_database.Column` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.ConnectionConfiguration` | inspector | — / sql-contract | Configuration, result shape or declaration detail; not runtime connection or executed schema. |
| `sql_database.ConnectionPool` | component | Resource / connection-pool | Configured pool facility; no active connections implied. |
| `sql_database.ConnectionTarget` | relationship | — / sql-target | Support target edge only with established applicable resolution; retain written target otherwise. |
| `sql_database.DataAccessLayer` | conditional | StructuralComponent / data-access-layer | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.DatabaseClient` | conditional | StructuralComponent / database-client | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.DatabaseConnection` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.DatabaseDriver` | conditional | StructuralComponent / database-driver | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.DatabasePrivilege` | inspector | — / sql-authorization | Declared permissions and roles; do not infer actual access. |
| `sql_database.DatabaseRole` | inspector | — / sql-authorization | Declared permissions and roles; do not infer actual access. |
| `sql_database.DatabaseServer` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.DatabaseTransaction` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.ForeignKey` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.GuardCondition` | contributor | — / sql-predicate | SQL row predicates distinct from control-flow guards; merge only identical predicate and scope as approved. |
| `sql_database.Index` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.IndexKeyTerm` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.IntegrityConstraint` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.MigrationApplication` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.MigrationDefinition` | conditional | Operation / migration-definition | Source-defined migration instructions, not observed application. |
| `sql_database.MigrationRunner` | conditional | StructuralComponent / migration-runner | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.NamedRelation` | component | Resource / schema-object | Use generic relation/object if narrower classification absent. |
| `sql_database.ObjectPrivilegeGrant` | relationship | — / privilege-grant | Qualified grant in applicable scope; inspector by default, not unconditional access. |
| `sql_database.Orm` | conditional | StructuralComponent / orm | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.PrimaryKey` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.RelationalSchemaObject` | component | Resource / schema-object | Use generic relation/object if narrower classification absent. |
| `sql_database.Repository` | conditional | StructuralComponent / repository | Independent referent only when not already represented by a core record with facet; preserve identity and applicable scope. |
| `sql_database.ResultShape` | inspector | — / sql-contract | Configuration, result shape or declaration detail; not runtime connection or executed schema. |
| `sql_database.Row` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.SqlDataType` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.SqlEngine` | component | Resource / sql-engine | Engine software, not evidence of running service. |
| `sql_database.SqlStatementDefinition` | conditional | Operation / sql-statement | Statement definition, not an execution occurrence; inspect invocation and possible effects. |
| `sql_database.SchemaChange` | relationship | — / sql-effect | Potential effect from statement with established target; preserve operation kind, predicates and scope. |
| `sql_database.SchemaDefinition` | inspector | — / sql-contract | Configuration, result shape or declaration detail; not runtime connection or executed schema. |
| `sql_database.SchemaNamespace` | component | Resource / schema-namespace | Named schema scope, not an application module. |
| `sql_database.StatementEffect` | relationship | — / sql-effect | Potential effect from statement with established target; preserve operation kind, predicates and scope. |
| `sql_database.StatementExecution` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.StatementResult` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live state in static software map. |
| `sql_database.Table` | component | Resource / table | Declared relation; expand columns and constraints in data/implementation view. |
| `sql_database.TargetReference` | relationship | — / sql-target | Support target edge only with established applicable resolution; retain written target otherwise. |
| `sql_database.TransactionScope` | conditional | Summary / transaction-scope | Source-defined contextual summary; only group established participant records; do not imply observed transaction. |
| `sql_database.Trigger` | conditional | Operation / sql-trigger | Declared database trigger; preserve event/condition and possible invocation. |
| `sql_database.UniqueConstraint` | conditional | Resource / schema-detail | Data/implementation detail only; retain exact schema subtype label. Key terms/types/constraints normally inspector rows; render when explicitly focused. |
| `sql_database.View` | component | Resource / view | Declared query-defined relation; no observed rows implied. |
| `auth.AccessRole` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.ApplicationSession` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.AuthenticationProvider` | conditional | Resource / identity-provider | Source-described provider dependency; do not imply live provider status. |
| `auth.AuthorizationCondition` | contributor | — / authorization-predicate | Attach to applicable gate/decision with scope. |
| `auth.AuthorizationGate` | contributor | — / authorization-context | Enrich actual referenced software element; do not construct executable check or substitute resource without evidence. |
| `auth.Credential` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.CredentialIssuance` | relationship | — / auth-binding | Qualified identity, credential or role fact; only relevant resolved contextual relationship in view; never imply real credential transfer. |
| `auth.CredentialUseBinding` | relationship | — / auth-binding | Qualified identity, credential or role fact; only relevant resolved contextual relationship in view; never imply real credential transfer. |
| `auth.ExternalAccountBinding` | relationship | — / auth-binding | Qualified identity, credential or role fact; only relevant resolved contextual relationship in view; never imply real credential transfer. |
| `auth.HumanPrincipal` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.Principal` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.ProtectedOperation` | contributor | — / authorization-context | Enrich actual referenced software element; do not construct executable check or substitute resource without evidence. |
| `auth.ProtectedResource` | contributor | — / authorization-context | Enrich actual referenced software element; do not construct executable check or substitute resource without evidence. |
| `auth.RequestIdentityBinding` | relationship | — / auth-binding | Qualified identity, credential or role fact; only relevant resolved contextual relationship in view; never imply real credential transfer. |
| `auth.RoleAssignment` | relationship | — / auth-binding | Qualified identity, credential or role fact; only relevant resolved contextual relationship in view; never imply real credential transfer. |
| `auth.ServicePrincipal` | inspector | — / auth-detail | Expose identity/authorization concepts, no live principal/session/credential instance inferred; never render secret values. |
| `auth.SignInPath` | inspector | — / sign-in-trace | Selected sign-in path is a contextual description; not general executable flow. |
| `background_work_and_events.Delivery` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.Event` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.ExecutionLease` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.PublishedEffect` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.Receipt` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.RetryPolicy` | contributor | — / retry-policy | Show policy with conditions; not itself a loop or observed retry. |
| `background_work_and_events.Trigger` | contributor | — / work-context | Enrich source action/capability if grounded; no fabricated queue or work item. |
| `background_work_and_events.WorkAdmission` | contributor | — / work-context | Enrich source action/capability if grounded; no fabricated queue or work item. |
| `background_work_and_events.WorkAttempt` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.WorkDefinition` | conditional | Operation / work-definition | Definition not an execution; independent only when not facet on same operation. |
| `background_work_and_events.WorkHandler` | conditional | Operation / handler | Contextual handler; follow established callable binding instead of inventing containment. |
| `background_work_and_events.WorkItem` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.WorkOutput` | inspector | — / runtime-scenario | Scenario/external observation only; never portray as observed live execution on static maps. |
| `background_work_and_events.WorkerBinding` | relationship | — / worker-binding | Resolved configured dispatch relationship only; preserve context. |
| `nextjs_app_router.PageEntry` | contributor | — / framework-context | Attach applicable checked application/entry/context; do not duplicate module or callable. |
| `nextjs_app_router.ClientEntry` | contributor | — / framework-context | Attach applicable checked application/entry/context; do not duplicate module or callable. |
| `nextjs_app_router.ComponentUse` | relationship | — / component-reference | Render/reference relationship only with established target and applicable context; written use remains inspectable. |
| `nextjs_app_router.FrameworkRegistrationEvidence` | contributor | — / framework-context | Attach applicable checked application/entry/context; do not duplicate module or callable. |
| `nextjs_app_router.ModuleUseInContext` | contributor | — / framework-context | Attach applicable checked application/entry/context; do not duplicate module or callable. |
| `nextjs_app_router.SuppliedProp` | inspector | — / prop-detail | Written prop value on exact occurrence; no evaluated runtime value inferred. |
| `backend_sql_bridge.WriteClaim` | relationship | — / sql-write | Require source-backed handoff, selected path, SQL effect and established target binding; label potential write, not observed write. |
| `frontend_backend_bridge.ReceiverAssessment` | relationship | — / http-receiver | Require resolved assessment with receiving operation and compatible context; unresolved assessment is inspector disclosure. |
| `auth_backend_bridge.AuthHandoffAssessment` | relationship | — / auth-handoff | Require established selected gate or identity binding and matching call/path context; unresolved assessment is inspector disclosure. |

## Facets

| Facet | Eligible primary record kinds | Role / variant |
|---|---|---|
| `backend.DeclaredHttpResponse` | `DeclaredOutcome` | inspector / http-response |
| `backend.HttpBackendApplication` | `Application` | specialize / http-backend |
| `backend.HttpHandlerReference` | `WrittenCallableReference` | inspector / http-handler-reference |
| `backend.HttpOperation` | `Operation` | specialize / http-endpoint |
| `backend.HttpRequestInput` | `OperationInput` | inspector / http-input |
| `background_work_and_events.WorkDefinition` | `Operation` | specialize / work-definition |
| `frontend.WebFrontend` | `Application` | specialize / web-frontend |
| `nextjs_app_router.RouteHandlerFile` | `SourceModule` | specialize / route-module |
| `sql_database.DataAccessLayer` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / data-access-layer |
| `sql_database.DatabaseClient` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / database-client |
| `sql_database.DatabaseDriver` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / database-driver |
| `sql_database.GuardCondition` | `GuardCondition` | contributor / sql-predicate |
| `sql_database.MigrationRunner` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / migration-runner |
| `sql_database.Orm` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / orm |
| `sql_database.Repository` | `Application`, `Component`, `Resource`, `DataResource`, `SourceModule`, `TypeDeclaration`, `ClassDeclaration`, `InterfaceDeclaration`, `Callable` | specialize / repository |
| `sql_database.SqlDatabase` | `DataResource` | specialize / database |

## Typed associations

These are mapping dispositions, not a complete derivation engine. Direction and endpoint types are pinned in the JSON registry.

| Association | Disposition | Family | Rule |
|---|---|---|---|
| `CallableHasInput` | inspector | contract | Contract fields, not executable control flow. |
| `CallableHasOutcome` | inspector | contract | Contract fields, not executable control flow. |
| `Declares` | containment | declaration | Lexical declaration ownership in implementation perspective; do not conflate logical ownership. |
| `DeclaresField` | inspector | contract | Contract fields, not executable control flow. |
| `DependsOn` | edge-candidate | dependency | Direct established dependency; never relabel as invocation. |
| `ExposesOperation` | edge-candidate | capability | Expose capability relation; use scope membership only via explicit projection policy. |
| `ImplementedBy` | edge-candidate | implementation | Reference navigation to implementing callable, not source containment. |
| `OperationHasInput` | inspector | contract | Contract fields, not executable control flow. |
| `OperationHasOutcome` | inspector | contract | Contract fields, not executable control flow. |
| `StructuralPart` | containment | structural | Use selected composition perspective; preserve alternate parents; no execution edge. |
| `auth.CanEstablishApplicationSession` | contributor | auth-capability | Possible auth outcome, not observed session/credential issuance. |
| `auth.CanIssueCredential` | contributor | auth-capability | Possible auth outcome, not observed session/credential issuance. |
| `auth.ChecksResource` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.EvaluatesCondition` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.EvaluatesRequestIdentity` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.EvaluatesRoleAssignment` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.GuardsOperation` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.GuardsResource` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.HasAuthorizationGuard` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.HasGateBehavior` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.HasProtectedCapability` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.UsesEffectiveRole` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `auth.UsesVerificationCredentialBinding` | contributor | authorization | Attach contextual auth knowledge; no unconditional grant, invocation, or execution edge. |
| `backend.DeclaresHttpResponse` | inspector | contract | Contract fields, not executable control flow. |
| `backend.ExposesHttpOperation` | contributor | registration | Contribute applicable registered operation; deduplicate inherited association facts; no inferred endpoint from route declaration alone. |
| `backend.HasBehaviorPath` | contributor | selected-trace | Selected path support only; never create flow transition. |
| `backend.HasDataAccessHandoff` | contributor | selected-trace | Selected path support only; never create flow transition. |
| `backend.HasHttpRequestInput` | inspector | contract | Contract fields, not executable control flow. |
| `backend.HasRouteRegistration` | contributor | registration | Contribute applicable registered operation; deduplicate inherited association facts; no inferred endpoint from route declaration alone. |
| `backend.RegistersRoute` | contributor | registration | Contribute applicable registered operation; deduplicate inherited association facts; no inferred endpoint from route declaration alone. |
| `background_work_and_events.AllowsWorkAdmission` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.CanAdmitWorkItem` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.CanProduceOutput` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.CanPublishEffect` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.CanRetryUnderPolicy` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.ContributesToTrigger` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.HasAdmissionCallSite` | edge-candidate | implementation | Contextual source link to established operation/callable/behavior; not automatically execution sequence. |
| `background_work_and_events.HasHandlerCallable` | edge-candidate | implementation | Contextual source link to established operation/callable/behavior; not automatically execution sequence. |
| `background_work_and_events.HasRetryBehavior` | edge-candidate | implementation | Contextual source link to established operation/callable/behavior; not automatically execution sequence. |
| `background_work_and_events.HasRetryPolicy` | contributor | retry-policy | Attach applicable policy; not a new loop. |
| `background_work_and_events.HasWorkOperation` | edge-candidate | implementation | Contextual source link to established operation/callable/behavior; not automatically execution sequence. |
| `background_work_and_events.MakesWorkEligible` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.MakesWorkOutputAvailable` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `background_work_and_events.UsesDiscoveredOutput` | contributor | work-capability | Keep can/may semantics; runtime/scenario endpoints not live static nodes. |
| `frontend.CanInitiateOutboundRequest` | edge-candidate | request | Possible request in selected path; not established receiving operation. |
| `frontend.HasBrowserBehaviorPath` | contributor | selected-trace | Selected path support only; never create flow transition. |
| `frontend.HasEventHandlerBinding` | contributor | event-binding | Supports contextual event relationship; target resolution required. |
| `frontend.HasInterfaceElement` | containment | interface-membership | Source-defined UI membership; not inferred lexical composition. |
| `frontend.HasOutboundRequestInput` | inspector | contract | Contract fields, not executable control flow. |
| `frontend.OffersUserAction` | edge-candidate | capability | Interface action capability, not observed event. |
| `frontend.SkipsOutboundRequest` | contributor | negative-finding | Evidence for skipped request; never turn into positive call edge. |
| `nextjs_app_router.HasComponentUse` | contributor | framework-reference | A use occurrence is context evidence; resolved target required for reference edge. |
| `nextjs_app_router.HasSuppliedProp` | inspector | contract | Written props as contract detail. |
| `nextjs_app_router.SupportsRegisteredOperation` | contributor | registration | Contribute applicable registered operation; deduplicate inherited association facts; no inferred endpoint from route declaration alone. |
| `nextjs_app_router.SupportsRouteRegistration` | contributor | registration | Contribute applicable registered operation; deduplicate inherited association facts; no inferred endpoint from route declaration alone. |
| `sql_database.ConstrainsColumn` | edge-candidate | schema-reference | Data schema reference; not read/write effects. |
| `sql_database.ContainsSchemaNamespace` | containment | schema | Data perspective schema membership; retain actual predicate and owner. |
| `sql_database.ContainsSchemaObject` | containment | schema | Data perspective schema membership; retain actual predicate and owner. |
| `sql_database.DefinesSchemaObject` | edge-candidate | declaration | Definition relation, not evidence of deployed schema. |
| `sql_database.HasColumn` | containment | schema | Data perspective schema membership; retain actual predicate and owner. |
| `sql_database.HasDataAccessImplementation` | edge-candidate | implementation | Data access abstraction relation; no database effect inferred. |
| `sql_database.HasIndexKeyTerm` | containment | schema | Data perspective schema membership; retain actual predicate and owner. |
| `sql_database.HasIntegrityConstraint` | containment | schema | Data perspective schema membership; retain actual predicate and owner. |
| `sql_database.HasRepository` | edge-candidate | implementation | Data access abstraction relation; no database effect inferred. |
| `sql_database.HasRow` | inspector | scenario | Runtime or authored scenario only; static map must not assert rows exist. |
| `sql_database.HasStatementInvocation` | edge-candidate | invocation-definition | Links statement definition to invocation per canonical direction; no statement execution or write inferred. |
| `sql_database.IncludesNonKeyColumn` | edge-candidate | schema-reference | Data schema reference; not read/write effects. |
| `sql_database.IndexesRelation` | edge-candidate | schema-reference | Data schema reference; not read/write effects. |
| `sql_database.ManagesConnection` | inspector | scenario | May reference runtime/scenario-only records; do not portray as current runtime state. |
| `sql_database.RunsSqlEngine` | inspector | scenario | May reference runtime/scenario-only records; do not portray as current runtime state. |
| `sql_database.SelectsDatabase` | edge-candidate | target-selection | Selection relation with applicable evidence; no execution implied. |
| `sql_database.SelectsMigrationDefinition` | edge-candidate | target-selection | Selection relation with applicable evidence; no execution implied. |
| `sql_database.SpecifiesSchemaChange` | contributor | effect | Effect definition contributes qualified edge if target and scope established. |
| `sql_database.SpecifiesStatementEffect` | contributor | effect | Effect definition contributes qualified edge if target and scope established. |
| `sql_database.TriggerInvokesStatement` | edge-candidate | trigger | Source-declared conditional trigger relationships; not observed firing. |
| `sql_database.TriggerWatchesRelation` | edge-candidate | trigger | Source-declared conditional trigger relationships; not observed firing. |
| `sql_database.UsesConnectionConfiguration` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
| `sql_database.UsesConnectionPool` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
| `sql_database.UsesDatabaseClient` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
| `sql_database.UsesDatabaseDriver` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
| `sql_database.UsesDatabaseServer` | inspector | scenario | May reference runtime/scenario-only records; do not portray as current runtime state. |
| `sql_database.UsesOrm` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
| `sql_database.UsesSqlEngine` | edge-candidate | dependency | Source-described dependency; render only established applicable endpoints. |
