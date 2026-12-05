import { describe, expect, it } from 'vitest';
import example from '../../../../docs/extraction/examples/ontology-selection.example.json';
import { SirOntologySelectionSchema } from '../../src/feature/semantic-model/infrastructure/serialization/sir-ontology-selection-schema';

const grant = {
  investigation: ['software', 'backend', 'nextjs_app_router'] as const,
  evidence: new Map([['classifyHttpOperation', new Set(['routeDeclaration'])]]),
};

describe('repository ontology selection', () => {
  it('resolves imports without treating a dependency as applicable software knowledge', () => {
    const artifact = {
      ...example,
      selections: example.selections.map((entry) => {
        if (entry.ontologyId === 'backend') {
          return { ...entry, applicability: 'undetermined', evidenceHandles: [] };
        }
        if (entry.ontologyId === 'nextjs_app_router') {
          return {
            ...entry,
            applicability: 'applicable',
            evidenceHandles: [
              { taskId: 'classifyHttpOperation', evidenceHandle: 'routeDeclaration' },
            ],
          };
        }
        return entry;
      }),
    };
    const result = new SirOntologySelectionSchema().decode(artifact, grant);
    expect(result.applicable).toEqual(['software', 'nextjs_app_router']);
    expect(result.imported).toEqual(['backend']);
    expect(result.validationModules).toEqual(['software', 'backend', 'nextjs_app_router']);
  });

  it('rejects duplicate selections, wrong pins and unavailable evidence', () => {
    const schema = new SirOntologySelectionSchema();
    expect(() => schema.decode({ ...example, federationDigest: 'a'.repeat(64) }, grant)).toThrow(
      /pin/i,
    );
    const repeated = {
      ...example,
      selections: example.selections.map(() => example.selections[0]),
    };
    expect(() => schema.decode(repeated, grant)).toThrow(/artifact/i);
    expect(() => schema.decode(example, { ...grant, evidence: new Map() })).toThrow(/evidence/i);
    expect(() => schema.decode(example, { ...grant, investigation: ['software'] })).toThrow(
      /authorized/i,
    );
  });
});
