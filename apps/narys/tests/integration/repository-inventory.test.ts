import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { z } from 'zod';
import { ScipRepositoryIndex } from '../../src/feature/architecture/infrastructure/analysis/scip-repository-index';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, count, eq, sql } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import {
  WorkspaceAccess,
  type GitHubUserAccess,
} from '../../src/feature/architecture/application/workspace-access';
import { WorkspaceCommands } from '../../src/feature/architecture/application/workspace-commands';
import type { ExtractionScope } from '../../src/feature/architecture/application/extraction-ports';
import type { StartingMap } from '../../src/feature/architecture/domain/observations';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { WorkspaceQueries } from '../../src/feature/architecture/application/workspace-queries';
import {
  RepositoryAnalysis,
  type AnalysisRunReference,
  type ArtifactDigest,
} from '../../src/feature/architecture/application/repository-analysis';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  projectIndexScopeId,
} from '../../src/feature/architecture/domain/repository-analysis';
import {
  session,
  user,
} from '../../src/feature/architecture/infrastructure/access/schema-auth-sqlite';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteWorkspaceReadAdapter } from '../../src/feature/architecture/infrastructure/adapters/sqlite/read-adapter-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryInventoryEntry,
  repositoryMapPublication,
  repositoryMapPage,
  repositoryMapClaim,
  repositoryExtraction,
  workspaceGrant,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteWorkspaceRepository } from '../../src/feature/architecture/infrastructure/repositories/workspace-repository-sqlite';
import { SqliteRepositoryAnalysisStore } from '../../src/feature/architecture/infrastructure/stores/repository-analysis-store-sqlite';
import { SqliteWorkspacePublicationWriter } from '../../src/feature/architecture/infrastructure/writers/workspace-publication-writer-sqlite';
import { createFlaskJsonAreaFixture } from '../fixtures/flask-json-area';

const pinned = 'a'.repeat(40);
const workspaceId = 'repository-workspace';
const repositoryId = 'example/private';

it('pins repository and branch before the browser closes and resumes into exact private Files', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-inventory-'));
  const databasePath = join(directory, 'workspace.sqlite');
  SqliteMigrations.apply(databasePath);
  const database = SqliteDatabase.open(databasePath);
  try {
    const { db } = database;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000);
    db.insert(user)
      .values({
        id: 'maintainer',
        name: 'Maintainer',
        email: 'maintainer@example.test',
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(session)
      .values({
        id: 'session',
        userId: 'maintainer',
        token: 'test-token',
        expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const verify = vi.fn<GitHubUserAccess['verify']>(() => Promise.resolve('allowed'));
    const access = new WorkspaceAccess({
      now: Date.now,
      bootstrapGitHubIds: new Set(['maintainer']),
      github: { verify },
      store: {
        activeSession: (id) =>
          db.select().from(session).where(eq(session.id, id)).get() && {
            userId: 'maintainer',
            expiresAt: expiresAt.getTime(),
          },
        localRole: ({ workspaceId, userId }) =>
          db
            .select()
            .from(workspaceGrant)
            .where(
              and(eq(workspaceGrant.workspaceId, workspaceId), eq(workspaceGrant.userId, userId)),
            )
            .get()?.role,
        workspaceExists: (id) =>
          db.select().from(architectureWorkspace).where(eq(architectureWorkspace.id, id)).get() !==
          undefined,
        githubAccountId: () => 'maintainer',
        accessToken: () => 'fixture',
        lastVerifiedAt: () => undefined,
        rememberVerification: () => undefined,
      },
    });
    let head = pinned;
    const resolveBranch = vi.fn(() =>
      Promise.resolve({
        repository: {
          id: repositoryId,
          owner: 'example',
          name: 'private',
          url: 'https://github.com/example/private',
        },
        revision: head,
      }),
    );
    const commands = new WorkspaceCommands({
      access,
      workspaces: new SqliteWorkspaceRepository(db),
      publicationWriter: new SqliteWorkspacePublicationWriter(db),
      repository: createFlaskJsonAreaFixture().repository,
      branchSource: { resolveBranch },
    });
    const readPort = new SqliteWorkspaceReadAdapter(db);
    const queries = new WorkspaceQueries({ access, readPort });
    const signal = new AbortController().signal;
    const setup = { sessionId: 'session', workspaceId, repositoryId, branch: 'release/v1', signal };
    await expect(commands.configure({ ...setup, sessionId: null })).resolves.toEqual({
      kind: 'denied',
    });
    db.run(sql`CREATE TRIGGER interrupt_setup BEFORE INSERT ON repository_analysis_run
      BEGIN SELECT RAISE(ABORT, 'interrupted setup'); END`);
    await expect(commands.configure(setup)).resolves.toEqual({ kind: 'temporarily-unavailable' });
    expect(
      {
        workspaces: db.select().from(architectureWorkspace).all(),
        grants: db.select().from(workspaceGrant).all(),
        runs: db.select().from(repositoryAnalysisRun).all(),
      },
      'partial setup after the initial run insert aborts',
    ).toEqual({ workspaces: [], grants: [], runs: [] });
    db.run(sql`DROP TRIGGER interrupt_setup`);
    await expect(commands.configure(setup)).resolves.toEqual({ kind: 'queued', revision: pinned });
    head = 'b'.repeat(40);
    await expect(commands.configure(setup)).resolves.toEqual({
      kind: 'already-configured',
      revision: pinned,
    });
    await expect(commands.configure({ ...setup, branch: 'main' })).resolves.toEqual({
      kind: 'configuration-conflict',
    });
    await expect(
      commands.configure({ ...setup, repositoryId: 'example/different' }),
    ).resolves.toEqual({
      kind: 'denied',
    });
    expect(resolveBranch).toHaveBeenCalledTimes(2);
    expect(db.select().from(architectureWorkspace).all()).toMatchObject([
      { id: workspaceId, repositoryId, trackedBranch: setup.branch, initialRevision: pinned },
    ]);
    expect(db.select().from(workspaceGrant).all()).toMatchObject([
      { workspaceId, userId: 'maintainer', role: 'maintainer' },
    ]);
    expect(db.select().from(repositoryAnalysisRun).all()).toMatchObject([
      {
        workspaceId,
        commit: pinned,
        phase: AnalysisPhase.Inventory,
        status: AnalysisScopeStatus.Queued,
      },
    ]);

    const files = {
      sessionId: 'session',
      workspaceId,
      query: { kind: 'files', commit: pinned } as const,
    };
    await expect(queries.read(files)).resolves.toMatchObject({
      kind: 'workspace',
      repositoryAnalysis: { commit: pinned, filesReady: false },
    });

    let interrupt = true;
    const inventory = vi.fn((run: AnalysisRunReference) => {
      expect(run.source.commit).toBe(pinned);
      if (interrupt) throw new Error('interrupted inventory');
      return Promise.resolve(inventoryDigest);
    });
    const longSegments = Array.from({ length: 18 }, () => 'z'.repeat(240));
    const longParents = longSegments.map((_, index) => longSegments.slice(0, index + 1).join('/'));
    const longParent = longSegments.join('/');
    const longFiles = Array.from(
      { length: 252 },
      (_, index) => longParent + '/file-' + String(index).padStart(3, '0') + '.txt',
    );
    const readInventory = () =>
      Promise.resolve([
        ...longParents.map((path) => ({ path, mode: '040000' as const, objectId: pinned })),
        ...longFiles.map((path) => ({ path, mode: '100644' as const, objectId: pinned })),
        { path: 'app', mode: '040000' as const, objectId: '1'.repeat(40) },
        { path: 'app/index.ts', mode: '100644' as const, objectId: '2'.repeat(40) },
        { path: 'link', mode: '120000' as const, objectId: '3'.repeat(40) },
        { path: 'submodule', mode: '160000' as const, objectId: '4'.repeat(40) },
        { path: 'utility.py', mode: '100755' as const, objectId: '5'.repeat(40) },
      ]);
    const store = new SqliteRepositoryAnalysisStore(db);
    const unsupported = {
      project: 'utility.py',
      status: AnalysisScopeStatus.Unsupported,
      reason: 'unsupported-language',
      index: null,
      affectedPaths: ['utility.py'],
    } as const;
    const worker = new RepositoryAnalysis({
      store,
      source: { inventory, readInventory, readFile: () => Promise.resolve(undefined) },
      indexer: {
        index: () =>
          Promise.resolve({
            index: indexDigest,
            coverage: [
              {
                project: 'app',
                status: AnalysisScopeStatus.Checked,
                reason: null,
                index: '6'.repeat(64),
              },
              unsupported,
            ],
          }),
      },
    });
    expect(await worker.runDueWork({ workspaceId, now: Date.now(), signal })).toEqual({
      kind: 'processed',
    });
    await expect(queries.read(files)).resolves.toMatchObject({
      repositoryAnalysis: { filesReady: false, status: AnalysisScopeStatus.Failed },
    });
    interrupt = false;
    // The trigger runs in the second insert batch, after 250 entries have been staged.
    db.run(sql`CREATE TRIGGER interrupt_inventory BEFORE INSERT ON repository_inventory_entry
      WHEN NEW.path = 'link' BEGIN SELECT RAISE(ABORT, 'interrupted inventory'); END`);
    await worker.runDueWork({ workspaceId, now: Date.now() + 61_000, signal });
    expect(
      {
        entryCount: db.select({ count: count() }).from(repositoryInventoryEntry).get()?.count,
        run: db.select().from(repositoryAnalysisRun).get(),
      },
      'partial inventory after an insert in the second batch aborts',
    ).toMatchObject({
      entryCount: 0,
      run: {
        commit: pinned,
        phase: AnalysisPhase.Inventory,
        status: AnalysisScopeStatus.Failed,
        inventoryDigest: null,
      },
    });
    const interruptedFiles = await queries.read(files);
    expect(interruptedFiles).toMatchObject({
      repositoryAnalysis: { filesReady: false, status: AnalysisScopeStatus.Failed },
    });
    expect(interruptedFiles).not.toHaveProperty('files');
    db.run(sql`DROP TRIGGER interrupt_inventory`);
    expect(await worker.runDueWork({ workspaceId, now: Date.now() + 122_000, signal })).toEqual({
      kind: 'processed',
    });
    await expect(queries.read(files)).resolves.toMatchObject({
      kind: 'workspace',
      repositoryAnalysis: { commit: pinned, filesReady: true },
      files: {
        entries: [
          { path: 'app' },
          { path: 'link' },
          { path: 'submodule' },
          { path: 'utility.py' },
          { path: longSegments[0] },
        ],
      },
    });
    const run = inventory.mock.lastCall?.[0];
    if (run === undefined) throw new Error('Missing fixture run.');
    expect(store.indexedRevision(run, registryDigest)).toEqual({
      run,
      inventory: inventoryDigest,
      index: indexDigest,
      registry: registryDigest,
      projectScopeIds: ['typescript:app', 'unsupported:utility.py'],
    });
    const staleRun = {
      ...run,
      source: {
        ...run.source,
        sourceCodeRepository: {
          ...run.source.sourceCodeRepository,
          name: 'stale',
          url: 'https://github.com/example/stale',
        },
      },
    };
    expect(store.indexedRevision(staleRun, registryDigest)?.run).toEqual(run);

    expect(
      store.indexedRevision({ ...run, source: { ...run.source, commit: head } }, registryDigest),
    ).toBeUndefined();
    const parent = db
      .select({ id: repositoryInventoryEntry.id })
      .from(repositoryInventoryEntry)
      .where(eq(repositoryInventoryEntry.path, 'app'))
      .get();
    if (parent === undefined) throw new Error('Missing fixture directory.');
    await expect(
      queries.read({ ...files, query: { ...files.query, parent: parent.id } }),
    ).resolves.toMatchObject({
      files: { entries: [{ path: 'app/index.ts' }] },
    });
    const longDirectory = db
      .select({ id: repositoryInventoryEntry.id })
      .from(repositoryInventoryEntry)
      .where(eq(repositoryInventoryEntry.path, longParent))
      .get();
    if (longDirectory === undefined) throw new Error('Missing long fixture directory.');
    const first = await queries.read({
      ...files,
      query: { ...files.query, parent: longDirectory.id },
    });
    if (first.kind !== 'workspace' || !first.files?.nextCursor)
      throw new Error('Expected the opaque cursor for a long Git path.');
    expect(first.files.entries.map(({ path }) => path)).toEqual(longFiles.slice(0, 100));
    const second = await queries.read({
      ...files,
      query: {
        ...files.query,
        parent: longDirectory.id,
        cursor: first.files.nextCursor,
      },
    });
    if (second.kind !== 'workspace' || !second.files?.nextCursor)
      throw new Error('Expected the opaque cursor for the last Files page.');
    expect(second.files.entries.map(({ path }) => path)).toEqual(longFiles.slice(100, 200));
    const third = await queries.read({
      ...files,
      query: { ...files.query, parent: longDirectory.id, cursor: second.files.nextCursor },
    });
    expect(third).toMatchObject({
      files: {
        nextCursor: null,
        entries: longFiles.slice(200).map((path) => ({ path })),
      },
    });
    expect(
      await queries.read({ ...files, query: { ...files.query, commit: head } }),
      'Files request at a revision other than the accepted pin',
    ).toEqual({ kind: 'denied' });
    await expect(queries.read({ ...files, repositoryId: 'example/different' })).resolves.toEqual({
      kind: 'denied',
    });
    await expect(queries.read({ ...files, sessionId: null })).resolves.toEqual({ kind: 'denied' });
    const uncovered = {
      kind: 'coverage-paths',
      commit: pinned,
      groupId: projectIndexScopeId(unsupported),
    } as const;
    await expect(queries.read({ ...files, query: uncovered })).resolves.toMatchObject({
      coveragePaths: {
        commit: pinned,
        entries: [{ path: 'utility.py', mode: '100755' }],
        nextCursor: null,
      },
    });
    await expect(
      queries.read({ ...files, query: { ...uncovered, commit: head } }),
    ).resolves.toEqual({ kind: 'denied' });
    await expect(queries.read({ ...files, query: uncovered, sessionId: null })).resolves.toEqual({
      kind: 'denied',
    });
    await expect(
      queries.read({ ...files, query: { ...uncovered, cursor: first.files.nextCursor } }),
    ).resolves.toEqual({ kind: 'denied' });
    verify.mockResolvedValueOnce('denied');
    await expect(queries.read(files)).resolves.toEqual({ kind: 'denied' });
    verify.mockResolvedValueOnce('unavailable');
    await expect(queries.read(files)).resolves.toEqual({ kind: 'denied' });

    const grant = db.select().from(workspaceGrant).get();
    if (grant === undefined) throw new Error('Missing fixture maintainer grant.');
    const readAuthorized = readPort.read.bind(readPort);
    const guardedRead = vi.spyOn(readPort, 'read').mockImplementationOnce((input) => {
      db.delete(workspaceGrant).run();
      return readAuthorized(input);
    });
    expect(await queries.read(files), 'Files read after the authorized role is revoked').toEqual({
      kind: 'denied',
    });
    expect(guardedRead).toHaveBeenCalledOnce();
    guardedRead.mockRestore();
    db.insert(workspaceGrant).values(grant).run();

    const extraction = new SqliteExtractionStore(db);
    const initialLease = extraction.lease(Date.now(), registryDigest, workspaceId);
    if (!initialLease) throw new Error('Expected to lease the sealed initial revision.');
    const scope = {
      id: 'checked-scope',
      label: 'Application',
      root: 'app',
      phase: AnalysisPhase.Verification,
      status: AnalysisScopeStatus.Checked,
      reason: null,
      index: null,
      deadline: 0,
      attempt: null,
      sessionId: null,
      turnId: null,
      records: null,
    } satisfies ExtractionScope;
    const staging = {
      ...scope,
      phase: AnalysisPhase.Selection,
      status: AnalysisScopeStatus.Running,
      sessionId: 'managed-session',
      staging: {
        environmentId: 'managed-environment',
        uploadedPaths: ['/workspace/inputs/request.json'],
      },
    };
    expect(extraction.save(initialLease, [staging], Date.now())).toBe(true);
    const lease = new SqliteExtractionStore(db).lease(Date.now(), registryDigest, workspaceId);
    if (!lease) throw new Error('Expected to resume the initial revision.');
    expect(lease.scopes).toEqual([staging]);
    const gaps = [
      scope,
      {
        ...scope,
        id: 'failed-scope',
        label: 'Worker',
        status: AnalysisScopeStatus.Failed,
        reason: 'managed-turn-failed',
      },
    ];
    const evidence = {
      workspaceId,
      scopeId: scope.id,
      claimId: 'claim-checked',
      revision: pinned,
      path: 'app/index.ts',
      startLine: 1,
      endLine: 1,
      excerpt: 'dispatch()',
      url: `https://github.com/example/private/blob/${pinned}/app/index.ts#L1-L1`,
    };
    const targetEvidence = {
      ...evidence,
      path: 'app/worker.ts',
      excerpt: 'function worker() {}',
      url: `https://github.com/example/private/blob/${pinned}/app/worker.ts#L1-L1`,
    };
    const map: StartingMap = {
      workspaceId,
      repositoryId,
      commit: pinned,
      path: '.',
      scopes: [
        { id: 'root', label: 'Repository', parentId: null },
        { id: scope.id, label: scope.label, parentId: 'root' },
      ],
      elements: [
        {
          id: 'dispatch',
          scopeId: scope.id,
          name: 'dispatch',
          responsibility: 'Dispatch work',
          evidenceClaimId: evidence.claimId,
        },
      ],
      relationships: [],
      observations: [
        {
          id: evidence.claimId,
          scopeId: scope.id,
          title: 'Dispatch work',
          description: 'Checked source invocation',
          status: 'supported',
          evidence,
          targetEvidence,
        },
      ],
    };
    const activeExtraction = db.select().from(repositoryExtraction).get();
    expect(activeExtraction?.leaseToken).toBe(lease.fence);

    expect(
      extraction.publish(
        lease,
        [...gaps, { ...scope, id: 'pending', status: AnalysisScopeStatus.Running }],
        map,
        indexDigest,
        registryDigest,
      ),
    ).toBe(false);
    expect(
      extraction.publish(lease, gaps, { ...map, commit: head }, indexDigest, registryDigest),
    ).toBe(false);
    db.run(sql`CREATE TRIGGER interrupt_first_map BEFORE UPDATE OF publication_id ON repository_extraction
      BEGIN SELECT RAISE(ABORT, 'interrupted first map'); END`);
    expect(() => extraction.publish(lease, gaps, map, indexDigest, registryDigest)).toThrow(
      'interrupted first map',
    );
    expect(
      db.select().from(repositoryMapPublication).all(),
      'an interrupted first map leaves no generation or evidence',
    ).toEqual([]);
    expect(db.select().from(repositoryMapPage).all()).toEqual([]);
    expect(db.select().from(repositoryMapClaim).all()).toEqual([]);
    expect(db.select().from(architectureWorkspace).get()).toMatchObject({
      currentRevision: null,
      version: lease.workspaceVersion,
    });
    expect(db.select().from(repositoryExtraction).get()).toEqual(activeExtraction);
    await expect(queries.read(files)).resolves.toMatchObject({
      map: { status: 'unavailable' },
      repositoryAnalysis: {
        filesReady: true,
        firstMap: { status: 'pending', publicationId: null },
      },
    });
    db.run(sql`DROP TRIGGER interrupt_first_map`);
    expect(
      extraction.publish({ ...lease, fence: 'stale' }, gaps, map, indexDigest, registryDigest),
      'a stale managed extraction fence cannot publish',
    ).toBe(false);
    expect(
      extraction.publish(
        { ...lease, workspaceVersion: lease.workspaceVersion - 1 },
        gaps,
        map,
        indexDigest,
        registryDigest,
      ),
      'a stale workspace version cannot publish the first map',
    ).toBe(false);
    // Keep the lease and version valid to isolate the current map pointer guard.
    db.update(architectureWorkspace)
      .set({ currentRevision: head })
      .where(eq(architectureWorkspace.id, workspaceId))
      .run();
    expect(
      extraction.publish(lease, gaps, map, indexDigest, registryDigest),
      'an initial extraction cannot replace an existing map pointer',
    ).toBe(false);
    expect(db.select().from(architectureWorkspace).get()).toMatchObject({
      currentRevision: head,
      version: lease.workspaceVersion,
    });
    expect(db.select().from(repositoryMapPublication).all()).toEqual([]);
    expect(db.select().from(repositoryExtraction).get()).toEqual(activeExtraction);
    db.update(architectureWorkspace)
      .set({ currentRevision: null })
      .where(eq(architectureWorkspace.id, workspaceId))
      .run();

    expect(extraction.publish(lease, gaps, map, indexDigest, registryDigest)).toBe(true);
    expect(extraction.publish(lease, gaps, map, indexDigest, registryDigest)).toBe(false);
    await expect(commands.configure(setup)).resolves.toEqual({
      kind: 'already-configured',
      revision: pinned,
    });
    const publication = db.select().from(repositoryMapPublication).get();
    if (!publication) throw new Error('Expected one published map.');
    expect(db.select().from(repositoryMapPublication).all()).toHaveLength(1);
    expect(db.select().from(architectureWorkspace).get()).toMatchObject({
      currentRevision: pinned,
      version: lease.workspaceVersion + 1,
    });
    const completed = db.select().from(repositoryExtraction).get();
    expect(typeof completed?.completedAt).toBe('number');
    expect(completed).toMatchObject({
      publicationId: publication.id,
      scopes: gaps,
      leaseToken: null,
      leaseExpiresAt: null,
    });
    await expect(queries.read(files)).resolves.toMatchObject({
      repositoryAnalysis: {
        filesReady: true,
        firstMap: { status: 'partial', publicationId: publication.id },
      },
    });
    const components = {
      kind: 'components',
      publicationId: publication.id,
      commit: pinned,
      scopeId: scope.id,
    } as const;
    await expect(queries.read({ ...files, query: components })).resolves.toMatchObject({
      kind: 'workspace',
      map: { status: 'published', elements: [{ id: 'dispatch' }] },
    });
    const inspection = {
      kind: 'observation',
      context: { kind: 'map', commit: pinned, publicationId: publication.id },
      scopeId: scope.id,
      target: { kind: 'change', id: evidence.claimId },
    } as const;
    await expect(queries.read({ ...files, query: inspection })).resolves.toMatchObject({
      observation: {
        evidence: { path: evidence.path, revision: pinned },
        targetEvidence: { path: targetEvidence.path, revision: pinned },
      },
    });
    db.update(repositoryMapPublication)
      .set({
        payload: {
          ...map,
          observations: map.observations.map((observation) => ({
            ...observation,
            targetEvidence: { ...targetEvidence, revision: head },
          })),
        },
      })
      .where(eq(repositoryMapPublication.id, publication.id))
      .run();
    await expect(queries.read({ ...files, query: inspection })).resolves.toMatchObject({
      observation: { kind: 'unavailable' },
    });
    db.update(repositoryMapPublication)
      .set({ payload: map })
      .where(eq(repositoryMapPublication.id, publication.id))
      .run();
    expect(
      await queries.read({
        ...files,
        query: { ...inspection, context: { ...inspection.context, commit: head } },
      }),
      'a first-map observation request must match the publication revision',
    ).toEqual({ kind: 'denied' });
    await expect(
      queries.read({ ...files, query: { ...components, commit: head } }),
    ).resolves.toEqual({ kind: 'denied' });
    await expect(
      queries.read({
        ...files,
        query: {
          ...inspection,
          context: { ...inspection.context, publicationId: 'unrelated-publication' },
        },
      }),
    ).resolves.toEqual({ kind: 'denied' });
    verify.mockResolvedValueOnce('denied');
    await expect(queries.read({ ...files, query: inspection })).resolves.toEqual({
      kind: 'denied',
    });
    const guardObservation = vi.spyOn(readPort, 'read').mockImplementationOnce((input) => {
      db.delete(workspaceGrant).run();
      return readAuthorized(input);
    });
    expect(
      await queries.read({ ...files, query: inspection }),
      'a first-map observation remains private after the authorized role is revoked',
    ).toEqual({ kind: 'denied' });
    expect(guardObservation).toHaveBeenCalledOnce();
    guardObservation.mockRestore();
    db.insert(workspaceGrant).values(grant).run();

    // Reuse the sealed inventory and reset only publication state to exercise zero admitted claims.
    db.update(architectureWorkspace).set({ currentRevision: null }).run();
    db.delete(repositoryExtraction).run();
    db.delete(repositoryMapPublication).run();
    const empty = extraction.lease(Date.now(), registryDigest, workspaceId);
    if (!empty) throw new Error('Expected a new fixture lease.');
    expect(extraction.publish(empty, gaps, null, indexDigest, registryDigest)).toBe(true);
    await expect(queries.read(files)).resolves.toMatchObject({
      map: { status: 'unavailable' },
      repositoryAnalysis: {
        filesReady: true,
        firstMap: { status: 'unavailable', publicationId: null },
      },
      files: {
        entries: [
          { path: 'app' },
          { path: 'link' },
          { path: 'submodule' },
          { path: 'utility.py' },
          { path: longSegments[0] },
        ],
      },
    });

    verify.mockImplementationOnce(() => {
      db.delete(workspaceGrant).run();
      return Promise.resolve('allowed');
    });
    await expect(commands.configure(setup)).resolves.toEqual({ kind: 'denied' });
    await expect(queries.read(files)).resolves.toEqual({ kind: 'denied' });
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

const inventoryDigest = '9'.repeat(64) as ArtifactDigest;
const indexDigest = '8'.repeat(64) as ArtifactDigest;
const registryDigest = '7'.repeat(64) as ArtifactDigest;

it('records missing compiler configuration and unsupported source without pretending to have an index', async () => {
  const indexer = new ScipRepositoryIndex({
    artifacts: '/unused-fixture-path',
    readFile: () => Promise.resolve(undefined),
  });
  const result = await indexer.index(
    scipRun,
    [
      { path: 'apps/alpha/main.ts', mode: '100644', objectId: pinned },
      { path: 'tools/purge.py', mode: '100644', objectId: pinned },
      { path: 'worker/tsconfig.json', mode: '100644', objectId: pinned },
      { path: 'worker/main.ts', mode: '100644', objectId: pinned },
    ],
    new AbortController().signal,
    inventoryDigest,
  );
  expect(result.index).toBeNull();
  expect(result.coverage).toEqual([
    {
      project: 'apps',
      status: AnalysisScopeStatus.Unresolved,
      reason: 'missing-build-context',
      index: null,
    },
    {
      project: 'tools',
      status: AnalysisScopeStatus.Unsupported,
      reason: 'unsupported-language',
      index: null,
    },
    {
      project: 'worker',
      status: AnalysisScopeStatus.Unexamined,
      reason: 'index-unavailable',
      index: null,
    },
  ]);
});

const scipRun = {
  runId: 'repository-run',
  workspaceId,
  source: {
    branch: 'main',
    commit: pinned,
    sourceCodeRepository: {
      id: repositoryId,
      owner: 'example',
      name: 'private',
      url: 'https://github.com/example/private',
    },
  },
};

it.each([
  [undefined, 'policy-unreadable', 'narys.toml'],
  ['projects = [', 'configuration-invalid', 'narys.toml'],
  ['projects = ["../escape"]', 'configuration-invalid', 'narys.toml'],
  ['project = ["apps"]', 'configuration-invalid', 'narys.toml'],
  ['projects = []', 'no-eligible-projects', '.'],
  ['projects = ["missing"]', 'configured-directory-unavailable', 'missing'],
])('seals configured coverage for %s without staging source', async (toml, reason, project) => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-policy-'));
  try {
    const readPinned = vi.fn(() =>
      Promise.resolve(toml === undefined ? undefined : Buffer.from(toml)),
    );
    const result = await new ScipRepositoryIndex({
      artifacts: directory,
      readFile: readPinned,
    }).index(
      scipRun,
      ['narys.toml', 'outside/tsconfig.json', 'outside/main.ts'].map((path) => ({
        path,
        mode: '100644',
        objectId: pinned,
      })),
      new AbortController().signal,
      inventoryDigest,
    );
    expect(result.coverage).toContainEqual(expect.objectContaining({ reason, project }));
    expect(result.index).toBeTruthy();
    expect(readPinned).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([null, '# valid config with projects omitted\n'])(
  'discovers repository-wide projects when projects is absent (%s)',
  async (toml) => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-default-policy-'));
    try {
      const entries = [
        'tools/standalone/tsconfig.json',
        'tools/standalone/main.ts',
        ...(toml === null ? [] : ['narys.toml']),
      ].map((path) => ({ path, mode: '100644' as const, objectId: pinned }));
      const result = await new ScipRepositoryIndex({
        artifacts: directory,
        readFile: () => Promise.resolve(toml === null ? undefined : Buffer.from(toml)),
      }).index(scipRun, entries, new AbortController().signal, inventoryDigest);
      expect(result.coverage).toContainEqual(
        expect.objectContaining({ project: 'tools/standalone', reason: 'index-unavailable' }),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

it('applies the pinned root ignore rules before index discovery and keeps the inventory complete', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'narys-ignore-'));
  const paths = [
    '.narysignore',
    'docs/design/canvas-storybook/tsconfig.json',
    'docs/design/canvas-storybook/story.ts',
    'apps/web/main.ts',
    'apps/web/generated.drop.ts',
    'apps/web/keep.drop.ts',
    'apps/web/CASE.DROP.ts',
    'other/docs/design/canvas-storybook/item.py',
    'other/tmp/nested/example.py',
    '#literal.py',
  ];
  const inventory = Object.freeze(
    paths.map((path) => ({ path, mode: '100644' as const, objectId: pinned })),
  );
  const readPinned = vi.fn(() =>
    Promise.resolve(
      Buffer.from(
        '# root rule\n/docs/design/canvas-storybook/\n*.drop.ts\n!keep.drop.ts\n**/tmp/**\n\\#literal.py\n',
      ),
    ),
  );
  try {
    const signal = new AbortController().signal;
    const result = await new ScipRepositoryIndex({
      artifacts: directory,
      readFile: readPinned,
    }).index(scipRun, inventory, signal, inventoryDigest);
    expect(readPinned).toHaveBeenCalledExactlyOnceWith({
      run: scipRun,
      inventory: inventoryDigest,
      path: { kind: 'text', value: '.narysignore' },
      signal,
    });
    expect(result.coverage).toEqual(
      expect.arrayContaining([
        {
          project: 'docs/design/canvas-storybook',
          status: AnalysisScopeStatus.Unexamined,
          reason: 'excluded-by-narysignore',
          index: null,
          affectedPaths: [
            'docs/design/canvas-storybook/story.ts',
            'docs/design/canvas-storybook/tsconfig.json',
          ],
        },
        {
          project: 'other',
          status: AnalysisScopeStatus.Unsupported,
          reason: 'unsupported-language',
          index: null,
        },
      ]),
    );
    expect(
      result.coverage.filter(({ project }) => project === 'docs/design/canvas-storybook'),
    ).toHaveLength(1);
    expect(result.coverage.filter(({ reason }) => reason === 'unsupported-language')).toHaveLength(
      1,
    );
    expect(result.index).toBeTruthy();
    expect(inventory.map(({ path }) => path)).toEqual(paths);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.runIf(
  process.platform === 'darwin' &&
    Boolean(process.env.NARYS_TEST_SCIP_NODE && process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY),
)(
  'runs pinned SCIP across independent TypeScript projects and identifies missing dependencies',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'narys-index-artifact-'));
    const config = JSON.stringify({ compilerOptions: { noEmit: true }, include: ['*.ts'] });
    const files = new Map([
      ['.narysignore', '/storybook/\n*.generated.ts\n!keep.generated.ts\n'],
      ['storybook/tsconfig.json', config],
      ['storybook/main.ts', 'export const story = true;'],
      ['shared/tsconfig.json', config],
      ['shared/model.ts', 'export function shared(): string { return "pinned"; }'],
      ['shared/omit.generated.ts', 'export const omit = true;'],
      ['shared/keep.generated.ts', 'export const keep = true;'],
      ['web/tsconfig.json', config],
      [
        'web/main.ts',
        'import { shared } from "../shared/model"; export const result = shared();\n' +
          '/* É 🙂 */ ' +
          'shared(); '.repeat(140),
      ],
      ['missing/tsconfig.json', config],
      ['missing/main.ts', 'import missing from "missing-package"; export const result = missing;'],
      ['side-effect/tsconfig.json', config],
      ['side-effect/main.ts', 'import "./missing-bootstrap"; export const ready = true;'],
      [
        'tsconfig.json',
        JSON.stringify({ extends: './tsconfig.base', include: ['src/*.ts'], exclude: ['scripts'] }),
      ],
      [
        'tsconfig.base.json',
        '{ /* Shared compiler settings */ "extends": ["./tsconfig.defaults.json"], "compilerOptions": { "strict": true } }',
      ],
      ['tsconfig.defaults.json', '{ "compilerOptions": { "noEmit": true } }'],
      ['src/root.ts', 'export const root = 1;'],
      ['scripts/generate.ts', 'export const script = true;'],
      [
        'options-project/tsconfig.json',
        JSON.stringify({ files: [], references: [{ path: './tsconfig.lib.json' }] }),
      ],
      ['options-project/tsconfig.lib.json', '{ "compilerOptions": { "noEmit": true } }'],
      ['options-project/library.ts', 'export const library = true;'],
      [
        'options-consumer/tsconfig.json',
        JSON.stringify({ extends: '../options-project/tsconfig.lib', include: ['*.ts'] }),
      ],
      ['options-consumer/main.ts', 'export const consumer = true;'],
      [
        'solution-excluding-scripts/tsconfig.json',
        JSON.stringify({ files: [], references: [{ path: './app' }], exclude: ['scripts'] }),
      ],
      ['solution-excluding-scripts/app/tsconfig.json', config],
      ['solution-excluding-scripts/app/main.ts', 'export const app = 1;'],
      ['solution-excluding-scripts/scripts/generate.ts', 'export const script = true;'],
      [
        'empty-js/tsconfig.json',
        JSON.stringify({ compilerOptions: { allowJs: true, noEmit: true }, include: ['*.ts'] }),
      ],
      ['empty-js/main.ts', 'import "./empty.js"; export const app = 1;'],
      ['empty-js/empty.js', '// No symbols to index.'],
      ['packages/extra/package.json', '{"name":"extra","version":"1.0.0"}'],
      ['packages/extra/hidden.ts', 'export const hidden = 1;'],
      ['packages/legacy/package.json', '{"name":"legacy","main":"worker.js"}'],
      ['packages/legacy/worker.js', 'module.exports = () => true;'],
      ['default-includes/tsconfig.build.json', '{"compilerOptions":{"strict":true,"noEmit":true}}'],
      ['default-includes/main.ts', 'export const included: number = 1;'],
      [
        'json-import/tsconfig.json',
        '{"compilerOptions":{"moduleResolution":"node10"},"include":["*.ts"]}',
      ],
      ['json-import/data.json', '{"value":1}'],
      ['json-import/main.ts', 'import { value } from "./data.json"; export const answer = value;'],
      [
        'custom-solution/tsconfig.json',
        JSON.stringify({
          files: [],
          references: [{ path: './app/build.json' }, { path: './worker/build.json' }],
        }),
      ],
      ['custom-solution/app/build.json', config],
      ['custom-solution/app/main.ts', 'export const app = 1;'],
      ['custom-solution/worker/build.json', config],
      [
        'custom-solution/worker/main.ts',
        'import value from "absent-fixture"; export const worker = value;',
      ],

      ['collision/tsconfig.json', config],
      ['collision/hello.ts', 'export const lower = 1;'],
      ['collision/Hello.ts', 'export const upper = 1;'],
      ['failed-read/tsconfig.json', config],
      ['failed-read/main.ts', 'export const file = 1;'],
      [
        'solution/tsconfig.json',
        JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] }),
      ],
      [
        'solution/tsconfig.app.json',
        JSON.stringify({
          compilerOptions: { composite: true, noEmit: true },
          include: ['src/*.ts'],
        }),
      ],
      [
        'solution/src/main.ts',
        'import missing from "missing-package"; export const result = missing;',
      ],
      [
        'package.json',
        JSON.stringify({
          name: 'scip-fixture',
          version: '1.0.0',
          scripts: { prepare: 'unused-repository-script' },
          workspaces: ['packages/*'],
        }),
      ],
    ]);
    const indexer = new ScipRepositoryIndex({
      artifacts: directory,
      node: process.env.NARYS_TEST_SCIP_NODE,
      toolDirectory: process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY,
      readFile: ({ path }) =>
        Promise.resolve(
          path.value === 'failed-read/main.ts'
            ? undefined
            : Buffer.from(files.get(path.value) ?? ''),
        ),
    });
    try {
      const inventory = [...files.keys()].map((path) => ({
        path,
        mode: '100644' as const,
        objectId: pinned,
      }));
      const { coverage: output, index } = await indexer.index(
        scipRun,
        inventory,
        new AbortController().signal,
        inventoryDigest,
      );
      expect(output.map(({ project, status, reason }) => [project, status, reason])).toEqual(
        expect.arrayContaining([
          ['missing', AnalysisScopeStatus.Unresolved, 'missing-build-context'],
          ['side-effect', AnalysisScopeStatus.Unresolved, 'missing-build-context'],
          ['shared', AnalysisScopeStatus.Checked, null],
          ['shared', AnalysisScopeStatus.Unexamined, 'excluded-by-narysignore'],
          ['storybook', AnalysisScopeStatus.Unexamined, 'excluded-by-narysignore'],
          ['web', AnalysisScopeStatus.Checked, null],
          ['.', AnalysisScopeStatus.Checked, null],
          ['.', AnalysisScopeStatus.Unexamined, 'outside-typescript-project'],
          ['options-project/tsconfig.lib.json', AnalysisScopeStatus.Checked, null],
          ['options-consumer', AnalysisScopeStatus.Checked, null],
          ['solution-excluding-scripts/app', AnalysisScopeStatus.Checked, null],
          [
            'solution-excluding-scripts',
            AnalysisScopeStatus.Unexamined,
            'outside-typescript-project',
          ],
          ['empty-js', AnalysisScopeStatus.Checked, null],
          ['packages/extra', AnalysisScopeStatus.Unresolved, 'missing-build-context'],
          ['packages/legacy', AnalysisScopeStatus.Unexamined, 'outside-typescript-project'],
          ['collision', AnalysisScopeStatus.Failed, 'index-unavailable'],
          ['failed-read', AnalysisScopeStatus.Failed, 'index-unavailable'],
          ['default-includes/tsconfig.build.json', AnalysisScopeStatus.Checked, null],
          ['json-import', AnalysisScopeStatus.Unresolved, 'missing-build-context'],
          ['custom-solution/app/build.json', AnalysisScopeStatus.Checked, null],
          [
            'custom-solution/worker/build.json',
            AnalysisScopeStatus.Unresolved,
            'missing-build-context',
          ],
          ['solution/tsconfig.app.json', AnalysisScopeStatus.Unresolved, 'missing-build-context'],
        ]),
      );
      expect(output.filter(({ project }) => project === 'solution-excluding-scripts')).toHaveLength(
        1,
      );
      expect(output.filter(({ project }) => project === 'empty-js')).toHaveLength(1);
      expect(output.filter(({ project }) => project.startsWith('tsconfig.'))).toEqual([]);
      const artifacts = await readdir(directory);
      if (index === null) throw new Error('Missing index manifest.');
      expect(artifacts).toContain(index);
      const manifest = z
        .object({
          version: z.literal(3),
          run: z.unknown(),
          inventory: z.string(),
          scopes: z.array(
            z.object({
              id: z.string(),
              project: z.string(),
              status: z.string(),
              reason: z.string().nullable(),
              index: z.string().nullable(),
              config: z.string().optional(),
              sourcePaths: z.array(z.string()).optional(),
              postingPages: z.array(z.object({ path: z.string(), digest: z.string() })).optional(),
              imports: z
                .array(z.object({ from: z.string(), to: z.string(), specifier: z.string() }))
                .optional(),
            }),
          ),
        })
        .parse(JSON.parse(await readFile(join(directory, index), 'utf8')));
      expect(manifest.run).toEqual(scipRun);
      expect(manifest.inventory).toBe(inventoryDigest);
      expect(
        manifest.scopes.find(({ id }) => id === 'typescript:shared')?.sourcePaths?.sort(),
      ).toEqual(['shared/keep.generated.ts', 'shared/model.ts']);
      expect(manifest.scopes.filter(({ project }) => project === 'storybook')).toEqual([
        {
          id: 'excluded:storybook',
          project: 'storybook',
          status: AnalysisScopeStatus.Unexamined,
          reason: 'excluded-by-narysignore',
          index: null,
        },
      ]);
      const web = manifest.scopes.find(({ id }) => id === 'typescript:web');
      expect(web).toMatchObject({
        id: 'typescript:web',
        project: 'web',
        status: AnalysisScopeStatus.Checked,
        reason: null,
        index: output.find(({ project }) => project === 'web')?.index,
        config: 'web/tsconfig.json',
        sourcePaths: ['web/main.ts'],
        imports: [{ from: 'web/main.ts', to: 'shared/model.ts', specifier: '../shared/model' }],
      });
      const webPostings = web?.postingPages?.filter(({ path }) => path === 'web/main.ts') ?? [];
      expect(webPostings).toHaveLength(2);
      const postings = [];
      for (const { digest } of webPostings) {
        const page = z
          .object({
            commit: z.string(),
            index: z.string(),
            path: z.string(),
            postings: z
              .array(
                z.object({
                  kind: z.string(),
                  symbol: z.string(),
                  startByte: z.number(),
                  endByte: z.number(),
                }),
              )
              .max(128),
          })
          .parse(JSON.parse(await readFile(join(directory, digest), 'utf8')));
        expect(page).toMatchObject({
          commit: scipRun.source.commit,
          index: web?.index,
          path: 'web/main.ts',
        });
        postings.push(...page.postings);
      }
      const references = postings.filter(
        ({ kind, symbol }) => kind === 'reference' && symbol.includes('shared'),
      );
      expect(references.length).toBeGreaterThan(128);
      expect(new Set(references.map(({ startByte }) => startByte)).size).toBe(references.length);
      const last = references.at(-1);
      const original = files.get('web/main.ts');
      if (!last || !original) throw new Error('Expected paged pinned references.');
      expect(Buffer.from(original).subarray(last.startByte, last.endByte).toString()).toBe(
        'shared',
      );
      expect(
        manifest.scopes.find(({ project }) => project === 'custom-solution/app/build.json'),
      ).toMatchObject({
        config: 'custom-solution/app/build.json',
        sourcePaths: ['custom-solution/app/main.ts'],
      });
      const node = process.env.NARYS_TEST_SCIP_NODE;
      const tool = process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY;
      if (!node || !tool) throw new Error('SCIP toolchain is unavailable.');
      const readOccurrence = (project: string, document: string, definition: boolean) => {
        const digest = output.find((result) => result.project === project && result.index)?.index;
        if (!digest) throw new Error('Missing SCIP artifact.');
        return z
          .string()
          .min(1)
          .parse(
            JSON.parse(
              execFileSync(
                node,
                [
                  '--eval',
                  `
          const fs = require('node:fs');
          const { scip } = require('@sourcegraph/scip-typescript/dist/src/scip');
          const index = scip.Index.deserializeBinary(new Uint8Array(fs.readFileSync(process.argv[1])));
          const doc = index.documents.find(item => item.relative_path === process.argv[2]);
          const occurrence = doc?.occurrences.find(item => item.symbol.endsWith('/shared().') &&
            Boolean(item.symbol_roles & scip.SymbolRole.Definition) === (process.argv[3] === 'true'));
          console.log(JSON.stringify(occurrence?.symbol ?? null));
        `,
                  join(directory, digest),
                  document,
                  String(definition),
                ],
                { cwd: tool, encoding: 'utf8' },
              ),
            ),
          );
      };
      expect(readOccurrence('web', 'web/main.ts', false)).toBe(
        readOccurrence('shared', 'shared/model.ts', true),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
