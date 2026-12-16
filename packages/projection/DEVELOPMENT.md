# Develop and verify a projection

The projection engine turns a verified Source Intermediate Representation (SIR) into an architecture, behavior, or membership view. The workspace authorizes the exact seal and its source origins. The next canvas will use the resulting nodes, relationships and navigation actions. The inspector binds an evidence request to one issued result and its exact selection. [Architecture](../../ARCHITECTURE.md#projection-engine-target) · [Projection specification](https://github.com/matejpalenik/narys/blob/f3d9f34d5fd19379c7978f4c8a8857849a4cc5e9/SPEC.md#10-scoped-semantic-projection-amendment)

## Reproduce a scene offline

From the repository root, install the locked dependencies and run the projection checks.

```sh
pnpm install --frozen-lockfile
pnpm --filter @narys/projection test
pnpm --filter @narys/app exec vitest run tests/unit/taskboard-current-fixture.test.ts tests/unit/scoped-relationship-premises.test.ts tests/unit/sir-workflow-binding.test.ts
pnpm --filter @narys/app exec vitest run tests/unit/scoped-backend-sql.test.ts
pnpm --filter @narys/app exec vitest run tests/unit/scoped-handler-relationships.test.ts
```

The package checks include the Bank Account reference scenes. The pinned TaskBoard tests use six [fixture source files](../../apps/storybook/fixtures/taskboard/src). These checks run without a model API. Run `pnpm --filter @narys/storybook verify:taskboard` to exercise the route handlers and compare the engine results with the saved journey. The TaskBoard tests compare complete and scoped inputs through the same engine. The fixture identity is separate from the production admission identity. [Reference package](README.md) · [TaskBoard SIR and expected results](../../apps/storybook/fixtures/taskboard)

For a new reference case, first record the exact input files and independently identify the expected binding, relevant qualifiers, and byte intervals. Mark absent evidence and forbidden edges explicitly. Validate the SIR and source before replay. Use the existing in-memory reader for fixture verification. Use the isolated, restricted PostgreSQL harness for independent production-shaped inputs. [Evaluation methodology](../../apps/evals/docs/METHODOLOGY.md) · [PostgreSQL operations](../../docs/how-to/postgresql.md)

## Follow a request to source

An application architecture request supplies one admitted snapshot, an anchor, a lens, a perspective, the supported context, a route, and a view budget. The route witnesses each placement step. A view can include multiple placements of one canonical record when each has separate support.

1. A maintainer opens a source module and follows a named re-export. The record identifies the written reference, the resolved module, and the next step in the canonical chain.
2. The scoped reader gathers those exact records, relevant associations, and applicable assertion support from the sealed view. The projector preserves the chain's order and distinguishes a written name from an established target.
3. Use the exact result handle, `sceneId`, selected element, and citation to open evidence. Select one evidence ID from that citation and request its source. The inspector verifies the committed excerpt or refetches the pinned file and checks the full-file digest and byte interval.
4. For a comparison side, send the same `pairId` and `side` to projection and inspector requests. The server verifies both sides' seals and required origins before disclosure. An inspector handle from a comparison is usable only with that pair and side.

The comparison confirms a relationship addition or removal when the opposite scope establishes that one of its endpoints is absent. Unmatched endpoints with incomplete coverage remain undetermined. Retained pairs keep their original comparison policy. [Comparison engine](../semantic-model/src/domain/architecture-comparison.ts)

The scoped reader finds calls by their canonical caller. The invocation rule needs an established lexical placement and an applicable binding before it emits a relationship. A call recorded without that support appears as an unresolved disclosure. [Invocation rule](src/projection-relations.ts#L162) · [Caller index](../../packages/shared/src/feature/architecture/infrastructure/migrations/postgresql/0012_scoped_callers.sql)

A backend write needs a mounted operation, selected implementation, and source evidence for the exact SQL effect, allocation, and declaration. Opening the operation or table retrieves the same claim. A same-named table in another allocation leaves the target unresolved. [Write rule](src/projection-backend-writes.ts) · [Fastify and Flask fixture checks](../../apps/narys/tests/unit/scoped-backend-sql.test.ts)

A Next.js component use links the issuing module to the defining client module through a checked value import and re-export chain in one application. The Source tab cites the exact written use. If the client entry or the chain is unresolved, inspection can still open the written occurrence from the issuing module. [Component rule](src/projection-component-uses.ts) · [Fixture checks](../../apps/narys/tests/unit/scoped-next-components.test.ts)

A permission check connects the mounted operation to the selected authorization implementation. Each gate keeps its own permission, source-defined decision, and conditions. An unresolved assessment stays available for inspection on its operation. [Authorization rule](src/projection-authorization.ts) · [Fixture checks](../../apps/narys/tests/unit/scoped-authorization.test.ts)

A configured browser event keeps the original action, registration element, and exact handler. Both elements need witnessed membership in the same frontend. The action and the element that owns the listener can differ. The Source tab cites the listener registration. Configured work needs an explicit association and applicable source evidence for the work declaration and implementation. Open the association's evidence to see the registration. [Event rule](src/projection-event-bindings.ts) · [Handler fixture checks](../../apps/narys/tests/unit/scoped-handler-relationships.test.ts)

A contextless view uses applicable global support. A workflow destination can carry `eligibleContextIds`. Open the destination with one of those opaque IDs as the explicit context. Present the choices when several IDs are eligible. The saved scope retains its original context and selection. Keep the source references for the transition and its canonical witness separate. [Scoped contracts](contract/scoped/model.ts) · [Workflow binding checks](../../apps/narys/tests/unit/sir-workflow-binding.test.ts)

An exact fallback can list members when the output would exceed the graph budget. A work-limited result reports the supported extent and can carry a continuation. A verified page can contain zero visible entries when context excludes all records in that window. Use the issued continuation with the same scope. [Witnessed relationships](../../docs/adr/adr-0028-witnessed-projection-relations.md)

## Add a supported relationship

1. Find the canonical record kind or association and its admissible evidence in the SIR. For example, a qualified HTTP request needs both the sending occurrence and an established receiver with matching method, mounted address, and implementation evidence.
2. Define when the rule can emit the original endpoints, direction, modality, binding level, and applicable qualifiers. Follow the established rule's pattern in `projection-relations.ts` or `projection-http-relations.ts`. If required proof is missing, preserve the applicable uncertainty.
3. Collect the specific witness buckets in both readers. Keep inspected support behind the same proof checks as the projected edge. Compare complete and bounded outcomes for the same fixture.
4. Add cases that remove or change one premise, repeat an evidence citation, and supply conflicting context. Check aggregation, ordering, and the effect of output and read limits. Check rendering in Storybook and the packaged application when the change affects the canvas.
5. Regenerate the scoped implementation provenance after implementation changes. Verify that pinned requests still produce the same result under the published policy. If the meaning changes, review a new policy identity and compatibility for saved requests. [Policy and implementation identity](../../docs/adr/adr-0032-separate-projection-policy-and-implementation-identity.md)

```sh
pnpm --filter @narys/projection generate
node packages/projection/contract/scoped/generate.mjs
pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-scoped-taskboard-journey.mts
pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-scoped-workflow-journey.mts
pnpm --filter @narys/app exec node --import tsx ../storybook/scripts/generate-scoped-witness-sources.mts
pnpm --filter @narys/projection test
```

The original draft.2 contract and scoped draft.3 contract have independent pins. Check compatibility at both boundaries. Preserve accepted historical meaning when adding a version.

The scoped initial entry chooses a verified architecture or callable root from indexed keys. For a repository without a unique eligible root, the workspace index lists admitted modules whose evidence belongs to the exact tracked inventory. Source bytes for an index selection follow the same inspector contract. A workflow reads its exact definitions, steps, transitions, and cited handoffs. A context-qualified workflow requires the applicable explicit selection.

## Diagnose a result

| What you see                  | Check                                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The exact seal is unavailable | Confirm the workspace, snapshot, current proof, payload epoch, and access to every required origin. Check both sides when reading a comparison.                        |
| A target is unresolved        | Inspect the written reference and whether canonical analysis established a binding, receiver, or resolution. Check applicable context before adding a projection rule. |
| A relationship is grouped     | Open its contributions page and trace each contribution to its original endpoints and witness. Check the known group count separately from the visible preview.        |
| A graph or page is limited    | Check the effective bounds and the emitted extent. Use a continuation only for the issued scope.                                                                       |
| The cited source is missing   | Check the exact citation, origin, revision, path, byte offsets and digests. A corrupt retained excerpt has its own integrity outcome.                                  |

Find the `scoped-structure-read` event in the server logs. Each event has a server-generated `requestId`, the route, HTTP status, and bounded work counters. `outcome` and `fallback` identify a limited result even when the response has status 200. Exact scenes can include disclosure categories, and source inspections include the evidence verification status. The event carries no repository identity, snapshot identity, result handle, citation, or excerpt.

Use `timingsMs` to locate time spent on authorization, snapshot resolution, PostgreSQL pool wait, seal verification, semantic reads, projection and relationship derivation, validation, evidence, comparisons, or response serialization. The log includes phases the request reached. Nested phases overlap, so use the total elapsed time for the request budget and the individual phases for diagnosis. [Request boundary](../../apps/narys/src/feature/semantic-model/api/sir-read-endpoint.ts) · [Scoped read timing](../../apps/narys/src/feature/semantic-model/application/projection/scoped-read-trace.ts)

## Measure PostgreSQL reads

Set the isolated database and Jena variables in the [local verification instructions](../../docs/how-to/postgresql.md#verify-persistence-locally). Run the harness from the repository root.

```sh
pnpm --filter @narys/app exec node --import tsx tests/support/projection-benchmark.ts
```

The harness admits deterministic TypeScript source and measures the verified reader with a restricted database role. Each workload checks three fresh Node.js processes, 30 sequential reads, and 30 reads with up to four in flight. All responses must match the complete-snapshot result. The harness also records query plans. It exercises unrelated growth, high fan-out, grouped calls, executable cleanup, cyclic imports, a deep re-export, and access to a historical seal after publication advances.

Each fresh process opens its own PostgreSQL connection pool. Read time starts after role verification. Total time includes benchmark startup, role verification, the read, and shutdown. CPU and peak RSS include benchmark initialization through the end of the read. PostgreSQL and operating-system caches may be warm after fixture admission. The measurements exclude GitHub authorization and rendering.

### Measure a pinned public repository

Use the same isolated PostgreSQL and Jena settings. The recorded pdf-lib run used an 8 GiB scratch volume for PostgreSQL data and WAL. Set `PDF_GIT_DIR` to a bare Git store containing the two pdf-lib revisions in the public preflight input. Run the source replay with PostgreSQL measurement enabled.

```sh
NARYS_MATRIX_NAME=pdf NARYS_MATRIX_POSTGRES=1 \
  NARYS_MATRIX_GIT_DIR="$PDF_GIT_DIR" \
  NARYS_MATRIX_CASE="$PWD/docs/implementation/projection-engine/evidence/public-repository-preflight.json" \
  pnpm --filter @narys/app exec node --max-old-space-size=6144 --expose-gc --import tsx --input-type=module \
  < docs/implementation/projection-engine/evidence/preflight-public-repository.mjs
```

The replay verifies the pinned bytes and admits each structural snapshot before publication. It publishes both snapshots in one disposable workspace, checks the active head, and measures the selected callable in the historical and active snapshots. Every scoped sample must match a full restoration of its own snapshot read with the same restricted login. The result includes raw read times and query plans. The comparison has the same partial compiler coverage as the source replay. [Public preflight input](../../docs/implementation/projection-engine/evidence/public-repository-preflight.json)

### Replay a pinned comparison in Chromium

Use the isolated PostgreSQL and Jena settings above. Build the packaged app and install Chromium with `pnpm test:browser:install` if it is missing. The replay starts the app on loopback port `4368`. From the repository root, use `jq` to select the pinned pdf-lib input and normalize the repository name to the workspace identity.

```sh
pnpm --filter @narys/app build
replay_case=$(mktemp)
jq '.cases.pdf.input | .repository |= ascii_downcase' \
  docs/implementation/projection-engine/evidence/public-repository-preflight.json > "$replay_case"
NARYS_MATRIX_BROWSER=1 NARYS_MATRIX_GIT_DIR="$PDF_GIT_DIR" NARYS_MATRIX_CASE="$replay_case" \
  pnpm --filter @narys/app exec node --max-old-space-size=6144 --expose-gc --import tsx --input-type=module \
  < docs/implementation/projection-engine/evidence/preflight-public-repository.mjs
rm "$replay_case"
```

The worker publication adapter retains both admitted structural snapshots. The test driver selects the exact seals in its disposable database and uses the pinned Git interval to issue one immutable comparison. Chromium opens the session shell. The replay uses the authenticated browser context to exercise the workspace APIs with the restricted PostgreSQL reader and a local GitHub transport fixture. Use the live acceptance plan for normal GitHub onboarding and first-map publication. [Browser driver](../../apps/narys/tests/browser/public-repository-replay.ts) · [Live acceptance](../../docs/implementation/projection-engine/LIVE-ACCEPTANCE.md)

To check the Marked renderer method, set `MARKED_GIT_DIR` to a bare Git store that contains both revisions in the Marked input. Use the same app build and isolated PostgreSQL and Jena settings.

```sh
NARYS_MATRIX_BROWSER=1 NARYS_MATRIX_GIT_DIR="$MARKED_GIT_DIR" \
  NARYS_MATRIX_CASE="$PWD/docs/implementation/projection-engine/evidence/marked-protected-browser-input.json" \
  pnpm --filter @narys/app exec node --max-old-space-size=6144 --expose-gc --import tsx --input-type=module \
  < docs/implementation/projection-engine/evidence/preflight-public-repository.mjs
```

The Marked check opens `_Renderer.image` on both sides, verifies the retained method source, and expands the regions containing the target-side call. It follows the declared binding and checks that Back restores the expanded scene. It also checks the comparison's coverage warning for the helper declaration. [Marked input](../../docs/implementation/projection-engine/evidence/marked-protected-browser-input.json)

See the [PostgreSQL runbook](../../docs/how-to/postgresql.md#enable-the-protected-structure-pilot) for compatibility, role setup, seal backfill, and rollback.
