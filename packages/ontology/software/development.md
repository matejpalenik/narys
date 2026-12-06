# Ontology development record — software

- Ontology slug: `software`
- Working directory: `packages/ontology/software/`
- Release: `0.1.0-draft.3` (integrated foundation)
- Current review: Step 7 — reference instances and validation. Steps 1–6 approved in discussion; reuse transfers applied. Existing fixture retained; full release validation pending.
- Owner: Narys product owner approves scope and ontology contracts.

## Current checkpoints

| Step | State | Review artifact |
|---|---|---|
| 1 — Domain and scope | Approved | This record; CQ-037–CQ-042 |
| 2 — Reuse | Approved; migration applied | [Reuse map](reuse-map.tsv), [federation integration](#federation-integration) |
| 3 — Terms | Approved | `glossary.md` |
| 4 — Classes | Approved | `taxonomy.md`, `ontology.ttl` |
| 5 — Properties | Approved | `relationships.md`, `ontology.ttl` |
| 6 — Facets | Approved with amendments; local checks only | `constraints.md`, `shapes.ttl`, integrity query |
| 7 — Instances | Reference fixture; local checks | `instances.md`, fixtures, CQ assertions |

## Step 1 — Determine domain and scope

| Field | Scope |
|---|---|
| Domain | Source-defined software at a pinned repository revision, from system/application boundaries to callables, executable occurrences and their contracts. |
| Purpose | Enable an engineer to recursively inspect software composition and behavior; establish a common vocabulary for independent extraction and deterministic canvas projections. |
| Users | Engineers, extraction agents, validators, projection engine. |
| In scope | Source modules and declarations; logical components where evidence supports their boundaries; callable bodies; structured control flow; invocation and target resolution; operation contracts; role/effect claims; source provenance and explicit gaps. |
| Out of scope | Exhaustive AST representation; complete language operational semantics; runtime executions, values or deployments inferred from source; interprocedural path feasibility, concurrency scheduling, exhaustive dataflow; general-purpose infrastructure inventory; storage/API schema; rendering/layout. |
| Extension rule | Protocol, technology, database, authentication and background-work modules retain their domain-specific knowledge; specialize or link core concepts rather than duplicate identities. |

The scope is source-grounded, not a claim that all software is imperative or all operations are methods. Declarative, reactive, concurrent and dataflow behavior needs separate representative coverage before general claims about it can be approved.

### Competency questions

IDs continue the numbering observed in the supplied archive; check for collisions with the current repo before approving them.

| ID | Question | Required result in initial fixture |
|---|---|---|
| CQ-037 | What constitutes this software element and what implements an operation? | Source class, callable, operation, callable body and nested invocation retain distinct identities. |
| CQ-038 | What structured behavior and local control transfer does a callable contain? | Collection iteration, multi-way selection, distinct continue-to-loop and break-to-switch-join transitions. |
| CQ-039 | How do exception handlers and cleanup affect completion? | Retry continuation enters `finally` and resumes at the retry test with the same pending completion context. Return and rethrow have separate contexts. |
| CQ-040 | What does an action accomplish and what effect is established? | Inferred persistence role on `save` does not assert a concrete implementation binding or write effect. |
| CQ-041 | What remains visible when analysis or target resolution is incomplete? | Source call site and written reference remain; unresolved target and incomplete flow are explicit. |
| CQ-042 | Can a higher-level explanation be projected without replacing executable structure? | A behavior group references load and existence-check occurrences; their original containment remains unchanged. |

The six competency ASK probes and five golden assertions check a manually constructed fixture, not comprehensive extraction accuracy. An additional Flask foundation fixture is deferred by product-owner direction.

## Step 2 — Consider reuse

Use the existing UUIDs and definitions for generic classes/properties from `backend` and `nextjs_app_router`. See `reuse-map.tsv` for the precise transfer list. Shared evidence identifiers in `auth`, `background_work_and_events` and `frontend` stay unchanged. Do not equate concepts by matching labels: the SQL guard and software control-flow guard differ, as do the two Trigger classes. Existing selected behavior paths remain ordered traces, not a cyclic CFG. See the [federation integration record](#federation-integration).

Do not infer ownership of a type or property from its current file location alone. New definitions are proposed only where existing definitions cannot meet a competency question or enforce the core distinctions. Generic module reference definitions keep their existing static import/re-export scope.

## Step 3 — Enumerate important terms

See `glossary.md`. Distinguish structural elements, executable occurrences, contracts, interpretation, and evidence. A controlled role vocabulary classifies subjects without multiplying their identities. An interpreted behavior group is not an executable region. Evidence and binding records are not visible software components by default.

## Step 4 — Define classes and hierarchy

See `taxonomy.md` and `ontology.ttl`. Reuse `Callable`, `Call site`, `Guard condition`, `Behavior path` and other neutral terms. Add new generic types for structural decomposition, executable regions/actions, control points/transitions, semantic role/effect claims, and gaps. `Call site` is the canonical invocation occurrence. `Operation` is a source-described available behavior or entry contract, not synonymous with a callable. A source module is distinct from a logical component or an application. Avoid global disjointness and OWL keys until the semantics and representative instances support them. The projection contract may choose a single representation for a multi-typed subject without changing its ontology types.

## Step 5 — Define properties

See `relationships.md`. Explicitly distinguish structural composition, executable containment, source order, control-flow transitions, contracts, dependencies, semantic interpretation and evidence. The graph can carry multiple parallel transitions with different guard/completion contexts. Source order is not execution order. A resolved target is a qualified binding, not a name-based inference. A behavior path remains a selected source-supported trace; different segments may refer to the same call site.

## Step 6 — Define facets

See `constraints.md`, `shapes.ttl` and `queries/relationship-integrity-violations.rq`. Preserve partial evidence and explicit unknowns. Keep source-occurrence containment acyclic, but permit loops in control flow. New containment and owner constraints apply when the new representation is populated; do not require a body or flow owner on every legacy callable or call site. Source validation and full reasoning still required.

## Step 7 — Create instances and verify

See `instances.md` and `validation-report.md`. The initial fixture is the supplied bank account TypeScript snippet, pinned by SHA-256. It is a hand-authored partial reference model, not an extraction result or an executable application. Expand validation before approving the ontology: a direct and layered implementation (reuse existing Flask/Fastify), a short-circuit expression, a no-default and fallthrough switch, nested cleanup that overrides a pending completion, an unresolved callback, a React/browser action, a SQL transaction and a background worker. Keep this as a finite review corpus, not an attempt to support all languages at once.

## Source register

| Source | Use |
|---|---|
| User-supplied `ontology.zip`: `backend/ontology.ttl`, `backend/shapes.ttl`, `backend/constraints.md`, `backend/development.md` | Generic vocabulary, trace rules, validation method. |
| `frontend/ontology.ttl`, `frontend/development.md` | Shared backend terms and standalone validation convention. |
| `nextjs_app_router/ontology.ttl`, `nextjs_app_router/taxonomy.md` | Generic source-module identity and static reference resolution. |
| `sql_database/ontology.ttl`, `sql_database/relationships.md`, `auth/ontology.ttl`, `background_work_and_events/ontology.ttl` | Distinct domain concepts, guard differences and shared evidence. |
| All three bridge `ontology.ttl` and `schema-dependencies.sha256` files | Qualified cross-module semantics and pinned dependency model. |
| User-supplied bank account application service snippet | Initial fixture, reproduced in `fixtures/bank-account.ts`. |

Methodology follows the seven-step structure already recorded by the existing Narys ontology work and its reference to Noy and McGuinness. The user approved the scope, vocabulary, taxonomy, relationship rules and constraint amendments in the design conversation. No production validation or federation migration is claimed.

## Federation integration

All reuse-map declarations now have a single owning module (`software`). The approved core class/property vocabulary is unchanged. The nine specialist/bridge modules use pinned local composition. See [current validation](../federation-validation.md).


### Module constraint ownership amendment

Generic module rules are owned by `software`. See [module constraint validation](../module-constraint-validation.md) for the validation-profile split, synthetic fixture results and outstanding release gates. This is a validation-layer amendment; OWL definitions and ontology term identifiers are unchanged.
