import { describe, expect, it } from 'vitest';
import type { AssertionSupport, FactProvenance } from '@narys/semantic-model';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import type { RecordKinds } from '@narys/semantic-model/vocabulary';
import { SirFactReconciliation } from '../../src/feature/semantic-model/domain/sir-fact-reconciliation';

const origin = { repository: 'sample/repository', revision: 'git:aaaa' };
const subjectId = CanonicalIdentity.recordId<typeof RecordKinds.Operation>(origin, {
  policy: 'logical-boundary',
  key: 'operation',
});
const predicateIri = 'urn:uuid:64119edf-b11c-538a-bed9-3a627b7e3262';

const fact = (value: string, runId: string, basis: AssertionSupport['basis']): FactProvenance => ({
  subjectId,
  predicateIri,
  object: { kind: 'literal', datatype: 'http://www.w3.org/2001/XMLSchema#string', value },
  supports: [{ runId, basis, evidenceIds: [] }],
});

describe('canonical fact reconciliation', () => {
  it('retains the established value and adds independent support only for the same fact', () => {
    const established = fact('Save account', 'typescript', 'deterministic');
    const matching = fact('Save account', 'semantic', 'inferred');
    const contradiction = fact('Delete account', 'semantic', 'inferred');
    const result = new SirFactReconciliation(new Set([predicateIri])).reconcile(
      [established],
      [contradiction, matching],
    );
    expect(result.facts).toEqual([
      { ...established, supports: [...matching.supports, ...established.supports] },
    ]);
    expect(result.withheld).toEqual([
      { subjectId, predicateIri, reason: 'contradicts-established-fact' },
    ]);
  });

  it('withholds conflicting semantic answers independently of proposal order', () => {
    const proposals = [
      fact('Save account', 'semantic-a', 'inferred'),
      fact('Delete account', 'semantic-b', 'inferred'),
    ];
    const reconcile = new SirFactReconciliation(new Set([predicateIri]));
    const output = reconcile.reconcile([], proposals);
    expect(output).toEqual({
      facts: [],
      withheld: [{ subjectId, predicateIri, reason: 'conflicting-semantic-values' }],
    });
    expect(reconcile.reconcile([], [...proposals].reverse())).toEqual(output);
  });
});
