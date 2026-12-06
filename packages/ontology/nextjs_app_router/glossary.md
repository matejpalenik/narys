# Glossary for the Next.js App Router extension

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 3 proposal. Term IDs are local to the extension. These entries define candidate meanings. OWL classes, properties and validation rules follow in later steps.

**Scope** — Explain a selected client or server use and the source basis of an App Router HTTP registration. Use the same pinned Narys revision as the frontend–backend bridge. See the [approved questions](development.md#competency-questions), [reuse plan](development.md#step-2--consider-reuse) and [source register](development.md#source-register).

## Worked cases

| Case | Expected answer | Evidence |
|---|---|---|
| Page to client entry | The JSX use in `HomePage` supplies `initialView` to `ArchitectureWorkspace`. Trace the written import through the `@/*` alias and the re-export in `ui/index.ts` to the export in `workspace.tsx`, where the client directive is declared. | CQ-023. S03–S05, S09–S11. |
| Re-export source withheld | Keep the written component use, its prop, the page's written import, and the independently visible export and directive in `workspace.tsx`. Leave the page-to-client link unresolved. | Planned withholding control for CQ-023. S03–S05. |
| Same module, two uses | Keep one `view-contract.ts` module identity. Record the client-side use of `RevisionSide` in the workspace and the server-side use of `WorkspaceQuerySchema` in the GET view handler. | CQ-024. S04–S06. |
| Type-only import | Keep the written `import type { WorkspaceMapView }` in `HomePage` as type dependency evidence. The two value uses retain their own paths. An authored comparison will replace a value import and use with a valid type-only import and annotation. | Pinned example and planned comparison for CQ-024. S03, S05–S06, S14. |
| Provider composition | The root layout supplies `children` to `Providers`. That JSX fact establishes a composition relationship. A client dependency requires its own import-path evidence. | Counterexample for CQ-024. S07, S09–S10. |
| Setup Route Handler | Cite the registered `route.ts`, the `[workspaceId]` segment, the `POST` export, and the declared `nodejs` runtime. Link the explanation to the existing `POST /api/workspaces/{workspaceId}/setup` operation. | CQ-025. S01, S08, S10, S12. |
| Ordinary POST export | Keep the export and callable visible in an ordinary module outside the route convention. Require separate registration evidence before publishing an HTTP operation. | Planned comparison for CQ-025. S10, S12. |

## Term register

| ID | Term | Working meaning | Example or boundary | CQ |
|---|---|---|---|---|
| TERM-001 | Source module | A source unit that participates in module resolution, identified in this slice by repository, immutable revision and repository-relative file path. | One `view-contract.ts` source module participates in both checked paths. A source span identifies a range within that file. | CQ-023–CQ-025 |
| TERM-002 | Written module reference | An occurrence of a static import or re-export binding as written, with its module specifier, applicable written names, and source span. | The relevant binding in `page.tsx` names `ArchitectureWorkspace` and uses `@/feature/architecture/ui`. Preserve the alias text alongside any resolved target. | CQ-023, CQ-024 |
| TERM-003 | Re-export | A source occurrence that exposes a binding from another module through the current module's exports. | `ui/index.ts` exposes `ArchitectureWorkspace` from `./workspace`. This hop has its own source evidence. | CQ-023 |
| TERM-004 | Module reference resolution | What the checked source establishes about the target of a written module reference in the selected application and configuration. It can identify a supported target or preserve an unresolved reference. | The alias can locate the UI entry module. Resolving the named binding to `workspace.tsx` also needs the re-export. Keep each supported hop when later evidence is missing. | CQ-023, CQ-024 |
| TERM-005 | Value import | An import binding used as a value in the supported source path. A resolved value import can support a dependency in that path's execution context. | `RevisionSide` supplies values to the workspace. The view handler invokes `WorkspaceQuerySchema.safeParse`. Presence of import syntax alone gives weaker evidence. | CQ-023, CQ-024 |
| TERM-006 | Type-only import | An import explicitly restricted to type use in the source. It contributes type dependency evidence and supplies no runtime value through that binding. | `import type { WorkspaceMapView }` in `HomePage`. Classify the binding. Other bindings and side effects have their own evidence. | CQ-024 |
| TERM-007 | Module use in context | A supported occurrence of a module being reached from a selected client or server entry through the relevant value dependencies. The context applies to the occurrence and its supporting path. | The workspace's `RevisionSide` use and the GET handler's `WorkspaceQuerySchema` use have separate paths to the same module. `Client` and `server` describe these supported paths. | CQ-023, CQ-024 |
| TERM-008 | Client directive | The `'use client'` directive in the source module's directive prologue, interpreted under the checked React and framework rules. | `workspace.tsx` L1 records the directive. A string with the same contents in ordinary application data supplies no directive evidence. | CQ-023, CQ-024 |
| TERM-009 | Client entry | An exported component evidenced as an entry into the client module graph through an applicable client directive. Link it to a specific importing use when the binding is supported. | `ArchitectureWorkspace` and its directive remain visible when the page-to-entry binding is unresolved. A client entry can contribute to the initial HTML rendered on the server. | CQ-023, CQ-024 |
| TERM-010 | App Router page entry | The page implementation selected by the App Router page-file convention within the checked application. | The default export `HomePage` in `src/app/page.tsx` supplies the workspace page. A backend HTTP operation has its own registration and method. | CQ-023, CQ-025 |
| TERM-011 | Component use | A particular source occurrence where code renders or supplies a named component, with its written reference and supporting span. | `<ArchitectureWorkspace … />` in `HomePage` is an occurrence distinct from the exported component. The component target is available when its reference can be resolved. | CQ-023, CQ-024 |
| TERM-012 | Prop supplied at a component use | A prop name and its written value expression at the selected component use. | `initialView` is supplied by the page's conditional expression. The prop declaration in `ArchitectureWorkspaceProps` describes the receiving interface. | CQ-023 |
| TERM-013 | App Router Route Handler file | A source module in the selected application that matches the framework's Route Handler file convention. Its method exports and registration context supply the dispatch facts. | `src/app/api/workspaces/[workspaceId]/setup/route.ts` is the recognized file. A file can contain multiple method exports. | CQ-025 |
| TERM-014 | HTTP method export | A named callable export recognized as a handler designation for a particular HTTP method under the Route Handler convention. | The `POST` export in the setup Route Handler supplies a handler for `POST`. A named `POST` export in an ordinary module remains a callable export until registration is supported. | CQ-025 |
| TERM-015 | Dynamic route segment | A filesystem route segment whose bracketed name identifies a placeholder for one path segment in this slice. | `[workspaceId]` is written in the route path. The backend's mounted path template uses `{workspaceId}`. Catch-all segments are deferred. | CQ-025 |
| TERM-016 | Declared route runtime | A runtime selection explicitly stated by the checked route source and its applicable configuration. | The setup file declares `runtime = 'nodejs'`. Keep the declaration as supporting evidence about the checked route. | CQ-025 |
| TERM-017 | Framework registration evidence | The source and convention evidence that an App Router route file and its method export support a particular existing backend registration in the checked application. | The setup file, dynamic segment, named export and no-prefix configuration explain the registration. The declared runtime supplies a separate fact about the route. | CQ-025 |

## Reused vocabulary

| Owner | Approved terms | Use in this extension | CQ |
|---|---|---|---|
| Backend | Source revision, Source span, has source evidence | Cite the immutable source and exact coordinates of the directive, import hops, use, prop, route and export. Use the existing source evidence IRIs. | CQ-023–CQ-025 |
| Backend | HTTP backend application, Route declaration, Route registration, Mount context, HTTP operation, HTTP handler reference, Target binding, Callable | Keep the application, registration, effective template, method and bound handler already established by the backend model. The setup route evidence explains that registration. | CQ-025 |
| Frontend and frontend–backend bridge | Outbound HTTP request, Receiver assessment, has receiving operation | In the integrated fixture, follow the existing assessment from the request to the same backend operation. | CQ-025 |

The [backend ontology](../backend/ontology.ttl) provides the direct schema dependency. The [frontend ontology](../frontend/ontology.ttl) and [bridge ontology](../frontend_backend_bridge/ontology.ttl) provide the integrated fixture context. S01–S02, S12–S13.

## Answer wording

| Wording | Meaning in this extension |
|---|---|
| Client boundary | At a selected server-side component use, the resolved reference leads to an export in the client module graph. Cite the binding path and directive. |
| Used by client and server | One module identity with separate supported uses in the two contexts. Each use retains its own entry and evidence. |
| Type-only dependency | The written binding supports type use. Use other source evidence to establish any independent runtime path. |
| Unresolved | The written occurrence is known and the available evidence leaves its target open. Keep any known hops and separately supported facts. |
| Route registration | The backend-owned link to an application and an exposed operation under supported dispatch evidence. The App Router file and export explain how the source supplies that registration. |
| Route runtime | The configured JavaScript runtime supported by route source. A production invocation requires separate runtime evidence. |

Terms such as module, entry, handler and runtime describe different levels of the answer. A module is the source unit. An entry identifies a role established by a framework convention. A handler is the callable bound to an HTTP operation. A runtime selection is a route configuration fact. The glossary leaves formal distinctions between classes, relationships and values for Steps 4–6.
