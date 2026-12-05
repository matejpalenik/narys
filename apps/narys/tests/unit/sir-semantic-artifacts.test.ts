import { describe, expect, it } from 'vitest';
import coverage from '../../../../docs/extraction/examples/coverage-report.example.json';
import selection from '../../../../docs/extraction/examples/ontology-selection.example.json';
import type { FactTaskGrant } from '../../src/feature/semantic-model/domain/fact-proposals';
import { SirSemanticArtifacts } from '../../src/feature/semantic-model/infrastructure/serialization/sir-semantic-artifacts';

const task: FactTaskGrant = {
  taskId: 'classifyHttpOperation',
  subjects: ['route'],
  evidence: ['routeDeclaration'],
  contexts: [],
  slots: [],
  facets: [],
  associations: [],
  references: [],
  vocabulary: [],
  literals: [],
};
const batch = {
  taskId: task.taskId,
  proposals: [
    {
      kind: 'withhold',
      subjectHandle: 'route',
      reason: 'Implementation is unresolved',
      contextHandle: null,
      evidenceHandles: ['routeDeclaration'],
    },
  ],
};
const artifacts = new Map([
  ['ontology-selection.json', Buffer.from(JSON.stringify(selection))],
  ['coverage-report.json', Buffer.from(JSON.stringify(coverage))],
  [`fact-proposals/${task.taskId}.json`, Buffer.from(JSON.stringify(batch))],
]);

describe('repository-wide semantic artifacts', () => {
  it('uses the same trusted task grants for selection, proposals and reported coverage', () => {
    const decoder = new SirSemanticArtifacts();
    const grant = ['software', 'backend'] as const;
    expect(decoder.decode(artifacts, [task], grant)).toMatchObject({
      ontology: { applicable: ['software', 'backend'] },
      batches: [batch],
      coverage,
    });
    const unauthorized = new Map(artifacts);
    unauthorized.set(
      `fact-proposals/${task.taskId}.json`,
      Buffer.from(JSON.stringify({ ...batch, taskId: 'otherTask' })),
    );
    expect(() => decoder.decode(unauthorized, [task], grant)).toThrow(/proposal/i);
    unauthorized.delete(`fact-proposals/${task.taskId}.json`);
    expect(() => decoder.decode(unauthorized, [task], grant)).toThrow(/artifact/i);
  });

  it('rejects a specialist assertion when its module is only imported', () => {
    const output = new Map(artifacts);
    output.set(
      'ontology-selection.json',
      Buffer.from(
        JSON.stringify({
          ...selection,
          selections: selection.selections.map((entry) => {
            if (entry.ontologyId === 'backend')
              return { ...entry, applicability: 'undetermined', evidenceHandles: [] };
            if (entry.ontologyId === 'nextjs_app_router')
              return {
                ...entry,
                applicability: 'applicable',
                evidenceHandles: [{ taskId: task.taskId, evidenceHandle: 'routeDeclaration' }],
              };
            return entry;
          }),
        }),
      ),
    );
    output.set(
      `fact-proposals/${task.taskId}.json`,
      Buffer.from(
        JSON.stringify({
          taskId: task.taskId,
          proposals: [
            {
              kind: 'attachFacet',
              subjectHandle: 'route',
              facetKind: 'backend.HttpOperation',
              contextHandle: null,
              evidenceHandles: ['routeDeclaration'],
            },
          ],
        }),
      ),
    );
    const specialist: FactTaskGrant = { ...task, facets: ['backend.HttpOperation'] };
    expect(() =>
      new SirSemanticArtifacts().decode(
        output,
        [specialist],
        ['software', 'backend', 'nextjs_app_router'],
      ),
    ).toThrow(/applicable/i);
  });
});
