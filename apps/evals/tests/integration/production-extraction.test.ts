import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { SEMANTIC_FINDINGS_VERSION } from '@narys/worker/findings';
import type { IsolatedManagedSemanticDiscovery } from '@narys/worker/extraction';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { Secrets } from '../../src/feature/evaluation/infrastructure/secrets';
import { ExtractionProvider } from '../../src/feature/extraction/infrastructure/extraction-provider';
import { ExtractionVariants } from '../../src/feature/extraction/infrastructure/extraction-feature';
import { SourceFixture } from '../../src/feature/extraction/infrastructure/source-fixture';
import {
  artifact,
  envelope,
  purpose,
  responsibility,
  temporaryCase,
} from '../support/extraction-input';

const app = resolve(import.meta.dirname, '../..');
const root = resolve(app, '../..');
const secret = 'offline-test-credential-never-persist';
const identity = { id: 'a'.repeat(64), variantId: 'baseline', caseId: 'offline', repetition: 1 };

it('uses production preparation, scoped bytes, returned artifacts and canonical admission with an offline transport', async () => {
  const path = await mkdtemp(join(tmpdir(), 'evaluation-worker-'));
  const secrets = new Secrets({ OPENAI_API_KEY: secret });
  const calls: string[] = [];
  const captured: string[] = [];
  const verified = vi.fn(() => Promise.resolve());
  const transport: IsolatedManagedSemanticDiscovery = {
    start: async (input) => {
      const expected = [...input.files.keys()];
      expect(expected).toContain('source/src/input.ts');
      expect(expected).toContain('inputs/semantic-findings.schema.json');
      expect(expected).toContain('inputs/ontology-guidance/software/ontology.ttl');
      expect(expected).toContain('capabilities/skills/extract-semantic-model/SKILL.md');
      expect(expected.join()).not.toMatch(/omit\.ts|ground-truth|structural-sir|evals/u);
      const encoded = [...input.files.values()]
        .map((file) => Buffer.from(file).toString('utf8'))
        .join('\n');
      expect(encoded).not.toContain('Review marker is evaluator-only.');
      expect(encoded).not.toContain(secret);
      captured.push(input.identity.runId);
      calls.push('start');
      const fingerprint = CanonicalIdentity.sha256(input.identity.runId);
      await input.rememberSubmission?.(fingerprint);
      return Promise.resolve({
        version: SEMANTIC_FINDINGS_VERSION,
        sessionId: input.identity.runId,
        environmentId: 'offline-environment',
        fingerprint,
        stageBeforeTurn: true,
      });
    },
    stage: () => {
      calls.push('stage');
      return Promise.resolve('submitted');
    },
    observe: (receipt) => {
      calls.push('artifact');
      const output = artifact([responsibility('observed'), purpose('redacted', secret)], {
        ...envelope,
        runId: receipt.sessionId,
      });
      return Promise.resolve({
        kind: 'completed',
        findings: Buffer.from(JSON.stringify(output)),
        turnId: 'offline-turn',
        usage: { inputTokens: 18, outputTokens: 3, totalTokens: 21 },
        consumedCents: 2,
      });
    },
    verifyInputs: () => {
      calls.push('verify');
      return Promise.resolve();
    },
    cleanup: ({ cancel }) => {
      expect(cancel).toBe(false);
      calls.push('delete');
      return Promise.resolve('deleted');
    },
  };
  try {
    const item = await temporaryCase(path, 'offline');
    const fixture = await SourceFixture.load(item.directory, item.entry.input, secrets);
    const variants = new ExtractionVariants(
      app,
      root,
      { model: 'offline-model', spendLimitCents: 10 },
      secrets,
    );
    const baseline = (await variants.load(undefined, ['baseline']))[0];
    if (baseline === undefined) throw new Error('Missing test variant');
    const provider = new ExtractionProvider(root, {}, secrets, () => transport, {
      verify: verified,
    });
    const discovery = await provider.execute(
      fixture,
      baseline.settings,
      { ...identity, mode: 'discovery' },
      'discovery-run',
      AbortSignal.timeout(8_000),
    );
    expect(discovery).toMatchObject({
      kind: 'output',
      resources: { sessionCreationAttempts: 1, consumedModelCents: 2 },
      output: {
        cleanup: 'deleted',
        discovery: { kind: 'retrieved', redacted: true },
        admission: { kind: 'not-run' },
      },
    });
    expect(JSON.stringify(discovery)).not.toContain(secret);
    const production = await provider.execute(
      fixture,
      baseline.settings,
      { ...identity, mode: 'production' },
      'production-run',
      AbortSignal.timeout(8_000),
    );
    if (discovery.kind !== 'output' || production.kind !== 'output')
      throw new Error('Production fixture did not produce output.');
    expect(discovery.output.references.some(({ validity }) => validity === 'verified')).toBe(true);
    expect(production.output.admission.kind).toBe('admitted');
    if (production.output.admission.kind !== 'admitted')
      throw new Error('Production fixture did not admit its snapshot.');
    expect(
      production.output.admission.dispositions.find(({ id }) => id === 'observed')?.status,
    ).toBe('bound');
    expect(verified).toHaveBeenCalledOnce();
    expect(new Set(captured).size).toBe(2);
    expect(calls).toEqual([
      'start',
      'stage',
      'artifact',
      'verify',
      'delete',
      'start',
      'stage',
      'artifact',
      'verify',
      'delete',
    ]);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}, 20_000);

it('uses the hosted cancellation and deletion endpoints through the production SDK adapter', async () => {
  const { ManagedSemanticSession } = await import('@narys/worker/extraction');
  const requests: string[] = [];
  const sessionId = 'offline-session';
  const client = ManagedSemanticSession.connect(
    'only-a-test-key',
    {
      model: 'offline-model',
      spendLimitCents: 2,
    },
    {
      baseURL: 'https://managed.invalid/v1',
      fetch: async (target, options) => {
        const request = new Request(target, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);
        if (request.method === 'POST') {
          expect(await request.json()).toEqual({
            events: [{ type: 'agent.session.input.cancel' }],
          });
          return new Response(null, { status: 202 });
        }
        return Response.json({ id: sessionId, deleted: true, object: 'agent.session.deleted' });
      },
    },
  );
  await expect(
    client.cleanup({
      receipt: {
        version: SEMANTIC_FINDINGS_VERSION,
        sessionId,
        environmentId: 'offline-environment',
        fingerprint: 'd'.repeat(64),
        stageBeforeTurn: false,
      },
      fingerprint: 'd'.repeat(64),
      cancel: true,
      signal: AbortSignal.timeout(1_000),
    }),
  ).resolves.toBe('deleted');
  expect(requests).toEqual([
    'POST /v1/agents/sessions/offline-session/events',
    'DELETE /v1/agents/sessions/offline-session',
  ]);
});
