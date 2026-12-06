import { describe, expect, it } from 'vitest';
import { OntologySelection } from '../../../worker/src/feature/semantic-model/domain/ontology-selection';

describe('repository ontology selection', () => {
  it('resolves imports without treating a dependency as applicable software knowledge', () => {
    const result = OntologySelection.closureFor(new Set(['software', 'nextjs_app_router']));
    expect(result.applicable).toEqual(['software', 'nextjs_app_router']);
    expect(result.imported).toEqual(['backend']);
    expect(result.validationModules).toEqual(['software', 'backend', 'nextjs_app_router']);
  });
});
