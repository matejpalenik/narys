import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';

import { SirSnapshotSchema } from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

const source = new URL(import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json'));

it('hashes the complete canonical snapshot without building a single snapshot string', () => {
  const snapshot = JSON.parse(readFileSync(source, 'utf8')) as Record<string, unknown>;
  const { snapshotId, ...body } = snapshot;
  const serialize = CanonicalIdentity.serialize.bind(CanonicalIdentity);
  const spy = vi.spyOn(CanonicalIdentity, 'serialize').mockImplementation((value, order) => {
    if (value === body) throw new Error('The entire snapshot must not be joined into one string');
    return serialize(value, order);
  });
  try {
    expect(CanonicalIdentity.snapshotId(body)).toBe(snapshotId);
  } finally {
    spy.mockRestore();
  }
});

it('preserves the exact hosted input document bytes, including member order and Unicode', () => {
  const value = {
    z: ['🚀', 'x'.repeat(65_535), '\uD800', '\n'],
    a: [{ z: 8, a: null }, { a: 2 }],
    nested: { 4: false, 1: true },
  };
  expect(CanonicalIdentity.jsonBytes(value)).toEqual(Buffer.from(JSON.stringify(value)));
});

it('preserves the published seal and the input under generated record and association orderings', () => {
  const snapshot = new SirSnapshotSchema().decode(readFileSync(source, 'utf8'));
  const { snapshotId, records, associations, ...body } = snapshot;
  const recordOrder = fc.shuffledSubarray([...records], {
    minLength: records.length,
    maxLength: records.length,
  });
  const associationOrder = fc.shuffledSubarray([...associations], {
    minLength: associations.length,
    maxLength: associations.length,
  });

  fc.assert(
    fc.property(recordOrder, associationOrder, (records, associations) => {
      const reordered = { ...body, records, associations };
      const originalDocument = JSON.stringify(reordered);

      expect(CanonicalIdentity.snapshotId(reordered)).toBe(snapshotId);
      expect(JSON.stringify(reordered)).toBe(originalDocument);
    }),
    { numRuns: 32 },
  );
});

it('preserves JSON document bytes across property names, Unicode and streaming boundaries', () => {
  const text = fc.string({ unit: 'binary', maxLength: 16 });
  const scalar = fc.oneof(fc.constant(null), fc.boolean(), fc.maxSafeInteger(), text);
  const fields = fc.dictionary(text, fc.array(scalar, { maxLength: 5 }), { maxKeys: 6 });
  const paddingSize = fc.constantFrom(0, 65_530, 65_535, 65_536, 65_537);

  fc.assert(
    fc.property(fields, text, paddingSize, (fields, text, paddingSize) => {
      const value = { z: ['x'.repeat(paddingSize), text], fields, a: [null, 0, false] };

      expect(CanonicalIdentity.jsonBytes(value)).toEqual(Buffer.from(JSON.stringify(value)));
    }),
    { numRuns: 64 },
  );
});
