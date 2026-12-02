import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import type { ExtractionScope } from '../../src/feature/architecture/application/extraction-ports';
import type { IndexedRevision } from '../../src/feature/architecture/application/repository-analysis';
import { GitTreePath } from '../../src/feature/architecture/domain/git-tree-path';
import {
  AnalysisPhase,
  AnalysisScopeStatus,
} from '../../src/feature/architecture/domain/repository-analysis';
import {
  ExtractionBundle,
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

it('admits only a concrete cross-file binding of the selected ontology at the accepted revision', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'narys-extraction-protocol-'));
  const signal = new AbortController().signal;
  const root = fileURLToPath(new URL('../../../..', import.meta.url));
  const content = new Map([
    ['package.json', '{"dependencies":{"next":"16.4.6"}}'],
    ['src/app/route.ts', 'export function GET(){ return new Response(); }'],
    [
      'src/dispatcher.ts',
      "import { claimJob } from './queue';\nexport function dispatch(){ return claimJob(); }",
    ],
    ['src/queue.ts', 'export function claimJob(){ return 1; }'],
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
  try {
    const bundle = await ExtractionBundle.load(root, {
      artifacts,
      source: {
        inventory: () => Promise.resolve(inventory),
        readInventory: () => Promise.resolve(tracked),
        readFile: ({ path }) => {
          const text = content.get(path.value);
          return Promise.resolve(text === undefined ? undefined : Buffer.from(text));
        },
      },
    });
    const verify = new ExtractionVerifier(bundle, artifacts);
    const commit = 'a'.repeat(40);
    const indexed: IndexedRevision = {
      run: {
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
      },
      inventory,
      index: null,
      registry: bundle.registry,
      projectScopeIds: [],
    };
    const scope: ExtractionScope = {
      id: 'project',
      label: 'Application',
      root: '.',
      index: null,
      deadline: 0,
      reason: null,
      phase: AnalysisPhase.Selection,
      status: AnalysisScopeStatus.Running,
      attempt: null,
      records: null,
      sessionId: null,
      turnId: null,
    };
    const selectionAttempt = await bundle.prepare(indexed, scope, null, signal);
    const backend = bundle.modules.get('backend');
    if (!backend) throw new Error('Missing released backend ontology.');
    const selectRequest = await bundle.request(selectionAttempt);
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
      evidence: [sourceEvidence('entry', 'src/app/route.ts', 'export function GET')],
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
        sourceEvidence('invocation', 'src/dispatcher.ts', 'claimJob()'),
        sourceEvidence('written-text', 'src/dispatcher.ts', 'claimJob()'),
        sourceEvidence('implementation', 'src/queue.ts', 'export function claimJob(){ return 1; }'),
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
      evidence: { path: 'src/dispatcher.ts', revision: commit },
    });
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
        coverage: [...fragment.coverage, { ...gap, status: 'examined' }],
      }),
    ).toBeUndefined();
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
