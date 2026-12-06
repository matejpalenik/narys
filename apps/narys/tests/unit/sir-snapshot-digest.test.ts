import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { CanonicalIdentity } from '@narys/workspace/semantic-model/domain/canonical-identity';

const source = new URL(
  '../../../../packages/sir/executable/generated/bank-account.sir.json',
  import.meta.url,
);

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
