import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  RepositoryExtraction,
  type IndexedRevision,
  type PinnedSourceCodeRepositorySource,
} from '../../src/feature/architecture/application/repository-analysis';
import {
  extractionOutputPath,
  type TaskAttempt,
  type ExtractionProtocol,
  type ExtractionScope,
  type ManagedExtractionPort,
  type ManagedTurn,
} from '../../src/feature/architecture/application/extraction-ports';
import { ExtractionAdmission } from '../../src/feature/architecture/application/extraction-admission';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
  OnboardingMode,
} from '../../src/feature/architecture/domain/repository-analysis';
import {
  canonicalExtractionJson,
  ExtractionBundle,
  type ExtractionRequest,
  extractionDigest,
} from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { ExtractionVerifier } from '../../src/feature/architecture/infrastructure/analysis/extraction-verifier';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';
import { ScipRepositoryIndex } from '../../src/feature/architecture/infrastructure/analysis/scip-repository-index';
import {
  projectIndexScopeId,
  type TrackedRepositoryEntry,
} from '../../src/feature/architecture/domain/repository-analysis';
import { SqliteDatabase } from '../../src/feature/architecture/infrastructure/adapters/sqlite/database-sqlite';
import {
  architectureWorkspace,
  repositoryAnalysisRun,
  repositoryCoverageEntry,
  repositoryExtraction,
  repositoryExtractionInvestigation,
  repositoryMapClaim,
  repositoryMapPage,
  repositoryMapPublication,
  repositoryMappingComposition,
  repositoryMappingProject,
  repositoryMappingRegion,
  repositoryMappingWork,
} from '../../src/feature/architecture/infrastructure/adapters/sqlite/schema-sqlite';
import { SqliteMigrations } from '../../src/feature/architecture/infrastructure/migrations/migrate-sqlite';
import { SqliteExtractionStore } from '../../src/feature/architecture/infrastructure/stores/extraction-store-sqlite';
import { firstMapFixture } from '../fixtures/first-map';
import { sql } from 'drizzle-orm';
import { InvestigationPlan } from '../../src/feature/architecture/infrastructure/analysis/investigation-plan';
import { repositoryWorkflowSource } from '../fixtures/repository-workflow';
import { SourceEvidenceSchema } from '../../src/feature/architecture/view-contract';
import { OntologyEvidenceChecker } from '../../src/feature/architecture/infrastructure/analysis/ontology-evidence-checker';

const vocab = {
  source: 'urn:uuid:c4512662-4bdc-4721-971a-bb0540e210a4',
  binding: 'urn:uuid:e1f3d99c-5980-45b4-9dd3-2b210b5d0f3c',
  callable: 'urn:uuid:ccbcb801-8a62-46da-9ad1-02435b70ac16',
  written: 'urn:uuid:7a751fd7-59e8-423c-9689-ccea9c664d53',
  writtenText: 'urn:uuid:7d4680cb-9138-4e29-bd37-2a2870846e7a',
  bindingLevel: 'urn:uuid:09949274-86bf-42c5-bff3-33259bf7a1d4',
  hasCallable: 'urn:uuid:8381b6fe-d7c4-4021-967d-5c5536201000',
  hasWritten: 'urn:uuid:bd588432-ebdb-4aa7-9093-0991b9f7e080',
} as const;

it('stages all policy-selected project source in one snapshot beyond the batch limits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'narys-project-snapshot-'));
  try {
    const root = 'apps/main';
    const commit = 'a'.repeat(40);
    const run = {
      workspaceId: 'snapshot-workspace',
      runId: 'snapshot-run',
      onboardingMode: OnboardingMode.SingleSession as const,
      source: {
        branch: 'main',
        commit,
        sourceCodeRepository: {
          id: 'fixture/repo',
          owner: 'fixture',
          name: 'repo',
          url: 'https://github.com/fixture/repo',
        },
      },
    };
    const sources = new Map<string, string>([
      ['narys.toml', 'projects = ["apps/"]'],
      ['.narysignore', '/apps/main/ignored.ts\n/apps/storybook/\n'],
      [`${root}/tsconfig.json`, '{}'],
      [`${root}/eslint.config.mjs`, 'export default [];'],
      [`${root}/ignored.ts`, 'export const ignored = true;'],
      ['apps/website/tsconfig.json', '{}'],
      ['apps/website/index.ts', 'export const website = true;'],
      ['apps/storybook/example.ts', 'export const outside = true;'],
      ['packages/shared/config.ts', 'export const outside = true;'],
    ]);
    const indexedPaths = Array.from({ length: 76 }, (_, i) => `${root}/file${i}.ts`);
    for (const [i, path] of indexedPaths.entries())
      sources.set(path, `export const v${i} = 1; // ${'x'.repeat(6_000)}`);
    const paths = [...sources].map(([path, body]) => ({
      path: GitTreePath.fromText(path),
      objectId: extractionDigest(body).slice(0, 40),
      mode: '100644' as const,
    }));
    const artifacts = new LocalExtractionArtifacts(directory);
    const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
    const inventory = await write(paths);
    const coverage = {
      project: root,
      status: AnalysisScopeStatus.Checked,
      reason: null,
      index: await write('index'),
    };
    const website = { ...coverage, project: 'apps/website', index: await write('website') };
    const index = await write({
      version: 3,
      run,
      inventory,
      policy: {
        kind: 'configured',
        configurationBlob: paths[0]?.objectId,
        ignoreBlob: paths[1]?.objectId,
      },
      scopes: [
        {
          ...coverage,
          id: projectIndexScopeId(coverage),
          config: `${root}/tsconfig.json`,
          sourcePaths: indexedPaths,
          imports: [],
        },
        {
          ...website,
          id: projectIndexScopeId(website),
          config: 'apps/website/tsconfig.json',
          sourcePaths: ['apps/website/index.ts'],
          imports: [],
        },
      ],
    });
    const bundle = await ExtractionBundle.load(
      fileURLToPath(new URL('../../../..', import.meta.url)),
      {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () => Promise.resolve(paths),
          readFile: ({ path }) => {
            const body = sources.get(path.value);
            return Promise.resolve(body === undefined ? undefined : Buffer.from(body));
          },
        },
      },
    );
    const indexed = {
      run,
      inventory,
      index,
      registry: bundle.registry,
      projectScopeIds: [projectIndexScopeId(coverage), projectIndexScopeId(website)],
    };
    const signal = new AbortController().signal;
    const [scope, websiteScope] = await bundle.plan(indexed, signal, true);
    if (!scope || !websiteScope) throw new Error('Expected the configured projects');
    const attempt = await bundle.prepare(indexed, scope, null, signal);
    const staged = await bundle.stage(attempt, signal);
    const uploaded = [...staged.keys()].filter((path) =>
      path.startsWith('/workspace/inputs/source/'),
    );
    expect(uploaded.sort()).toEqual(
      [...indexedPaths, `${root}/tsconfig.json`, `${root}/eslint.config.mjs`]
        .map((path) => `/workspace/inputs/source/${path}`)
        .sort(),
    );
    expect(attempt.investigation?.followUps).toBeUndefined();
    expect(attempt.sourceComplete).toBe(true);
    const websiteAttempt = await bundle.prepare(indexed, websiteScope, null, signal);
    const websiteStage = await bundle.stage(websiteAttempt, signal);
    expect(
      [...websiteStage.keys()]
        .filter((path) => path.startsWith('/workspace/inputs/source/'))
        .sort(),
    ).toEqual([
      '/workspace/inputs/source/apps/website/index.ts',
      '/workspace/inputs/source/apps/website/tsconfig.json',
    ]);
    expect(websiteAttempt.projectSessionKey).not.toBe(attempt.projectSessionKey);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('preserves long inspector coordinates with a bounded excerpt', () => {
  const revision = 'a'.repeat(40);
  const evidence = {
    workspaceId: 'workspace',
    scopeId: 'root',
    claimId: 'claim',
    revision,
    path: 'schema.sql',
    startLine: 70_000,
    endLine: 120_001,
    excerpt: 'CREATE TABLE entries (id integer);',
    url: `https://github.com/example/project/blob/${revision}/schema.sql#L70000-L120001`,
  };
  expect(SourceEvidenceSchema.parse(evidence)).toEqual(evidence);
  expect(SourceEvidenceSchema.safeParse({ ...evidence, excerpt: 'x'.repeat(8001) }).success).toBe(
    false,
  );
});

it('retains the next eligible workflow when a bounded source bundle fills', async () => {
  const project = 'services/api';
  const orders = project + '/src/orders.ts';
  const refunds = project + '/src/refunds.ts';
  const storage = project + '/src/storage.ts';
  const plan = new InvestigationPlan({
    paths: [orders, refunds, storage],
    context: [project + '/package.json', project + '/tsconfig.json'],
    dependencies: new Map([
      [orders, [storage]],
      [refunds, [storage]],
    ]),
    read: (path) => {
      const source = repositoryWorkflowSource.get(path);
      return Promise.resolve(source === undefined ? undefined : Buffer.from(source));
    },
  });
  const first = await plan.prepare(0, new AbortController().signal);
  expect([...first.files.keys()]).toContain(orders);
  expect([...first.files.keys()]).not.toContain(refunds);
  expect([...first.files.keys()]).toContain(storage);
  expect(first.nextSourceOffset).toBe(1);
  const second = await plan.prepare(first.nextSourceOffset, new AbortController().signal);
  expect([...second.files.keys()]).toContain(refunds);
  expect([...second.files.keys()]).toContain(storage);
  expect(second.exhausted).toBe(true);
  expect([...first.ownedPaths, ...second.ownedPaths]).toEqual([orders, refunds, storage]);
});

it('resumes a source file larger than a turn at a valid UTF-8 byte boundary', async () => {
  const text = 'x'.repeat(399_999) + 'é\nexport const tail = true;\n';
  const bytes = Buffer.from(text);
  const plan = new InvestigationPlan({
    paths: ['large.ts'],
    context: [],
    dependencies: new Map(),
    read: () => Promise.resolve(bytes),
  });
  const signal = new AbortController().signal;
  const first = await plan.prepare(0, signal);
  expect(first).toMatchObject({
    nextSourceOffset: 0,
    nextSourceByteOffset: 399_999,
    exhausted: false,
    gaps: [],
  });
  const next = await plan.prepare(
    first.nextSourceOffset,
    signal,
    1,
    [],
    first.nextSourceByteOffset,
  );
  expect(next).toMatchObject({ nextSourceOffset: 1, exhausted: true, gaps: [] });
  expect(Buffer.concat([...first.files.values(), ...next.files.values()])).toEqual(bytes);
});

it('keeps compiler imports as context without scheduling their transitive closure', async () => {
  const size = new Map([
    ['route.ts', 170_000],
    ['unrelated.ts', 231_000],
    ['command.ts', 15_000],
    ['store.ts', 180_000],
  ]);
  const dependencies = new Map([
    ['route.ts', ['command.ts']],
    ['command.ts', ['store.ts']],
  ]);
  const plan = new InvestigationPlan({
    paths: [...size.keys()],
    context: [],
    dependencies,
    read: (path) => Promise.resolve(Buffer.alloc(size.get(path) ?? 0, 'x')),
  });
  const signal = new AbortController().signal;
  const first = await plan.prepare(0, signal);
  expect([...first.files.keys()]).toEqual(['route.ts', 'command.ts']);
  expect(first.followUps).toEqual([]);
  expect(first.nextSourceOffset).toBe(1);
});

it.each([
  'upload and promotion',
  'expired prepared cursor',
  'expired unavailable source',
  'expired blocked source read',
  'expired blocked follow-up context read',
  'expired source read after tick timeout',
  'cross-batch binding',
  'follow-up clears only its checked binding',
  'mixed examined and unexamined coverage',
  'partial turn with tool-budget continuation',
  'same-session project continuation',
  'same-session repeated output without progress',
  'same-session replacement after environment loss',
  'selection budget with continuation',
  'oversized extraction with continuation',
  'unlocalized fragment limitation',
] as const)(
  'recovers bounded investigations after interruption during %s',
  async (interruption) => {
    const directory = await mkdtemp(join(tmpdir(), 'narys-two-workflows-'));
    const path = join(directory, 'map.sqlite');
    SqliteMigrations.apply(path);
    let database = SqliteDatabase.open(path);
    const artifacts = new LocalExtractionArtifacts(directory);
    const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
    const replaceSession = interruption === 'same-session replacement after environment loss';
    const stalledSession = interruption === 'same-session repeated output without progress';
    const single =
      interruption === 'same-session project continuation' || replaceSession || stalledSession;
    const run = {
      workspaceId: 'repository-workflow',
      runId: 'workflow-run',
      ...(single && { onboardingMode: OnboardingMode.SingleSession as const }),
      source: {
        branch: 'main',
        commit: 'a'.repeat(40),
        sourceCodeRepository: {
          id: 'fixture/workflows',
          owner: 'fixture',
          name: 'workflows',
          url: 'https://github.com/fixture/workflows',
        },
      },
    };
    const root = 'services/api';
    const route = root + '/src/route.ts';
    const storage = root + '/src/storage.ts';
    const orders = root + '/src/orders.ts';
    const extra = root + '/src/z-extra.ts';
    const refunds = root + '/src/refunds.ts';
    const resolveBinding = interruption === 'follow-up clears only its checked binding';
    const blockedFollowUp = interruption === 'expired blocked follow-up context read';
    const followUpCase =
      interruption === 'cross-batch binding' || resolveBinding || blockedFollowUp;
    const unavailableSource = interruption === 'expired unavailable source';
    const blockedRead = interruption === 'expired blocked source read';
    const tickTimeout = interruption === 'expired source read after tick timeout';
    const deadlineCase =
      unavailableSource ||
      blockedRead ||
      blockedFollowUp ||
      tickTimeout ||
      interruption === 'expired prepared cursor';
    const mixedCoverage = interruption === 'mixed examined and unexamined coverage';
    const budgetContinuation =
      interruption === 'partial turn with tool-budget continuation' || single;
    const selectionBudget = interruption === 'selection budget with continuation';
    const oversizedExtraction = interruption === 'oversized extraction with continuation';
    const limitationOnly = interruption === 'unlocalized fragment limitation';
    const unexamined = root + '/src/aaa.ts';
    const limitReason = 'The extraction tool-call budget expired before examining this file.';
    let sourceAvailable = true;
    let blocked = false;
    let tickSignal: AbortController | undefined;
    const blobReads: string[] = [];
    const sources = new Map(repositoryWorkflowSource);
    const uploaded = new Set<string>();
    let lostTurn: string | undefined;
    if (mixedCoverage) sources.set(unexamined, 'export const unrelated = 1;');
    const imports = ['orders', 'refunds'].map((name) => ({
      from: root + `/src/${name}.ts`,
      to: storage,
      specifier: './storage',
    }));
    if (followUpCase) {
      sources.set(
        storage,
        "import { finish } from './z-extra';\nexport function store() { return finish(); }",
      );
      sources.set(
        extra,
        `export function finish() { return "stored"; }\n// ${'s'.repeat(110_000)}`,
      );
      imports.push({ from: storage, to: extra, specifier: './z-extra' });
      sources.set(root + '/src/api.prefill.ts', '// ' + 'p'.repeat(90_000));
      sources.set(
        orders,
        [
          "import { store } from './storage';",
          "import { finish } from './z-extra';",
          'export function continueOrder() { return finish(); }',
          'export function orders() { return store(); }',
          ...(resolveBinding
            ? [
                "import { unknownTarget } from './unavailable';",
                'export function unresolvedOrder() { return unknownTarget(); }',
              ]
            : []),
          '// ' + 'o'.repeat(220_000),
        ].join('\n'),
      );
      imports.push({ from: orders, to: extra, specifier: './z-extra' });
    } else if (deadlineCase) {
      sources.set(
        extra,
        `import { store } from './storage';\nexport function extra() { return store(); }\n// ${'s'.repeat(220_000)}`,
      );
      imports.push({ from: extra, to: storage, specifier: './storage' });
    }
    const sourcePaths = [...sources.keys()].filter((name) => name.endsWith('.ts'));
    const paths = [...sources].map(([name, contents]) => ({
      path: GitTreePath.fromText(name),
      objectId: extractionDigest(contents).slice(0, 40),
      mode: '100644' as const,
    }));
    const inventory = await write(paths);
    const coverage = {
      project: root,
      status: AnalysisScopeStatus.Checked,
      reason: null,
      index: await write('index'),
    };
    const index = await write({
      version: 3,
      run,
      inventory,
      policy: { kind: 'repository', configurationBlob: null, ignoreBlob: null },
      scopes: [
        {
          ...coverage,
          id: projectIndexScopeId(coverage),
          config: root + '/tsconfig.json',
          sourcePaths,
          imports,
        },
      ],
    });
    const bundle = await ExtractionBundle.load(
      fileURLToPath(new URL('../../../..', import.meta.url)),
      {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () =>
            sourceAvailable
              ? Promise.resolve(paths)
              : Promise.reject(new Error('Pinned source unavailable after restart.')),
          readFile: ({ path, signal }) => {
            blobReads.push(path.value);
            if (blocked && path.value === (blockedFollowUp ? extra : refunds)) {
              tickSignal?.abort(new DOMException('Worker tick timeout', 'TimeoutError'));
              signal.throwIfAborted();
              return Promise.reject(new Error('The pinned blob could not be read.'));
            }
            const contents = sources.get(path.value);
            return Promise.resolve(contents === undefined ? undefined : Buffer.from(contents));
          },
        },
      },
    );
    const verifier = new ExtractionVerifier(bundle, artifacts);
    const protocol = new ExtractionAdmission({
      inputs: bundle,
      artifacts,
      verifySelection: verifier.verifySelection.bind(verifier),
      verifyFragment: verifier.verifyFragment.bind(verifier),
    });
    const backend = bundle.modules.get('backend');
    const routeText = repositoryWorkflowSource.get(route);
    if (!backend || !routeText)
      throw new Error('Missing recorder source or approved backend ontology.');
    const recorded = new Map<
      string,
      { attempt: TaskAttempt; turn: ManagedTurn; artifact: Awaited<ReturnType<typeof write>> }
    >();
    const resumedTurns = new Set<string>();
    const polls = new Map<string, number>();
    let interruptedStage: string | undefined;
    let interruptedSubmit: string | undefined;
    let checkpointReused = false;
    let recorderFailure: string | undefined;
    const proof = (evidenceId: string) => [{ evidenceId, role: vocab.source }];
    const recorder: ManagedExtractionPort = {
      reserve: (attempt) =>
        Promise.resolve('session-' + (attempt.projectSessionKey ?? attempt.attemptId)),
      start: async ({ attempt, sessionId, signal, staging, rememberStaging }) => {
        const request = await bundle.request(attempt);
        const stage = await bundle.stage(attempt, signal);
        if (single) {
          for (const path of stage.keys()) {
            if (
              !path.startsWith('/workspace/inputs/source/') ||
              staging?.uploadedPaths.includes(path)
            )
              continue;
            const upload = `${sessionId}:${path}`;
            expect(uploaded.has(upload), 'previously acknowledged source was restaged').toBe(false);
            uploaded.add(upload);
          }
          rememberStaging?.({
            environmentId: 'recorder',
            uploadedPaths: [...new Set([...(staging?.uploadedPaths ?? []), ...stage.keys()])],
          });
        }
        if (attempt.investigation?.followUp) {
          expect(attempt.investigation.ownedPaths).toEqual([]);
          expect(attempt.investigation.nextSourceOffset).toBe(attempt.investigation.sourceOffset);
          if (selectionBudget || oversizedExtraction) {
            expect(request.scope.allowedPaths).toContain(attempt.investigation.followUp.seed);
            expect(request.scope.allowedPaths).not.toContain(refunds);
          } else
            expect(request.scope.allowedPaths).toEqual(
              expect.arrayContaining(budgetContinuation ? [orders, storage] : [orders, extra]),
            );
          expect(request.scope.seedIds).toHaveLength(1);
        }
        if (!interruptedStage) {
          interruptedStage = attempt.submissionKey;
          rememberStaging?.({
            environmentId: 'recorder',
            uploadedPaths: single ? [...stage.keys()] : ['/workspace/inputs/request.json'],
          });
          throw new Error('Interrupted after staging one file.');
        }
        if (attempt.submissionKey === interruptedStage)
          checkpointReused =
            staging?.uploadedPaths.includes(
              single
                ? `/workspace/inputs/tasks/${attempt.attemptId}/request.json`
                : '/workspace/inputs/request.json',
            ) === true;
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
        const prior = recorded.get(attempt.submissionKey);
        if (prior) {
          resumedTurns.add(prior.turn.turnId);
          return prior.turn;
        }
        const mixedBatch =
          stalledSession ||
          ((mixedCoverage || budgetContinuation) && attempt.investigation?.ordinal === 0);
        let output: unknown;
        if (attempt.mode === 'select') {
          output = {
            ...envelope,
            scopes: [{ id: scopeId, root, kind: 'typescript-project' }],
            decisions: [
              {
                scopeId,
                module: { id: backend.id, version: backend.version, digest: backend.digest },
                basis: 'direct-evidence',
                status: 'selected',
                reason: 'Registers a Fastify route.',
                evidenceIds: ['entry'],
              },
            ],
            evidence: [
              {
                id: 'entry',
                path: route,
                startByte: 0,
                endByte: routeText.length,
                fileSha256: extractionDigest(routeText),
              },
            ],
            gaps:
              selectionBudget && attempt.investigation?.ordinal === 0
                ? [{ scopeId, detail: 'tool-budget' }]
                : [],
          };
        } else {
          if (single) {
            const pointer = request.workContext;
            const work = pointer && stage.get('/workspace/' + pointer.path);
            if (!work) throw new Error('Expected the trusted single-session work context.');
            await expect(
              bundle.stage(
                {
                  ...attempt,
                  proofProfile: extractionDigest('foreign proof profile'),
                },
                signal,
              ),
            ).rejects.toThrow('Stored work context does not match its checked assignment.');
            const info = JSON.parse(Buffer.from(work).toString()) as {
              stage: string;
              pending: { seedId: string; path: string }[];
              acceptedClaimPages: string[];
            };
            const primary = attempt.investigation?.ordinal === 0;
            expect(info.stage).toBe(primary ? 'component-inventory' : 'continue');
            expect(info.pending.map(({ seedId }) => seedId)).toEqual(request.scope.seedIds);
            if (!primary) {
              const context = z
                .record(z.string(), z.unknown())
                .parse(JSON.parse(Buffer.from(work).toString()));
              context.pending = info.pending.map((seed) => ({
                ...seed,
                path: 'foreign-project/private.ts',
              }));
              const alteredContext = await artifacts.write(
                Buffer.from(canonicalExtractionJson(context)),
              );
              const payload = z
                .record(z.string(), z.unknown())
                .parse(JSON.parse(Buffer.from(await artifacts.read(attempt.request)).toString()));
              delete payload.requestDigest;
              payload.workContext = {
                digest: alteredContext,
                path: `inputs/work/${alteredContext}.json`,
              };
              const alteredRequest = await artifacts.write(
                Buffer.from(
                  canonicalExtractionJson({
                    ...payload,
                    requestDigest: extractionDigest(canonicalExtractionJson(payload)),
                  }),
                ),
              );
              await expect(
                bundle.stage(
                  { ...attempt, request: alteredRequest, workContext: alteredContext },
                  signal,
                ),
              ).rejects.toThrow('Stored work context does not match its checked assignment.');
              expect(info.pending.map(({ path }) => path)).toEqual([orders]);
              expect(info.acceptedClaimPages).toHaveLength(1);
              expect(
                stage.has(`/workspace/inputs/checked-claims/${info.acceptedClaimPages[0]}.json`),
              ).toBe(true);
            }
          }
          const scopedIndex = stage.get(`/workspace/${request.indexes[0]?.path ?? ''}`);
          if (!scopedIndex) throw new Error('Missing staged compiler links.');
          const { callCandidates } = JSON.parse(Buffer.from(scopedIndex).toString()) as {
            callCandidates: readonly {
              writtenTarget: string;
              invocation: { readonly path: string };
              reference: object;
              declaration: object;
            }[];
          };
          const projectCalls = single
            ? new OntologyEvidenceChecker(
                new Map(
                  [...stage].flatMap(([path, bytes]) =>
                    path.startsWith('/workspace/inputs/source/')
                      ? [
                          [
                            path.slice('/workspace/inputs/source/'.length),
                            Buffer.from(bytes).toString(),
                          ],
                        ]
                      : [],
                  ),
                ),
                imports,
              ).callCandidates([orders, refunds])
            : [];
          const call = single
            ? projectCalls[0]
            : followUpCase && attempt.investigation?.followUp
              ? callCandidates.find(
                  ({ writtenTarget, invocation }) =>
                    writtenTarget === 'finish' && invocation.path === orders,
                )
              : callCandidates[0];
          if (!call) throw new Error('Missing checked call candidate for this workflow.');
          const node = (id: string, type: string, evidenceId: string, attributes = {}) => ({
            id,
            moduleId: 'backend',
            ruleId: type,
            typeIris: [type],
            label: id,
            attributes,
            identity: { scheme: 'source-occurrence-v1', key: { evidenceId } },
            evidenceLinks: proof(evidenceId),
          });
          const claim = (
            id: string,
            predicateIri: string,
            targetId: string,
            evidenceId: string,
          ) => ({
            id,
            moduleId: 'backend',
            ruleId: predicateIri,
            predicateIri,
            sourceId: 'binding',
            targetId,
            occurrenceKey: { id },
            basis: 'possible-behavior',
            qualifiers: {},
            evidenceLinks: proof(evidenceId),
          });
          const pending =
            followUpCase && attempt.investigation?.ordinal === 0
              ? (resolveBinding ? ['finish', 'unknownTarget'] : ['finish']).map((writtenTarget) => {
                  const text = sources.get(orders) ?? '';
                  const startByte = text.indexOf(writtenTarget + '()');
                  const id = 'pending-' + writtenTarget;
                  const invocation = id + '-invocation';
                  const reference = id + '-reference';
                  const evidence = { path: orders, startByte, fileSha256: extractionDigest(text) };
                  return {
                    nodes: [
                      {
                        ...node(id, 'urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd', invocation),
                        evidenceLinks: [{ evidenceId: invocation, role: 'invocation' }],
                      },
                      {
                        ...node(reference, vocab.written, reference, {
                          [vocab.writtenText]: writtenTarget,
                        }),
                        evidenceLinks: [{ evidenceId: reference, role: 'written-reference' }],
                      },
                    ],
                    evidence: [
                      {
                        ...evidence,
                        id: invocation,
                        endByte: startByte + writtenTarget.length + 2,
                      },
                      { ...evidence, id: reference, endByte: startByte + writtenTarget.length },
                    ],
                    claim: {
                      ...claim(
                        id,
                        'urn:uuid:b832e734-4e17-478a-ade1-940b3b0fa226',
                        reference,
                        reference,
                      ),
                      sourceId: id,
                      evidenceLinks: [{ evidenceId: reference, role: 'written-reference' }],
                    },
                  };
                })
              : [];
          output = {
            ...envelope,
            scopeId,
            selectionDigest: attempt.selection,
            status:
              mixedBatch || (limitationOnly && attempt.investigation?.ordinal === 0)
                ? 'partial'
                : 'complete-for-scope',
            nodes: [
              node('binding', vocab.binding, 'call', { [vocab.bindingLevel]: 'implementation' }),
              node('target', vocab.callable, 'declaration'),
              node('written', vocab.written, 'reference', {
                [vocab.writtenText]: call.writtenTarget,
              }),
              ...pending.flatMap(({ nodes }) => nodes),
            ],
            claims: [
              claim('callable', vocab.hasCallable, 'target', 'call'),
              claim('written-reference', vocab.hasWritten, 'written', 'reference'),
              ...pending.map(({ claim }) => claim),
            ],
            evidence: [
              { ...call.invocation, id: 'call' },
              { ...call.reference, id: 'reference' },
              { ...call.declaration, id: 'declaration' },
              ...pending.flatMap(({ evidence }) => evidence),
            ],
            unresolved: [],
            dependencies: [],
            limitations: mixedBatch
              ? [budgetContinuation ? 'tool-budget' : limitReason]
              : limitationOnly && attempt.investigation?.ordinal === 0
                ? ['A source limitation was not localized.']
                : [],
            coverage: request.scope.seedIds?.map((seedId) => {
              const omitted =
                mixedBatch &&
                seedId ===
                  `seed-${extractionDigest(budgetContinuation ? orders : unexamined).slice(0, 24)}`;
              return {
                scopeId,
                seedId,
                moduleId: 'backend',
                status: omitted ? 'unexamined' : 'examined',
                reason: omitted
                  ? budgetContinuation
                    ? single
                      ? 'Source not examined this turn.'
                      : 'tool-budget'
                    : limitReason
                  : 'Checked this input as part of the call and project context.',
              };
            }),
          };
        }
        const turn = {
          sessionId,
          turnId: 'turn-' + attempt.attemptId,
          artifactPath: extractionOutputPath(attempt),
        };
        recorded.set(attempt.submissionKey, { attempt, turn, artifact: await write(output) });
        if (!interruptedSubmit) {
          interruptedSubmit = turn.turnId;
          throw new Error('Root turn accepted before local save.');
        }
        return turn;
      },
      observe: (turn) => {
        polls.set(turn.turnId, (polls.get(turn.turnId) ?? 0) + 1);
        const saved = [...recorded.values()].find((item) => item.turn.turnId === turn.turnId);
        if (!saved) throw new Error('Unexpected root turn.');
        if (replaceSession && saved.attempt.mode === 'extract' && !lostTurn) {
          lostTurn = turn.turnId;
          return Promise.resolve({
            kind: 'failed',
            reasonCode: 'managed-container-failed',
            retryable: true,
          });
        }
        return Promise.resolve(
          oversizedExtraction &&
            saved.attempt.mode === 'extract' &&
            saved.attempt.investigation?.ordinal === 0
            ? { kind: 'failed', reasonCode: 'artifact-too-large', retryable: false }
            : { kind: 'completed', artifact: saved.artifact },
        );
      },
    };
    const start = recorder.start.bind(recorder);
    recorder.start = async (input) => {
      try {
        return await start(input);
      } catch (error) {
        recorderFailure = error instanceof Error ? error.message : String(error);
        throw error;
      }
    };
    try {
      let now = Date.now();
      database.db
        .insert(architectureWorkspace)
        .values({
          id: run.workspaceId,
          repositoryId: run.source.sourceCodeRepository.id,
          repositoryOwner: 'fixture',
          repositoryName: 'workflows',
          repositoryUrl: run.source.sourceCodeRepository.url,
          selectedPath: '.',
          initialRevision: run.source.commit,
          trackedBranch: 'main',
          configuredBy: 'fixture',
          createdAt: now,
        })
        .run();
      database.db
        .insert(repositoryAnalysisRun)
        .values({
          id: run.runId,
          workspaceId: run.workspaceId,
          commit: run.source.commit,
          ...(single && { onboardingMode: OnboardingMode.SingleSession }),
          status: AnalysisScopeStatus.Checked,
          phase: AnalysisPhase.Index,
          nextAttemptAt: now,
          inventoryDigest: inventory,
          indexDigest: index,
          coverage: [coverage],
        })
        .run();
      const pendingWork = () =>
        database.db
          .select()
          .from(repositoryMappingWork)
          .all()
          .filter(({ pending }) => pending);
      const checkpoints = () =>
        database.db
          .select()
          .from(repositoryMappingProject)
          .all()
          .map(({ checkpoint }) => ({
            ...checkpoint,
            ...(checkpoint.investigationProgress && {
              investigationProgress: {
                ...checkpoint.investigationProgress,
                followUps: pendingWork()
                  .filter(({ projectId }) => projectId === checkpoint.id)
                  .map(({ followUp }) => followUp),
              },
            }),
          }));
      const advance = () =>
        new RepositoryExtraction({
          protocol,
          artifacts,
          registry: bundle.registry,
          store: new SqliteExtractionStore(database.db),
          remote: recorder,
        }).runDueWork({
          now: (now = Math.max(
            now + 1,
            database.db.select().from(repositoryExtraction).get()?.nextAttemptAt ?? now,
          )),
          signal: new AbortController().signal,
        });
      if (selectionBudget || oversizedExtraction) {
        let held = false;
        const expectedReason = selectionBudget ? 'tool-budget' : 'output-budget';
        for (let tick = 0; tick < 100; tick++) {
          await advance();
          const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
          if (!held && receipts.length === 1) {
            const first = receipts[0]?.outcome;
            expect(first).toMatchObject({ reason: expectedReason });
            expect(first?.dispositions?.length).toBeGreaterThan(0);
            expect(first?.dispositions?.every(({ kind }) => kind === 'pending')).toBe(true);
            expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
            database.close();
            database = SqliteDatabase.open(path);
            held = true;
          }
          if (database.db.select().from(repositoryMapPublication).all().length === 1) break;
        }
        expect(held).toBe(true);
        const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
        const continuations = receipts.filter(
          ({ outcome }) => outcome.attempt?.investigation?.followUp?.kind === 'continuation',
        );
        expect(continuations.length).toBe(receipts[0]?.outcome.dispositions?.length);
        expect(continuations.every(({ outcome }) => outcome.dispositions?.length === 1)).toBe(true);
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        await advance();
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        return;
      }
      if (deadlineCase) {
        const completedBeforeExpiry = blockedFollowUp ? 2 : 1;
        for (let tick = 0; tick < 60; tick++) {
          if (
            database.db.select().from(repositoryExtractionInvestigation).all().length ===
            completedBeforeExpiry
          )
            break;
          await advance();
        }
        expect(checkpoints()[0]?.investigationProgress?.ordinal).toBe(completedBeforeExpiry);
        expect(checkpoints()[0]?.status).toBe('queued');
        await advance();
        const active = checkpoints()[0];
        expect(active?.status).toBe('running');
        expect(active?.attempt).toBeNull();
        if (!active?.deadline) throw new Error('Second investigation was not activated');
        let expiredPaths = blockedFollowUp ? [orders, extra] : [refunds];
        if (!unavailableSource) {
          blocked = blockedRead || blockedFollowUp || tickTimeout;
          const timeout = tickTimeout
            ? vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
                tickSignal = new AbortController();
                return tickSignal.signal;
              })
            : undefined;
          try {
            for (let tick = 0; tick < (tickTimeout ? 25 : 1); tick++) await advance();
          } finally {
            timeout?.mockRestore();
          }
          const current = checkpoints()[0];
          if (blockedFollowUp) {
            const progress = current?.investigationProgress;
            expect(progress?.preparation).toMatchObject({
              followUpKey: progress?.followUps?.[0]?.key,
              read: { kind: 'follow-up', path: extra, seed: orders },
            });
            expect(progress?.preparation?.followUpKey).toBeDefined();
          } else if (blocked) {
            expect(current?.investigationProgress?.preparation?.read.path).toBe(refunds);
          } else {
            expiredPaths = [...(current?.attempt?.investigation?.ownedPaths ?? [])];
            expect(expiredPaths).toContain(refunds);
          }
        }
        database.close();
        database = SqliteDatabase.open(path);
        now = active.deadline + 1;
        if (unavailableSource) {
          sourceAvailable = false;
          const beforeExpiry = blobReads.length;
          await advance();
          expect(database.db.select().from(repositoryExtractionInvestigation).all()).toMatchObject([
            { ordinal: 0, outcome: { status: 'checked' } },
            { ordinal: 1, outcome: { status: 'failed', reason: 'scope-deadline' } },
          ]);
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
          expect(blobReads).toHaveLength(beforeExpiry);
          expect(recorded.size).toBe(2);
          sourceAvailable = true;
        }
        const beforeExpiry = blobReads.length;
        const remoteBeforeExpiry = recorded.size;
        if (blockedFollowUp) {
          const projectBeforeFailure = checkpoints();
          const coverageBeforeFailure = database.db.select().from(repositoryCoverageEntry).all();
          database.db.run(sql`CREATE TRIGGER interrupt_expiry_coverage
            BEFORE INSERT ON repository_coverage_entry WHEN NEW.group_id LIKE '%:deadline'
            BEGIN SELECT RAISE(ABORT, 'interrupted expiry coverage'); END`);
          const writes = vi.spyOn(SqliteExtractionStore.prototype, 'saveInvestigation');
          try {
            await advance();
            const staleWrite = writes.mock.calls[0]?.[0];
            if (!staleWrite) throw new Error('Missing interrupted expiry write.');
            expect(database.db.select().from(repositoryExtractionInvestigation).all()).toHaveLength(
              completedBeforeExpiry,
            );
            expect(database.db.select().from(repositoryCoverageEntry).all()).toEqual(
              coverageBeforeFailure,
            );
            expect(checkpoints()).toEqual(projectBeforeFailure);
            database.db.run(sql`DROP TRIGGER interrupt_expiry_coverage`);
            database.close();
            database = SqliteDatabase.open(path);
            await advance();
            expect(new SqliteExtractionStore(database.db).saveInvestigation(staleWrite)).toBe(
              false,
            );
            expect(database.db.select().from(repositoryExtractionInvestigation).all()).toHaveLength(
              completedBeforeExpiry + 1,
            );
          } finally {
            writes.mockRestore();
          }
        } else {
          await advance();
        }
        expect(blobReads).toHaveLength(beforeExpiry);
        expect(recorded.size).toBe(remoteBeforeExpiry);
        expect(checkpoints()[0]?.investigationProgress?.firstGap).toBe(
          blockedFollowUp ? 'binding-target-unresolved' : 'scope-deadline',
        );
        expect(checkpoints()[0]?.status).toBe(
          blockedFollowUp
            ? AnalysisScopeStatus.Failed
            : unavailableSource
              ? AnalysisScopeStatus.Running
              : AnalysisScopeStatus.Queued,
        );
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
        if (blockedFollowUp) {
          expect(checkpoints()[0]?.investigationProgress?.sourceOffset).toBe(
            active.investigationProgress?.sourceOffset,
          );
          expect(checkpoints()[0]?.investigationProgress?.followUps ?? []).toEqual([]);
          blocked = false;
        }
        for (
          let tick = 0;
          tick < 40 && database.db.select().from(repositoryMapPublication).all().length === 0;
          tick++
        ) {
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
          await advance();
        }
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
        expect(receipts.map(({ ordinal, outcome }) => [ordinal, outcome.status])).toEqual([
          [0, blockedFollowUp ? 'unresolved' : 'checked'],
          [1, blockedFollowUp ? 'checked' : 'failed'],
          [2, blockedFollowUp ? 'failed' : 'checked'],
        ]);
        expect(receipts[completedBeforeExpiry]?.outcome.reason).toBe('scope-deadline');
        expect(
          receipts[blockedFollowUp ? 1 : 2]?.outcome.attempt?.investigation?.ownedPaths,
        ).toContain(extra);
        expect(
          receipts.flatMap(({ outcome }) => outcome.attempt?.investigation?.ownedPaths ?? []),
        ).toContain(orders);
        expect(
          database.db
            .select()
            .from(repositoryCoverageEntry)
            .all()
            .filter(({ groupId }) => groupId.includes('deadline') || groupId.includes('coverage'))
            .map(({ path }) => path)
            .sort(),
        ).toEqual(expiredPaths.sort());
        expect(recorded.size).toBe(3);
        return;
      }
      let restarted = false;
      let stagingRestart = false;
      let rootTurnRestart = false;
      let receiptRollback = false;
      let restartedAfterProjection = false;
      let stageRollback = false;
      let publicationRollback = false;
      const investigationCount = single ? 2 : followUpCase || budgetContinuation ? 3 : 2;
      const restart = () => {
        database.close();
        database = SqliteDatabase.open(path);
      };
      database.db
        .run(sql`CREATE TRIGGER interrupt_investigation BEFORE INSERT ON repository_extraction_investigation
      BEGIN SELECT RAISE(ABORT, 'interrupted child receipt'); END`);
      database.db
        .run(sql`CREATE TRIGGER interrupt_seal BEFORE INSERT ON repository_mapping_composition
      BEGIN SELECT RAISE(ABORT, 'interrupted projection seal'); END`);
      await advance();
      expect(
        database.db
          .select()
          .from(repositoryCoverageEntry)
          .all()
          .map(({ path }) => path)
          .sort(),
      ).toEqual((single ? [...sources.keys()] : sourcePaths).toSorted());
      for (
        let tick = 0;
        tick < 60 && database.db.select().from(repositoryMapPublication).all().length === 0;
        tick++
      ) {
        await advance();
        const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
        const pages = database.db.select().from(repositoryMapPage).all();
        const stage = database.db.select().from(repositoryMappingComposition).get()?.checkpoint;
        if (!stageRollback && receipts.length === investigationCount) {
          const checkpoint = database.db.select().from(repositoryExtraction).get();
          if ((checkpoint?.nextAttemptAt ?? now) > now) {
            expect(stage).toBeUndefined();
            expect(pages).toHaveLength(0);
            database.db.run(sql`DROP TRIGGER interrupt_seal`);
            restart();
            stageRollback = true;
          }
        }
        if (!restartedAfterProjection && stage?.phase === 'sealed') {
          expect(pages.length).toBeGreaterThan(0);
          expect(
            database.db.select().from(repositoryMapPublication).all(),
            'projection pages precede publication',
          ).toHaveLength(0);
          expect(
            database.db.select().from(architectureWorkspace).get()?.currentRevision,
          ).toBeNull();
          expect(receipts).toHaveLength(investigationCount);
          expect(stage?.phase).toBe('sealed');
          database.db
            .run(sql`CREATE TRIGGER interrupt_exposure BEFORE UPDATE OF publication_id ON repository_extraction
          BEGIN SELECT RAISE(ABORT, 'interrupted graph exposure'); END`);
          restart();
          restartedAfterProjection = true;
        } else if (restartedAfterProjection && !publicationRollback) {
          expect(stage?.phase).toBe('sealed');
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
          expect(
            database.db.select().from(architectureWorkspace).get()?.currentRevision,
          ).toBeNull();
          database.db.run(sql`DROP TRIGGER interrupt_exposure`);
          restart();
          publicationRollback = true;
        }
        if (!stagingRestart && interruptedStage) {
          restart();
          stagingRestart = true;
        }
        if (!rootTurnRestart && interruptedSubmit) {
          restart();
          rootTurnRestart = true;
        }
        if (
          !receiptRollback &&
          [...recorded.values()].some(
            ({ attempt, turn }) => attempt.mode === 'extract' && polls.has(turn.turnId),
          )
        ) {
          expect(receipts).toHaveLength(0);
          expect(database.db.select().from(repositoryCoverageEntry).all()).toHaveLength(
            single ? sources.size : sourcePaths.length,
          );
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
          database.db.run(sql`DROP TRIGGER interrupt_investigation`);
          restart();
          receiptRollback = true;
        }
        if (!restarted && receipts.length === 1) {
          expect(database.db.select().from(repositoryMapPage).all()).toHaveLength(0);
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
          if (followUpCase || budgetContinuation) {
            const checkpoint = checkpoints()[0];
            expect(checkpoint?.investigationProgress?.followUps).toMatchObject([{ seed: orders }]);
          }
          restart();
          restarted = true;
        }
      }
      expect(restarted).toBe(true);
      expect(
        restartedAfterProjection,
        JSON.stringify({
          expectedInvestigations: investigationCount,
          recorderFailure,
          receipts: database.db
            .select()
            .from(repositoryExtractionInvestigation)
            .all()
            .map(({ ordinal, outcome }) => ({
              ordinal,
              status: outcome.status,
              reason: outcome.reason,
              pending: outcome.continuedInvestigations?.length,
            })),
          scopes: checkpoints().map((scope) => ({
            status: scope.status,
            reason: scope.reason,
            cursor: scope.investigationProgress,
          })),
        }),
      ).toBe(true);
      expect(stageRollback && publicationRollback).toBe(true);
      expect(stagingRestart && rootTurnRestart && checkpointReused && receiptRollback).toBe(true);
      expect([...resumedTurns]).toEqual([interruptedSubmit]);
      expect([...polls.values()].sort()).toEqual(
        replaceSession ? [1, 1, 1, 1] : [...Array.from({ length: investigationCount }, () => 1), 2],
      );
      const receipts = database.db.select().from(repositoryExtractionInvestigation).all();
      if (stalledSession) {
        expect(receipts[1]?.outcome).toMatchObject({
          reason: 'no-analysis-progress',
          pathCoverage: [
            {
              path: orders,
              phase: 'extraction',
              status: 'unexamined',
              reason: 'no-analysis-progress',
            },
          ],
        });
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        expect(new Set([...recorded.values()].map(({ turn }) => turn.sessionId)).size).toBe(1);
        expect([...recorded.values()].map(({ attempt }) => attempt.mode)).toEqual([
          'select',
          'extract',
          'extract',
        ]);
        await advance();
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        return;
      }
      if (budgetContinuation) {
        expect(receipts[1]?.outcome.attempt?.investigation?.followUp?.seed).toBe(orders);
        expect(receipts[1]?.outcome.status).toBe('checked');
        expect(database.db.select().from(repositoryCoverageEntry).all()).toHaveLength(0);
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        if (single) {
          expect([...recorded.values()].map(({ attempt }) => attempt.mode)).toEqual(
            replaceSession
              ? ['select', 'extract', 'extract', 'extract']
              : ['select', 'extract', 'extract'],
          );
          expect(new Set([...recorded.values()].map(({ turn }) => turn.sessionId)).size).toBe(
            replaceSession ? 2 : 1,
          );
          expect(uploaded.size).toBe(sources.size * (replaceSession ? 2 : 1));
          await advance();
          expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        }
        return;
      }
      if (mixedCoverage) {
        expect(
          database.db.select().from(repositoryMapPublication).get()?.payload.findingCount,
        ).toBe(5);
        const rows = database.db.select().from(repositoryCoverageEntry).all();
        expect(rows.map(({ path }) => path)).toEqual([unexamined]);
        expect(receipts[0]?.outcome).toMatchObject({
          pathCoverage: [
            { path: unexamined, phase: 'extraction', status: 'unexamined', reason: limitReason },
          ],
        });
        return;
      }
      if (limitationOnly) {
        expect(receipts[0]?.outcome.status).toBe('unresolved');
        expect(receipts[0]?.outcome.pathCoverage).toContainEqual(
          expect.objectContaining({
            status: 'unresolved',
            phase: 'verification',
            reason: 'investigation-limitation-unlocalized',
          }),
        );
        expect(
          database.db
            .select()
            .from(repositoryCoverageEntry)
            .all()
            .some(({ path }) => path === orders),
        ).toBe(true);
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        return;
      }
      if (resolveBinding) {
        const past = receipts[0]?.outcome.pathCoverage ?? [];
        expect(past.filter(({ binding }) => binding)).toHaveLength(2);
        const proved = receipts
          .find(({ outcome }) => outcome.attempt?.investigation?.followUp?.kind === 'binding')
          ?.outcome.resolvedBindings?.find(({ path }) => path === orders);
        expect(proved).toBeDefined();
        const remaining = past.find(({ binding }) => binding !== proved?.key)?.binding;
        expect(database.db.select().from(repositoryCoverageEntry).all()).toMatchObject([
          { path: orders, groupId: 'binding-' + remaining },
        ]);
        expect(
          database.db
            .select()
            .from(repositoryMapClaim)
            .all()
            .map(({ observation }) => observation.title),
        ).toContain('continueOrder calls finish');
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
        return;
      }
      expect(
        receipts.map(({ ordinal, outcome }) => [ordinal, outcome.status, outcome.reason]),
      ).toEqual(
        Array.from({ length: investigationCount }, (_, index) =>
          followUpCase && index === 0
            ? [index, 'unresolved', 'incomplete-source-proof']
            : [index, 'checked', null],
        ),
      );
      if (followUpCase) {
        const [saved] = receipts[0]?.outcome.continuedInvestigations ?? [];
        expect(saved).toBeDefined();
        expect(receipts[1]?.outcome.attempt?.investigation?.ownedPaths).toContain(extra);
        expect(receipts[2]?.outcome.attempt?.investigation?.followUp).toEqual(saved);
        expect(
          [...recorded.values()].filter(
            ({ attempt }) => attempt.investigation?.followUp?.key === saved?.key,
          ),
        ).toHaveLength(1);
      }
      expect(
        receipts.flatMap(({ outcome }) => outcome.attempt?.investigation?.ownedPaths ?? []).sort(),
      ).toEqual(sourcePaths.sort());
      expect(
        [...recorded.values()].filter(({ attempt }) => attempt.mode === 'select'),
      ).toHaveLength(1);
      expect(recorded.size).toBe(investigationCount + 1);
      expect(database.db.select().from(repositoryMapPublication).get()?.payload.findingCount).toBe(
        followUpCase ? 8 : 5,
      );
      expect(database.db.select().from(repositoryCoverageEntry).all()).toHaveLength(0);
      const claims = database.db
        .select()
        .from(repositoryMapClaim)
        .all()
        .map(({ observation }) => observation);
      if (followUpCase)
        expect(claims.map(({ title }) => title)).toContain('continueOrder calls finish');
      for (const title of ['orders calls store', 'refunds calls store']) {
        expect(claims.find((claim) => claim.title === title)?.targetEvidence).toMatchObject({
          revision: run.source.commit,
          path: storage,
        });
      }
      await advance();
      expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
      expect(recorded.size).toBe(investigationCount + 1);
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  },
  20_000,
);

it('drains all 66 eligible projects with a running limit of 64 across SQLite restarts', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-66-projects-'));
  const path = join(temp, 'workspace.sqlite');
  SqliteMigrations.apply(path);
  let database = SqliteDatabase.open(path);
  const artifacts = new LocalExtractionArtifacts(temp);
  const now = Date.now();
  const signal = new AbortController().signal;
  const commit = 'a'.repeat(40);
  const run = {
    runId: 'run',
    workspaceId: 'workspace',
    source: {
      branch: 'main',
      commit,
      sourceCodeRepository: {
        id: 'example/projects',
        owner: 'example',
        name: 'projects',
        url: 'https://github.com/example/projects',
      },
    },
  };
  const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
  try {
    const entries = Array.from({ length: 66 }, (_, offset) => ({
      path: GitTreePath.fromText(`apps/project-${String(offset + 1).padStart(2, '0')}/main.ts`),
      objectId: commit,
      mode: '100644' as const,
    }));
    const inventory = await write(entries);
    const bundle = await ExtractionBundle.load(
      fileURLToPath(new URL('../../../..', import.meta.url)),
      {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () => Promise.resolve(entries),
          readFile: () => Promise.resolve(undefined),
        },
      },
    );
    const indexDigest = await write('fixture SCIP index');
    const coverage = Array.from({ length: 66 }, (_, offset) => ({
      project: `apps/project-${String(offset + 1).padStart(2, '0')}`,
      status: AnalysisScopeStatus.Checked,
      reason: null,
      index: indexDigest,
    }));
    const index = await write({
      version: 3,
      run,
      inventory,
      policy: { kind: 'configured', configurationBlob: null, ignoreBlob: null },
      scopes: coverage.map((entry) => ({
        ...entry,
        id: projectIndexScopeId(entry),
        config: `${entry.project}/tsconfig.json`,
        sourcePaths: [`${entry.project}/main.ts`],
        imports: [],
      })),
    });
    database.db
      .insert(architectureWorkspace)
      .values({
        id: run.workspaceId,
        repositoryId: run.source.sourceCodeRepository.id,
        repositoryOwner: 'example',
        repositoryName: 'projects',
        repositoryUrl: run.source.sourceCodeRepository.url,
        selectedPath: '.',
        initialRevision: commit,
        trackedBranch: 'main',
        configuredBy: 'fixture',
        createdAt: now,
      })
      .run();
    database.db
      .insert(repositoryAnalysisRun)
      .values({
        id: run.runId,
        workspaceId: run.workspaceId,
        commit,
        status: AnalysisScopeStatus.Checked,
        phase: AnalysisPhase.Index,
        nextAttemptAt: now,
        inventoryDigest: inventory,
        indexDigest: index,
        coverage,
      })
      .run();
    const admitted = await write('checked');
    const accepted = new Map<string, ManagedTurn>();
    const fragmentLoads = new Map<string, number>();
    const baseMap = firstMapFixture({
      workspaceId: run.workspaceId,
      repositoryId: run.source.sourceCodeRepository.id,
      commit,
    }).map;
    let stagingInterrupted = false;
    let acceptedInterrupted = false;
    let recoveredTurn = false;
    let allowCompletion = false;
    let interruptedKey: string | undefined;
    const remote: ManagedExtractionPort = {
      reserve: (attempt) => Promise.resolve(`session-${attempt.attemptId}`),
      start: ({ attempt, sessionId, rememberStaging, staging }) => {
        if (!stagingInterrupted) {
          stagingInterrupted = true;
          interruptedKey = attempt.submissionKey;
          rememberStaging?.({ environmentId: 'fixture', uploadedPaths: ['/workspace/source'] });
          return Promise.reject(new Error('Interrupted after checkpoint'));
        }
        const existing = accepted.get(attempt.submissionKey);
        if (existing) {
          if (attempt.submissionKey === interruptedKey) recoveredTurn = true;
          return Promise.resolve(existing);
        }
        const turn = { sessionId, turnId: `turn-${attempt.attemptId}`, artifactPath: 'fixture' };
        accepted.set(attempt.submissionKey, turn);
        if (attempt.submissionKey === interruptedKey) {
          expect(staging?.uploadedPaths).toEqual(['/workspace/source']);
          acceptedInterrupted = true;
          return Promise.reject(new Error('Response lost after recorder accepted the turn'));
        }
        return Promise.resolve(turn);
      },
      observe: () =>
        Promise.resolve(
          allowCompletion ? { kind: 'completed', artifact: admitted } : { kind: 'waiting' },
        ),
    };
    const protocol: ExtractionProtocol = {
      plan: bundle.plan.bind(bundle),
      discover: bundle.discover.bind(bundle),
      prepare: (indexed, scope, selection) => {
        const mode = selection ? ('extract' as const) : ('select' as const);
        const attemptId = `${scope.id}-${mode}`;
        return Promise.resolve({
          run: indexed.run,
          scopeId: scope.id,
          taskId: attemptId,
          attemptId,
          mode,
          request: admitted,
          submissionKey: attemptId,
          selection,
          sourceComplete: true,
          investigation: {
            projectScopeId: scope.id,
            ordinal: 0,
            sourceOffset: 0,
            nextSourceOffset: 1,
            exhausted: true,
            ownedPaths: [scope.root + '/main.ts'],
            gaps: [],
            ownedRanges: [
              { path: scope.root + '/main.ts', startByte: 0, endByte: 10, fileSha256: indexDigest },
            ],
          },
        });
      },
      acceptSelection: () => Promise.resolve(true),
      check: async ({ attempt }) => {
        const [finding] = baseMap.observations;
        if (!finding?.evidence) throw new Error('Missing fixture evidence.');
        const id = 'receipt-' + attempt.scopeId;
        return {
          kind: 'admitted',
          coverage: admitted,
          records: await write({
            ...baseMap,
            observations: [
              ...baseMap.observations,
              { ...finding, id, evidence: { ...finding.evidence, claimId: id } },
            ],
          }),
        };
      },
      compose: () => Promise.reject(new Error('The active worker must use private graph pages.')),
      readFragment: async (_revision, records) => {
        fragmentLoads.set(records, (fragmentLoads.get(records) ?? 0) + 1);
        return JSON.parse(Buffer.from(await artifacts.read(records)).toString()) as typeof baseMap;
      },
    };
    const newWorker = () =>
      new RepositoryExtraction({
        store: new SqliteExtractionStore(database.db),
        remote,
        protocol,
        artifacts,
        registry: bundle.registry,
      });
    let worker = newWorker();
    const restart = () => {
      database.close();
      database = SqliteDatabase.open(path);
      worker = newWorker();
    };
    const row = () => database.db.select().from(repositoryExtraction).get();
    const projects = () =>
      database.db
        .select()
        .from(repositoryMappingProject)
        .all()
        .map(({ checkpoint }) => checkpoint);
    database.db
      .run(sql`CREATE TRIGGER interrupt_plan BEFORE UPDATE OF mapping_discovery ON repository_extraction
      WHEN OLD.mapping_discovery IS NULL BEGIN SELECT RAISE(ABORT, 'interrupted plan'); END`);
    await expect(worker.runDueWork({ now, signal })).rejects.toThrow('interrupted plan');
    expect(row()?.scopes).toBeNull();
    expect(projects()).toHaveLength(0);
    expect(database.db.select().from(repositoryMappingRegion).all()).toHaveLength(0);
    expect(accepted.size).toBe(0);
    database.db.run(sql`DROP TRIGGER interrupt_plan`);
    let time = now + 5_000;
    await worker.runDueWork({ now: time, signal });
    expect(projects()).toHaveLength(1);
    restart();
    let restartedAfterStage = false;
    let restartedAfterTurn = false;
    let reachedCapacity = false;
    let restartedComposition = false;
    let checkedSeal = false;
    for (let tick = 0; tick < 1_200 && row()?.completedAt === null; tick++) {
      time = Math.max(time + 1, row()?.nextAttemptAt ?? time);
      await worker.runDueWork({ now: time, signal });
      const current = row();
      const checkpoint = database.db.select().from(repositoryMappingComposition).get()?.checkpoint;
      if (!restartedComposition && checkpoint?.phase === 'pages') {
        const pagesBefore = database.db.select().from(repositoryMapPage).all();
        database.db
          .run(sql`CREATE TRIGGER interrupt_composition_page BEFORE UPDATE ON repository_mapping_composition
          BEGIN SELECT RAISE(ABORT, 'interrupted composition page'); END`);
        time = Math.max(time + 1, current?.nextAttemptAt ?? time);
        await worker.runDueWork({ now: time, signal });
        expect(database.db.select().from(repositoryMapPage).all()).toEqual(pagesBefore);
        expect(database.db.select().from(repositoryMappingComposition).get()?.checkpoint).toEqual(
          checkpoint,
        );
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
        database.db.run(sql`DROP TRIGGER interrupt_composition_page`);
        restart();
        restartedComposition = true;
      }
      if (!checkedSeal && checkpoint?.phase === 'sealed') {
        const store = new SqliteExtractionStore(database.db);
        time = Math.max(time + 1, current?.nextAttemptAt ?? time);
        const lease = store.lease(time, bundle.registry);
        if (!lease) throw new Error('Missing sealed publication lease.');
        const newer = 'c'.repeat(40);
        database.db.update(architectureWorkspace).set({ currentRevision: newer }).run();
        await store.composePage(lease, protocol, time, signal);
        expect(database.db.select().from(architectureWorkspace).get()?.currentRevision).toBe(newer);
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
        database.db.update(architectureWorkspace).set({ currentRevision: null }).run();

        const [owner] = projects();
        if (!owner) throw new Error('Missing planned owner.');
        database.db
          .insert(repositoryMappingRegion)
          .values({
            runId: run.runId,
            projectId: owner.id,
            path: 'expected-pending.ts',
            startByte: 0,
            endByte: -1,
            disposition: 'pending',
          })
          .run();
        await expect(store.composePage(lease, protocol, time, signal)).rejects.toThrow(
          'Pending region',
        );
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
        database.db
          .delete(repositoryMappingRegion)
          .where(sql`${repositoryMappingRegion.path} = 'expected-pending.ts'`)
          .run();
        expect(store.save(lease, [], time)).toBe(true);
        restart();
        checkedSeal = true;
      }

      const running = projects().filter(
        ({ status }) => status === AnalysisScopeStatus.Running,
      ).length;
      expect(running).toBeLessThanOrEqual(64);
      if (current?.completedAt === null)
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
      if (running === 64 && !reachedCapacity) {
        reachedCapacity = true;
        expect(
          projects().filter(({ status }) => status === AnalysisScopeStatus.Queued),
        ).toHaveLength(2);
        restart();
      }
      if (stagingInterrupted && !restartedAfterStage) {
        restart();
        restartedAfterStage = true;
      }
      if (acceptedInterrupted && !restartedAfterTurn) {
        restart();
        restartedAfterTurn = true;
      }
      if (reachedCapacity && restartedAfterTurn && recoveredTurn) allowCompletion = true;
    }
    expect(reachedCapacity && restartedAfterStage && restartedAfterTurn && recoveredTurn).toBe(
      true,
    );
    expect(row()?.completedAt).toEqual(expect.any(Number));
    expect(new Set(projects().map(({ id }) => id)).size).toBe(66);
    expect(projects().every(({ status }) => status === AnalysisScopeStatus.Checked)).toBe(true);
    expect(accepted.size).toBe(132);
    expect(restartedComposition).toBe(true);
    expect(checkedSeal).toBe(true);
    expect(fragmentLoads.size).toBe(66);
    expect([...fragmentLoads.values()]).toEqual(Array<number>(66).fill(1));
    expect(database.db.select().from(repositoryMapClaim).all()).toHaveLength(69);

    expect(row()?.scopes).toBeNull();
    expect(database.db.select().from(repositoryMappingRegion).all()).toHaveLength(66);
    expect(
      database.db
        .select()
        .from(repositoryMappingRegion)
        .all()
        .every(({ disposition }) => disposition === 'checked'),
    ).toBe(true);
    expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(1);
  } finally {
    database.close();
    await rm(temp, { recursive: true, force: true });
  }
});

it.runIf(
  process.platform === 'darwin' &&
    Boolean(process.env.NARYS_TEST_SCIP_NODE && process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY),
)(
  'adopts pinned folders and compiler inputs while keeping hosted assignments and Files independent',
  async () => {
    const temp = await mkdtemp(join(tmpdir(), 'narys-configured-protocol-'));
    const signal = new AbortController().signal;
    const root = fileURLToPath(new URL('../../../..', import.meta.url));
    const commit = 'a'.repeat(40);
    const appHelper = 'apps/narys/internal/pinned.ts';
    const run = {
      workspaceId: 'configured',
      runId: 'configured-run',
      source: {
        commit,
        branch: 'main',
        sourceCodeRepository: {
          id: 'example/configured',
          name: 'configured',
          owner: 'example',
          url: 'https://github.com/example/configured',
        },
      },
    };
    const files = new Map([
      ['narys.toml', 'projects = ["apps/", "apps/website/", "missing", "narys.toml", "python"]'],
      ['.narysignore', '# everything inside the configured folders is eligible'],
      ['tsconfig.base.json', '{"compilerOptions":{"strict":true}}'],
      [
        'apps/narys/tsconfig.json',
        '{"extends":"../../tsconfig.base.json","include":["*.ts"],"references":[{"path":"../../packages/shared"}]}',
      ],
      [
        'apps/narys/main.ts',
        'import { local } from "./internal/pinned"; import { shared } from "../../packages/shared/model"; export const result = local() + shared();',
      ],
      [appHelper, 'export const local = () => "app";'],
      ['apps/narys/internal/unused.ts', 'export const unreachable = true;'],
      ['apps/website/tsconfig.build.json', '{"include":["*.ts"]}'],
      ['apps/website/main.ts', 'export const page = true;'],
      [
        'packages/shared/tsconfig.json',
        '{"compilerOptions":{"composite":true},"include":["*.ts"]}',
      ],
      ['packages/shared/model.ts', 'export function shared(): string { return "pinned"; }'],
      ['tools/standalone/tsconfig.json', '{"include":["*.ts"]}'],
      ['tools/standalone/main.ts', 'export const unrelated = true;'],
      ['python/worker.py', 'print("outside supported languages")'],
    ]);
    const artifacts = new LocalExtractionArtifacts(temp);
    const entries = new Map<string, TrackedRepositoryEntry>();
    for (const [path, content] of files) {
      entries.set(path, { path, mode: '100644', objectId: extractionDigest(content).slice(0, 40) });
      const segments = path.split('/');
      for (let count = 1; count < segments.length; count++) {
        const directory = segments.slice(0, count).join('/');
        entries.set(directory, { path: directory, mode: '040000', objectId: 'b'.repeat(40) });
      }
    }
    const tracked = [...entries.values()];
    const inventory = await artifacts.write(Buffer.from(JSON.stringify(tracked)));
    const advanced = new Map(files).set('narys.toml', 'projects=[]').set('.narysignore', '/apps/');
    const ignoredPin = 'b'.repeat(40);
    const ignoredFiles = new Map(files).set(
      '.narysignore',
      `/apps/website/\n/packages/shared/model.ts\n/${appHelper}\n`,
    );
    const readFile = vi.fn<PinnedSourceCodeRepositorySource['readFile']>(
      ({ run: supplied, path }) => {
        const pinnedFiles =
          supplied.source.commit === commit
            ? files
            : supplied.source.commit === ignoredPin
              ? ignoredFiles
              : advanced;
        const raw = pinnedFiles.get(GitTreePath.toText(path.value) ?? path.value);
        return Promise.resolve(raw === undefined ? undefined : Buffer.from(raw));
      },
    );
    const indexer = new ScipRepositoryIndex({
      artifacts: temp,
      node: process.env.NARYS_TEST_SCIP_NODE,
      toolDirectory: process.env.NARYS_TEST_SCIP_TOOL_DIRECTORY,
      readFile,
    });
    try {
      const result = await indexer.index(run, tracked, signal, inventory);
      expect(result.coverage).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            project: 'missing',
            reason: 'configured-directory-unavailable',
          }),
          expect.objectContaining({
            project: 'narys.toml',
            reason: 'configured-directory-unavailable',
          }),
          expect.objectContaining({ project: 'python', status: AnalysisScopeStatus.Unsupported }),
        ]),
      );
      const local = readFile.mock.calls.map(([{ path }]) => path.value);
      expect(local).toContain('tsconfig.base.json');
      expect(local, local.join(', ')).toContain('packages/shared/model.ts');
      expect(local).toContain('packages/shared/tsconfig.json');
      expect(local).toContain(appHelper);
      expect(local).not.toContain('apps/narys/internal/unused.ts');
      expect(local).not.toContain('tools/standalone/main.ts');
      expect(local).not.toContain('tools/standalone/tsconfig.json');
      expect(result.index).not.toBeNull();
      if (!result.index) throw new Error('Missing configured manifest.');
      const bundle = await ExtractionBundle.load(root, {
        artifacts,
        source: {
          inventory: () => Promise.resolve(inventory),
          readInventory: () => Promise.resolve(tracked),
          readFile,
        },
      });
      const indexed: IndexedRevision = {
        run,
        inventory,
        index: result.index,
        registry: bundle.registry,
        projectScopeIds: result.coverage.map(projectIndexScopeId),
      };
      const plan = await bundle.plan(indexed, signal);
      const queued = plan.filter(({ status }) => status === AnalysisScopeStatus.Queued);
      expect(queued.map(({ root }) => root)).toEqual(['apps/narys', 'apps/website']);
      const manifest: unknown = JSON.parse(
        new TextDecoder().decode(await artifacts.read(result.index)),
      );
      const { scopes } = z
        .object({
          scopes: z.array(
            z.object({ project: z.string(), imports: z.array(z.unknown()).optional() }),
          ),
        })
        .parse(manifest);
      expect(scopes.find(({ project }) => project === 'apps/narys')?.imports).toContainEqual({
        from: 'apps/narys/main.ts',
        to: 'packages/shared/model.ts',
        specifier: '../../packages/shared/model',
      });
      const foreignManifest = await artifacts.write(
        Buffer.from(
          JSON.stringify({
            ...z.record(z.string(), z.unknown()).parse(manifest),
            run: { ...run, source: { ...run.source, commit: 'c'.repeat(40) } },
          }),
        ),
      );
      const legacyManifest = await artifacts.write(
        Buffer.from(
          JSON.stringify({ ...z.record(z.string(), z.unknown()).parse(manifest), version: 2 }),
        ),
      );
      const legacyIndex = { ...indexed, index: legacyManifest };
      const legacyPlan = await bundle.reconcilePlan(legacyIndex, queued, signal);
      expect(legacyPlan).toEqual([
        expect.objectContaining({
          label: 'narys.toml',
          status: AnalysisScopeStatus.Failed,
          reason: 'policy-reindex-required',
        }),
      ]);
      for (const scope of queued) {
        const attempt = await bundle.prepare(indexed, scope, null, signal);
        const payload = await bundle.stage(attempt, signal);
        expect(
          [...payload.keys()].filter((path) => path.startsWith('/workspace/inputs/source/')),
        ).toEqual(expect.arrayContaining([`/workspace/inputs/source/${scope.root}/main.ts`]));
        expect(payload.has(`/workspace/inputs/source/${appHelper}`)).toBe(
          scope.root === 'apps/narys',
        );
        expect(payload.has('/workspace/inputs/source/apps/narys/internal/unused.ts')).toBe(false);
        expect(
          [...payload.keys()]
            .filter((path) => path.startsWith('/workspace/inputs/source/'))
            .every((path) => path.startsWith(`/workspace/inputs/source/${scope.root}/`)),
        ).toBe(true);
        expect(await bundle.compilerImports(await bundle.request(attempt))).toEqual(
          scope.root === 'apps/narys'
            ? [{ from: 'apps/narys/main.ts', to: appHelper, specifier: './internal/pinned' }]
            : [],
        );
        const foreign = {
          ...attempt,
          assignment: { version: 3 as const, manifest: foreignManifest },
        };
        await expect(bundle.stage(foreign, signal)).rejects.toThrow('checked compiler assignment');
      }
      expect(JSON.parse(new TextDecoder().decode(await artifacts.read(inventory)))).toEqual(
        tracked,
      );
      expect(await bundle.plan(indexed, signal)).toEqual(plan);
      const ignoredTracked = tracked.map((entry) =>
        entry.path === '.narysignore'
          ? {
              ...entry,
              objectId: extractionDigest(ignoredFiles.get(entry.path) ?? '').slice(0, 40),
            }
          : entry,
      );
      const ignoredInventory = await artifacts.write(Buffer.from(JSON.stringify(ignoredTracked)));
      readFile.mockClear();
      const ignored = await indexer.index(
        { ...run, source: { ...run.source, commit: ignoredPin } },
        ignoredTracked,
        signal,
        ignoredInventory,
      );
      expect(ignored.coverage).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ project: 'apps/website', reason: 'excluded-by-narysignore' }),
          expect.objectContaining({ project: 'apps/narys', reason: 'missing-build-context' }),
        ]),
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(
        'packages/shared/model.ts',
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(
        'apps/website/main.ts',
      );
      expect(readFile.mock.calls.map(([{ path }]) => path.value)).not.toContain(appHelper);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
  30_000,
);

it('admits only a concrete cross-project binding of the selected ontology at the accepted revision', () =>
  checkCrossProjectFixture('shared compiler context'));

it('joins checked call evidence across separate project assignments', () =>
  checkCrossProjectFixture('separate project assignments'));

it.each(['control', 'rebound', 'overlap', 'later-range'] as const)(
  'checks scoped call composition with %s context',
  (context) => checkCrossProjectFixture('separate project assignments', context),
);

async function checkCrossProjectFixture(
  mode: 'shared compiler context' | 'separate project assignments',
  context?: 'control' | 'rebound' | 'overlap' | 'later-range',
) {
  const temp = await mkdtemp(join(tmpdir(), 'narys-extraction-protocol-'));
  const signal = new AbortController().signal;
  const root = fileURLToPath(new URL('../../../..', import.meta.url));
  const rebind = context === 'control' || context === 'rebound';
  const overlap = context === 'overlap';
  const laterRange = context === 'later-range';
  const configure = 'packages/web/src/configure.ts';
  const caller = 'packages/web/src/dispatcher.ts';
  const route = 'packages/web/src/app/route.ts';
  const declaration = 'packages/jobs/src/queue.native.ts';
  const alternative = 'packages/jobs/src/queue.ts';
  const specifier = '../../jobs/src/queue';
  const excluded = 'packages/jobs/src/queue.test.ts';
  const unrelated = 'packages/jobs/src/unrelated.ts';
  const disjoint = 'packages/web/internal/secret-fixture.ts';
  const ignored = 'packages/web/src/generated.ts';
  const routeComment = '// Route context\n';
  const acceptedRouteSpan =
    routeComment.repeat(25) + 'export function GET(){ return new Response(); }';
  const fullRoute = routeComment + acceptedRouteSpan;
  const content = new Map<string, string>([
    ['.narysignore', `/${ignored}\n`],
    [ignored, 'export const generated = true;'],
    ['packages/web/package.json', '{"dependencies":{"next":"16.4.6"}}'],
    [route, fullRoute],
    [
      caller,
      rebind
        ? "import { Worker } from '../../jobs/src/queue';\nimport { configure } from './configure';\nexport function dispatch(){ configure(); const worker = new Worker(); return worker.run(); }"
        : "import { claimJob } from '../../jobs/src/queue';\nexport { type Other } from '../../jobs/src/unrelated';\nexport function dispatch(){ return claimJob(); }",
    ],
    [
      declaration,
      rebind
        ? 'export class Worker { run(){ return 1; } }'
        : '// Job declaration\nexport function claimJob(){ return 1; }',
    ],
    [
      alternative,
      rebind
        ? 'export class Worker { run(){ return 3; } }'
        : 'export function claimJob(){ return 2; }',
    ],
    ...(rebind
      ? ([
          [
            configure,
            context === 'control'
              ? 'export function configure(){}'
              : "import { Worker } from '../../jobs/src/queue';\nexport function configure(){ Worker.prototype.run = function(){ return 2; }; }",
          ],
        ] as const)
      : []),
    [disjoint, 'export const repositoryInternal = true;'],
    [
      'packages/web/tsconfig.json',
      '{"compilerOptions":{"moduleSuffixes":[".native",""]},"include":["src"]}',
    ],
    [
      'packages/web/tsconfig.internal.json',
      overlap ? '{"include":["src","internal"]}' : '{"include":["internal"]}',
    ],
    ['packages/jobs/tsconfig.json', '{"include":["src"]}'],
    [excluded, '/** EXCLUDED_INDEX_DOCUMENT */'],
    [unrelated, 'export type Other = string;'],
    ['packages/jobs/package.json', '{"name":"@sample/jobs"}'],
  ]);
  if (laterRange)
    content.set(declaration, '//' + ' '.repeat(399_997) + '\n' + content.get(declaration));
  const sourceEvidence = (id: string, path: string, substring: string) => {
    const text = content.get(path);
    if (!text) throw new Error('Missing fixture file.');
    const startByte = text.indexOf(substring);
    if (startByte < 0) throw new Error('Missing fixture evidence.');
    return {
      id,
      path,
      startByte,
      endByte: startByte + substring.length,
      fileSha256: extractionDigest(text),
    };
  };
  const tracked = [...content.keys()].map((path) => ({
    path: GitTreePath.fromText(path),
    mode: '100644' as const,
    objectId: 'b'.repeat(40),
  }));
  const artifacts = new LocalExtractionArtifacts(temp);
  const write = (value: unknown) => artifacts.write(Buffer.from(JSON.stringify(value)));
  const inventory = await write(tracked);
  const readPinned = vi.fn(({ path }: { readonly path: { readonly value: string } }) => {
    const text = content.get(path.value);
    return Promise.resolve(text === undefined ? undefined : Buffer.from(text));
  });
  try {
    const bundle = await ExtractionBundle.load(root, {
      artifacts,
      source: {
        inventory: () => Promise.resolve(inventory),
        readInventory: () => Promise.resolve(tracked),
        readFile: readPinned,
        ...(laterRange && {
          readFileWindow: ({ path, startByte, maximumBytes }) => {
            const text = content.get(path.value);
            if (text === undefined) return Promise.resolve(undefined);
            const bytes = Buffer.from(text);
            const endByte = Math.min(startByte + maximumBytes, bytes.length);
            const prefix = text.slice(0, startByte);
            return Promise.resolve({
              bytes: bytes.subarray(startByte, endByte),
              endByte,
              fileSha256: extractionDigest(bytes),
              hasMore: endByte < bytes.length,
              startLine: prefix.split('\n').length,
              triviaPrefix: /^(?:[ \t\r\n]|\/\/[^\n]*\n)*$/.test(prefix),
            });
          },
        }),
      },
    });
    const verify = new ExtractionVerifier(bundle, artifacts);
    const commit = 'a'.repeat(40);
    const run = {
      workspaceId: 'sample',
      runId: 'fixture-run',
      source: {
        commit,
        branch: 'main',
        sourceCodeRepository: {
          id: 'example/sample',
          owner: 'example',
          name: 'sample',
          url: 'https://github.com/example/sample',
        },
      },
    };
    const unfiltered = Buffer.from('SCIP with EXCLUDED_INDEX_DOCUMENT and source documentation');
    const rawIndex = await artifacts.write(unfiltered);
    const scopes = [
      {
        id: 'excluded:storybook',
        project: 'storybook',
        status: AnalysisScopeStatus.Unexamined,
        reason: 'excluded-by-narysignore' as const,
        index: null,
      },
      ...Array.from({ length: 64 }, (_, position) => ({
        id: `unsupported:unsupported-${position}`,
        project: `unsupported-${position}`,
        status: AnalysisScopeStatus.Unsupported,
        reason: 'unsupported-language' as const,
        index: null,
      })),
      ...(
        [
          [
            'packages/web',
            'packages/web/tsconfig.json',
            [caller, route, ignored, ...(rebind ? [configure] : [])],
            [
              { from: caller, to: declaration, specifier },
              ...(rebind
                ? [
                    { from: caller, to: configure, specifier: './configure' },
                    { from: configure, to: declaration, specifier },
                  ]
                : []),
            ],
          ],
          [
            'packages/jobs',
            'packages/jobs/tsconfig.json',
            [declaration, alternative, unrelated],
            [],
          ],
          [
            'packages/web/tsconfig.internal.json',
            'packages/web/tsconfig.internal.json',
            overlap ? [caller, route, disjoint] : [disjoint],
            overlap ? [{ from: caller, to: alternative, specifier }] : [],
          ],
        ] as const
      ).map(([project, config, sourcePaths, imports]) => ({
        id: `typescript:${project}`,
        project,
        config,
        sourcePaths,
        imports,
        status: AnalysisScopeStatus.Checked,
        reason: null,
        index: rawIndex,
      })),
    ];
    const indexed: IndexedRevision = {
      run,
      inventory,
      index: await write(
        mode === 'separate project assignments'
          ? {
              version: 3,
              run,
              inventory,
              scopes,
              policy: { kind: 'repository', configurationBlob: null, ignoreBlob: 'b'.repeat(40) },
            }
          : { version: 2, run, inventory, scopes },
      ),
      registry: bundle.registry,
      projectScopeIds: scopes.map((scope) => scope.id),
    };
    if (mode === 'separate project assignments') {
      const admission = new ExtractionAdmission({
        inputs: bundle,
        artifacts,
        verifySelection: verify.verifySelection.bind(verify),
        verifyFragment: verify.verifyFragment.bind(verify),
      });
      const backend = bundle.modules.get('backend');
      if (!backend) throw new Error('Missing backend module.');
      const envelope = (request: ExtractionRequest) => ({
        schemaVersion: 1,
        runId: request.runId,
        taskId: request.taskId,
        attemptId: request.attemptId,
        source: request.source,
        registryDigest: request.registryDigest,
        requestDigest: request.requestDigest,
      });
      const checkLocalSide = async (side: ExtractionScope) => {
        const from = side.root === 'packages/web';
        const entry = from ? route : declaration;
        const evidence = sourceEvidence(
          'entry',
          entry,
          from ? 'export function GET(){' : rebind ? 'run(){' : 'export function claimJob(){',
        );
        const prepared = await admission.prepare(indexed, side, null, signal);
        const request = await bundle.request(prepared);
        expect(request.scope.allowedPaths).toContain(entry);
        expect(await bundle.assigned(prepared, request, signal, indexed)).toBe(true);
        const staged = await bundle.stage(prepared, signal);
        expect(staged.has(`/workspace/inputs/source/${from ? declaration : caller}`)).toBe(false);
        if (from && rebind) expect(staged.has(`/workspace/inputs/source/${configure}`)).toBe(true);

        const selected = {
          ...envelope(request),
          scopes: [{ id: request.scope.id, root: request.scope.root, kind: 'typescript-project' }],
          decisions: [
            {
              scopeId: request.scope.id,
              module: { id: backend.id, version: backend.version, digest: backend.digest },
              basis: 'direct-evidence',
              status: 'selected',
              reason: 'Source shows a backend callable.',
              evidenceIds: ['entry'],
            },
          ],
          evidence: [evidence],
          gaps: [],
        };
        expect(bundle.valid('selection', selected)).toBe(true);
        const selection = await write(selected);
        expect(
          await admission.acceptSelection(
            {
              indexed,
              attempt: prepared,
              artifact: selection,
              turn: {
                sessionId: 'session',
                turnId: 'selection',
                artifactPath: extractionOutputPath(prepared),
              },
            },
            signal,
          ),
        ).toBe(true);
        const attempt = await admission.prepare(indexed, side, selection, signal);
        const extraction = await bundle.request(attempt);
        const proof = (evidenceId: string) => [{ evidenceId, role: vocab.source }];
        const node = (id: string, type: string, evidenceId: string, attributes = {}) => ({
          id,
          moduleId: 'backend',
          ruleId: type,
          typeIris: [type],
          label: id,
          identity: { scheme: 'source-occurrence-v1', key: { evidenceId } },
          attributes,
          evidenceLinks: proof(evidenceId),
        });
        const reference = 'urn:uuid:b832e734-4e17-478a-ade1-940b3b0fa226';
        const artifact = await write({
          ...envelope(extraction),
          scopeId: extraction.scope.id,
          selectionDigest: selection,
          status: 'complete-for-scope',
          evidence: from
            ? [
                sourceEvidence('invocation', caller, rebind ? 'worker.run()' : 'claimJob()'),
                sourceEvidence('name', caller, rebind ? 'worker.run' : 'claimJob()'),
              ]
            : [
                evidence,
                ...(laterRange
                  ? []
                  : [
                      sourceEvidence(
                        'other',
                        alternative,
                        rebind ? 'run(){' : 'export function claimJob(){',
                      ),
                    ]),
              ],
          nodes: from
            ? [
                node('call', 'urn:uuid:bbe5eaaf-513f-4f04-acac-224d898608cd', 'invocation'),
                node('written', vocab.written, 'name', {
                  [vocab.writtenText]: rebind ? 'worker.run' : 'claimJob',
                }),
              ]
            : [
                node('native', vocab.callable, 'entry'),
                ...(laterRange ? [] : [node('other', vocab.callable, 'other')]),
              ],
          claims: from
            ? [
                {
                  id: 'target-reference',
                  moduleId: 'backend',
                  ruleId: reference,
                  predicateIri: reference,
                  sourceId: 'call',
                  targetId: 'written',
                  occurrenceKey: { id: 'target-reference' },
                  basis: 'possible-behavior',
                  qualifiers: {},
                  evidenceLinks: proof('name'),
                },
              ]
            : [],
          dependencies: [],
          unresolved: [],
          limitations: [],
          coverage: extraction.scope.seedIds?.map((seedId) => ({
            scopeId: extraction.scope.id,
            seedId,
            moduleId: 'backend',
            status: 'examined',
            reason: 'Checked project-local evidence.',
          })),
        });
        const turn = {
          sessionId: 'session',
          turnId: 'extract',
          artifactPath: extractionOutputPath(attempt),
        };
        const result = await admission.check({ indexed, attempt, turn, artifact }, signal);
        if (result.kind !== 'admitted') throw new Error(`Local side was rejected: ${side.root}`);
        const observedCoverage: unknown = JSON.parse(
          (await artifacts.read(result.coverage)).toString(),
        );
        return {
          ...side,
          attempt,
          records: result.records,
          status: AnalysisScopeStatus.Checked,
          observedPathCoverage: result.pathCoverage,
          observedCoverage,
        };
      };
      const projectPlan = await admission.plan(indexed, signal);
      const [web, jobs] = ['packages/web', 'packages/jobs'].map((project) =>
        projectPlan.find(({ label }) => label === project),
      );
      if (!web || !jobs) throw new Error('Missing project assignment.');
      const left = await checkLocalSide(web);
      const jobsProgress = jobs.investigationProgress;
      const right = await checkLocalSide(
        laterRange && jobsProgress
          ? {
              ...jobs,
              investigationProgress: { ...jobsProgress, sourceByteOffset: 400_000 },
            }
          : jobs,
      );
      if (laterRange)
        expect(right.attempt.investigation?.ranges).toMatchObject([
          { path: declaration, startByte: 400_000 },
        ]);
      expect((await admission.compose(indexed, [left])).map?.relationships ?? []).toEqual([]);
      expect(left.observedCoverage).toBe('unresolved');
      expect(left.observedPathCoverage).toContainEqual(expect.objectContaining({ path: caller }));

      const composition = await admission.compose(indexed, [left, right]);
      if (laterRange) {
        expect(readPinned.mock.calls.map(([{ path }]) => path.value)).not.toContain(declaration);
        expect(
          composition.map?.observations.find(({ title }) => title === 'dispatch calls claimJob')
            ?.targetEvidence,
        ).toMatchObject({ startLine: 3, endLine: 3, revision: commit });
      }
      const composed = composition.map;
      if (laterRange) {
        const path = join(temp, 'sealed-range.sqlite');
        SqliteMigrations.apply(path);
        const database = SqliteDatabase.open(path);
        const now = Date.now();
        try {
          database.db
            .insert(architectureWorkspace)
            .values({
              id: run.workspaceId,
              repositoryId: run.source.sourceCodeRepository.id,
              repositoryOwner: run.source.sourceCodeRepository.owner,
              repositoryName: run.source.sourceCodeRepository.name,
              repositoryUrl: run.source.sourceCodeRepository.url,
              selectedPath: '.',
              initialRevision: commit,
              trackedBranch: 'main',
              configuredBy: 'fixture',
              createdAt: now,
            })
            .run();
          database.db
            .insert(repositoryAnalysisRun)
            .values({
              id: run.runId,
              workspaceId: run.workspaceId,
              commit,
              status: AnalysisScopeStatus.Checked,
              phase: AnalysisPhase.Index,
              nextAttemptAt: now,
              inventoryDigest: inventory,
              indexDigest: indexed.index ?? null,
              coverage: scopes.map(({ project, status, reason, index }) => ({
                project,
                status,
                reason,
                index,
              })),
            })
            .run();
          database.db
            .insert(repositoryExtraction)
            .values({
              runId: run.runId,
              registryDigest: indexed.registry,
              nextAttemptAt: now,
              mappingDiscovery: { cursor: null },
            })
            .run();
          const outcomes = [left, right];
          for (const outcome of outcomes) {
            database.db
              .insert(repositoryMappingProject)
              .values({
                runId: run.runId,
                id: outcome.id,
                status: outcome.status,
                dueAt: now,
                checkpoint: outcome,
              })
              .run();
            database.db
              .insert(repositoryExtractionInvestigation)
              .values({
                runId: run.runId,
                id: outcome.attempt.scopeId,
                projectScopeId: outcome.id,
                ordinal: 0,
                outcome,
              })
              .run();
          }
          const unresolved = left.observedPathCoverage?.find(({ binding }) => binding);
          if (!unresolved?.binding) throw new Error('Missing unresolved binding control.');
          database.db
            .insert(repositoryCoverageEntry)
            .values({
              runId: run.runId,
              groupId: 'binding-' + unresolved.binding,
              path: caller,
            })
            .run();
          const unexpected = () =>
            Promise.reject(new Error('Sealed work cannot use the hosted service.'));
          for (
            let tick = 0;
            tick < 40 && database.db.select().from(repositoryMapPublication).all().length === 0;
            tick++
          ) {
            await new RepositoryExtraction({
              store: new SqliteExtractionStore(database.db),
              protocol: admission,
              artifacts,
              remote: { reserve: unexpected, start: unexpected, observe: unexpected },
              registry: indexed.registry,
            }).runDueWork({ now: now + tick, signal });
          }
          expect(database.db.select().from(repositoryMapPublication).all()).toMatchObject([
            { commit },
          ]);
          expect(database.db.select().from(repositoryCoverageEntry).all()).toHaveLength(0);
          expect(
            database.db
              .select()
              .from(repositoryMapClaim)
              .all()
              .find(({ observation }) => observation.title === 'dispatch calls claimJob')
              ?.observation.targetEvidence,
          ).toMatchObject({ path: declaration, revision: commit, startLine: 3 });
          expect(
            database.db
              .select()
              .from(repositoryMapPage)
              .all()
              .find(({ scopeId }) => scopeId === 'root')?.payload.relationships,
          ).toMatchObject([
            { sourceGroupElementId: `group-${left.id}`, targetGroupElementId: `group-${right.id}` },
          ]);
        } finally {
          database.close();
        }
      }
      if (rebind) {
        const titles = composed?.observations.map(({ title }) => title) ?? [];
        if (context === 'control') expect(titles).toContain('dispatch calls Worker.run');
        else expect(titles).not.toContain('dispatch calls Worker.run');
        return;
      }
      if (overlap) {
        const secondary = projectPlan.find(
          ({ label }) => label === 'packages/web/tsconfig.internal.json',
        );
        if (!secondary?.investigationProgress) throw new Error('Missing secondary project.');
        const primary = await admission.prepare(indexed, secondary, null, signal);
        expect(primary.investigation?.ownedPaths).toEqual([disjoint]);
        const sourceOffset = primary.investigation?.nextSourceOffset;
        if (sourceOffset === undefined) throw new Error('Missing secondary source cursor.');
        const alternate = await checkLocalSide({
          ...secondary,
          investigationProgress: { ...secondary.investigationProgress, ordinal: 1, sourceOffset },
        });
        const { map: graph, resolvedBindings } = await admission.compose(indexed, [
          left,
          right,
          alternate,
        ]);
        expect(resolvedBindings).toHaveLength(2);
        expect(graph?.relationships).toHaveLength(2);
        expect(graph?.elements.map(({ id }) => id)).toEqual(
          expect.arrayContaining(
            graph?.relationships.map(({ sourceGroupElementId }) => sourceGroupElementId) ?? [],
          ),
        );
        return;
      }

      expect(composed?.relationships).toMatchObject([{ kind: 'Calls' }]);
      const joined = composed?.observations.find(
        ({ title }) => title === 'dispatch calls claimJob',
      );
      expect(joined?.evidence).toMatchObject({ path: caller, revision: commit });
      expect(joined?.targetEvidence).toMatchObject({ path: declaration, revision: commit });
      expect(await admission.compose(indexed, [left, right, right])).toEqual(composition);
      expect(composition.resolvedBindings).toEqual([expect.objectContaining({ path: caller })]);
      const gap = left.observedPathCoverage?.find(({ binding }) => binding);
      if (!gap?.binding) throw new Error('The caller did not record its pending binding.');
      const databasePath = join(temp, 'composition.sqlite');
      SqliteMigrations.apply(databasePath);
      const database = SqliteDatabase.open(databasePath);
      try {
        const now = Date.now();
        const { run } = indexed;
        const repo = run.source.sourceCodeRepository;
        database.db
          .insert(architectureWorkspace)
          .values({
            id: run.workspaceId,
            repositoryId: repo.id,
            repositoryOwner: repo.owner,
            repositoryName: repo.name,
            repositoryUrl: repo.url,
            selectedPath: '.',
            initialRevision: commit,
            trackedBranch: run.source.branch,
            configuredBy: 'fixture',
            version: 1,
            createdAt: now,
          })
          .run();
        database.db
          .insert(repositoryAnalysisRun)
          .values({
            id: run.runId,
            workspaceId: run.workspaceId,
            commit,
            status: AnalysisScopeStatus.Checked,
            phase: AnalysisPhase.Index,
            nextAttemptAt: now,
            inventoryDigest: indexed.inventory,
            indexDigest: indexed.index,
            coverage: [],
          })
          .run();
        const pending = { ...left, status: AnalysisScopeStatus.Unresolved, reason: gap.reason };
        const scopes = [pending, right];
        const lease = { indexed, scopes, fence: 'composition-lease', workspaceVersion: 1 };
        database.db
          .insert(repositoryExtraction)
          .values({
            runId: run.runId,
            registryDigest: indexed.registry,
            nextAttemptAt: now,
            leaseToken: lease.fence,
            leaseExpiresAt: now + 120_000,
            scopes,
          })
          .run();
        const other = { ...gap, binding: 'independent-proof' };
        database.db
          .insert(repositoryExtractionInvestigation)
          .values({
            id: left.attempt.scopeId,
            runId: run.runId,
            projectScopeId: left.id,
            ordinal: 0,
            outcome: { ...pending, pathCoverage: [gap, other] },
          })
          .run();
        database.db
          .insert(repositoryCoverageEntry)
          .values(
            [gap, other].map(({ binding, path }) => ({
              runId: run.runId,
              groupId: 'binding-' + binding,
              path: GitTreePath.fromText(path),
            })),
          )
          .run();
        const store = new SqliteExtractionStore(database.db);
        const reconcile = () =>
          store.reconcileComposedCoverage({
            lease,
            resolvedBindings: composition.resolvedBindings,
          });
        database.db
          .run(sql`CREATE TRIGGER interrupt_reconciliation BEFORE UPDATE ON repository_extraction
          BEGIN SELECT RAISE(ABORT, 'interrupted coverage reconciliation'); END`);
        expect(reconcile).toThrow('interrupted coverage reconciliation');
        expect(database.db.select().from(repositoryCoverageEntry).all()).toHaveLength(2);
        expect(database.db.select().from(repositoryMapPublication).all()).toHaveLength(0);
        database.db.run(sql`DROP TRIGGER interrupt_reconciliation`);
        expect(reconcile()).toBe('saved');
        expect(reconcile()).toBe('stale');
        expect(database.db.select().from(repositoryCoverageEntry).all()).toMatchObject([
          { path: caller, groupId: 'binding-independent-proof' },
        ]);
        expect(database.db.select().from(repositoryExtraction).get()?.scopes?.[0]?.status).toBe(
          AnalysisScopeStatus.Unresolved,
        );
        expect(database.db.select().from(repositoryExtractionInvestigation).all()).toHaveLength(1);
      } finally {
        database.close();
      }
      expect(
        (
          await admission.compose(indexed, [
            left,
            {
              ...right,
              attempt: {
                ...right.attempt,
                run: {
                  ...right.attempt.run,
                  source: { ...right.attempt.run.source, commit: 'd'.repeat(40) },
                },
              },
            },
          ])
        ).map?.relationships ?? [],
      ).toEqual([]);
      return;
    }
    const plan = await bundle.plan(indexed, signal);
    expect(plan.filter(({ status }) => status === AnalysisScopeStatus.Queued)).toHaveLength(3);
    expect(plan.find(({ label }) => label === 'storybook')).toMatchObject({
      status: AnalysisScopeStatus.Unexamined,
      reason: 'excluded-by-narysignore',
    });
    const scope = plan.find((candidate) => candidate.label === 'packages/web');
    const internal = plan.find(
      (candidate) => candidate.label === 'packages/web/tsconfig.internal.json',
    );
    if (!internal) throw new Error('Missing disjoint project.');
    const internalAttempt = await bundle.prepare(indexed, internal, null, signal);
    expect([...(await bundle.request(internalAttempt)).scope.allowedPaths].sort()).toEqual([
      disjoint,
      'packages/web/package.json',
      'packages/web/tsconfig.internal.json',
    ]);
    if (!scope) throw new Error('Missing indexed web scope.');
    const selectionAttempt = await bundle.prepare(indexed, scope, null, signal);
    const backend = bundle.modules.get('backend');
    if (!backend) throw new Error('Missing released backend ontology.');
    const selectRequest = await bundle.request(selectionAttempt);
    expect(selectRequest.scope.allowedPaths).toContain(declaration);
    expect(selectRequest.scope.allowedPaths).not.toContain(alternative);
    expect(selectRequest.scope.allowedPaths).not.toContain(unrelated);
    expect(selectRequest.scope.allowedPaths).not.toContain(excluded);
    expect(selectRequest.scope.allowedPaths).not.toContain(disjoint);
    expect(selectRequest.scope.allowedPaths).not.toContain('packages/web/tsconfig.internal.json');
    expect(selectRequest.scope.allowedPaths).not.toContain(ignored);
    readPinned.mockClear();
    const staged = await bundle.stage(selectionAttempt, signal);
    expect(readPinned).not.toHaveBeenCalled();
    expect(
      JSON.parse(new TextDecoder().decode(staged.get('/workspace/inputs/request.json'))),
    ).toHaveProperty(
      'competencyQuestions',
      expect.arrayContaining([expect.stringMatching(/exact UTF-8 byte ranges/)]),
    );
    expect(staged.has('/workspace/inputs/project.scip')).toBe(false);
    expect(
      [...staged.values()].some((bytes) => Buffer.from(bytes).includes('EXCLUDED_INDEX_DOCUMENT')),
    ).toBe(false);
    const scopedIndex = staged.get('/workspace/inputs/project-imports.json');
    if (!scopedIndex) throw new Error('Missing scoped import index.');
    expect(JSON.parse(Buffer.from(scopedIndex).toString())).toMatchObject({
      commit,
      links: [{ from: caller, to: declaration, specifier }],
    });
    const stageWithIndexes = async (indexes: ExtractionRequest['indexes']) => {
      const { requestDigest, ...request } = JSON.parse(
        Buffer.from(await artifacts.read(selectionAttempt.request)).toString(),
      ) as ExtractionRequest;
      expect(requestDigest).toBe(selectRequest.requestDigest);
      const replacement = { ...request, indexes };
      return bundle.stage(
        {
          ...selectionAttempt,
          request: await write({
            ...replacement,
            requestDigest: extractionDigest(canonicalExtractionJson(replacement)),
          }),
        },
        signal,
      );
    };
    await expect(
      stageWithIndexes([{ path: 'inputs/project.scip', digest: rawIndex }]),
    ).rejects.toThrow('Unscoped extraction index');
    const outsideScope = await write({
      version: 2,
      commit,
      links: [{ from: caller, to: excluded, specifier }],
    });
    await expect(
      stageWithIndexes([{ path: 'inputs/project-imports.json', digest: outsideScope }]),
    ).rejects.toThrow('outside this task');
    const envelope = (request: typeof selectRequest) => ({
      schemaVersion: 1,
      runId: request.runId,
      taskId: request.taskId,
      attemptId: request.attemptId,
      source: request.source,
      registryDigest: request.registryDigest,
      requestDigest: request.requestDigest,
    });
    const selectionResult = {
      ...envelope(selectRequest),
      scopes: [{ id: scope.id, root: scope.root, kind: 'typescript-project' }],
      decisions: [
        {
          scopeId: scope.id,
          module: { id: backend.id, version: backend.version, digest: backend.digest },
          basis: 'direct-evidence',
          status: 'selected',
          reason: 'The project exports an HTTP handler.',
          evidenceIds: ['entry'],
        },
      ],
      evidence: [sourceEvidence('entry', route, acceptedRouteSpan)],
      gaps: [],
    };
    const selection = await write(selectionResult);
    const turn = {
      sessionId: 'session',
      turnId: 'root',
      artifactPath: '/workspace/outputs/selection.json',
    };
    expect(
      await verify.verifySelection(
        { indexed, attempt: selectionAttempt, turn, artifact: selection },
        signal,
      ),
    ).toBe(true);
    const longEvidenceSelection = await write({
      ...selectionResult,
      evidence: [sourceEvidence('entry', route, fullRoute)],
    });
    expect(
      await verify.verifySelection(
        { indexed, attempt: selectionAttempt, turn, artifact: longEvidenceSelection },
        signal,
      ),
    ).toBe(true);
    const attempt = await bundle.prepare(indexed, scope, selection, signal);
    const request = await bundle.request(attempt);
    const extractionFiles = await bundle.stage(attempt, signal);
    const extractionIndex = extractionFiles.get('/workspace/inputs/project-imports.json');
    if (!extractionIndex) throw new Error('Missing extraction import index.');
    const locator = (path: string, text: string) => {
      const { startByte, endByte, fileSha256 } = sourceEvidence('locator', path, text);
      return { path, startByte, endByte, fileSha256 };
    };
    const invocation = locator(caller, 'claimJob(');
    expect(JSON.parse(Buffer.from(extractionIndex).toString())).toMatchObject({
      callCandidates: [
        {
          caller: 'dispatch',
          callee: 'claimJob',
          writtenTarget: 'claimJob',
          invocation,
          reference: { ...invocation, endByte: invocation.endByte - 1 },
          declaration: locator(declaration, 'export function claimJob(){'),
        },
      ],
    });
    const proof = (id: string) => [{ evidenceId: id, role: vocab.source }];
    const node = (id: string, type: string, evidenceId: string, attributes = {}) => ({
      id,
      moduleId: 'backend',
      ruleId: type,
      typeIris: [type],
      label: id,
      identity: { scheme: 'source-occurrence-v1', key: { evidenceId } },
      attributes,
      evidenceLinks: proof(evidenceId),
    });
    const claim = (id: string, predicateIri: string, targetId: string, evidenceId: string) => ({
      id,
      moduleId: 'backend',
      ruleId: predicateIri,
      predicateIri,
      sourceId: 'binding',
      targetId,
      occurrenceKey: { id },
      basis: 'possible-behavior',
      qualifiers: {},
      evidenceLinks: proof(evidenceId),
    });
    const fragment = {
      ...envelope(request),
      scopeId: scope.id,
      selectionDigest: selection,
      status: 'complete-for-scope',
      evidence: [
        sourceEvidence('invocation', caller, rebind ? 'worker.run()' : 'claimJob()'),
        sourceEvidence('written-text', caller, 'claimJob()'),
        sourceEvidence('implementation', declaration, 'export function claimJob(){ return 1; }'),
      ],
      nodes: [
        node('binding', vocab.binding, 'invocation', { [vocab.bindingLevel]: 'implementation' }),
        node('target', vocab.callable, 'implementation'),
        node('written', vocab.written, 'written-text', { [vocab.writtenText]: 'claimJob' }),
      ],
      claims: [
        claim('callable', vocab.hasCallable, 'target', 'invocation'),
        claim('written-reference', vocab.hasWritten, 'written', 'written-text'),
      ],
      dependencies: [],
      unresolved: [],
      limitations: [],
      coverage: [
        {
          scopeId: scope.id,
          seedId: 'source',
          moduleId: 'backend',
          status: 'examined',
          reason: 'Checked direct binding.',
        },
      ],
    };
    const check = async (value: unknown) =>
      verify.verifyFragment(
        {
          indexed,
          attempt,
          turn: { ...turn, artifactPath: `/workspace/outputs/fragment-${attempt.taskId}.json` },
          artifact: await write(value),
        },
        signal,
      );
    const checked = await check(fragment);
    expect(checked).toMatchObject({
      complete: true,
      map: { commit, relationships: [{ kind: 'Calls' }] },
    });
    expect(
      checked?.map.observations.find((item) => item.title === 'dispatch calls claimJob'),
    ).toMatchObject({
      scopeId: scope.id,
      status: 'supported',
      evidence: { path: caller, revision: commit },
      targetEvidence: { path: declaration, revision: commit },
    });
    const invalidSpan = sourceEvidence('out-of-bounds', route, acceptedRouteSpan);
    expect(
      await check({
        ...fragment,
        evidence: [
          ...fragment.evidence,
          { ...invalidSpan, endByte: Buffer.byteLength(fullRoute) + 1 },
        ],
        nodes: [...fragment.nodes, node('unproved', vocab.callable, invalidSpan.id)],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [{ kind: 'Calls' }] } });
    const expandedCitation = await check({
      ...fragment,
      evidence: fragment.evidence.map((item) =>
        item.id === 'implementation' ? { ...item, startByte: 0 } : item,
      ),
    });
    expect(expandedCitation?.map.elements.map(({ id }) => id)).toEqual(
      checked?.map.elements.map(({ id }) => id),
    );
    expect(
      await check({
        ...fragment,
        unresolved: [
          {
            id: 'contradiction',
            moduleId: 'backend',
            ruleId: vocab.hasCallable,
            predicateIri: vocab.hasCallable,
            sourceId: 'binding',
            evidenceLinks: proof('invocation'),
            reason: 'conflicting-evidence',
            detail: 'The callable has conflicting evidence.',
          },
        ],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        nodes: [...fragment.nodes, node('duplicate-binding', vocab.binding, 'invocation')],
        unresolved: [
          {
            id: 'alternate-binding',
            moduleId: 'backend',
            ruleId: vocab.hasCallable,
            predicateIri: vocab.hasCallable,
            sourceId: 'duplicate-binding',
            evidenceLinks: proof('implementation'),
            reason: 'conflicting-evidence',
            detail: 'The callable has conflicting evidence.',
          },
        ],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        status: 'blocked',
        limitations: ['The scope was not examined.'],
        claims: [],
        nodes: [],
        evidence: [],
        coverage: [{ ...fragment.coverage[0], status: 'unexamined' }],
      }),
    ).toMatchObject({ complete: false, unexamined: true, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        status: 'blocked',
        limitations: ['The scope was not examined.'],
        claims: [],
        nodes: [],
        evidence: [],
        coverage: [],
      }),
    ).toMatchObject({ complete: false, unexamined: true, map: { relationships: [] } });
    const gap = {
      scopeId: scope.id,
      seedId: 'frontend-seed',
      moduleId: 'frontend',
      status: 'blocked',
      reason: 'No browser entry found.',
    };
    expect(await check({ ...fragment, coverage: [...fragment.coverage, gap] })).toMatchObject({
      complete: false,
      map: { relationships: [{ kind: 'Calls' }] },
    });
    expect(
      await check({
        ...fragment,
        coverage: [...fragment.coverage, { ...gap, status: 'partial' }],
      }),
    ).toBeUndefined();
    expect(
      await check({
        ...fragment,
        claims: fragment.claims.map((item) => ({
          ...item,
          basis: 'declaration',
          qualifiers: { bindingLevel: 'implementation' },
        })),
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({ ...fragment, source: { ...fragment.source, revision: 'c'.repeat(40) } }),
    ).toBeUndefined();
    expect(
      await check({
        ...fragment,
        evidence: fragment.evidence.map((item) =>
          item.id === 'implementation' ? { ...item, fileSha256: 'c'.repeat(64) } : item,
        ),
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
    expect(
      await check({
        ...fragment,
        evidence: fragment.evidence.map((item) =>
          item.id === 'implementation' ? { ...item, path: excluded } : item,
        ),
      }),
    ).toBeUndefined();
    expect(await check({ ...fragment, claims: fragment.claims.slice(0, 1) })).toMatchObject({
      complete: false,
      map: { relationships: [] },
    });
    expect(
      await check({
        ...fragment,
        claims: [],
        nodes: [],
        status: 'partial',
        limitations: ['Unresolved runtime target.'],
        coverage: [],
      }),
    ).toMatchObject({ complete: false, map: { relationships: [] } });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
