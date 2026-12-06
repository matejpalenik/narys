# Class model for the Next.js App Router extension

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 proposal. Class projection of the [authored ontology](ontology.ttl), version `0.1.0-draft.1`, version IRI `urn:uuid:14b92829-0251-4332-9b66-98775837b895`. [Approved glossary snapshot](validation-reports/run-5TM7Oo/approved-glossary.txt) · [Approved questions](development.md#competency-questions)

## Asserted hierarchy

`App Router Route Handler file` specializes `Source module`. Every file in that class is a module recognized by the Route Handler file convention in a checked App Router application. The other nine classes have the implicit OWL superclass `owl:Thing`. The table groups roles and source occurrences for reading. A file can participate in several roles. Context, resolution state and evidence are part of the relationships and constraints work.

## Local classes

Identity notes explain how to distinguish occurrences in the approved questions. They guide the class model. Formal identity rules and required fields follow in Step 6.

| Class and IRI | Approved glossary basis | Identity in context | Example and boundary |
|---|---|---|---|
| Source module · `urn:uuid:d9f35ca4-3d08-4456-ae6a-089aab0212eb` | TERM-001, CQ-023–CQ-025 | Repository, immutable revision and repository-relative file path. | One `view-contract.ts` can participate in independently supported client and server paths. Source span coordinates identify portions of the module. |
| Written module reference · `urn:uuid:d87a813a-ab83-4e5d-86aa-a6feff4c3439` | TERM-002, TERM-003, TERM-005–TERM-006, CQ-023–CQ-024 | Module, pinned occurrence and named binding. | The page's import of `ArchitectureWorkspace` and the re-export in `ui/index.ts` are separate written bindings. A repeated specifier can occur in several bindings. |
| Module reference resolution · `urn:uuid:46a9fd73-19e9-450a-9de8-fb1804cd01df` | TERM-004, CQ-023–CQ-024 | Written reference and the source and configuration considered by the finding. | The full view can establish the re-export's target. The withheld view keeps the known written reference and its evidence. Each supported hop retains its own basis. |
| Module use in context · `urn:uuid:7d52880a-8835-480d-bdfc-3f8a79809bf1` | TERM-007, CQ-023–CQ-024 | Module, selected entry and applicable use along the checked path. | The workspace uses the `RevisionSide` value on a client path. The GET view handler uses `WorkspaceQuerySchema` on a server path. A type-only import supplies type dependency evidence. |
| Client entry · `urn:uuid:0d6eeafe-d5ac-4920-a7ef-e5adc8acc0fb` | TERM-008–TERM-009, CQ-023–CQ-024 | Component export in the client directive's applicable module and checked context. | The export of `ArchitectureWorkspace` can be established independently of the page's binding to it. Its client role can coexist with initial HTML generated on the server. |
| App Router page entry · `urn:uuid:56320a2d-5582-4c6d-8280-817e24173216` | TERM-010, CQ-023, CQ-025 | Checked application, page convention and selected implementation export at the source revision. | The default export `HomePage` fills the page entry role. The API setup operation has its own backend registration. |
| Component use · `urn:uuid:c6d33e9e-b248-42cd-b683-8f9a77da8bdc` | TERM-011, CQ-023–CQ-024 | Written component occurrence in a pinned source module. | `<ArchitectureWorkspace … />` in the page can remain visible with its target unresolved. Rendered children supplied to `Providers` establish composition. Value dependency requires import-path evidence. |
| Prop supplied at a component use · `urn:uuid:eee328a7-19b8-4074-87c6-481b27a3a2a9` | TERM-012, CQ-023 | Particular component use and source argument occurrence. | The page supplies `initialView` with a conditional expression. An occurrence keeps a prop name and expression together when a use supplies several props. |
| App Router Route Handler file · `urn:uuid:740960d5-90c1-476c-9a87-9bd0b6440728` | TERM-013, CQ-025 | Source module identity and evidence of the framework convention in the checked app. | The setup `route.ts` qualifies through its location in the app. A module outside that convention can still export a callable named `POST`. |
| Framework registration evidence · `urn:uuid:bf99b2b5-18fb-454d-8d7f-a5031817d6b7` | TERM-017, CQ-025 | Supported backend registration, recognized file, method export and checked application context. | The file, dynamic segment, method export and configuration explain the registration that exposes `POST /api/workspaces/{workspaceId}/setup`. The backend operation retains its identity in the bridge. |

## Other approved glossary terms

| Term | Proposed placement |
|---|---|
| Re-export, Value import and Type-only import (TERM-003, TERM-005, TERM-006) | Describe written bindings or their supported roles. Step 5 defines how the written facts, value dependencies, and resolved hops are linked. |
| Client directive (TERM-008) | Source fact with a pinned span supporting the client entry. It can remain visible even if the page reference is unresolved. |
| HTTP method export (TERM-014) | A callable export's role in the recognized route context. Reuse the backend callable, handler reference and binding where supported. |
| Dynamic route segment and Declared route runtime (TERM-015–TERM-016) | Framework facts that can cite their source. The raw `[workspaceId]` segment supports a backend path template. The `nodejs` literal reports the route's declared runtime. |
| Resolved and unresolved findings (TERM-004) | Outcomes of examining available evidence for a reference. Both can occur under `Module reference resolution`. A resolved target requires supporting facts. |

## Reused classes

The [pinned backend ontology](../backend/ontology.ttl) provides `Source revision`, `Source span`, `HTTP backend application`, `Route declaration`, `Route registration`, `Mount context`, `HTTP operation`, `HTTP handler reference`, `Target binding` and `Callable`. The extension uses that schema in its local composition. The frontend and bridge participate in the integrated acceptance case from DEC-005. The extension's source occurrences and findings can cite their own evidence. Step 5 defines their links to existing backend identities.

The model's single named subclass expresses membership. Page and client entries express roles. Resolution records describe findings. Component and prop occurrences describe source uses. These participants remain independent in the class model so later properties can express the supported links.
