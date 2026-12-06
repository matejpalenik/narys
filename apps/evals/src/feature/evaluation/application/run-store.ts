import type { ExecutionResult, Json } from '../domain/model';
import type { RecordedRun, RunDescriptor, RunManifest } from '../domain/run-manifest';

export interface RunWriter {
  readonly manifest: RunManifest;
  readonly engineOutputPath: string;
  artifact(
    executionId: string,
    output: unknown,
  ): Promise<{ readonly digest: string; readonly output: Json }>;
  result(result: ExecutionResult): Promise<void>;
  finish(
    status: RunManifest['status'],
    summary: unknown,
    engineResult?: string,
    failure?: string,
  ): Promise<RunManifest>;
}

export interface RunStore {
  start(descriptor: RunDescriptor): Promise<RunWriter>;
  load(id: string): Promise<RecordedRun>;
  output(runId: string, executionId: string, digest: string): Promise<unknown>;
  redact(value: string): string;
}
