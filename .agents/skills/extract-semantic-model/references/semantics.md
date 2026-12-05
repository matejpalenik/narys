# Semantic extraction rules

## Use the registered federation

Use the exact module IDs, definitions, property IRIs, record kinds, facet kinds and associations from the caller's pinned artifacts. The following applicability guide is advisory; the actual definitions and extraction rules govern each claim.

| Module | Investigate when source indicates |
|---|---|
| `software` | Always applicable; structure, behaviour, contracts, references and evidence |
| `backend` | Exposed HTTP applications or operations |
| `frontend` | Browser user interfaces, actions and requests |
| `sql_database` | Relational schema, database access or SQL effects |
| `auth` | Authentication, identity or authorization |
| `background_work_and_events` | Asynchronous work, events, dispatch or processing |
| `nextjs_app_router` | App Router-specific files, routing or client/server context |
| `backend_sql_bridge` | Backend behaviour has potential relational persistence effects |
| `frontend_backend_bridge` | Frontend requests may resolve to backend operations |
| `auth_backend_bridge` | Authentication or authorization participates in backend behaviour |

Select a bridge when its domain interaction warrants investigation, not merely because its two dependencies are applicable. Do not assert the bridge relationship until the relevant endpoints, binding and qualifications are supported. Verify configuration and implementation, not just package declarations. Record uncertainty when the applicable scope or wiring cannot be checked.

## Naming and abstraction

Name significant components with consistent, domain-oriented language. Use short phrases such as `Process bank account`, `Withdraw funds`, `Retry account processing`. Retain the actual callable signature or written expression separately. Do not use implementation names alone as proof of effect. Avoid replacing a known domain term with inconsistent synonyms across tasks.

Propose a logical component only when its responsibility and source-backed boundary are meaningful, the task permits the record and membership facts, and its identity anchor is appropriate. Distinguish a logical boundary from lexical containment. Propose a behaviour group only for supported related occurrences in its applicable scope; a group does not introduce an executable declaration or a control-flow edge. Preserve member identity and source order. The projection engine, not the agent, decides whether folding a group is safe.

## Evidence and claim strength

| Source observation | Permitted interpretation | Not justified by the observation alone |
|---|---|---|
| `while (attempt < maxAttempts)` and guarded retry in catch | Inferred retry responsibility, when the relevant conditions are inspected | Every failure is retried or a runtime success is observed |
| `account.withdraw(operation.amount)` | Withdraw funds; invocation purpose | Transfer funds to a different account |
| `await this.repository.save(account)` | Inferred persistence responsibility | Concrete runtime repository target, database write, table or transaction |
| HTTP route registration with a resolved handler | Source-defined HTTP capability and supported binding | A deployed or successfully executed request |
| SQL statement and established target resolution | Supported possible effect, with relevant context and qualifications | An observed row mutation or a guaranteed write on all paths |

Use semantic claim records and applicable claim-basis values as registered in the ontology. Distinguish source evidence integrity from correctness of its interpretation. For declarations, bindings, guards, runtime-like findings or effects, consult the module's actual constraints and source investigation requirements. Keep missing or ambiguous dependencies unresolved. Use specialist qualified findings only when all required participants and evidence are available.

The draft.3 extraction contract explicitly disallows proposing generic `EffectClaim` records and trusted source records (`SourceRevision`, `SourceSpan`). Do not work around the restriction through a free-text assertion, invented predicate or fabricated specialist type. Specialist effect findings remain subject to the registered types, permissions, source checks and SHACL constraints. Runtime-scenario-only record kinds are not available for static extraction.

## Fact proposal discipline

The actual example at `docs/sir/executable/generated/extraction-task.example.json` authorizes an existing `Operation`, an existing `OperationInput`, two HTTP facets, a method predicate and an HTTP-input association. Its companion `extraction-batch.example.json` attaches those facets, asserts `POST` and connects the input. This is a fragment of a candidate model, not a complete admitted HTTP operation. Reuse the actual schemas and trusted handles instead of copying the example's task ID or UUIDs into an unrelated run.

Do not propose facts about unsupported schema terms, presentation kinds, layout, React Flow nodes or arbitrary edges. Do not duplicate inherited generic associations when their specialist association already establishes the same fact under the contract. Do not claim that a task's declared completion establishes repository-wide completeness. Review every proposed fact for source support and report missing knowledge rather than invent it.
