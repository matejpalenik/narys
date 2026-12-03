import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { IndexedRevision } from '../../src/feature/architecture/application/repository-analysis';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import { AnalysisScopeStatus } from '../../src/feature/architecture/domain/repository-analysis';
import {
  canonicalExtractionJson,
  ExtractionBundle,
  type ExtractionRequest,
  extractionDigest,
} from '../../src/feature/architecture/infrastructure/analysis/extraction-bundle';
import { ExtractionVerifier } from '../../src/feature/architecture/infrastructure/analysis/extraction-verifier';
import { LocalExtractionArtifacts } from '../../src/feature/architecture/infrastructure/analysis/local-extraction-artifacts';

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

it('admits only a concrete cross-project binding of the selected ontology at the accepted revision', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-extraction-protocol-'));
  const signal = new AbortController().signal;
  const root = fileURLToPath(new URL('../../../..', import.meta.url));
  const caller = 'packages/web/src/dispatcher.ts';
  const route = 'packages/web/src/app/route.ts';
  const declaration = 'packages/jobs/src/queue.native.ts';
  const alternative = 'packages/jobs/src/queue.ts';
  const specifier = '../../jobs/src/queue';
  const excluded = 'packages/jobs/src/queue.test.ts';
  const unrelated = 'packages/jobs/src/unrelated.ts';
  const disjoint = 'packages/web/internal/secret-fixture.ts';
  const ignored = 'packages/web/src/generated.ts';
  const content = new Map([
    ['.narysignore', `/${ignored}\n`],
    [ignored, 'export const generated = true;'],
    ['packages/web/package.json', '{"dependencies":{"next":"16.4.6"}}'],
    [route, 'export function GET(){ return new Response(); }'],
    [
      caller,
      "import { claimJob } from '../../jobs/src/queue';\nexport { type Other } from '../../jobs/src/unrelated';\nexport function dispatch(){ return claimJob(); }",
    ],
    [declaration, '// Job declaration\nexport function claimJob(){ return 1; }'],
    [alternative, 'export function claimJob(){ return 2; }'],
    [disjoint, 'export const repositoryInternal = true;'],
    [
      'packages/web/tsconfig.json',
      '{"compilerOptions":{"moduleSuffixes":[".native",""]},"include":["src"]}',
    ],
    ['packages/web/tsconfig.internal.json', '{"include":["internal"]}'],
    ['packages/jobs/tsconfig.json', '{"include":["src"]}'],
    [excluded, '/** EXCLUDED_INDEX_DOCUMENT */'],
    [unrelated, 'export type Other = string;'],
    ['packages/jobs/package.json', '{"name":"@sample/jobs"}'],
  ]);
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
        status: 'unexamined',
        reason: 'excluded-by-narysignore',
        index: null,
      },
      ...Array.from({ length: 64 }, (_, position) => ({
        id: `unsupported:${position}`,
        project: `unsupported-${position}`,
        status: 'unsupported',
        reason: 'unsupported-language',
        index: null,
      })),
      ...(
        [
          [
            'packages/web',
            'packages/web/tsconfig.json',
            [caller, route, ignored],
            [{ from: caller, to: declaration, specifier }],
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
            [disjoint],
            [],
          ],
        ] as const
      ).map(([project, config, sourcePaths, imports]) => ({
        id: `typescript:${project}`,
        project,
        config,
        sourcePaths,
        imports,
        status: 'checked',
        reason: null,
        index: rawIndex,
      })),
    ];
    const indexed: IndexedRevision = {
      run,
      inventory,
      index: await write({ version: 2, run, inventory, scopes }),
      registry: bundle.registry,
      projectScopeIds: scopes.map((scope) => scope.id),
    };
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
    const selection = await write({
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
      evidence: [sourceEvidence('entry', route, 'export function GET')],
      gaps: [],
    });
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
        sourceEvidence('invocation', caller, 'claimJob()'),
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
});
