# Auth datatypes, cardinality, and validation rules

> **Software federation update:** This document retains the previous reviewed domain contract and historical references. The current formal definitions are in `ontology.ttl`, with shared terms owned by [software](../software/README.md) and supplied by `composed.ttl`. See [integration notes](software-integration.md) for the applied changes; where a historical ownership or hierarchy statement conflicts, the integration notes and current formal schema take precedence.


**Status** — Step 6 candidate for CQ-026 through CQ-028. The [OWL model](ontology.ttl) provides the property IRIs and endpoint meanings. [SHACL Core](shapes.ttl) defines validation for the asserted auth project slice and the participant and evidence records it cites. The [relationship contract](relationships.md) defines source admission and projection.

**Validation artifacts** — OWL `0.1.0-draft.3`, version IRI `urn:uuid:36fac54a-f48c-4ece-b23d-0993ba49cd1d`. Shapes SHA-256 `ce3cbdb7d3b394ed1a6a274a86416691b50a7a6446ede7c4a07252cd8f6bba26`.

## Binding resolution

| Record | Always required | Required for `resolved` | Allowed for `unresolved` |
|---|---|---|---|
| Request identity binding | One pinned binding site, at least one pinned evidence link, and one explicit status | One application session and one request principal established for this occurrence | Retain either independently supported link. At least one of the two links is absent. |
| Credential use binding | One pinned binding site, at least one pinned evidence link, and one explicit status | One supplied credential and one pinned consumer target span for this occurrence | Retain the written consumer reference and any independently supported links. At least one of the credential or consumer target links is absent. |

A record that has a binding site or resolution status must have exactly one of the two binding types. If the site itself is unknown, keep supported configuration or issuance records independently. A resolved credential use can leave its principal attribution open. The written consumer reference is optional on either state. It names a source reference and cannot satisfy the pinned target requirement.

Validate endpoint types before reasoning adds inferred types. A named node must have its approved type or a named subtype supported by the schema. Publication and query projections use the explicit `resolved` state of a validated binding. For a credential edge they also follow the pinned consumer source. A valid partial binding remains available for source inspection. Unknown is represented by absent links and explicit unresolved binding status where a site is known. Missing or contradictory status is invalid. No default status is inferred.

## Other validation rules

- An authorization outcome is `allow` or `deny` for a supported branch. A declared outcome requires a protected operation, protected resource, and at least one condition. A recorded reason requires an outcome. Preserve a gate or predicate without a terminal outcome when the available evidence is incomplete.
- A gate claiming to evaluate a role assignment must cite the same protected resource as the assignment scope. A lookup or wrong-workspace assignment can stay visible independently. A bootstrap path can use an effective role without a stored assignment.
- A source span has one immutable repository revision reference, path, start line and end line. Lines are positive integers, with start less than or equal to end. A revision has one repository identifier and one revision identifier. Source spans may be shared. SHACL checks structure. Source review confirms that a revision is immutable, that a file range exists, and that it supports the claim.
- The graph can reuse a source site under distinct operation contexts. Preserve the subject, path or branch, authority and pinned revision as appropriate when generating stable occurrence IDs. Choose a site IRI per occurrence and avoid using text equality as identity evidence. OWL adds no keys, equality, functional properties or logical cardinality constraints. Structural uniqueness within a record is a SHACL rule.

## Property facets

Counts below apply within a selected asserted record. A count of `0..1` allows unknown information. The binding and decision rules above add conditional counts. For node-valued properties the target is an IRI with the indicated class. Values are descriptions and source references. Credential contents and secrets are outside the graph.

| Property | Record | Value | Base count |
|---|---|---|---|
| uses authentication provider | Sign-in path | Named Authentication provider | 0..1 |
| can establish application session | Sign-in path | Named Application session | 0..1 |
| has external account provider | External account binding | Named Authentication provider | 0..1 |
| has local account principal | External account binding | Named Principal | 0..1 |
| uses application session | Request identity binding | Named Application session | 0..1 |
| identifies request principal | Request identity binding | Named Principal | 0..1 |
| uses external account binding | Credential use binding | Named External account binding | 0..1 |
| authenticates issuance with | Credential issuance | Named Credential | 0..many |
| can issue credential | Credential issuance | Named Credential | 0..many |
| requests credential for principal | Credential issuance | Named Principal | 0..1 |
| supplies credential | Credential use binding | Named Credential | 0..1 |
| acts under principal | Credential use binding | Named Principal | 0..1 |
| has binding site | Either binding class | Named Source span | 1 |
| guards operation | Authorization gate | Named Protected operation | 0..1 |
| guards resource | Authorization gate | Named Protected resource | 0..1 |
| evaluates request identity | Authorization gate | Named Request identity binding | 0..1 |
| evaluates condition | Authorization gate | Named Authorization condition | 0..many |
| evaluates role assignment | Authorization gate | Named Role assignment | 0..1 |
| uses effective role | Authorization gate | Named Access role | 0..1 |
| assigns role | Role assignment | Named Access role | 0..1 |
| assigns role to principal | Role assignment | Named Principal | 0..1 |
| scopes role assignment to | Role assignment | Named Protected resource | 0..1 |
| checks resource | Authorization condition | Named Protected resource | 0..1 |
| uses verification credential binding | Authorization condition | Named Credential use binding | 0..1 |
| has source evidence | Evidenced element | Named Source span | 0..many |
| is at source revision | Source span | Named Source revision | 1 |
| has credential consumer source | Credential use binding | Named Source span | 0..1 |
| has sign-in protocol | Sign-in path | Nonblank `xsd:string` | 0..1 |
| has auth integration reference | Sign-in path | Nonblank `xsd:string` | 0..1 |
| has session storage reference | Application session | Nonblank `xsd:string` | 0..1 |
| has external account reference | External account binding | Nonblank `xsd:string` | 0..1 |
| has credential kind | Credential | Nonblank `xsd:string` | 0..1 |
| has requested credential scope | Credential issuance | Nonblank `xsd:string` | 0..many |
| has credential consumer reference | Credential use binding | Nonblank `xsd:string` | 0..1 |
| has binding resolution | Either binding class | `xsd:string` · `resolved` or `unresolved` | 1 |
| has requested permission | Authorization gate | Nonblank `xsd:string` | 0..1 |
| has condition description | Authorization condition | Nonblank `xsd:string` | 0..1 |
| has authorization outcome | Authorization gate | `xsd:string` · `allow` or `deny` | 0..1 |
| has authorization reason | Authorization gate | Nonblank `xsd:string` | 0..1 |
| has repository identifier | Source revision | Nonblank `xsd:string` | 1 |
| has revision identifier | Source revision | Nonblank `xsd:string` | 1 |
| has source path | Source span | Nonblank `xsd:string` | 1 |
| has start line | Source span | Positive `xsd:integer` | 1 |
| has end line | Source span | Positive `xsd:integer` | 1 |

Evidenced occurrences require at least one **has source evidence** link. This applies to sign-in paths, external account bindings, application sessions, both binding types, credential issuance, authorization gates and conditions, and role assignments. Evidence can cover several sides of a claim. A span for a declared field cannot establish another unsupported relationship.

## Verification plan

The Step 6 [manifest](validation.json) runs a conforming graph with resolved and partial records, and a deliberately invalid graph with focused SHACL report checks. These are authored structural probes. The full source-derived competency cases and automated extraction checks have separate scope. SHACL validates the presence and structure of evidence, while a source checker or reviewer decides whether each cited target and participant actually resolves.
