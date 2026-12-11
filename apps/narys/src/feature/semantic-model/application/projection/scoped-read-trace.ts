import { randomUUID } from 'node:crypto';
import type { Disclosure } from '@narys/projection/model';
import type { SourceResult } from '@narys/projection/inspector-model';
import type { ScopedProjectionResult, ScopedProjectionScope } from '@narys/projection/scoped-model';
import {
  StructureReadBudget,
  type StructureReadControl,
  type StructureReadResource,
} from '@narys/projection/structural-projection-read';

type ProjectionPolicy = Pick<ScopedProjectionScope, 'lens' | 'perspective' | 'policyVersion'>;

/** Fixed phase names for timing an authorized interactive read. */
export const scopedReadPhase = {
  authorization: 'authorization',
  snapshotResolution: 'snapshotResolution',
  poolWait: 'poolWait',
  integrity: 'integrity',
  semanticRead: 'semanticRead',
  projection: 'projection',
  validation: 'validation',
  evidence: 'evidence',
  comparison: 'comparison',
  serialization: 'serialization',
} as const;

/** Identifies one measured phase without carrying any semantic request or source data. */
type ScopedReadPhase = (typeof scopedReadPhase)[keyof typeof scopedReadPhase];

type ScopedReadFallback = 'reader-limit' | 'budget' | 'unsupported-topology';

type ScopedReadDiagnostic = Partial<ProjectionPolicy> & {
  readonly requestId: string;
  readonly outcome:
    ScopedProjectionResult['kind'] | 'unavailable' | 'failed' | 'pending' | 'served';
  readonly fallback?: ScopedReadFallback;
  readonly disclosures?: readonly Disclosure['reason'][];
  readonly evidenceStatus?: SourceResult['status'];
  readonly timingsMs: Readonly<Partial<Record<ScopedReadPhase, number>>>;
};

/** Accumulates content-free timing and result facts for one authorized request. */
export class ScopedReadTrace {
  static readonly #traces: WeakMap<StructureReadControl, ScopedReadTrace> = new WeakMap<
    StructureReadControl,
    ScopedReadTrace
  >();
  readonly #requestId: `${string}-${string}-${string}-${string}-${string}` = randomUUID();
  readonly #durations: Partial<Record<ScopedReadPhase, number>> = {};
  #scope: ProjectionPolicy | undefined;
  #result: Pick<ScopedProjectionResult, 'kind'>['kind'] | undefined;
  #fallback: ScopedReadFallback | undefined;
  #disclosures: readonly Disclosure['reason'][] | undefined;
  #evidenceStatus: SourceResult['status'] | undefined;
  #finished: boolean = false;

  public constructor(control: StructureReadControl, authorizationMs: number) {
    ScopedReadTrace.#traces.set(control, this);
    this.record(scopedReadPhase.authorization, authorizationMs);
  }

  /** Adds elapsed time across repeated work in the same fixed phase. */
  public record(phase: ScopedReadPhase, milliseconds: number): void {
    this.#durations[phase] = (this.#durations[phase] ?? 0) + milliseconds;
  }

  /** Retrieves the same request trace without adding observation to the projection contract. */
  public static forControl(control: StructureReadControl | undefined): ScopedReadTrace | undefined {
    return control === undefined ? undefined : ScopedReadTrace.#traces.get(control);
  }

  /** Preserves the trace when the request reserves work for later verification. */
  public static reserve(
    control: StructureReadControl,
    resources: Readonly<Partial<Record<StructureReadResource, number>>>,
  ): StructureReadControl {
    const reserved = StructureReadBudget.reserve(control, resources);
    const trace = ScopedReadTrace.#traces.get(control);
    if (trace !== undefined) ScopedReadTrace.#traces.set(reserved, trace);
    return reserved;
  }

  /** Retains only the policy and view choices from a validated request. */
  public describe({ lens, perspective, policyVersion }: ProjectionPolicy): void {
    this.#scope = { lens, perspective, policyVersion };
  }

  /** Preserves the semantic outcome even when a limited result has HTTP status 200. */
  public projected(result: ScopedProjectionResult): void {
    this.#result = result.kind;
    if (result.kind === 'limited') {
      this.describe(result.request.scope);
      this.#fallback = result.reason;
    } else {
      this.describe(result.view.request.scope);
      if (result.view.kind === 'member-list' && result.view.reason !== 'requested-membership')
        this.#fallback = result.view.reason;
      if (result.view.disclosures.length > 0)
        this.#disclosures = [
          ...new Set(result.view.disclosures.map(({ reason }) => reason)),
        ].sort();
    }
  }

  /** Records the verified source retrieval status without its location or excerpt. */
  public inspected(status: SourceResult['status']): void {
    this.#evidenceStatus = status;
  }

  /** Returns the final diagnostic fields once without reading request or response content. */
  public finish(status: number): ScopedReadDiagnostic | undefined {
    if (this.#finished) return undefined;
    this.#finished = true;
    const outcome =
      status >= 400
        ? status === 404
          ? 'unavailable'
          : 'failed'
        : status === 202
          ? 'pending'
          : (this.#result ?? 'served');
    return {
      requestId: this.#requestId,
      outcome,
      ...this.#scope,
      ...(this.#fallback === undefined ? {} : { fallback: this.#fallback }),
      ...(this.#disclosures === undefined ? {} : { disclosures: this.#disclosures }),
      ...(this.#evidenceStatus === undefined ? {} : { evidenceStatus: this.#evidenceStatus }),
      timingsMs: Object.fromEntries(
        Object.entries(this.#durations).map(([phase, value]) => [phase, Math.round(value)]),
      ),
    };
  }

  /** Times a synchronous scope phase without changing its result or exceptions. */
  public static measure<Value>(
    control: StructureReadControl | undefined,
    phase: ScopedReadPhase,
    operation: () => Value,
  ): Value {
    const trace = this.forControl(control);
    if (trace === undefined) return operation();
    const start = performance.now();
    try {
      return operation();
    } finally {
      trace.record(phase, performance.now() - start);
    }
  }

  /** Times an awaited scope phase, including duration up to refusal or cancellation. */
  public static async measureAsync<Value>(
    control: StructureReadControl | undefined,
    phase: ScopedReadPhase,
    operation: () => Promise<Value>,
  ): Promise<Value> {
    const trace = this.forControl(control);
    if (trace === undefined) return operation();
    const start = performance.now();
    try {
      return await operation();
    } finally {
      trace.record(phase, performance.now() - start);
    }
  }
}
