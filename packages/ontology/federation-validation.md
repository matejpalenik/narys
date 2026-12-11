# Federation validation — integrated software foundation

> Baseline report for the initial integrated federation. For the later module-constraint ownership amendment and delta validation, see [module constraint validation](module-constraint-validation.md).

**Status: integrated working draft; scoped local regression checks passed. Formal release gates remain open.**

The authored foundation is `software` version `0.1.0-draft.3`. All nine prior ontology modules are migrated. Auth is `0.1.0-draft.4`; all other modules are `0.1.0-draft.3`. The new version IRIs and byte digests are recorded in `federation.json`. The original approved snapshots and fixtures were preserved byte-for-byte; no new Flask foundation fixture was added.

## Executed checks

| Check | Result |
|---|---|
| Authored schemas and generated compositions | 10/10 modules; 9 generated compositions parsed; exact dependency union verified (dependency headers excluded). |
| Unique authored definition ownership | 48 transferred term identifiers retained in software; 86 duplicate/moved declarations removed; 474 distinct named classes/properties in the federation, each with one owner. |
| Referenced schema and shape terms | No unresolved UUID references in any active composition or active shape graph (named semantic-role individuals included). |
| Dependency digest pins | All verified. |
| Existing competency assertions | 103/103 match the expected answer and the original schema baseline. |
| Software competency and golden assertions | 11/11 pass. |
| Software graph integrity | Zero positive violations; all 4 original negative rules and all 5 isolated new negative rules detected. |
| Local shape predicate checks | 51/51 expected-positive fixtures without detected violations; 10/10 expected-negative fixtures with detected violations. This is a limited independent check, not full SHACL validation. |
| New optional cross-domain link checks | 9/9 positive isolated schema probes; 27/27 deliberately invalid domain/range/evidence mutations detected by the new shape predicates. |
| Legacy fixtures, queries and historical reports | 2495 files checked byte-for-byte unchanged (142 fixture files, 105 query files, 2248 historical report files). |

## Per-module regression results

| Module | Manifest fixtures | ASK assertions passed | Local positive / negative shape checks |
|---|---:|---:|---:|
| `software` | 2 | 11/11 | 1/1 positive; 1/1 negative |
| `backend` | 7 | 12/12 | 6/6 positive; 1/1 negative |
| `frontend` | 6 | 11/11 | 5/5 positive; 1/1 negative |
| `sql_database` | 7 | 18/18 | 6/6 positive; 1/1 negative |
| `auth` | 6 | 17/17 | 5/5 positive; 1/1 negative |
| `background_work_and_events` | 7 | 16/16 | 6/6 positive; 1/1 negative |
| `nextjs_app_router` | 7 | 10/10 | 6/6 positive; 1/1 negative |
| `backend_sql_bridge` | 6 | 7/7 | 5/5 positive; 1/1 negative |
| `frontend_backend_bridge` | 8 | 6/6 | 7/7 positive; 1/1 negative |
| `auth_backend_bridge` | 5 | 6/6 | 4/4 positive; 1/1 negative |

## Validation limits

- RDFLib was used for parsing, graph-isomorphism checks, dependency resolution, SPARQL ASK/SELECT and local shape-predicate evaluation. The independent shape check covered the local predicates exercised by the manifest fixtures, with subclass traversal; it did **not** evaluate SHACL SPARQL constraints or produce a standards-compliant SHACL validation report. An expected-negative fixture may contain additional violations that this limited check does not evaluate.
- OWL 2 DL profile validation, HermiT coherence and full standards-compliant SHACL validation were not executed. The repository's ROBOT/HermiT validation tooling was not included in the archive and a SHACL engine could not be installed in this environment. The existing violation-query expectations against actual SHACL reports are therefore unverified.
- Compatibility manifests preserve the old local specialist shape profiles. Canonical extraction must apply software shapes plus selected specialist shapes and integrity queries; old fixtures are not presumed to satisfy the stronger canonical profile. In particular older frontend call sites may omit written call-target references, and older SQL facts may not have common source spans. Enrich from pinned evidence; do not make up missing facts.
- The new optional domain links were exercised with isolated synthetic schema probes, not verified cross-domain source extraction. Their application to real source is a follow-on extraction/evaluation task.
- The bank-account fixture has scoped statement-level coverage; the previous AST inventory and source-span verification results are retained. The complete language semantics, data flow, interprocedural effects and path feasibility are not proved.
- The existing original validation reports are historical and do not certify the new schema versions. Run the existing ontology release validator on the updated manifests, including the actual expected-negative report queries, before approving the new snapshots.

## Reproduction

Use `federation.json` to select the authored module dependency closure. The existing `validation.json` in each dependent module now points to the generated `composed.ttl` instead of a historical snapshot. Verify the dependency hashes, then run each manifest with the project's normal ontology validator. Run `software/reference-validation.json` separately for the software integrity/negative and golden checks. The recorded local query results are in `federation-validation-results.json`; the limited shape results are in `federation-local-shape-checks.json`.
