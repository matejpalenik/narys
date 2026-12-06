# Canonical SIR backend implementation report

This historical report records the draft.3 SQLite baseline. Use the [PostgreSQL operations guide](../../docs/how-to/postgresql.md) for the current database. For the current draft.4 worker, findings contract, and acceptance evidence, see the [source-first implementation](../../docs/extraction/README.md) and its [progress record](https://github.com/matejpalenik/narys/blob/57d69f7b881cd81b4bb93add5c90f47ecee50ed2/docs/implementation/source-first-semantic-extraction/PROGRESS.md).

The production worker schedules canonical SIR revisions for onboarding and verified GitHub merge intervals. It uses one default hosted Codex session per revision. The application reads scenes, citations and comparisons through the canonical APIs. Local checks admitted and published partial structural models from the bank-account source and a pinned Narys checkout. An integration test replays hosted artifacts and provider outcomes to verify onboarding, head continuity, publication, and comparison.

The backend serves witnessed recursive scopes, an inventory-backed workspace index, invocation navigation, and pinned Files. The full source-derived golden journey remains open. See the [remaining acceptance gaps](#contract-and-implementation-gaps) for the differences between the admitted source replay and the approved fixtures.

## Verified inputs

The checkout contained the approved golden projection, inspector, and extraction packages. The golden journey's 18 input digests matched, including its source, SIR, schemas, mapping registry, and fixture dependencies. The SIR contract is `0.1.0-draft.3`. Projection and inspector use `0.1.0-draft.1`.

The federation release is `software-foundation-integration-draft` with SHA-256 `5a9f6c71a578a2af83e132c9845421e063c1a088f5967bba8136aa6028824357`. All 22 federation paths with declared SHA-256 pins matched after restoration. The restored Software ontology, Software relationship-integrity query, and authored and composed Next.js ontology files matched independently recorded digests. The restoration copied 73 absent files byte for byte from the approved Downloads archive. Existing modified ontology files and reference packages kept their working-tree contents. [Federation manifest](../ontology/federation.json) · [Golden journey manifest](../projection/golden/journey.json) · [Extraction verification](../../docs/extraction/validation-results.json)

The extraction artifacts use the same federation, core mapping, and extension-registry digests as the executable SIR. The ontology selection and coverage schemas use conditionals that trigger Ajv strict schema-authoring diagnostics. Draft 2020-12 positive and negative checks enforce the conditions. The authored schemas and pins retain their original bytes.

## Implemented architecture

```mermaid
flowchart LR
    Setup[Authorized workspace setup] --> Queue[Canonical revision jobs]
    GitHub[Verified branch landing and PR comparison endpoints] --> Queue
    Queue --> Git[Acquire pinned Git source and seal complete Files inventory]
    Git --> TS[Compile authorized TypeScript projects]
    TS --> Hosted[One default hosted Codex session]
    TS --> Reconcile[Reconcile typed proposals into the SIR draft]
    Hosted --> Validate[Verify provider receipt and typed artifacts]
    Validate --> Reconcile
    Reconcile --> Admit[Schema, graph, source and ontology admission]
    Admit --> Snapshot[Immutable SIR snapshot]
    Snapshot --> Store[SQLite transaction and workspace head]
    Access[Workspace authorization] --> Reads[Projection and inspector queries]
    Store --> Reads
    Store --> Compare[Compare admitted interval endpoints]
    Git --> Files[Read tracked tree at authorized revision]
    Compare --> Wire[Next.js workspace APIs]
    Reads --> Wire
    Files --> Wire
    Wire --> Canvas[Shared projection canvas]
    Reads --> Source[Pinned source excerpt from GitHub]
```

`SirDraft` owns the candidate graph and checks identity, references, control-flow ownership, coverage, provenance, source ranges, and the snapshot digest. `SirSnapshot` is the production admission result. `CanonicalIdentity` and `PinnedEvidence` own revision-specific identifiers and byte verification. `ExtractionRun` governs domain transitions from inventory through publication or historical retention. `SqliteSirJobs` records the job lease, submission intent, hosted receipt, and extraction outcome. `WorkspaceModelHead` enforces revision and generation transitions. The store seals the snapshot, advances the eligible head and finishes the job in a single transaction. `SirWorkspaceReads` resolves the authorized snapshot and server-issued scene before projection or inspection.

The TypeScript adapter selects compiler programs using the pinned `tsconfig.json` files, inherited settings, and project references available in the acquired source. It derives modules, declarations, declared inputs and outcomes, callable body occurrences, and supported control flow. Compiler-resolved signatures and input types can refer to declarations established in another pinned program. Invocation bindings have level `declared`. Control flow includes short-circuit guards, while loops, supported collection iteration, selection with fallthrough, invocation failures, await fulfillment and rejection, and exception boundaries. Cleanup preserves distinct pending completions and can replace a pending completion when cleanup itself throws. Unsupported constructs retain partial behavior coverage.

The semantic-model bounded context sits behind the existing workspace access and GitHub intake. `CanonicalAnalysisRunner` orchestrates acquisition, compilation, one hosted session, reconciliation, admission, and publication. `SirSemanticNaming` accepts selected evidence-backed descriptions. `SirSemanticBoundaries` allocates logical Software components and operations at checked class and callable anchors and derives their implementation links. The fact schema validates task-local grants and reconciliation preserves established facts during conflicts. Malformed artifacts are retained by digest for diagnosis. Verified terminal provider outcomes and malformed artifacts preserve the structural candidate with an explicit limitation, subject to all admission gates.

The runtime uses the configured default hosted environment with network access disabled. The application verifies the session, exact input fingerprint and retrieved artifact origins, paths and byte counts. The hosted environment still uses its default writable filesystem. The session can investigate the pinned authored federation. Jena runs the applicable dependency closure, including authored SHACL constraints and pinned instance-integrity queries. Specialist fact producers are still required to establish specialist knowledge. The original `canonical-analysis-runner.ts` and `managed-sir-session.ts` are available in Git at `13c08ea`. [Pinned ontology profiles](../../apps/worker/src/feature/semantic-model/infrastructure/ontology/pinned-ontology-release.ts)

Canonical records, associations, source spans, coverage and provenance are persisted under revision and snapshot identities. The desired workspace generation fences the active pointer. Pull request comparisons use the verified merge base and PR head. Branch publication uses the actual tracked-branch landing. A historical snapshot may participate in a comparison without advancing the head. [Canonical comparison intervals](https://github.com/matejpalenik/narys/blob/4e2da6da252470ffaba307c0e14216fa85a7284b/packages/shared/src/feature/workspace-publication/infrastructure/persistence/sqlite-comparison-intervals.ts)

## API handoff

| Method and path | Request | Successful response |
|---|---|---|
| `GET /api/workspaces/{workspaceId}/projection` | Existing authenticated workspace session and optional `snapshotId` | Default [ProjectionScene](../projection/contract/generated/projection-scene.schema.json) from the active or selected historical snapshot |
| `POST /api/workspaces/{workspaceId}/projection` | [ProjectionRequest](../projection/contract/generated/projection-request.schema.json) | [ProjectionScene](../projection/contract/generated/projection-scene.schema.json) |
| `POST /api/workspaces/{workspaceId}/inspector` | [InspectorRequest](../projection/inspector/schemas/inspector-request.schema.json) | [InspectorResponse](../projection/inspector/schemas/inspector-response.schema.json) |
| `GET /api/workspaces/{workspaceId}/files` | Optional `snapshotId`, `directory`, `search`, and `cursor` | Pinned Git revision, verified inventory ID, tracked entries, and a continuation when the result exceeds one page |
| `GET /api/workspaces/{workspaceId}/comparison` | Existing authenticated workspace session | Verified integration IDs and canonical before and after snapshot IDs with callable changes |

Use the existing authenticated workspace session and send the schema version in the projection and inspector request. The contextless projector supports record-anchored structure, capabilities, implementations, callable bodies, behaviour, behaviour-group membership, and referenced-target lookup. Route steps cite the canonical association or record that witnesses the step. Verified invocation bindings can supply a `follow-reference` action. When there is no unique initial capability or body, the default scene can open the pinned workspace index. To request that index directly, pass the verified inventory ID from Files with the same snapshot revision. The result includes canonical modules whose source paths belong to that inventory. Eligible inline expansions preserve the parent placement, assign each endpoint to one visible owner, and retain every incident transition in the visible or disclosed inventory. Large scopes use content-addressed member sets, and a continuation is signed for its workspace, pinned scope and request. Pass a scene selection, the same snapshot ID, and the returned scene ID to the inspector. Use the exact returned citation and evidence ID for a source request. Responses use `Cache-Control: private, no-store`.

Files uses the complete tracked Git inventory sealed before semantic scope selection. Browse a returned directory by its entry ID, or search under that directory across all tracked descendants. Use the last returned cursor with the same snapshot, directory and search. Supply the scene snapshot ID for the same revision in Components and Files. An initial workspace can request Files without a snapshot ID and the endpoint uses the commit accepted at setup until the first map is active. The endpoint returns unavailable until the verified inventory exists and rechecks access before returning it. Snapshots produced before inventory references were introduced may lack a Files page. [Files contract](../../apps/narys/src/feature/architecture/repository-files-contract.ts)

| HTTP status | Meaning |
|---|---|
| 202 | Initial canonical analysis is queued |
| 400 | The query did not satisfy the JSON transport contract |
| 404 | The authorized workspace, snapshot, scene, or evidence is unavailable |
| 409 | The initial canonical analysis failed |
| 422 | The query selected an unsupported or invalid scope, selection, or citation |

The save projection and inspector pairs show complete payloads. The live routes require IDs from a sealed production snapshot in the caller's workspace. The inspector rechecks access after obtaining pinned source and before returning it. Evidence from a dependency revision already present in an admitted snapshot requires a separate current grant for that origin. Storybook is a separate consumer of these contracts. [Save projection](../projection/contract/fixtures/save-await.scene.json) · [Inspector pairs](../projection/inspector/fixtures/inspector-cases.json)

## Legacy removal and clean SQLite baseline

The production migration directory contains two files. `0000_workspace.sql` creates Better Auth, workspace configuration and grants, repository access verification, GitHub deliveries, and branch scan and interval tables. `0001_canonical_semantic_model.sql` creates the canonical revision and snapshot records, provenance, coverage, derived indexes, projection request bindings, leases, and comparisons. A fresh database creates no legacy semantic tables.

The cutover removed the former workspace view route, selected-area and staged extraction jobs, the old semantic graph verifiers, publication writers and readers, and the old merge-map engine. The remaining old map types, renderer, test backend, migration archives, and model fixtures were removed. The two-migration production schema contains the canonical stores and job state. Production setup and GitHub intake lead to the canonical worker. Protected reads use the canonical projection, inspector, comparison, and Files routes.

The migration command checks the applied journal before writing. A fresh baseline requires an empty database. Canonical migration tests verify the two-entry journal, database and foreign-key integrity, absence of the old map tables, and rejection of an incompatible journal. The local drop command saves the previous database so it can be recovered with the corresponding historical application and schema. [Migration baseline](https://github.com/matejpalenik/narys/tree/4e2da6da252470ffaba307c0e14216fa85a7284b/packages/shared/src/feature/architecture/infrastructure/migrations/sqlite/) · [Migration test](../../apps/narys/tests/integration/migrations.test.ts)

The active Storybook catalog contains Architecture Canvas, Primitives, Components and Illustrations. Component Atlas reads the mapping registry and the same icon set as the app. The repository overview and partial-coverage stories render the application's shared workspace canvas and inspector using recorded canonical scene and evidence responses. The protected application uses the same components with its authorized API provider. [Shared workspace canvas](../ui/src/legacy/workspace/projection-canvas/WorkspaceCanvas.tsx) · [Retained workspace story](../../apps/storybook/src/NarysRepositoryExtraction.stories.tsx)

## Worker configuration

The worker requires the existing GitHub App installation settings, `OPENAI_API_KEY`, `NARYS_MODEL_NAME`, `NARYS_MANAGED_EXTRACTION_LIMIT_CENTS`, and the repository path in `NARYS_MANAGED_EXTRACTION_ROOT`. Set `NARYS_JENA_BIN` to the verified Apache Jena bin directory. Run `pnpm db:migrate` before starting the app and worker. The new job queue comes from `0001_canonical_semantic_model.sql`. Hosted behavior was exercised with replayed provider results. A live hosted run remains unverified.

## Extraction and publication evidence

| Input | Observation |
|---|---|
| [Bank-account fixture source](../ontology/software/fixtures/bank-account.ttl) | Exact projection checks cover all 22 golden scenes, including the 86-node, 89-edge executable-body stress scene. Inspector comparisons retain all 18 original responses and the independent source checks. Fixture identities and provenance are rejected by production admission. |
| [Bank-account TypeScript](executable/fixtures/bank-account.ts) | The scoped deterministic replay admitted and stored 462 records from a Git commit of the approved source bytes. It produced four switch cases and four checked cleanup completion paths. The save call keeps its written target and unresolved concrete binding. The production integration test verified the excerpt `this.repository.save(account)`. The snapshot has no asserted database effect. |
| Imported interface regression | The TypeScript compiler established the signature of a separate-file interface method. The canonical binding identifies its declaration. The test did not establish runtime dispatch. |
| Pinned compiler and cleanup regressions | Inherited path mappings resolve calls and declared input types across two pinned programs. Excluded files report a structural gap. Separately, a checked cleanup admits distinct return and throw completions through Software SHACL and relationship integrity. The retry test verifies that a caught throw resumes the enclosing loop only through its continue token. |
| Pinned Narys checkout | An offline run read 1,525 tracked files at commit `84f4d3eb95254e53902496a1d6b0a66125e66f71`. It derived 71,736 records, verified 34,098 source spans, passed canonical Software SHACL and relationship-integrity checks, then sealed and reloaded the snapshot in local SQLite. The run reported 1,114 callable bodies with partial behavior and 48 with complete behavior under the supported analysis. The run took about 119 seconds on the local machine, including admission, publication, and reload. |
| Scoped Narys replay with pinned compiler settings | The current offline replay used 306 files from the same commit under the configured `apps/narys` scope and root inputs. It derived 91,041 records, verified 38,995 source spans, passed Software SHACL and relationship integrity, and sealed and reloaded the snapshot in SQLite without changing its identity. Coverage reported 167 complete and 635 partial callable bodies. The run took 93.57 seconds through admission and reload. |
| Scoped Narys semantic grant | The production schema compiler processed 52,045 subjects, 812 trusted allocation slots and 38,995 evidence handles from that checkout. Its 1,054,508-byte schema validated a proposal against the exact slot and anchor in about 486 milliseconds. This check generated and validated the complete grant locally. |
| Managed transport with a mocked provider | The adapter uploaded a source bundle with a 501,234-byte source file, reused the matching session, and retrieved all 300,000 bytes of its largest output. The transport used the default OpenAI-hosted environment with network access disabled and one root turn. No live model call was made. |

The bank-account integration test observed a `CallSite` with a `WrittenCallTargetReference` of `this.repository.save`. The admitted projection placed the corresponding primary node in the selected behavior scope. The inspector returned this response excerpt. [Bank-account integration test](../../apps/narys/tests/integration/sir-ontology.test.ts)

```json
{
  "sourceStatus": "admitted",
  "section": "source",
  "data": {
    "status": "verified",
    "excerpt": "this.repository.save(account)"
  }
}
```

The full Narys run above exercised deterministic extraction, Jena admission, publication and reload against actual repository bytes. The browser journey used a small isolated fixture for permissions, source inspection and merge comparison. The golden navigation and inspector reference outputs were produced from authored fixture records with wider behavior coverage. [Fixture generation](executable/README.md#installation-and-verification) · [Golden journey](../projection/golden/journey.json)

## Contract and implementation gaps

- **Source-to-golden equivalence.** The fixture and source pipelines reproduce different representations today. Source reconstruction establishes the checked control-flow subset and still reports partial coverage, including iterator closing, binding failure, and unmodelled implicit JavaScript operations. Exact normalized reproduction of the full bank-account reference executable topology remains open.
- **Semantic and specialist facts.** Trusted Component and Operation allocation is source-backed. Reconciliation withholds rejected proposals and their dependent facts, preserves valid independent proposals, and retains existing structural values when they conflict. That behaviour covers the currently enabled Software proposals. Behaviour-group allocation and specialist fact and relationship producers remain open. Importing a profile for validation establishes no specialist software facts.
- **Context and origins.** Selected analysis contexts remain unsupported. The worker does not yet acquire independently authorized dependencies for new snapshots. The read service can enforce grants for dependency origins already present in a sealed snapshot.
- **Read and comparison completeness.** The comparison route exposes `[{ integrationId, comparison }]` and focuses on callable correspondence. Richer canonical fact changes and wired Git rename continuity remain open. Projection and inspector still materialize the snapshot from canonical rows. Repository-scale read latency has not been measured.
- **Transport.** The approved inspector schema limits source excerpts to 4,096 Unicode scalar values. Larger verified spans return `too-large`. The configured hosted environment uses its default writable mounts. Approved wire versions and reference digests are unchanged.
- **Live evaluation.** The recorded Promptfoo Bank-account case passed from an admitted source-derived snapshot. The Next.js and Narys specialist datasets and live hosted extraction remain unverified. [Promptfoo configuration](../../apps/evals/legacy/extraction/)

## Limits and release gates

| Area | Effective restriction | Classification |
|---|---|---|
| Repository acquisition | Exact Git revision, regular tracked source files with representable paths, operator-configured `narys.toml`, and `.narysignore`. A missing selected blob fails the run. | Source identity, scope, and evidence requirements |
| Extraction | Deterministic support covers TypeScript and selected behavior. The previous arbitrary file truncation and proposal ceilings are absent from the active path. Regressions covered source beyond 400 KB, 300 proposals, 1,100 trusted handles, and 32 evidence handles per proposal. | Initial language scope. More TypeScript constructs and specialist derivations remain open |
| Hosted transport | One session per revision, a configured spend limit, default hosted sandbox, allowlisted output paths, and complete byte-count checks. The provider owns file, archive, sandbox, and model limits. The temporary input upload expires after one hour. | Session and spend policy, plus provider constraints |
| Publication and discovery | Ten-minute analysis lease, five-second polling after deferral, and a 30-second recovery window for unresolved submission intent. Verified history follows first parents and detects missing or cyclic predecessor data. Pull attribution has a retry cursor. | Operational fencing and provider recovery. Renewable long-running acquisition remains open |
| Projection and inspection | The initial display requests 24 primary nodes, 48 total nodes and 80 edges. Draft schema bounds include inline record lists of 256, inspector pages of 64, and source excerpts of 4,096 scalar values. | Presentation budgets. Extraction and persistence use their own contracts |
| Traversal | The read service loads the canonical graph before projecting. SQLite indexes records, relationships and evidence. | Whole-graph reads remain to be replaced with bounded queries justified by the projection and inspector contracts |

## Verification commands

| Check | Command and outcome |
|---|---|
| Fresh database | `pnpm db:migrate` ran twice against a disposable database. SQLite reported two entries in the journal, `integrity_check = ok`, no foreign-key errors, and no legacy extraction or StartingMap tables. The development database was left in place during this verification. |
| Historical schema parity | During the migration consolidation, the fresh database and the historical cutover replay matched in 93 named objects, including table columns and keys, indexes, and trigger definitions. |
| SIR integrity and runtime mapping | The SIR input and runtime mapping checks passed at the recorded baseline |
| Golden reference and inspector | `node packages/projection/golden/src/verify-journey.ts` passed 25 checks and 20 navigation transitions. `node packages/projection/inspector/tests/verify.ts` passed 26 checks |
| Golden and inspector schema checks | `node packages/projection/golden/src/verify-schemas.ts` passed 82 validations and `node packages/projection/inspector/tests/schema.ts` passed 52 cases with application Ajv on the module path. |
| Domain, application, structural extraction, and comparison unit tests | `pnpm test` passed 119 active tests after removal of legacy suites. |
| Engineering checks | `pnpm typecheck`, `pnpm lint`, `pnpm check:boundaries`, and `pnpm format:check` passed |
| Ontology modules | The pinned release previously passed 368 stage-seven checks across 10 modules. The current integration suite ran Software SHACL and relationship integrity on real source-backed candidates and verified the authored Backend profile and dependency closure through the production Jena adapter. |
| Application build | `pnpm --filter @narys/app exec next build --webpack` completed with projection, inspector, and comparison routes |
| Browser | `pnpm --filter @narys/app exec playwright test` passed both Chromium cases against a disposable migrated database. The canonical journey covered setup, private inspection and source, Files before and after the merge, and rejection of the same source citation after access revocation. |
| Full application integration | With `NARYS_JENA_BIN` and `NARYS_SIR_ONTOLOGY_DIR` set, `pnpm --filter @narys/app exec vitest run tests/integration --maxWorkers=1` passed 30 active tests. The canonical worker tests exercise source-backed admission, malformed artifact recovery, lease fencing, transactional rollback, and distinct PR and branch endpoints. |
| Storybook | From the [Storybook package](../../apps/storybook/), `npm run typecheck` and `npm run build-storybook` passed. `npm run test:storybook -- --maxWorkers=2` passed 262 tests, including the retained canvas interactions and Component Atlas coverage in desktop and narrow Chromium. The live index matched the static build's 129 entries. |
| Promptfoo | `npx --yes promptfoo@0.127.0 eval --config evals/extraction/promptfooconfig.yaml --filter-first-n 1 --no-cache --no-share` passed the recorded Bank-account check against the admitted source replay. No live evaluation ran. |

## Changed areas

- [Worker semantic model](../../apps/worker/src/feature/semantic-model/), [production semantic model](src/) and [workspace publication](../shared/src/feature/workspace-publication/), and the [workspace API](../../apps/narys/src/app/api/workspaces/) contain the new implementation.
- [Workspace runtime](../../apps/narys/src/feature/architecture/infrastructure/runtime/workspace-runtime.ts), the SQLite migration, the existing database connection, and the GitHub reader supply the integration points.
- [Extraction skill](../../.agents/skills/extract-semantic-model/SKILL.md) and its runtime reference use the caller's exact authorization schemas without the draft numerical quotas.
- [Promptfoo extraction evaluation](../../apps/evals/legacy/extraction/) preserves the historical configurations and links to the current harness.
- [Unit tests](../../apps/narys/tests/unit/) and [integration tests](../../apps/narys/tests/integration/) cover the new backend. [Runtime map generation](executable/src/generate-admission-mapping.ts) derives application assets from the pinned contract.
- [Software](../ontology/software/) and [Next.js](../ontology/nextjs_app_router/) contain the restored canonical files.
