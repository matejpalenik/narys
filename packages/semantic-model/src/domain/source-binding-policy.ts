import type { AnalysisRun } from '@narys/semantic-model';
import {
  sourceBindingProducer,
  witnessedSourceBindingVersion,
  type SourceBindingPolicyId,
} from '@narys/semantic-model/source-binding-policy';
export type { SourceBindingPolicyId } from '@narys/semantic-model/source-binding-policy';

export class SourceBindingPolicy {
  public static readonly producer = sourceBindingProducer;
  public static readonly current = witnessedSourceBindingVersion;

  private constructor() {}

  public static fromRuns(runs: readonly AnalysisRun[]): SourceBindingPolicyId {
    return SourceBindingPolicy.fromVersions(
      runs.flatMap(({ producer, producerVersion }) =>
        producer === SourceBindingPolicy.producer ? [producerVersion] : [],
      ),
    );
  }

  public static fromVersions(versions: readonly unknown[]): SourceBindingPolicyId {
    const distinct = new Set(versions);
    if (distinct.size === 0) return 'unrecorded';
    const [version] = distinct;
    return distinct.size === 1 && (version === '1' || version === SourceBindingPolicy.current)
      ? version
      : 'unknown';
  }
}
