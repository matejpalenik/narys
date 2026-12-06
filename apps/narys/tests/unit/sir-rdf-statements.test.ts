import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';
import { SirRdfStatements } from '@narys/workspace/semantic-model/domain/sir-rdf-statements';
import { SirSnapshotSchema } from '@narys/workspace/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const root = new URL('../../../../packages/sir/executable/generated/', import.meta.url);

describe('SIR ontology statements', () => {
  it('derives the complete registered bank-account assertion set from canonical fields', () => {
    const snapshot = new SirSnapshotSchema().decode(
      readFileSync(new URL('bank-account.sir.json', root), 'utf8'),
    );
    const expected = JSON.parse(readFileSync(new URL('bank-account.rdf.json', root), 'utf8')) as {
      readonly triples: readonly unknown[];
    };
    const statements = SirRdfStatements.assertedBy(snapshot);
    expect(statements).toHaveLength(1974);
    expect(CanonicalIdentity.serialize(statements)).toBe(
      CanonicalIdentity.serialize(expected.triples),
    );
  });
});
