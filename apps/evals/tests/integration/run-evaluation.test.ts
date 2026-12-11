import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { RunEvaluation } from '../../src/feature/evaluation/application/run-evaluation';
import type {
  EvaluationCase,
  EvaluationFeature,
  ProviderResult,
} from '../../src/feature/evaluation/application/contracts';
import {
  caseManifest,
  Metrics,
  qualityPolicy,
  type ExecutionIdentity,
  type Resources,
} from '../../src/feature/evaluation/domain/model';
import type { RunDescriptor } from '../../src/feature/evaluation/domain/run-manifest';
import { ExecutionPlan } from '../../src/feature/evaluation/domain/planning';
import { Fingerprint } from '../../src/feature/evaluation/domain/fingerprint';
import { RunComparison } from '../../src/feature/evaluation/domain/run-summary';
import { FileRunStore } from '../../src/feature/evaluation/infrastructure/file-run-store';
import {
  PromptfooEngine,
  PromptfooLocal,
} from '../../src/feature/evaluation/infrastructure/promptfoo-engine';
import { Secrets } from '../../src/feature/evaluation/infrastructure/secrets';

const outputSchema = z.strictObject({ result: z.int(), returnedText: z.string() });
type Output = z.output<typeof outputSchema>;
const secret = 'offline-credential-from-test-environment';
const resources: Resources = {
  durationMs: 1,
  sessionCreationAttempts: 1,
  providerRequests: null,
  usage: null,
  consumedModelCents: 2,
};
const policy = qualityPolicy.parse({ requireConclusive: ['deterministic'] });
const entry: EvaluationCase<number, number> = {
  manifest: caseManifest.parse({
    version: 1,
    id: 'check-counter',
    feature: 'counter',
    description: 'Infrastructure test',
    intent: 'Check the evaluator registration boundary.',
    tier: 1,
    capabilities: ['deterministic'],
    classification: 'development',
    profiles: ['smoke'],
    input: 2,
    groundTruth: 'ground-truth.json',
    requirements: { modes: ['count'] },
    assertions: ['deterministic'],
    critical: ['deterministic'],
  }),
  input: 2,
  truth: 2,
  fixture: 'f'.repeat(64),
  fingerprint: 'a'.repeat(64),
  truthDigest: 'b'.repeat(64),
  truthVersion: 1,
};
const feature: EvaluationFeature<number, number, number, Output> = {
  id: 'counter',
  contract: 'counter/v1',
  scoringVersion: '1',
  capabilities: new Set(['deterministic']),
  modes: new Set(['count']),
  assertions: new Set(['deterministic']),
  metrics: new Set(['exact-result']),
  loadCase: () => {
    throw new Error('Tests register cases in memory.');
  },
  execute: () => {
    throw new Error('Replay must never call the feature provider.');
  },
  readOutput: (value) => outputSchema.parse(value),
  assess: (current, _mode, response) => ({
    assertions: [
      {
        id: 'deterministic',
        capability: 'deterministic',
        expected: 'Exact counter',
        observed: response.returnedText,
        critical: true,
        status: response.result === current.truth ? 'passed' : 'failed',
      },
    ],
    metrics: { 'exact-result': Metrics.ratio(Number(response.result === current.truth), 1) },
    diagnostics: [],
  }),
};

describe('reusable evaluation run', () => {
  let directory: string;
  let store: FileRunStore;
  let useCase: RunEvaluation<number, number, number, Output>;
  let engine: PromptfooEngine;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'evaluation-run-'));
    store = new FileRunStore(directory, new Secrets({ OPENAI_API_KEY: secret }));
    engine = new PromptfooEngine();
    PromptfooLocal.configure(join(directory, 'promptfoo'));
    useCase = new RunEvaluation(engine, store, feature);
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function descriptor(
    limits = ExecutionPlan.limits('smoke', {
      repetitions: 2,
      concurrency: 2,
      maxExecutions: 8,
      maxSessions: 8,
    }),
  ): RunDescriptor {
    const variants = ['baseline', 'candidate'].map((id) => ({
      id,
      mode: 'count',
      provenance: { id },
      sessionLimit: 1,
    }));
    const cases = [RunEvaluation.caseProvenance(entry)];
    return {
      feature: feature.id,
      profile: 'smoke',
      kind: 'self-test',
      contract: feature.contract,
      scoringVersion: '1',
      repositoryRevision: 'c'.repeat(40),
      implementation: 'd'.repeat(64),
      scorer: 'e'.repeat(64),
      datasetDigest: Fingerprint.json(cases),
      node: process.version,
      engine: engine.version,
      limits,
      variants: variants.map(({ id, mode, provenance }) => ({ id, mode, provenance })),
      cases,
      policy,
      executions: ExecutionPlan.create([entry.manifest], variants, limits, true),
    };
  }

  it('executes variants and repetitions once, persists isolated artifacts and replays them offline', async () => {
    const planned = descriptor();
    const seen = new Set<string>();
    let running = 0;
    let peak = 0;
    const run = await useCase.execute({
      descriptor: planned,
      cases: [entry],
      policy,
      signal: new AbortController().signal,
      dispatch: async (target, identity, runId, signal) => {
        expect((await store.load(runId)).manifest.status).toBe('running');
        expect(seen.has(identity.id)).toBe(false);
        seen.add(identity.id);
        running++;
        peak = Math.max(peak, running);
        await setTimeout(10, undefined, { signal });
        running--;
        return {
          kind: 'output',
          output: {
            result: identity.variantId === 'baseline' ? target.input : 9,
            returnedText: secret,
          },
          resources,
          scopeDigest: '6'.repeat(64),
        };
      },
    });
    expect(run.manifest.status).toBe('complete');
    expect(run.summary).toMatchObject({ completed: 4, passed: 2, failed: 2, criticalFailures: 2 });
    expect(RunEvaluation.exitCode(run.manifest, run.results)).toBe(1);
    expect(peak).toBeLessThanOrEqual(2);
    expect(seen.size).toBe(4);
    const original = await store.load(run.manifest.id);
    const persisted = await readFile(
      join(directory, 'runs', run.manifest.id, 'promptfoo-results.json'),
      'utf8',
    );
    expect(persisted).not.toContain(secret);
    expect(persisted).toContain('"exact-result":1');
    const originalManifest = await readFile(
      join(directory, 'runs', run.manifest.id, 'manifest.json'),
      'utf8',
    );
    const replay = await useCase.replay(
      original,
      [entry],
      planned,
      policy,
      new AbortController().signal,
    );
    expect(replay.manifest.replayOf).toBe(original.manifest.id);
    expect(replay.results.map(({ status }) => status)).toEqual(
      run.results.map(({ status }) => status),
    );
    expect(
      replay.results.every(
        ({ origin, resources, originalResources }) =>
          origin?.runId === original.manifest.id &&
          resources.sessionCreationAttempts === 0 &&
          originalResources?.consumedModelCents === 2,
      ),
    ).toBe(true);
    expect(await readFile(join(directory, 'runs', run.manifest.id, 'manifest.json'), 'utf8')).toBe(
      originalManifest,
    );
    const comparison = RunComparison.compare(
      original,
      await store.load(replay.manifest.id),
      'baseline',
      'candidate',
    );
    expect(comparison.metrics['exact-result']?.delta).toBe(-1);
    expect(() =>
      RunComparison.compare(
        original,
        { ...original, manifest: { ...original.manifest, scorer: '1'.repeat(64) } },
        'baseline',
        'candidate',
      ),
    ).toThrow('incompatible');
    await expect(
      useCase.replay(
        original,
        [{ ...entry, fixture: '1'.repeat(64) }],
        planned,
        policy,
        new AbortController().signal,
      ),
    ).rejects.toThrow('fixture changed');
    const first = original.results[0];
    if (first === undefined) throw new Error('Missing fixture result');
    await writeFile(
      join(
        directory,
        'runs',
        original.manifest.id,
        'cases',
        first.identity.id,
        'provider-output.json',
      ),
      '{}',
    );
    await expect(
      useCase.replay(original, [entry], planned, policy, new AbortController().signal),
    ).rejects.toThrow('artifact changed');
  }, 20_000);

  it('classifies errors and deadlines and keeps earlier results', async () => {
    const limited = descriptor(
      ExecutionPlan.limits('smoke', {
        repetitions: 2,
        concurrency: 1,
        executionMs: 50,
        runMs: 10_000,
      }),
    );
    const run = await useCase.execute({
      descriptor: limited,
      cases: [entry],
      policy,
      signal: new AbortController().signal,
      dispatch: async (target, identity, _runId, signal): Promise<ProviderResult<Output>> => {
        if (identity.variantId === 'candidate' && identity.repetition === 1)
          throw new Error(`Network error for ${secret}`);
        if (identity.variantId === 'candidate') await setTimeout(10_000, undefined, { signal });
        return { kind: 'output', resources, output: { result: target.input, returnedText: 'ok' } };
      },
    });
    expect(run.manifest.status).toBe('failed');
    expect(run.results.map(({ status }) => status)).toEqual([
      'passed',
      'passed',
      'error',
      'timeout',
    ]);
    const saved = await store.load(run.manifest.id);
    expect(JSON.stringify(saved)).not.toContain(secret);
    expect(
      saved.results.flatMap(({ diagnostics }) => diagnostics.map(({ category }) => category)),
    ).toEqual(['provider-error', 'timeout']);
    expect(RunEvaluation.exitCode(run.manifest, run.results)).toBe(2);
  }, 20_000);

  it('cancels the run, preserves completed rows, and prevents later provider calls', async () => {
    const controller = new AbortController();
    const plan = descriptor(ExecutionPlan.limits('smoke', { repetitions: 2, concurrency: 1 }));
    const calls: ExecutionIdentity[] = [];
    const run = await useCase.execute({
      descriptor: plan,
      cases: [entry],
      policy,
      signal: controller.signal,
      dispatch: async (target, identity, _runId, signal) => {
        calls.push(identity);
        if (calls.length === 2) {
          controller.abort(new Error('Offline test cancellation'));
          // A managed transport can still be releasing an isolated session.
          await setTimeout(20);
        } else {
          signal.throwIfAborted();
        }
        return {
          kind: 'output',
          resources,
          output: { result: target.input, returnedText: 'ok' },
        };
      },
    });
    expect(calls).toHaveLength(2);
    expect(run.manifest.status).toBe('cancelled');
    expect(RunEvaluation.exitCode(run.manifest, run.results)).toBe(130);
    const saved = await store.load(run.manifest.id);
    expect(saved.results.map(({ status }) => status)).toEqual(['passed', 'cancelled']);
    expect(saved.results[1]?.artifactDigest).toMatch(/^[a-f0-9]{64}$/u);
  }, 20_000);

  it('stops scheduling and records an incomplete run at its overall deadline', async () => {
    const plan = descriptor(
      ExecutionPlan.limits('smoke', {
        repetitions: 2,
        concurrency: 1,
        runMs: 300,
        executionMs: 5_000,
      }),
    );
    let started = 0;
    const run = await useCase.execute({
      descriptor: plan,
      cases: [entry],
      policy,
      signal: new AbortController().signal,
      dispatch: async (target, _identity, _runId, signal) => {
        started++;
        await setTimeout(10_000, undefined, { signal });
        return { kind: 'output', resources, output: { result: target.input, returnedText: 'ok' } };
      },
    });
    expect(started).toBeLessThanOrEqual(1);
    expect(run.manifest.status).toBe('incomplete');
    expect(run.results.every(({ status }) => status === 'timeout')).toBe(true);
    expect(RunEvaluation.exitCode(run.manifest, run.results)).toBe(2);
  }, 20_000);

  it('allocates separate run directories and rejects unsafe run IDs', async () => {
    const [first, second] = await Promise.all([
      store.start(descriptor()),
      store.start(descriptor()),
    ]);
    expect(first.manifest.id).not.toBe(second.manifest.id);
    await expect(store.load('../escape')).rejects.toThrow();
    await expect(first.artifact('../escape', {})).rejects.toThrow();
  });
});
