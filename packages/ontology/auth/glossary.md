# Glossary for the standalone auth module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — The Step 3 glossary is [approved](validation-reports/run-jth0Ho/approved-glossary.txt). The [approved class model](taxonomy.md) selects the classes and adds the two principal specializations below. The [relationship contract](relationships.md) specifies how the terms connect. The [Step 6 facets](facets.md) give the validation rules.

**Scope** — Identity, credential use, and authorization conditions established by source for a selected behavior. The [approved questions](development.md#competency-questions), [reuse plan](development.md#step-2--consider-reuse), and [source register](development.md#source-register) supply the scope and evidence. Narys examples use revision `f262cd016389982f9e8426c2d16a8650f1e5fce7`.

## Worked examples

| Case | Expected description |
|---|---|
| Human sign-in · CQ-026 | The browser selects GitHub OAuth through Better Auth. The auth handler and SQLite adapter support the application session. On a subsequent request, `getSession` supplies the local user and session from request headers. A separate account lookup retrieves the user's GitHub access token for outbound GitHub access. If the request-side binding is withheld, preserve the provider and session configuration and leave the request identity binding unresolved. S02–S04, S07. |
| Private workspace access · CQ-027 | With an active session and the relevant repository check satisfied, a viewer can pass `read` and is denied `configure`. A maintainer can pass either gate. The setup path can use a bootstrap maintainer role for an eligible account before the workspace exists. If re-verification is due and GitHub is unavailable, the gate denies. A withheld role binding instead leaves the extraction's result unresolved. A role on a different workspace or a check for a different repository provides no evidence for the selected operation. S05–S07. |
| Background GitHub access · CQ-028 | The worker uses a GitHub App JWT when requesting an installation access token for the selected repository. The returned token supplies the repository reader and integration history adapter. If that wiring is withheld, keep the issuance path while leaving consumer use unresolved. The source establishes the requested scope. Deployment permissions remain open. S08–S10, S15. |

## Identity and sign-in

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-001 | Principal | Identity under which an operation is authenticated or evaluated in the relevant system. | The request is associated with a local user in Narys. The worker's GitHub requests use an installation identity. One process can select different principals for different operations. S04, S07–S10, S14–S16. | CQ-026, CQ-027, CQ-028 | Local candidate |
| TERM-002 | Sign-in path | Source-described behavior by which an application can establish a user's authenticated context. | The GitHub sign-in action invokes the configured integration. A separate source binding explains how the application recognizes a later request. The path describes possible behavior. S02–S04, S12–S13. | CQ-026 | Local candidate |
| TERM-003 | Authentication provider | Service the application relies on to obtain external account identity during sign-in. | GitHub supplies the external identity in the pinned case. Better Auth implements the application integration. An OIDC provider could fill the same role in a different case. S02–S04, S10, S13, S15. | CQ-026 | Local candidate |
| TERM-004 | External account binding | Association between a local principal and an account identified by an external provider. | The access store looks up the GitHub account linked to the local user before retrieving the provider access token. A provider account identifier has meaning within its provider context. S04, S07. | CQ-026, CQ-027 | Local candidate |
| TERM-005 | Application session | Authentication context the application maintains and can recognize across requests. | Better Auth is configured with a SQLite adapter. The application reads the associated user and expiration. A session identifier identifies the session. A GitHub access token serves a separate outbound purpose. S03–S05, S12. | CQ-026, CQ-027 | Local candidate |
| TERM-006 | Request identity binding | Source-supported mechanism by which the application associates a request context with an authenticated principal. | `getSession({ headers })` supplies the local session and user when available. The existence of a session configuration alone leaves its use on a given request path unresolved. S03–S04. | CQ-026, CQ-027 | Candidate binding |

## Credentials and outbound use

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-007 | Credential | Artifact presented to establish an identity or obtain authorized access for a specific purpose. | The app JWT, installation access token, and user's GitHub OAuth access token serve different purposes. Record their kind, issuer and supported use where available. Credential values and private key material stay outside the glossary's scope. S07–S10, S13–S15. | CQ-026, CQ-027, CQ-028 | Local candidate |
| TERM-008 | Credential issuance | Source-described step through which an issuer can produce a credential in an identified authentication or access context. | GitHub's installation token endpoint can issue an access token after the app presents its JWT. The code constructs that JWT separately. The source path describes how issuance can occur. S08–S09, S15. | CQ-028 | Local candidate |
| TERM-009 | Credential use binding | Source-supported association through which a particular operation receives or uses a credential in the relevant context. | The request-side repository reader looks up a user token. The background reader receives the installation-token provider. An app JWT used at issuance has its own binding. A declared provider with no visible consumer wiring leaves that use unresolved. S04, S07–S09. | CQ-026, CQ-027, CQ-028 | Candidate binding |
| TERM-010 | Requested credential scope | Limits on resources or permissions expressed in the request for a credential. | The code supplies a selected repository name to the installation-token endpoint. The restriction describes what is requested. Effective installation permissions require separate evidence. OAuth scope strings are protocol-specific expressions of requested access. S09, S14–S15. | CQ-028 | Candidate qualifier |

## Authorization

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-011 | Authorization gate | Source-described check that decides whether a principal may proceed with a protected operation for a resource in the applicable context. | `WorkspaceAccess.authorize` evaluates session, role, and repository verification conditions. Both read and configure call the gate with their own requested permission. S05–S07, S16–S18. | CQ-027 | Local candidate |
| TERM-012 | Protected operation | Behavior whose execution is subject to an authorization decision in the selected context. | Reading a private workspace and configuring it are distinct operations. A matching backend HTTP operation may identify an entry point when source supports the connection. S06, S11. | CQ-027 | Local candidate |
| TERM-013 | Protected resource | Resource to which a particular authorization question or decision applies. | The workspace is the resource for the private workspace gate. A particular GitHub repository is the target of an additional access check. Keep those decision scopes distinct. S05–S07, S16. | CQ-027 | Local candidate |
| TERM-014 | Access role | Named authorization classification used when deciding access to a resource in a given scope. | Viewer and maintainer are Narys role names scoped to workspaces. Maintainer is the effective role in the eligible bootstrap branch. A GitHub OAuth protocol role has a separate meaning. S05, S14, S16. | CQ-027 | Local candidate |
| TERM-015 | Role assignment | Association that gives a principal an access role in an identified scope. | `localRole` looks up an assignment by workspace and user. This source proves the lookup rule. The bootstrap condition can supply the effective role used for this decision without a stored assignment. S05, S16. | CQ-027 | Candidate association |
| TERM-016 | Authorization condition | Source-defined predicate whose result affects an authorization decision. | The gate checks expiration, the effective role and the freshness or success of repository verification. A prior verification must match the session and selected repository. S05–S07, S16–S18. | CQ-027 | Local candidate |
| TERM-017 | Requested permission | Named capability the caller asks the authorization gate to evaluate for a protected resource. | The query requests `read` and the command requests `configure`. This expresses what the gate evaluates. An authorization outcome expresses what the gate returns. S05–S06, S16. | CQ-027 | Candidate input |
| TERM-018 | Authorization outcome | Result the source specifies for an authorization gate under a stated set of conditions. | A due repository check that returns unavailable causes denial. An allowed branch may return a scoped grant used by downstream code. The underlying read or configuration operation can have its own outcome. S05–S07, S18. | CQ-027 | Candidate outcome vocabulary |

## Evidence and uncertainty

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-019 | Binding resolution | Evidence qualifier recording whether the selected binding is established by the available source in context. | Withheld request-session wiring or worker credential wiring leaves that binding unresolved. Missing role evidence leaves a reconstructed authorization result unresolved. A source-described denial stays a denial. S03–S09, S19–S20. | CQ-026, CQ-027, CQ-028 | Candidate evidence qualifier |
| TERM-020 | Source revision · `urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | Exact repository source version used as evidence for an analysis. | The Narys fixtures refer to the revision in the source register. S02–S09, S19. | CQ-026, CQ-027, CQ-028 | Shared class |
| TERM-021 | Source span · `urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | Identified portion of a source file at a particular revision. | Cite the exact lines for session lookup, the repository-check branch, and worker adapter wiring. S04–S05, S08, S19. | CQ-026, CQ-027, CQ-028 | Shared class |
| TERM-022 | has source evidence · `urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4` | Identifies a pinned source span used to support a recorded element or relationship occurrence. | The worker credential binding cites where the token provider is attached to each consumer. S08, S19. | CQ-026, CQ-027, CQ-028 | Shared property |

## Principal specializations approved in Step 4

| ID | Term | Working definition | Example or boundary | CQ | Disposition |
|---|---|---|---|---|---|
| TERM-023 | Human principal | Principal that represents a person as the identity of an operation in a particular system. | The Narys user returned through the application session. A background process using a delegated user credential can still act under the user's identity. S04, S07, S14–S15. | CQ-026, CQ-027, CQ-028 | Subclass of Principal |
| TERM-024 | Service principal | Principal that represents a service or workload as the identity of an operation in a particular system. | The GitHub App installation is the service identity used for the worker's GitHub requests. The worker process initiates the requests. S08–S10, S15. | CQ-028 | Subclass of Principal |

## Aliases and ambiguous terms

| Wording | Preferred meaning |
|---|---|
| User, account, client, worker | Use **principal** for the authenticated identity in context. Use **external account binding** for the local-to-provider association. The browser app and the worker are code participants that can use credentials. |
| Provider, issuer, framework | Use **authentication provider** for the service supplying external identity at sign-in. Use issuer for the participant that produces a particular credential. Better Auth is the integrating library in the Narys case. A provider name like GitHub can appear in more than one role. |
| Session, cookie, token | Use **application session** for the context maintained by the application and **credential** for a presented artifact. The word “token” alone leaves its purpose open. Distinguish the app JWT, user access token, and installation access token by their evidence and use. |
| Rights, grant, role, scope | Use **access role** for the classification, **role assignment** for the scoped association, **requested permission** for the gate input, and **authorization outcome** for its result. A returned Narys grant carries the outcome's context. Use **requested credential scope** for limits proposed at issuance. |
| Denied, unavailable, unresolved | **Denied** is a gate outcome. **Unavailable** can describe a failed dependency check and lead to denial under the code's rule. **Unresolved** describes the extent of the available evidence. |

## Relationship wording

The [relationship contract](relationships.md) gives the candidate properties and their source evidence.

| Wording | Intended reading | CQ |
|---|---|---|
| Uses provider, establishes session, identifies request principal | Distinguish the configured provider, sign-in behavior, and application request binding. | CQ-026 |
| Is guarded by, evaluates permission for, checks condition | Tie the gate to the operation, resource and relevant conditions. | CQ-027 |
| Issues credential, supplies credential to, requests scope | Distinguish issuer, issued artifact, consumer and requested restrictions. | CQ-028 |

Use Narys-specific names and literals as example labels. Actual token values, live sessions, assurance levels, provider internals, and effective deployed permissions remain outside this glossary.
