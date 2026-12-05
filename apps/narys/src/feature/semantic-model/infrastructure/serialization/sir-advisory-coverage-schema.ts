import Ajv2020 from 'ajv/dist/2020.js';
import schema from '../../../../../../../.agents/skills/extract-semantic-model/assets/schemas/coverage-report.schema.json';

/** Describes the agent's reported work. Actual model coverage must be computed independently. */
export interface SirAdvisoryCoverage {
  readonly taskReports: readonly (
    | { readonly taskId: string; readonly status: 'submitted'; readonly reason?: string }
    | {
        readonly taskId: string;
        readonly status: 'partial' | 'not-examined';
        readonly reason: string;
      }
  )[];
  readonly limitations: readonly string[];
}

/** Checks the pinned report and reconciles each disposition with retrieved artifacts. */
export class SirAdvisoryCoverageSchema {
  // The authored conditional requires a property already defined in its enclosing object.
  private readonly validate = new Ajv2020({
    strict: true,
    strictRequired: false,
    ownProperties: true,
  }).compile<SirAdvisoryCoverage>(schema);

  decode(
    input: unknown,
    taskIds: readonly string[],
    artifactTaskIds: readonly string[],
  ): SirAdvisoryCoverage {
    if (!this.validate(input)) throw new TypeError('Invalid advisory coverage report');
    const remaining = new Set(taskIds);
    if (remaining.size !== taskIds.length) throw new TypeError('Duplicate authorized task ID');
    const artifacts = new Set(artifactTaskIds);
    if (
      artifacts.size !== artifactTaskIds.length ||
      artifactTaskIds.some((taskId) => !remaining.has(taskId))
    ) {
      throw new TypeError('Unexpected or duplicate semantic artifact');
    }
    for (const { taskId, status } of input.taskReports) {
      if (!remaining.delete(taskId)) throw new TypeError('Unexpected or repeated task report');
      const received = artifacts.has(taskId);
      if ((status === 'submitted' && !received) || (status === 'not-examined' && received)) {
        throw new TypeError('Reported task disposition disagrees with the retrieved artifact');
      }
    }
    if (remaining.size > 0) throw new TypeError('Coverage report omits an authorized task');
    return input;
  }
}
