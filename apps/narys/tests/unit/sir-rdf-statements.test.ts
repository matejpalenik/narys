import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { SirRdfStatements } from '@narys/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

describe('SIR ontology statements', () => {
  it('derives the complete registered bank-account assertion set from canonical fields', () => {
    const snapshot = new SirSnapshotSchema().decode(
      readFileSync(
        new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json')),
        'utf8',
      ),
    );
    const expected = JSON.parse(
      readFileSync(
        new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.rdf.json')),
        'utf8',
      ),
    ) as {
      readonly triples: readonly unknown[];
    };
    const statements = SirRdfStatements.assertedBy(snapshot);
    expect(statements).toHaveLength(1974);
    expect(CanonicalIdentity.serialize(statements)).toBe(
      CanonicalIdentity.serialize(expected.triples),
    );
  });
});
