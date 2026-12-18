# Explore a repository with the architecture overview

The [Storybook journey](http://127.0.0.1:6006/iframe.html?viewMode=story&id=narys-journeys-architecture-overview--explore) uses the [Projection Engine](../../packages/projection/src/architecture-overview.ts). It reads the architecture already established in an admitted draft.4 snapshot. There is no repository-specific layout, name matching or additional model call.

## Open the signed-in workspace

Use an empty private workspace for a first analysis. The maintainer selects one repository and one branch per workspace. The browser has no control over the GitHub App installation, model credentials or processing limit.

1. Configure the [GitHub App and bootstrap maintainer](../how-to/run-private-pilot.md#configure-one-repository). Leave `NARYS_REPOSITORY_ID` and `NARYS_REPOSITORY_BRANCH` empty for the picker. Set the same workspace ID and absolute artifact directory on web and worker. Configure the worker's [trusted checkout, Jena, model and spending limit](../../apps/worker/README.md#run-locally).
2. Apply migrations with the migration role. Configure the [restricted web and worker roles](../how-to/postgresql.md) for the same database. Keep their connection URLs separate. The web reader refuses ownership or mutation privileges over the sealed data. The compatibility configuration with scoped reads off provides only session controls in the browser.
3. For local development, set `DATABASE_URL` to the web role and `NARYS_SCOPED_STRUCTURE_READS=pilot` for `pnpm --filter @narys/app dev`. In another terminal, set `DATABASE_URL` to the worker role and run `pnpm worker`. Use the same local origin for `BETTER_AUTH_URL` and the GitHub callback.
4. Sign in at [localhost](http://localhost:3000). Search the eligible repositories, check the selected branch and choose **Build architecture map**. This queues work that can send eligible source to the configured provider. The worker must be running. Reopening the browser resumes the saved target.
5. The map opens automatically after admission. Select a node, follow a destination in the inspector and use **Back** to return. The overview lists source locations. Detailed control-flow journeys still run separately in Storybook.

### API and access boundaries

| Step | Existing or new behavior under `/api/workspaces/{workspaceId}` |
| --- | --- |
| Discover | Existing `GET setup/choices` lists GitHub App repositories available to the user. Supply `repositoryId` to load branches. The route checks maintainer eligibility before and after the provider read. |
| Confirm | Existing `POST setup` checks origin and access, resolves the branch head and saves the target, initial commit, grant and first job atomically. A duplicate target resumes existing work. |
| Wait | New signed-in `GET overview?scope=overview` returns 202 while work is pending and 409 for a failed or withheld initial map. The client polls only pending work. Refreshing never submits another job. |
| Explore | The same read serves a page of the active verified map. Further requests carry the exact snapshot ID, scope, anchor when required and optional cursor. The service rechecks every source origin and the original signed-in identity. A missing proof or lost grant withholds the view. |
| Publication | Publishing a sealed map makes it available to authorized readers. This journey never calls the public visibility setting at `publication`. Existing `projection`, `files`, `inspector` and `comparison` contracts remain separate. |

The initial selection is contextless. Context-specific results can be excluded and the view reports the limitation. Each request uses a bounded PostgreSQL transaction. The app does not load the Storybook catalog, accept local export paths, or restore a complete snapshot when a scoped read fails.

## Read the map

1. Choose a repository and check its revision. An application with exposed operations can open directly on those operations when it is the only root. Use **Overview** to return to the root collection.
2. Select an operation, then **View implementations**. The inspector separates source locations for the selection from the evidence behind each connection. A callable can implement more than one operation. An implementation link alone does not identify a unique workflow entry.
3. Use **Modules** on any repository. Select a module to open its declarations or follow references. A page of references counts written occurrences. Several can resolve to the same module. The canvas groups those connections and the inspector retains the source of each occurrence. Unresolved references have no target arrow.
4. Use **Back** to restore the previous selection and camera. Each page covers a bounded window. A page can have no visible results after checks for context, nesting or source evidence. Continue when a next page is available. A failed read is a separate state.

The [overview model](../../packages/projection/contract/overview-model.ts) has its own versioned scope. The reader orders canonical IDs, uses keyed cursors bound to workspace, policy, snapshot, context, scope and size, and retains the original witnesses. Containment controls membership. Participation is a separate lookup. Direct dependencies require an admitted relationship. Neither proximity on the canvas nor a shared resource establishes a service dependency. The layout ranks connected components and places disconnected elements in a grid. The SIR stores no layout.

## Run on a new revision

Use an approved local object store. The optional [offline export tool](examples/export-repository-overview.mjs) uses the worker's inventory policy, TypeScript analysis, source verification, schema, Jena admission and repeat extraction. It reads a full commit and regular blobs without checking out or running repository code. It uses the Git commit time as a stable replay timestamp. Supply a configured `NARYS_JENA_BIN` and an unused absolute output path outside the checkout. Run these commands at the workspace root.

```sh
export NARYS_STORYBOOK_SIR="$(mktemp -d)/repository.json"
pnpm --filter @narys/app exec node --import tsx --input-type=module - \
  "$OWNER_AND_REPOSITORY" "$FULL_COMMIT" "$ABSOLUTE_GIT_DIR" "$NARYS_STORYBOOK_SIR" \
  < docs/extraction/examples/export-repository-overview.mjs
pnpm --filter @narys/storybook dev
```

For multiple already admitted exports, set `NARYS_STORYBOOK_SIR` to their absolute paths separated by the platform path delimiter before startup. Use only material appropriate to expose in the local development catalog. The catalog checks schema and content identity. It trusts the operator for prior admission. The browser can request a configured index and typed scope. It cannot supply a path. A static build includes no exports. Without a local connection the story shows setup instructions.

The preview indexes one complete export in local server memory. Changing repositories replaces that index. Cold loading depends on the export size. For integrated use, run the engine inside an authorized, sealed [PostgreSQL read](../../apps/narys/src/feature/semantic-model/infrastructure/persistence/postgres-structure-reads.ts). This uses the indexed page queries and the caller's resource budget. The preview has no workspace credentials and uses the contextless selection. It cannot test authenticated onboarding or publication.

## Repeat the checks

In a second terminal, set the same ordered export list and keep the development catalog running. The [live verifier](../../apps/storybook/scripts/verify-overview.mts) compares compiler exports against the catalog page by page. It expects source-backed, contextless module and direct resolution records. It does not grade inferred architectural quality or test every possible context. The connected browser check needs a first snapshot with at least one source module.

```sh
pnpm --filter @narys/storybook exec node scripts/verify-overview.mts
NARYS_TEST_LIVE_OVERVIEW=1 pnpm --filter @narys/storybook exec vitest run src/Journeys/ArchitectureOverview.stories.tsx --testTimeout=30000
pnpm --filter @narys/app exec vitest run tests/unit/architecture-overview.test.ts
pnpm --filter @narys/projection test
```

The [PostgreSQL parity test](../../apps/narys/tests/integration/sir-architecture-overview.test.ts) requires the [isolated test database](../how-to/postgresql.md), Jena and the ontology directory. It exercises the restricted reader and compares pages, cursors and evidence with the in-memory reader. With `NARYS_TEST_DATABASE_URL`, `NARYS_JENA_BIN` and `NARYS_SIR_ONTOLOGY_DIR` configured, run the integration test separately.

```sh
pnpm --filter @narys/app exec vitest run tests/integration/sir-architecture-overview.test.ts --testTimeout=60000
```

## Real repository checks

The working tree was based on `c95f8f5e7f5134c88e940a95543acb7e88679526` with local changes. Each row used unmodified Git source bytes. The table records the observed run, with no case-specific expected counts in the code.

| Repository                          | Revision                                   | Records | Modules | Resolved references | Pages |
| ----------------------------------- | ------------------------------------------ | ------: | ------: | ------------------: | ----: |
| matejpalenik/narys                  | `d69901eabb992c92e00e91794753eedbd553f4d8` |   22812 |     113 |                 381 |   373 |
| markedjs/marked                     | `5920c83ed529aaf911cf3533ba2ac1862823e62d` |   18440 |      13 |                 107 |    54 |
| nextauthjs/next-auth-example        | `39ff2b7a375c240a4741866b3818d80fc8edaa5c` |    1367 |      29 |                  30 |    78 |
| vercel/commerce                     | `f7521d57d29f0eb3d23c1399cf9bb299d61fcd21` |    7058 |      65 |                  70 |   186 |
| nextjs/saas-starter                 | `6e33e58b1e553a41fe22e6b941a7229a002de361` |    7739 |      41 |                  19 |   134 |
| vercel/nextjs-postgres-auth-starter | `fde8ecf1da9337223081f70cf88b420060039d6e` |     432 |      14 |                   0 |    33 |
| shadcn-ui/taxonomy                  | `298a8857c7128a0d121e7f699dfd729f23b3966d` |    9965 |     125 |                   0 |   350 |
| vercel/ai-chatbot                   | `a8989b522fa3672a2ae52f053105e40993b36ca1` |   43101 |     154 |                 208 |   604 |
| platformatic/platformatic-world     | `4936af343655359adf4ba8092f7c52cae53a1685` |   25909 |      58 |                  84 |   174 |

Across the nine snapshots the verifier checked 1,986 responses covering 612 source modules, 2,169 declarations and 899 resolved references. The largest page had 16,932 JSON bytes. This is an observed payload size for these inputs. It does not establish a general size or latency bound.

The original eight exports used the offline replay clock from the public repository preflight. The reusable exporter uses commit time and was exercised on Platformatic. Fresh exports can have different snapshot identities. The verifier binds every read to the supplied export. It does not compare a new run to hard-coded snapshot IDs.

In the live canvas, the setup operation in Narys linked to its handler in `apps/narys/src/app/api/workspaces/[workspaceId]/setup/route.ts` at lines 13–56. The two references from `src/marked.ts` to `src/defaults.ts` retained lines 11 and 162. In Platformatic the declaration of `queuePlugin` led to `packages/workflow/plugins/queue.ts` at lines 16–126. The browser checks covered selection, references, Back and the disconnected state at 320 and 1,440 pixels in light and dark themes. The PostgreSQL test used a separate compiler input.

The Narys revision exposed one application, two HTTP operations and the corresponding handlers. All eight other snapshots started with modules. The public Next.js examples include routing configuration or route segments outside current extraction coverage. Platformatic exercises a multi-package codebase and Marked a library. Zero resolved references means that no targets were established for the checked selection. A separate attempt at `vercel/nextjs-subscription-payments` revision `bdd0813206e47e6b218d42f15a7976c8a0d3c3eb` stopped before admission on a UTF-16 source file, `types_db.ts`. No transcoded replacement was used.

The most important remaining question is which additional sources can establish application boundaries and operation ownership. Test that separately at extraction and admission, with independently checked positive and negative examples. See the [discovery audit](architectural-discovery.md). Keep repository names, directory conventions and speculative dependencies out of the projection.
