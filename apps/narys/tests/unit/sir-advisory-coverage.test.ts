import { describe, expect, it } from 'vitest';
import example from '../../../../docs/extraction/examples/coverage-report.example.json';
import { SirAdvisoryCoverageSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-advisory-coverage-schema';

const task = 'classifyHttpOperation';

describe('advisory semantic coverage', () => {
  it('tracks a submitted task only when its artifact actually arrived', () => {
    const schema = new SirAdvisoryCoverageSchema();
    expect(schema.decode(example, [task], [task])).toEqual(example);
    expect(() => schema.decode(example, [task], [])).toThrow(/artifact/i);
    expect(() => schema.decode(example, [task, 'otherTask'], [task])).toThrow(/task/i);
    expect(() => schema.decode(example, [task], [task, 'unknownArtifact'])).toThrow(/artifact/i);
  });

  it('requires an explanation of partial work and rejects contradictory reports', () => {
    const schema = new SirAdvisoryCoverageSchema();
    const partial = { taskId: task, status: 'partial', reason: 'One declaration is unresolved.' };
    const incomplete = { taskReports: [partial], limitations: [] };
    expect(schema.decode(incomplete, [task], [])).toEqual(incomplete);
    expect(schema.decode(incomplete, [task], [task])).toEqual(incomplete);
    expect(() =>
      schema.decode(
        { ...incomplete, taskReports: [{ taskId: task, status: 'partial' }] },
        [task],
        [],
      ),
    ).toThrow(/coverage report/i);
    expect(() =>
      schema.decode(
        { ...incomplete, taskReports: [{ ...partial, status: 'not-examined' }] },
        [task],
        [task],
      ),
    ).toThrow(/artifact/i);
    expect(() =>
      schema.decode(
        { ...incomplete, taskReports: [...incomplete.taskReports, ...example.taskReports] },
        [task],
        [task],
      ),
    ).toThrow(/task/i);
  });
});
