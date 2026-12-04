import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { ExtractionAdmission } from '../../src/feature/architecture/application/extraction-admission';
import {
  extractionOutputPath,
  type ManagedExtractionPort,
} from '../../src/feature/architecture/application/extraction-ports';
import {
  RepositoryAnalysis,
  RepositoryExtraction,
  type AnalysisRunReference,
  type PinnedSourceCodeRepositorySource,
} from '../../src/feature/architecture/application/repository-analysis';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
  type TrackedRepositoryEntry,
} from '../../src/feature/architecture/domain/repository-analysis';
import { ExtractionBundle } from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { ExtractionVerifier } from '../../src/feature/architecture/infrastructure/analysis/extraction-verifier';
import { onboardingClaimRules } from '../../src/feature/architecture/infrastructure/analysis/onboarding-claim-rules';
import { ScipRepositoryIndex } from '../../src/feature/architecture/infrastructure/analysis/scip-repository-index';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { SqliteRepositoryAnalysisStore } from '../../src/feature/architecture/infrastructure/stores/repository-analysis-store-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryInventoryEntry,
  repositoryMapClaim,
  repositoryMapPage,
  repositoryMapPublication,
  repositoryMappingComposition,
  repositoryMappingProject,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';

const checkout = process.env.NARYS_TEST_ONBOARDING_CHECKOUT;
const node = process.env.NARYS_TEST_SCIP_NODE;
const toolDirectory = process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY;
const historicalCommit = '47b43af34620cc2165036e130fea7a762e7ba190';
const appCommit = 'd97c1c0e46634dc8ca5f211747c62a37edd71da2';
const singleSessionCommit = '0c4ec008b730e607aa58bcb43212d422bc569111';
const kinds = Object.keys(onboardingClaimRules) as [
  keyof typeof onboardingClaimRules,
  ...(keyof typeof onboardingClaimRules)[],
];
const repositoryId = 'matejpalenik/narys';
const storybook = 'docs/design/prototypes/canvas-storybook/';
const eventKinds = [
  'webhook-event',
  'webhook-receipt',
  'receipt-trigger',
  'trigger-eligibility',
  'merge-scan-attempt',
] as const;
const batchedKinds = kinds.filter((kind) => !eventKinds.some((event) => event === kind));

const stageHints = z.object({
  seeds: z
    .array(
      z.object({
        id: z.string(),
        path: z.string(),
        anchor: z
          .object({ kind: z.string(), startByte: z.number(), endByte: z.number() })
          .optional(),
      }),
    )
    .optional(),
  onboardingCandidates: z
    .array(
      z.object({
        kind: z.enum(kinds),
        evidence: z.array(
          z.object({
            role: z.string(),
            path: z.string(),
            fileSha256: z.string(),
            startByte: z.number(),
            endByte: z.number(),
          }),
        ),
      }),
    )
    .optional(),
});

it
  .runIf(Boolean(checkout && node && toolDirectory))
  .each([historicalCommit, appCommit, singleSessionCommit])(
  'publishes the pinned Narys workflows at %s from scoped recorder artifacts and staged SQLite pages',
  async (commit) => {
    const directory = await mkdtemp(join(tmpdir(), 'narys-pinned-handoffs-'));
    const databasePath = join(directory, 'map.sqlite');
    SqliteMigrations.apply(databasePath);
    let database = SqliteDatabase.open(databasePath);
    const artifacts = new LocalExtractionArtifacts(directory);
    const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', checkout ?? '', ...args], { maxBuffer: 8_000_000 });
    const descriptor = {
      id: repositoryId,
      owner: 'matejpalenik',
      name: 'narys',
      url: 'https://github.com/' + repositoryId,
    };
    const single = commit === singleSessionCommit;
    const run: AnalysisRunReference = {
      runId: 'original-pinned-run',
      workspaceId: 'recorder-workspace',
      ...(single && { onboardingMode: OnboardingMode.SingleSession }),
      source: { branch: 'verified-onboarding', commit, sourceCodeRepository: descriptor },
    };
    const signal = new AbortController().signal;
    try {
      const inventory = git('ls-tree', '-r', '-t', '--full-tree', '-z', commit)
        .toString('utf8')
        .split('\0')
        .flatMap((record) => {
          if (!record) return [];
          const tab = record.indexOf('\t');
          const [mode, , objectId] = record.slice(0, tab).split(' ');
          if (
            !objectId ||
            (mode !== '040000' &&
              mode !== '100644' &&
              mode !== '100755' &&
              mode !== '120000' &&
              mode !== '160000')
          )
            throw new Error('Unsupported tracked entry in pinned fixture.');
          return [
            { path: GitTreePath.fromText(record.slice(tab + 1)), mode, objectId },
          ] satisfies TrackedRepositoryEntry[];
        });
      const entries = new Map(inventory.map((entry) => [entry.path, entry]));
      const inventoryDigest = await write(inventory);
      // Git blobs are immutable. Repeated context reads reuse the same pinned fixture bytes.
      const blobs = new Map<string, Buffer>();
      const source: PinnedSourceCodeRepositorySource = {
        inventory: () => Promise.resolve(inventoryDigest),
        readInventory: (owner, digest) =>
          Promise.resolve(
            owner.source.commit === commit && digest === inventoryDigest ? inventory : [],
          ),
        readFile: ({ run: owner, path, inventory }) => {
          if (owner.source.commit !== commit || inventory !== inventoryDigest)
            return Promise.resolve(undefined);
          const key = path.kind === 'inventory' ? path.value : GitTreePath.fromText(path.value);
          const entry = entries.get(key);
          if (!entry || (entry.mode !== '100644' && entry.mode !== '100755'))
            return Promise.resolve(undefined);
          const bytes = blobs.get(entry.objectId) ?? git('cat-file', 'blob', entry.objectId);
          blobs.set(entry.objectId, bytes);
          return Promise.resolve(bytes);
        },
      };
      let now = Date.now();
      database.db
        .insert(architectureWorkspace)
        .values({
          id: run.workspaceId,
          repositoryId,
          repositoryOwner: descriptor.owner,
          repositoryName: descriptor.name,
          repositoryUrl: descriptor.url,
          selectedPath: '.',
          initialRevision: commit,
          trackedBranch: run.source.branch,
          configuredBy: 'local-recorder',
          createdAt: now,
        })
        .run();
      database.db
        .insert(repositoryAnalysisRun)
        .values({
          id: run.runId,
          workspaceId: run.workspaceId,
          commit,
          status: AnalysisScopeStatus.Queued,
          phase: AnalysisPhase.Inventory,
          nextAttemptAt: now,
          ...(single && { onboardingMode: OnboardingMode.SingleSession }),
        })
        .run();
      const worker = new RepositoryAnalysis({
        source,
        store: new SqliteRepositoryAnalysisStore(database.db),
        indexer: new ScipRepositoryIndex({
          artifacts: directory,
          readFile: (...arguments_) => source.readFile(...arguments_),
          node,
          toolDirectory,
        }),
      });
      await worker.runDueWork({ workspaceId: run.workspaceId, now, signal });
      if (
        database.db.select().from(repositoryAnalysisRun).get()?.status !==
        AnalysisScopeStatus.Checked
      )
        await worker.runDueWork({ workspaceId: run.workspaceId, now: ++now, signal });
      expect(database.db.select().from(repositoryInventoryEntry).all()).toHaveLength(
        inventory.length,
      );
      expect(inventory.some(({ path }) => path.startsWith(storybook))).toBe(true);
      const index = database.db.select().from(repositoryAnalysisRun).get();
      expect(index?.indexDigest).toBeTruthy();
      if (!index?.indexDigest)
        throw new Error('The local pinned fixture needs a sealed TypeScript index.');
      const plan = z
        .object({
          scopes: z.array(
            z.object({
              project: z.string(),
              reason: z.string().nullable().optional(),
              status: z.string().optional(),
              onboardingPaths: z.array(z.string()).optional(),
              sourcePaths: z.array(z.string()).optional(),
            }),
          ),
        })
        .parse(JSON.parse(Buffer.from(await artifacts.read(index.indexDigest)).toString()));
      const project = plan.scopes.find(({ project }) => project === 'apps/narys');
      expect(
        project?.onboardingPaths?.length ?? 0,
        `the pinned first-party index locates a bounded handoff investigation: ${JSON.stringify(plan.scopes.map(({ project, status, reason }) => ({ project, status, reason })))}`,
      ).toBeGreaterThan(0);

      const bundle = await ExtractionBundle.load(
        fileURLToPath(new URL('../../../..', import.meta.url)),
        { artifacts, source },
      );
      const verifier = new ExtractionVerifier(bundle, artifacts);
      let swappedClaimsChecked = false;
      const protocol = new ExtractionAdmission({
        inputs: bundle,
        artifacts,
        verifySelection: verifier.verifySelection.bind(verifier),
        verifyFragment: async (candidate, signal) => {
          const checked = await verifier.verifyFragment(candidate, signal);
          if (!single || swappedClaimsChecked || candidate.attempt.investigation?.ordinal !== 0)
            return checked;
          const reference = z.object({ evidenceId: z.string(), role: z.string() });
          const shape = z.looseObject({
            nodes: z.array(z.looseObject({ id: z.string(), evidenceLinks: z.array(reference) })),
            claims: z.array(
              z.looseObject({
                id: z.string(),
                sourceId: z.string(),
                targetId: z.string(),
                evidenceLinks: z.array(reference),
              }),
            ),
          });
          const output = shape.parse(
            JSON.parse(Buffer.from(await artifacts.read(candidate.artifact)).toString()),
          );
          const initial = output.claims.find(({ evidenceLinks }) =>
            evidenceLinks.some(({ role }) => role === 'claim-update'),
          );
          const scan = output.claims.find(({ evidenceLinks }) =>
            evidenceLinks.some(({ role }) => role === 'scan-lease-claim'),
          );
          if (!initial || !scan) throw new Error('Expected both work attempt candidates.');
          expect(checked?.map.relationships.map(({ kind }) => kind)).toEqual(
            expect.arrayContaining(['Claimed by', 'Claims scan']),
          );
          const swap = (claim: typeof initial, evidence: typeof scan) => ({
            ...claim,
            evidenceLinks: evidence.evidenceLinks,
          });
          const affected = new Set([
            initial.sourceId,
            initial.targetId,
            scan.sourceId,
            scan.targetId,
          ]);
          const wrong = await write({
            ...output,
            claims: [
              swap(initial, scan),
              swap(scan, initial),
              ...output.claims.filter(
                ({ id, evidenceLinks }) =>
                  id !== initial.id &&
                  id !== scan.id &&
                  !evidenceLinks.some(
                    ({ role }) => role === 'claim-update' || role === 'scan-lease-claim',
                  ),
              ),
            ],
            nodes: output.nodes.map((node) =>
              affected.has(node.id)
                ? {
                    ...node,
                    evidenceLinks: [
                      node.id === initial.sourceId || node.id === initial.targetId
                        ? scan.evidenceLinks[0]
                        : initial.evidenceLinks[0],
                    ].filter(Boolean),
                  }
                : node,
            ),
          });
          const rejected = await verifier.verifyFragment({ ...candidate, artifact: wrong }, signal);
          expect(rejected).toBeDefined();
          expect(rejected?.map.relationships.map(({ kind }) => kind)).not.toContain('Claimed by');
          expect(rejected?.map.relationships.map(({ kind }) => kind)).not.toContain('Claims scan');
          expect(rejected?.map.relationships.map(({ kind }) => kind)).toContain('Can reach');
          swappedClaimsChecked = true;
          return checked;
        },
      });
      const outcomes = new Map<string, Awaited<ReturnType<typeof write>>>();
      const submittedKinds = new Set<string>();
      const workStages = new Map<string, string>();
      const recoveredByCorrection = new Set([
        'pinned-inventory',
        'sealed-publication',
        'managed-provider',
      ]);
      const laterPages = new Set<number>();
      const seedAnchors = new Map<string, { path: string; startByte: number; endByte: number }>();
      const expectedSeedFiles = new Map<string, Buffer>();
      const remote: ManagedExtractionPort = {
        reserve: (attempt) =>
          Promise.resolve('fixture-session-' + (attempt.projectSessionKey ?? attempt.taskId)),
        start: async ({ attempt, sessionId, signal }) => {
          const request = await bundle.request(attempt);
          const staged = await bundle.stage(attempt, signal);
          const stagedPaths = [...staged.keys()].filter((path) =>
            path.startsWith('/workspace/inputs/source/'),
          );
          expect(stagedPaths.every((path) => !path.includes(storybook))).toBe(true);
          if (single) expect(stagedPaths.length).toBeGreaterThan(72);
          else expect(stagedPaths.length).toBeLessThanOrEqual(72);
          const envelope = {
            schemaVersion: 1,
            runId: request.runId,
            taskId: request.taskId,
            attemptId: request.attemptId,
            source: request.source,
            registryDigest: request.registryDigest,
            requestDigest: request.requestDigest,
          };
          const scopeId = request.scope.id;
          const indexBytes = staged.get('/workspace/' + request.indexes[0]?.path);
          if (!indexBytes) throw new Error('Expected the checked scoped compiler locators.');
          const scoped = stageHints.parse(JSON.parse(Buffer.from(indexBytes).toString()));
          const hints = scoped.onboardingCandidates ?? [];
          expect(scoped.seeds?.map(({ id }) => id)).toEqual(request.scope.seedIds);
          const page = attempt.investigation?.followUp?.candidatePage;
          if (page !== undefined) laterPages.add(page);
          for (const { id, path, anchor } of scoped.seeds ?? []) {
            if (!anchor) continue;
            const stagedBytes = staged.get('/workspace/inputs/source/' + path);
            const pinned = expectedSeedFiles.get(path) ?? git('show', commit + ':' + path);
            expectedSeedFiles.set(path, pinned);
            expect(Buffer.from(stagedBytes ?? []).equals(pinned)).toBe(true);
            expect(anchor.startByte).toBeLessThan(anchor.endByte);
            expect(anchor.endByte).toBeLessThanOrEqual(stagedBytes?.length ?? 0);
            const location = { path, startByte: anchor.startByte, endByte: anchor.endByte };
            const previous = seedAnchors.get(id);
            if (previous) expect(previous).toEqual(location);
            else seedAnchors.set(id, location);
          }
          const turnId = 'fixture-turn-' + attempt.taskId;
          if (single && request.workContext) {
            const bytes = staged.get('/workspace/' + request.workContext.path);
            if (!bytes) throw new Error('Expected the content-addressed work context.');
            const context = z
              .object({
                stage: z.string(),
                missingEvidence: z.array(z.object({ owner: z.string(), role: z.string() })),
                acceptedClaimPages: z.array(z.string()),
              })
              .parse(JSON.parse(Buffer.from(bytes).toString()));
            workStages.set(turnId, context.stage);
            if (context.stage === 'repair-proof') {
              expect(context.acceptedClaimPages.length).toBeGreaterThan(0);
              expect(context.missingEvidence).toEqual(
                expect.arrayContaining(
                  ['inventory-invocation', 'admitted-output', 'managed-invocation'].map((role) => ({
                    owner: 'source',
                    role,
                  })),
                ),
              );
            }
          }
          if (!outcomes.has(turnId)) {
            const evidence = hints.flatMap(({ evidence }, offset) =>
              evidence.map((item, index) => ({
                ...item,
                id: 'span-' + offset + '-' + index,
              })),
            );
            const { nodes, claims } = hints.reduce(
              ({ nodes, claims }, hint, offset) => {
                const rule = onboardingClaimRules[hint.kind];
                submittedKinds.add(hint.kind);
                const refs = evidence
                  .filter(({ id }) => id.startsWith('span-' + offset + '-'))
                  .map(({ id, role }) => ({ evidenceId: id, role }));
                const sourceId = 'source-' + offset;
                const targetId = 'target-' + offset;
                for (const [id, [moduleId, type, role]] of [
                  [sourceId, rule.from],
                  [targetId, rule.to],
                ] as const) {
                  nodes.push({
                    id,
                    moduleId,
                    ruleId: type,
                    typeIris: [type],
                    label: id,
                    attributes: {},
                    identity: { scheme: 'source-occurrence-v1', key: { id } },
                    evidenceLinks: refs
                      .filter((ref) => ref.role === role)
                      .map((reference) =>
                        single &&
                        (attempt.investigation?.ordinal ?? 0) < 2 &&
                        id === sourceId &&
                        recoveredByCorrection.has(hint.kind)
                          ? { ...reference, role: 'source-anchor' }
                          : reference,
                      ),
                  });
                }
                claims.push({
                  id: 'handoff-' + offset,
                  moduleId: rule.module,
                  ruleId: rule.predicate,
                  predicateIri: rule.predicate,
                  sourceId,
                  targetId,
                  occurrenceKey: { id: 'handoff-' + offset },
                  basis: 'possible-behavior',
                  qualifiers: {},
                  evidenceLinks: refs,
                });
                return { nodes, claims };
              },
              { nodes: [] as object[], claims: [] as object[] },
            );
            const evidenceRows = evidence.map(({ id, path, fileSha256, startByte, endByte }) => ({
              id,
              path,
              fileSha256,
              startByte,
              endByte,
            }));
            const output =
              attempt.mode === 'extract'
                ? {
                    ...envelope,
                    scopeId,
                    selectionDigest: attempt.selection,
                    status: hints.length > 0 ? 'partial' : 'blocked',
                    nodes,
                    claims,
                    evidence: evidenceRows,
                    dependencies: [],
                    unresolved: [],
                    limitations: ['This offline recorder provides the named handoff candidates.'],
                    coverage:
                      request.scope.seedIds?.map((seedId) => ({
                        scopeId,
                        seedId,
                        moduleId: 'backend',
                        status: 'unexamined',
                        reason: 'recorder-only-verifies-named-handoff-candidates',
                      })) ?? [],
                  }
                : {
                    ...envelope,
                    scopes: [{ id: scopeId, root: request.scope.root, kind: 'typescript-project' }],
                    decisions:
                      evidenceRows.length === 0
                        ? []
                        : [...bundle.modules.values()].map(({ id, version, digest }) => ({
                            scopeId,
                            module: { id, version, digest },
                            basis: 'direct-evidence',
                            status: 'selected',
                            reason: 'Record pinned source for the bounded fixture.',
                            evidenceIds: [evidenceRows[0]?.id],
                          })),
                    evidence: evidenceRows.slice(0, 1),
                    gaps: [],
                  };
            outcomes.set(turnId, await write(output));
          }
          return { sessionId, turnId, artifactPath: extractionOutputPath(attempt) };
        },
        observe: ({ turnId }) => {
          const artifact = outcomes.get(turnId);
          if (!artifact) throw new Error('Unexpected root turn.');
          return Promise.resolve({ kind: 'completed', artifact });
        },
      };
      let resumed = false;
      // Each primary input can own one investigation and schedule one bounded follow-up.
      const maximumTicks = (project?.sourcePaths?.length ?? 0) * 2 * 10 + 64;
      for (let tick = 0; tick < maximumTicks; tick++) {
        const previous = database.db.select().from(repositoryExtraction).get();
        if (previous?.completedAt != null) break;
        now = Math.max(now + 1, previous?.nextAttemptAt ?? now);
        await new RepositoryExtraction({
          store: new SqliteExtractionStore(database.db),
          protocol,
          remote,
          artifacts,
          registry: bundle.registry,
        }).runDueWork({ workspaceId: run.workspaceId, now, signal });
        if (
          !resumed &&
          database.db.select().from(repositoryMappingComposition).get()?.checkpoint.phase ===
            'sealed'
        ) {
          expect(database.db.select().from(repositoryMapPublication).all()).toEqual([]);
          database.close();
          database = SqliteDatabase.open(databasePath);
          resumed = true;
        }
      }
      const historicalKinds = [
        'api-sqlite',
        'browser-api',
        'sqlite-worker',
        'worker-github',
      ] as const;
      expect([...submittedKinds].sort()).toEqual(
        expect.arrayContaining(
          commit === historicalCommit ? [...historicalKinds] : single ? kinds : batchedKinds,
        ),
      );
      if (single) expect(laterPages.size).toBe(0);
      else {
        expect(laterPages.size).toBeGreaterThan(0);
        expect(
          [...Map.groupBy(seedAnchors.values(), ({ path }) => path).values()].some(
            (anchors) => new Set(anchors.map(({ startByte }) => startByte)).size > 1,
          ),
        ).toBe(true);
      }
      const progress = database.db
        .select()
        .from(repositoryMappingProject)
        .all()
        .map(({ checkpoint: scope }) => ({
          status: scope.status,
          phase: scope.phase,
          reason: scope.reason,
          ordinal: scope.investigationProgress?.ordinal,
          offset: scope.investigationProgress?.sourceOffset,
          pendingBindings: scope.investigationProgress?.followUps?.length,
        }));
      expect(resumed, JSON.stringify(progress)).toBe(true);
      expect(database.db.select().from(repositoryMapPublication).all()).toMatchObject([{ commit }]);
      if (single) {
        expect(swappedClaimsChecked).toBe(true);
        expect([...workStages.values()].filter((stage) => stage === 'repair-proof')).toHaveLength(
          1,
        );
        const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
        const firstDecision = receipts.find(({ ordinal }) => ordinal === 0)?.outcome
          .decisionArtifact;
        if (!firstDecision)
          throw new Error('Expected local diagnostics from the incomplete first turn.');
        const diagnostics = z
          .object({
            declined: z.array(
              z.object({
                reason: z.string(),
                missingEvidence: z
                  .array(z.object({ owner: z.string(), role: z.string() }))
                  .optional(),
              }),
            ),
          })
          .parse(JSON.parse(Buffer.from(await artifacts.read(firstDecision)).toString()));
        const roles = diagnostics.declined
          .filter(({ reason }) => reason === 'missing-evidence-role')
          .flatMap(({ missingEvidence }) => missingEvidence ?? [])
          .filter(({ owner }) => owner === 'source')
          .map(({ role }) => role);
        for (const role of ['inventory-invocation', 'admitted-output', 'managed-invocation'])
          expect(roles).toContain(role);
        expect(receipts.at(-1)?.outcome.reason).toBe('no-analysis-progress');
      }
      const pages = database.db.select().from(repositoryMapPage).all();
      const root = pages.find((item) => item.scopeId === 'root')?.payload;
      expect(root?.elements.map(({ name }) => name).sort()).toEqual(
        expect.arrayContaining([
          'Browser',
          'GitHub',
          'SQLite',
          'Web server',
          'Worker',
          ...(commit !== historicalCommit ? ['Model providers'] : []),
        ]),
      );
      expect(root?.relationships.map(({ kind }) => kind)).toEqual(
        expect.arrayContaining(
          (commit === historicalCommit ? historicalKinds : single ? kinds : batchedKinds).map(
            (kind) => onboardingClaimRules[kind].view,
          ),
        ),
      );
      const claims = database.db
        .select()
        .from(repositoryMapClaim)
        .all()
        .filter(({ scopeId }) => scopeId === 'root');
      expect(claims.length).toBeGreaterThanOrEqual(historicalKinds.length);
      for (const { observation } of claims) {
        expect(observation.evidence).toMatchObject({ revision: commit });
        expect(observation.targetEvidence).toMatchObject({ revision: commit });
        expect(observation.additionalEvidence?.length).toBeGreaterThan(0);
        const spans = [
          observation.evidence,
          observation.targetEvidence,
          ...(observation.additionalEvidence ?? []),
        ];
        for (const span of spans) {
          if (!span) throw new Error('Missing decisive evidence.');
          const src = git('show', commit + ':' + span.path)
            .toString('utf8')
            .split('\n');
          expect(src.slice(span.startLine - 1, span.endLine).join('\n')).toContain(
            span.excerpt.trimEnd(),
          );
        }
      }
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
  180_000,
);
