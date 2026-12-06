# Class hierarchy for the standalone auth module

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 4 approved. The [OWL model](ontology.ttl) owns class identifiers and definitions. The [glossary](glossary.md) supplies their term references. The [development record](development.md#step-4--define-classes-and-hierarchy) explains the choices.

**Approved class version** — [OWL snapshot](validation-reports/run-4YVYQe/approved-ontology.txt), `0.1.0-draft.1`. Version IRI `urn:uuid:7c5223d8-5f26-4d64-b119-95f02f5502be`. SHA-256 `59fe0e8514df593178bdf7ce689dad39f2660b8158bbb1dd69b43c16803706a8`.

## Asserted hierarchy

```text
Principal
├── Human principal
└── Service principal
```

Both specializations designate the identity under which an operation is authenticated or evaluated. The distinction comes from whom the identity represents in the authority that recognizes it. A background process using a human's delegated token can act under that human identity for the selected operation. A GitHub App installation supplies a service identity on the worker path in Narys. The source must support the choice of specialization.

Every other class has only the implicit superclass `owl:Thing`. The sections below group classes for reading. The model leaves open how other kinds of principal may be classified.

## Class boundaries

The identity notes distinguish examples in context. They supply no formal keys or cardinality rules. Examples describe source-supported roles and behavior.

### Identity and sign-in

| Class and IRI | Parent | Glossary | Identity in context | Example | Boundary example |
|---|---|---|---|---|---|
| Principal<br>`urn:uuid:cfa0e620-b0d1-4dc4-b666-ddcc2ee31e7a` | Implicit `owl:Thing` | TERM-001 · CQ-026, CQ-027, CQ-028 | The authority or application context and its identified actor account or service identity. | The local Narys user or the GitHub App installation used by the worker. | A display name can be shared. A process, browser or token string supplies a different kind of entity. |
| Human principal<br>`urn:uuid:a65ca4e0-21df-4b9c-b22a-787c8f9005b9` | Principal<br>`urn:uuid:cfa0e620-b0d1-4dc4-b666-ddcc2ee31e7a` | TERM-023 · CQ-026, CQ-027, CQ-028 | The relevant system and account identity representing a person for the operation. | The local user associated with the Better Auth session. | A GitHub App installation used as a service identity. |
| Service principal<br>`urn:uuid:12ebad78-9c09-41d2-ab35-ade786e575b7` | Principal<br>`urn:uuid:cfa0e620-b0d1-4dc4-b666-ddcc2ee31e7a` | TERM-024 · CQ-028 | The relevant system and service or workload identity used for the operation. | The installation identity used for worker requests to GitHub. | A worker acting under a delegated human identity does not establish a service principal for that call. |
| Sign-in path<br>`urn:uuid:131d6634-3e23-4352-828c-1bd715845439` | Implicit `owl:Thing` | TERM-002 · CQ-026 | Application and sign-in entry or behavior path at the source revision. | The browser sign-in action and the configured GitHub sign-in behavior it can initiate. | A later request-side session lookup has its own binding. A recorded login would be a runtime event. |
| Authentication provider<br>`urn:uuid:791b8d84-aee2-4278-b69e-348ab42b9a7b` | Implicit `owl:Thing` | TERM-003 · CQ-026 | External service and relevant sign-in configuration or authority. | GitHub as the external sign-in provider in Narys. | Better Auth performs the integration. A service merely issuing a credential need not supply identity for sign-in. |
| External account binding<br>`urn:uuid:d7df32dd-1204-495c-bd3c-3d7cd0f99db5` | Implicit `owl:Thing` | TERM-004 · CQ-026, CQ-027 | Local principal, provider account and account-linking context. | The account association underlying a lookup by local user and GitHub provider. | A provider configured for sign-in supplies no particular linked account by itself. |
| Application session<br>`urn:uuid:40284f7a-9c3a-41bd-af58-8c085a52530f` | Implicit `owl:Thing` | TERM-005 · CQ-026, CQ-027 | The owning application and the session context or identity it recognizes. | A Better Auth session retrieved for the application request. | A cookie or provider access token is an artifact. Its use does not make it an application session. |
| Request identity binding<br>`urn:uuid:29d578dd-8bf6-440f-b73d-f890a839f6a2` | Implicit `owl:Thing` | TERM-006 · CQ-026, CQ-027 | Request context and source-supported mechanism that associates it with the authenticated principal. | The per-request service uses session lookup on the request headers to obtain the local user. | A configured session store with its request-side use withheld leaves this binding unresolved. |

### Credentials and outbound use

| Class and IRI | Parent | Glossary | Identity in context | Example | Boundary example |
|---|---|---|---|---|---|
| Credential<br>`urn:uuid:1b61ca07-23ab-4a25-90fb-06ee33ec4ab5` | Implicit `owl:Thing` | TERM-007 · CQ-026, CQ-027, CQ-028 | Credential source or issuer, its designated representation or reference, and its supported purpose. | The app JWT presented for issuance, the resulting installation token, and the token used on behalf of the local user. | An installation ID names the installation. Actual token and signing-key values are outside the model. |
| Credential issuance<br>`urn:uuid:7545b84b-cb6f-4445-a6fc-d30cfa6f51c7` | Implicit `owl:Thing` | TERM-008 · CQ-028 | Issuer and issuance step in the selected code path and credential context. | The worker path can request an installation access token from GitHub. | Passing a returned token to a consumer is a use binding. A successful issuance event needs runtime evidence. |
| Credential use binding<br>`urn:uuid:1b394c25-dd22-4708-8c9f-4534c048761b` | Implicit `owl:Thing` | TERM-009 · CQ-026, CQ-027, CQ-028 | The credential source and particular consumer operation in a source-supported context. | The application supplies the installation-token provider to the repository reader. | A reference to a token provider with its consumer wiring withheld leaves that specific use unresolved. |

### Authorization

| Class and IRI | Parent | Glossary | Identity in context | Example | Boundary example |
|---|---|---|---|---|---|
| Authorization gate<br>`urn:uuid:62d517ba-dfa4-4dc4-8706-d5e821055e11` | Implicit `owl:Thing` | TERM-011 · CQ-027 | The check occurrence and applicable protected operation and resource context. | The workspace access check on the private read and configure paths. | Reading a session establishes an identity context. An unrelated input validation guard may decide validity only. |
| Protected operation<br>`urn:uuid:45209650-ad36-4733-ae59-92d6d8cffb41` | Implicit `owl:Thing` | TERM-012 · CQ-027 | The operation identity and the applicable authorization context. | Read a private workspace or configure its repository area. | A URL string alone does not establish a gated operation. HTTP registration belongs to the backend module. |
| Protected resource<br>`urn:uuid:ecd81bdc-aa11-481d-8708-b5f82fc73d90` | Implicit `owl:Thing` | TERM-013 · CQ-027 | The resource identity in the authority or application context of a selected check. | The requested workspace. The repository has a separate role as the resource of the additional GitHub check. | The name of a different workspace or repository cannot satisfy the selected access check. |
| Access role<br>`urn:uuid:4c8748e8-6741-42e5-bab8-e5b003732c0a` | Implicit `owl:Thing` | TERM-014 · CQ-027 | The role definition and the authorization scope in which it applies. | Viewer and maintainer as workspace access roles. | A same-named role in another access system or the result returned by an access gate. |
| Role assignment<br>`urn:uuid:b08c2f66-88e0-4821-a690-6697abe64f2f` | Implicit `owl:Thing` | TERM-015 · CQ-027 | The principal, authority, role and scope of an assignment. | The user-to-role association that the gate looks up by user and workspace. | A bootstrap branch can use the maintainer role as its effective role without a stored assignment. |
| Authorization condition<br>`urn:uuid:eb6a2b86-25de-4191-b8f5-14dfa1549c8b` | Implicit `owl:Thing` | TERM-016 · CQ-027 | The predicate occurrence within the applicable gate and decision path. | Session expiry, effective role check, or repository verification freshness for the selected operation. | A context value that the gate does not evaluate contributes no authorization condition. |

### Source evidence

| Class and IRI | Parent | Glossary | Identity in context | Example | Boundary example |
|---|---|---|---|---|---|
| Source revision<br>`urn:uuid:6ffdb784-c1e2-4c6d-bde8-1c647ed101d2` | Implicit `owl:Thing` | TERM-020 · CQ-026, CQ-027, CQ-028 | Repository identity and immutable revision identifier. | The Narys commit inspected for the sign-in, gate and worker paths. | A branch head can change between inspections. |
| Source span<br>`urn:uuid:33d3fd7d-c870-4af8-a8fd-0f11cc5e1e40` | Implicit `owl:Thing` | TERM-021 · CQ-026, CQ-027, CQ-028 | The repository revision, file location and cited range. | The source lines from the worker adapter configuration which support the credential use. | A file name or code excerpt without a locating revision and range. |

## Vocabulary for later steps

- Requested credential scope, requested permission, authorization outcome, and binding resolution retain their glossary terms. The model makes no class assertions for a repository restriction, a permission value, an allow or deny value, or an evidence state.
- Source revision and Source span retain their identifiers from the pinned backend release. The shared relation has source evidence is described in the [relationship contract](relationships.md).
- Provider labels and credential formats describe concrete examples. In Narys, the GitHub App JWT used to obtain a credential, the issued installation access token, and the user's OAuth token keep distinct identities and uses.
- The [relationship contract](relationships.md) defines how resource context, role assignment, session lookup, issuance, credential use, and gate application connect to their source evidence.

## Inferred hierarchy

CHECK-006 in the [development record](development.md#validation-history) reports the named subclass and equivalence comparison with HermiT output.
