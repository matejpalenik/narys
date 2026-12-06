import type {
  AssertionResult,
  CaseManifest,
  Diagnostic,
  ExecutionIdentity,
  Json,
  Metric,
  Resources,
} from '../domain/model';
import type { VariantIdentity } from '../domain/planning';

export interface EvaluationCase<Input, GroundTruth> {
  readonly manifest: CaseManifest;
  readonly input: Input;
  readonly truth: GroundTruth;
  readonly fixture: string;
  readonly fingerprint: string;
  readonly truthDigest: string;
  readonly truthVersion: number;
}

export interface ResolvedVariant<Settings> extends VariantIdentity {
  readonly provenance: Json;
  readonly settings: Settings;
}

export type ProviderResult<Output> =
  | {
      readonly kind: 'output';
      readonly output: Output;
      readonly resources: Resources;
      readonly scopeDigest?: string;
    }
  | {
      readonly kind: 'error';
      readonly diagnostic: Diagnostic;
      readonly resources: Resources;
      readonly output?: Output;
    };

export interface Assessment {
  readonly assertions: readonly AssertionResult[];
  readonly metrics: Readonly<Record<string, Metric>>;
  readonly diagnostics: readonly Diagnostic[];
}

export interface EvaluationFeature<Input, GroundTruth, Settings, Output> {
  readonly id: string;
  readonly capabilities: ReadonlySet<string>;
  readonly modes: ReadonlySet<string>;
  readonly assertions: ReadonlySet<string>;
  readonly metrics: ReadonlySet<string>;
  readonly scoringVersion: string;
  readonly contract: string;
  loadCase(
    manifest: CaseManifest,
    directory: string,
    truth: unknown,
  ): Promise<{
    readonly input: Input;
    readonly truth: GroundTruth;
    readonly fixture: string;
    readonly truthVersion: number;
    readonly scoringInputsDigest?: string;
  }>;
  execute(
    input: Input,
    settings: Settings,
    identity: ExecutionIdentity,
    runId: string,
    signal: AbortSignal,
  ): Promise<ProviderResult<Output>>;
  readOutput(value: unknown): Output;
  assess(entry: EvaluationCase<Input, GroundTruth>, mode: string, output: Output): Assessment;
}

export interface EngineRow {
  readonly identity: ExecutionIdentity;
  provide(): Promise<{ readonly error: string } | { readonly output: string }>;
  assert(): Promise<{
    readonly pass: boolean;
    readonly reason: string;
    readonly namedScores: Record<string, number>;
  }>;
}

export interface EngineReceipt {
  readonly id: string;
  readonly results: number;
}

export interface EvaluationEngine {
  readonly version: string;
  evaluate(input: {
    readonly label: string;
    readonly rows: readonly EngineRow[];
    readonly concurrency: number;
    readonly outputPath: string;
    readonly signal: AbortSignal;
  }): Promise<EngineReceipt>;
}
