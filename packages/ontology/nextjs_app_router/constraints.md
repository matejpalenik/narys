# Validation rules for the Next.js App Router extension

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 proposal. [Approved relationships](validation-reports/run-qUifCZ/approved-relationships.txt) · [OWL ontology](ontology.ttl) · [SHACL shapes](shapes.ttl) · [Validation manifest](validation.json)

Validate the asserted extension data with its pinned schema and the participating backend facts. OWL retains the approved class and property meanings. SHACL checks whether the submitted evidence and participant links support the answers it publishes. Source review checks the actual directives, alias resolution, value uses and routing rules.

## Import and use states

| Observed state | Valid graph result |
|---|---|
| A written import is known and its target is open. | Keep the written binding. Its resolution may be explicitly `unresolved` with no located module or checked application. Keep either if supported. A known module location alone leaves the export open. |
| A first hop is resolved and a later re-export is unresolved. | Keep the selected path up to the unresolved finding. Keep the written component use, supplied props and independently evidenced client entry. The component use has no resolved client link. |
| An explicit type-only import resolves. | Keep the binding and its compile-time resolution. It supplies type dependency evidence. Any runtime path that selects that binding fails validation. |
| Import usage is unknown. | Keep the reference and available findings. A runtime path requires explicit value support at every hop. An omitted finding leaves resolution unknown. |
| The client entry itself is used. | One contextual use can identify the entry's own module directly. A contextual use of another module requires a selected path to that module. |
| The recognized route file is known and registration evidence is open. | Keep the file and independently supported source facts such as its written dynamic segment or declared runtime. A registration explanation requires the checked registration, operation and method evidence. |

## Field constraints

All modeled participants and source spans use named IRIs. Counts below apply within the submitted graph scope. Optional empty fields carry no inferred outcome.

| Subject | Required fields | Optional fields and value rules |
|---|---|---|
| Source module and source evidence | One or more source spans. A module uses one repository, immutable revision and repository-relative file path throughout its source spans. | Use one module IRI per such identity in the asserted graph. A pinned span has one revision, nonblank file path and positive one-based inclusive integer start and end. Start is at most end. The revision has one nonblank repository identifier and one revision identifier. Source inspection checks that those identifiers and ranges refer to the checked source. |
| Written module reference | One issuing module and one nonblank module specifier, written local name and referenced export name. One kind of `import` or `re-export`. Cite the issuing file. | One usage at most. Supported usage values are `value` and `type-only`. |
| Module reference resolution | One assessed binding, one outcome of `resolved` or `unresolved`, and evidence in the issuing module revision. | At most one located module, checked application and next finding per selected path. A resolved finding requires the located module and application. A continuation starts from a resolved hop and can lead to an unresolved finding. |
| Page and client entry | One defining module, checked application and nonblank export name. Cite evidence in the defining file. A client entry also needs one or more directive spans in that file. | At most one supported entry callable. A page may link to several written uses. |
| Component use and supplied prop | One written component name and source evidence. Each supplied prop needs one nonblank name and one nonblank written expression, with source evidence in the same file and revision. | At most one written binding, first resolution and resolved client entry. A written use can retain any supported props while its target is open. |
| Contextual module use | One used module, context entry and checked application. One context of `client` or `server`. Cite evidence in the used module's revision. | At most one first resolution. The entry may be a client entry, page entry or registered server HTTP operation as applicable. A selected path to another module is finite and acyclic. |
| Route Handler file and registration evidence | A registration explanation identifies one Route Handler file, checked application, registration, operation and written method export. Cite one or more method export spans and routing context spans. | The file can keep a single written dynamic segment such as `[workspaceId]` and a single nonblank runtime declaration. Catch-all forms are outside this slice. Method export names use uppercase letters and must match the existing operation's method. Framework source checks establish which exports register a method. |

A selected resolution path records at most one continuation at each finding. Keep separate findings for distinct selected paths and reuse the written reference and module identities. The source module graph may have branching or cycles independent of a selected path. SHACL checks identity in the submitted graph and adds no OWL equality keys.

## Check that the supplied facts fit together

| Check | Rule |
|---|---|
| Resolution chain · CQ-023, CQ-024 | A continuation's binding is written in the module located by the preceding hop. Both findings have the same checked application. A re-export exposes the name requested by the preceding binding. Evidence for the reference and located module belongs to the issuing module revision. |
| Component target · CQ-023 | The first finding assesses the written component reference. The reference binds the written JSX name in the source module. A resolved client link follows a complete path of resolved value bindings to the final entry file and export. Subsequent bindings on that component path are matching re-exports. Any checked application for that binding matches the owning page. The client entry supplies pinned directive evidence. |
| Runtime dependency · CQ-024 | The context agrees with the selected entry and application. The selected path starts at that entry, ends at the stated used module, and consists entirely of resolved value bindings. The source path of a registered HTTP operation can identify its starting module. A type-only, unresolved or unclassified hop rejects the runtime claim. JSX composition alone supplies no import path. |
| Framework registration · CQ-025 | The checked application must own the backend registration that exposes the supported operation. The export name must match the operation method. Method export spans match the Route Handler file pin. The registration or operation cites the same Route Handler file. Routing context and operation evidence match its repository and revision. An ordinary file with a callable named `POST` supplies callable facts with its own source. |

Generic module identity, evidence, reference fields, resolution outcome, hop consistency and chain acyclicity are owned by [software constraints](../software/constraints.md#static-module-references-and-selected-resolutions). The descriptions above give their Next.js interpretation, not a second authoritative set of constraints. A canonical graph uses `software/shapes.ttl` and `nextjs_app_router/shapes.ttl` together. The checked-application rules apply to explicitly checked resolutions and those on a selected Next.js path; unrelated generic resolutions need no Next.js application. Runtime paths still require resolved value bindings in the selected application.

The existing validation manifest points to generated `composed-shapes.ttl`, a scoped compatibility composition that retains the historical requirement for a checked application on resolved findings. Do not load it for canonical extraction. Apply the existing backend, frontend and bridge shapes within their owning scopes when those facts participate. Use the extension shapes with the pinned schema closure. Check types and evidence before OWL materialization. Reasoning checks compatibility separately. These constraints cover the stated graph structure and pinned source coordinates. Source review and extraction checks determine whether those coordinates substantiate each fact.

## Reproduce the checks

Use the [pinned offline toolchain](../sql_database/development.md#local-verification-tools) from the repository root.

```bash
node --experimental-strip-types .agents/skills/develop-ontology/scripts/validate-ontology.mts \
  --manifest packages/ontology/nextjs_app_router/validation.json --stage 6
```

The [resolved probe](fixtures/constraints-resolved.ttl) contains a value re-export chain, two uses of one module and a resolved type-only reference. The [partial probe](fixtures/constraints-partial.ttl) preserves known references at different points of withholding. The [invalid probe](fixtures/constraints-invalid.ttl) and [report query](queries/constraint-violations.rq) exercise the explicit rejection cases. These probes are synthetic. Step 7 covers the pinned comparison graphs and exact answers for CQ-023 through CQ-025.
