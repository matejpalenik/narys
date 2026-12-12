import { setTimeout } from 'node:timers/promises';
import { Fingerprint } from '../domain/fingerprint';
import {
  ExecutionStatus,
  Failure,
  Metrics,
  RunStatus,
  Verdict,
  type Assessment,
  type CaseManifest,
  type Diagnostic,
  type ExecutionIdentity,
  type ExecutionResult,
  type Metric,
  type Resources,
  type QualityPolicy,
  type ReplayOrigin,
} from '../domain/model';
import { QualityGate } from '../domain/quality-policy';
import {
  RunLifecycle,
  type CaseProvenance,
  type RunDescriptor,
  type RunManifest,
  type RecordedRun,
} from '../domain/run-manifest';
import { RunSummary } from '../domain/run-summary';
import type {
  EngineRow,
  EvaluationCase,
  EvaluationEngine,
  EvaluationFeature,
  ProviderResult,
} from './contracts';
import type { RunStore, RunWriter } from './run-store';

interface RunInputs<Input, Truth, Output> {
  readonly descriptor: RunDescriptor;
  readonly cases: readonly EvaluationCase<Input, Truth>[];
  readonly policy: QualityPolicy;
  readonly signal: AbortSignal;
  readonly dispatch: (
    entry: EvaluationCase<Input, Truth>,
    identity: ExecutionIdentity,
    runId: string,
    signal: AbortSignal,
  ) => Promise<ProviderResult<Output>>;
  readonly replay?: ReadonlyMap<
    string,
    { readonly origin: ReplayOrigin; readonly originalResources: Resources }
  >;
}

type CompletedRun = RecordedRun & { readonly summary: ReturnType<typeof RunSummary.summarize> };

const missingResources = {
  sessionCreationAttempts: null,
  providerRequests: null,
  usage: null,
  consumedModelCents: null,
};

/** Coordinates bounded executions through the engine and retains results as each row finishes. */
export class RunEvaluation<Input, Truth, Settings, Output> {
  readonly #engine: EvaluationEngine;
  readonly #store: RunStore;
  readonly #feature: EvaluationFeature<Input, Truth, Settings, Output>;

  public constructor(
    engine: EvaluationEngine,
    store: RunStore,
    feature: EvaluationFeature<Input, Truth, Settings, Output>,
  ) {
    this.#engine = engine;
    this.#store = store;
    this.#feature = feature;
  }

  public async execute(input: RunInputs<Input, Truth, Output>): Promise<CompletedRun> {
    const byCase = new Map(input.cases.map((entry) => [entry.manifest.id, entry]));
    const work = input.descriptor.executions.map((identity) => {
      const entry = byCase.get(identity.caseId);
      if (entry === undefined) throw new Error('Planned execution has no case definition.');
      return { identity, entry };
    });
    const writer = await this.#store.start(input.descriptor);
    const start = performance.now();
    const deadline = AbortSignal.timeout(input.descriptor.limits.runMs);
    const engineStop = new AbortController();
    const signal = AbortSignal.any([deadline, input.signal, engineStop.signal]);
    const results = new Map<string, ExecutionResult>();
    const rows = work.map(
      ({ identity, entry }) =>
        new EvaluationTrial({
          writer,
          identity,
          replay: input.replay?.get(identity.id),
          caseManifest: entry.manifest,
          policy: entry.manifest.policy ?? input.policy,
          signal,
          executionMs: input.descriptor.limits.executionMs,
          dispatch: (trialSignal) =>
            input.dispatch(entry, identity, writer.manifest.id, trialSignal),
          assess: (output) =>
            this.#feature.assess(entry, identity.mode, this.#feature.readOutput(output)),
          redact: (value) => this.#store.redact(value),
          completed: (result) => {
            results.set(identity.id, result);
          },
        }),
    );
    let failure: string | undefined;
    let engineResult: string | undefined;
    let reported: number | undefined;
    try {
      const receipt = await this.#engine.evaluate({
        label: `Narys ${input.descriptor.feature} ${input.descriptor.profile} ${writer.manifest.id}`,
        rows,
        concurrency: input.descriptor.limits.concurrency,
        outputPath: writer.engineOutputPath,
        signal,
      });
      engineResult = receipt.id;
      reported = receipt.results;
    } catch (error) {
      failure = signal.aborted
        ? 'Engine stopped at the run deadline or cancellation.'
        : this.#store.redact(error instanceof Error ? error.message : 'Evaluation engine failed.');
      engineStop.abort(new Error('Evaluation engine stopped.'));
    }
    // Promptfoo can return its interrupted result while a provider is still
    // retrieving cancellation metadata or releasing the managed session.
    const drain = new AbortController();
    let settled: boolean;
    try {
      const outcome = await Promise.race([
        Promise.all(rows.map((row) => row.settle())),
        setTimeout(10_000, 'drain-timeout', { signal: drain.signal }),
      ]);
      settled = outcome !== 'drain-timeout';
    } finally {
      drain.abort();
    }
    if (!settled) failure = 'Some executions could not finish cleanup before the run closed.';
    if (!signal.aborted && reported !== undefined && reported !== results.size)
      failure = 'The evaluation engine and run store returned different execution counts.';
    const ordered = work.flatMap(({ identity }) => results.get(identity.id) ?? []);
    const status = RunLifecycle.finish({
      results: ordered,
      planned: work.length,
      interrupted: input.signal.aborted,
      timedOut:
        !settled || deadline.aborted || performance.now() - start >= input.descriptor.limits.runMs,
      engineFailed: failure !== undefined,
    });
    const summary = RunSummary.summarize(ordered);
    const manifest = await writer.finish(status, summary, engineResult, failure);
    return { manifest, results: ordered, summary };
  }

  public async replay(
    original: RecordedRun,
    cases: readonly EvaluationCase<Input, Truth>[],
    descriptor: Pick<RunDescriptor, 'implementation' | 'scorer' | 'repositoryRevision' | 'node'>,
    policy: QualityPolicy,
    signal: AbortSignal,
  ): Promise<CompletedRun> {
    const manifest = original.manifest;
    if (
      manifest.status === RunStatus.Running ||
      manifest.feature !== this.#feature.id ||
      manifest.contract !== this.#feature.contract
    )
      throw new Error('The saved run does not have a compatible output contract or is still open.');
    const current = new Map(
      cases.map((entry) => [entry.manifest.id, RunEvaluation.caseProvenance(entry)]),
    );
    for (const previous of manifest.cases) {
      const now = current.get(previous.id);
      if (now === undefined || Fingerprint.json(now) !== Fingerprint.json(previous))
        throw new Error(
          `The registered case or fixture changed since the saved run: ${previous.id}.`,
        );
    }
    const available = original.results.filter(
      ({ artifactDigest, status }) =>
        artifactDigest !== undefined &&
        (status === ExecutionStatus.Passed || status === ExecutionStatus.Failed),
    );
    if (available.length === 0) throw new Error('The run contains no replayable provider outputs.');
    const results = new Map(available.map((result) => [result.identity.id, result]));
    // Validate before writing a new run. Load each artifact again on demand to bound memory.
    for (const item of available) {
      signal.throwIfAborted();
      await this.#recordedOutput(manifest.id, item);
    }
    return this.execute({
      descriptor: {
        ...descriptor,
        feature: manifest.feature,
        profile: manifest.profile,
        kind: 'replay',
        scoringVersion: this.#feature.scoringVersion,
        contract: manifest.contract,
        datasetDigest: manifest.datasetDigest,
        cases: manifest.cases,
        variants: manifest.variants,
        limits: manifest.limits,
        policy,
        engine: this.#engine.version,
        executions: available.map(({ identity }) => identity),
        replayOf: manifest.id,
      },
      cases,
      policy,
      signal,
      replay: new Map(
        available.map((result) => [
          result.identity.id,
          {
            origin: {
              runId: manifest.id,
              executionId: result.identity.id,
              scorer: manifest.scorer,
            },
            originalResources: result.originalResources ?? result.resources,
          },
        ]),
      ),
      dispatch: async (_entry, identity, _runId, trialSignal) => {
        trialSignal.throwIfAborted();
        const started = performance.now();
        const saved = results.get(identity.id);
        if (saved === undefined) throw new Error('Missing recorded execution.');
        const output = await this.#recordedOutput(manifest.id, saved);
        return {
          kind: 'output',
          output,
          ...(saved.scopeDigest === undefined ? {} : { scopeDigest: saved.scopeDigest }),
          resources: {
            ...missingResources,
            sessionCreationAttempts: 0,
            providerRequests: 0,
            durationMs: performance.now() - started,
          },
        };
      },
    });
  }

  public static caseProvenance(entry: EvaluationCase<unknown, unknown>): CaseProvenance {
    return {
      id: entry.manifest.id,
      fixture: entry.fixture,
      fingerprint: entry.fingerprint,
      truthDigest: entry.truthDigest,
      truthVersion: entry.truthVersion,
    };
  }

  public static exitCode(manifest: RunManifest, results: readonly ExecutionResult[]): number {
    if (manifest.status === RunStatus.Cancelled) return 130;
    if (manifest.status !== RunStatus.Complete) return 2;
    return results.some(({ status }) => status === ExecutionStatus.Failed) ? 1 : 0;
  }

  async #recordedOutput(runId: string, saved: ExecutionResult): Promise<Output> {
    if (saved.artifactDigest === undefined)
      throw new Error('Saved execution has no provider artifact.');
    return this.#feature.readOutput(
      await this.#store.output(runId, saved.identity.id, saved.artifactDigest),
    );
  }
}

interface Trial<Input> {
  readonly caseManifest: CaseManifest;
  readonly writer: RunWriter;
  readonly identity: ExecutionIdentity;
  readonly replay?:
    { readonly origin: ReplayOrigin; readonly originalResources: Resources } | undefined;
  readonly policy: QualityPolicy;
  readonly signal: AbortSignal;
  readonly executionMs: number;
  readonly dispatch: (signal: AbortSignal) => Promise<ProviderResult<Input>>;
  readonly assess: (output: unknown) => Assessment;
  readonly redact: (text: string) => string;
  readonly completed: (result: ExecutionResult) => void;
}

class EvaluationTrial<Output> implements EngineRow {
  public readonly identity: ExecutionIdentity;
  #running: ReturnType<EngineRow['provide']> | undefined;
  #assessment: ReturnType<EngineRow['assert']> | undefined;
  #provider:
    { output: unknown; digest: string; resources: Resources; scopeDigest?: string } | undefined;
  readonly #trial: Trial<Output>;

  public constructor(trial: Trial<Output>) {
    this.#trial = trial;

    this.identity = trial.identity;
  }

  public provide(): ReturnType<EngineRow['provide']> {
    this.#running ??= this.#invoke();
    return this.#running;
  }

  public assert(): ReturnType<EngineRow['assert']> {
    this.#assessment ??= this.#grade();
    return this.#assessment;
  }

  public async settle(): Promise<void> {
    await Promise.allSettled([this.#running, this.#assessment]);
  }

  async #invoke(): Promise<{ error: string } | { output: string }> {
    const started = performance.now();
    const timeout = AbortSignal.timeout(this.#trial.executionMs);
    const signal = AbortSignal.any([this.#trial.signal, timeout]);
    let saved: Awaited<ReturnType<RunWriter['artifact']>> | undefined;
    let resources: Resources = { ...missingResources, durationMs: 0 };
    try {
      signal.throwIfAborted();
      const received = await this.#trial.dispatch(signal);
      resources = received.resources;
      if (received.output !== undefined)
        saved = await this.#trial.writer.artifact(this.identity.id, received.output);
      signal.throwIfAborted();
      if (performance.now() - started >= this.#trial.executionMs)
        throw new DOMException('Execution deadline reached.', 'TimeoutError');
      if (received.kind === 'error') {
        return await this.#error(
          ExecutionStatus.Error,
          received.diagnostic,
          resources,
          saved?.digest,
        );
      }
      if (saved === undefined) throw new Error('Provider returned no output.');
      this.#provider = {
        ...saved,
        resources,
        ...(received.scopeDigest === undefined ? {} : { scopeDigest: received.scopeDigest }),
      };
      return { output: 'Provider output saved in the Narys run artifacts.' };
    } catch (error) {
      const reason: unknown = signal.aborted ? signal.reason : error;
      const timedOut = reason instanceof Error && reason.name === 'TimeoutError';
      const status = timedOut
        ? ExecutionStatus.Timeout
        : signal.aborted
          ? ExecutionStatus.Cancelled
          : ExecutionStatus.Error;
      const diagnostic = {
        category: timedOut
          ? Failure.Timeout
          : signal.aborted
            ? Failure.Cancelled
            : Failure.Provider,
        reason: timedOut
          ? 'Execution deadline reached.'
          : signal.aborted
            ? 'Execution cancelled.'
            : this.#trial.redact(
                error instanceof Error ? error.message : 'Provider execution failed.',
              ),
      };
      return this.#error(
        status,
        diagnostic,
        { ...resources, durationMs: performance.now() - started },
        saved?.digest,
      );
    }
  }

  async #grade(): Promise<{ pass: boolean; reason: string; namedScores: { [k: string]: number } }> {
    const provided = this.#provider;
    if (provided === undefined)
      return { pass: false, reason: 'Provider output is unavailable.', namedScores: {} };
    try {
      const assessed = this.#assess(provided.output);
      const conclusive = assessed.assertions.filter(
        ({ status }) => status === Verdict.Passed || status === Verdict.Failed,
      );
      const metrics = {
        ...assessed.metrics,
        ...this.#resourceMetrics(provided.resources),
        'critical-violations': {
          kind: 'value' as const,
          value: assessed.assertions.filter(
            ({ critical, status }) => critical && status !== Verdict.Passed,
          ).length,
        },
        'assertion-coverage': Metrics.ratio(conclusive.length, assessed.assertions.length),
      };
      const gates = QualityGate.failures(assessed.assertions, metrics, [this.#trial.policy]);
      const evaluatorError = assessed.assertions.some(({ status }) => status === Verdict.Error);
      const diagnostics = [
        ...assessed.diagnostics,
        ...assessed.assertions.flatMap(({ diagnostic, id }) =>
          diagnostic === undefined
            ? []
            : [{ ...diagnostic, reference: diagnostic.reference ?? id }],
        ),
      ];
      const result = await this.#save({
        ...this.#base(provided.resources, provided.digest),
        ...(provided.scopeDigest === undefined ? {} : { scopeDigest: provided.scopeDigest }),
        status: evaluatorError
          ? ExecutionStatus.Error
          : gates.length === 0
            ? ExecutionStatus.Passed
            : ExecutionStatus.Failed,
        assertions: [...assessed.assertions],
        metrics,
        diagnostics: [
          ...diagnostics,
          ...gates.map((reason) => ({ category: Failure.Quality, reason })),
        ],
      });
      const namedScores = Object.fromEntries(
        Object.entries(result.metrics).flatMap(([name, metric]) => {
          const value = Metrics.number(metric);
          return value === undefined ? [] : [[name, value]];
        }),
      );
      const reason = [
        ...gates,
        ...result.assertions.map(({ id, status, observed }) => `${id} ${status} (${observed})`),
      ].join(' ');
      return {
        pass: result.status === ExecutionStatus.Passed,
        reason: this.#trial.redact(reason),
        namedScores,
      };
    } catch (error) {
      const reason = this.#trial.redact(
        error instanceof Error ? error.message : 'Assertion evaluation failed.',
      );
      await this.#error(
        ExecutionStatus.Error,
        { category: Failure.Evaluator, reason },
        provided.resources,
        provided.digest,
      );
      return { pass: false, reason, namedScores: {} };
    }
  }

  #assess(output: unknown): Assessment {
    const assessed = this.#trial.assess(output);
    const manifest = this.#trial.caseManifest;
    const checks = new Map(assessed.assertions.map((check) => [check.id, check]));
    if (
      checks.size !== assessed.assertions.length ||
      [...checks.keys()].some((id) => !manifest.assertions.includes(id))
    )
      throw new Error('Evaluator returned duplicate or undeclared assertions.');
    return {
      ...assessed,
      assertions: manifest.assertions.map((id) => {
        const critical = manifest.critical.includes(id);
        const result = checks.get(id);
        return result === undefined
          ? {
              id,
              critical,
              capability: manifest.capabilities[0] ?? manifest.feature,
              expected: id,
              observed: 'The evaluator returned no assessment.',
              status: Verdict.Unassessed,
            }
          : { ...result, critical };
      }),
    };
  }

  async #error(
    status: ExecutionResult['status'],
    diagnostic: Diagnostic,
    resources: Resources,
    digest?: string,
  ): Promise<{ error: string }> {
    await this.#save({
      ...this.#base(resources, digest),
      status,
      assertions: [],
      metrics: this.#resourceMetrics(resources),
      diagnostics: [diagnostic],
    });
    return { error: this.#trial.redact(diagnostic.reason) };
  }

  #resourceMetrics(resources: Resources): Record<string, Metric> {
    const replay = this.#trial.replay !== undefined;
    return {
      'provider-latency-ms': replay
        ? { kind: 'unavailable' as const, reason: 'Replay uses a recorded provider output.' }
        : { kind: 'value' as const, value: resources.durationMs },
      ...(replay
        ? { 'replay-latency-ms': { kind: 'value' as const, value: resources.durationMs } }
        : {}),
      'provider-tokens':
        resources.usage === null
          ? { kind: 'unavailable' as const, reason: 'No reported provider usage.' }
          : { kind: 'value' as const, value: resources.usage.totalTokens },
      'consumed-model-cents':
        resources.consumedModelCents === null
          ? { kind: 'unavailable' as const, reason: 'No reported model spend.' }
          : { kind: 'value' as const, value: resources.consumedModelCents },
    };
  }

  #base(
    resources: Resources,
    digest?: string,
  ): Pick<
    ExecutionResult,
    'version' | 'identity' | 'resources' | 'artifactDigest' | 'origin' | 'originalResources'
  > {
    return {
      version: 1 as const,
      identity: this.identity,
      resources,
      ...(digest === undefined ? {} : { artifactDigest: digest }),
      ...(this.#trial.replay === undefined ? {} : this.#trial.replay),
    };
  }

  async #save(result: ExecutionResult): Promise<ExecutionResult> {
    await this.#trial.writer.result(result);
    this.#trial.completed(result);
    return result;
  }
}
