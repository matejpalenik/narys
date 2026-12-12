import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Ajv2020 from 'ajv/dist/2020.js';
import { JsonSchemaUniqueItems } from '@narys/semantic-model/infrastructure/serialization/json-schema-unique-items';
import {
  SirSchemaError,
  SirSnapshotSchema,
} from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';
import { RecordKinds } from '@narys/semantic-model/vocabulary';

const fixtureUrl = new URL(
  import.meta.resolve('@narys/semantic-model/fixtures/bank-account.sir.json'),
);

describe('canonical SIR transport boundary', () => {
  it('decodes the pinned reference and retains independently supported assertions', () => {
    const snapshot = new SirSnapshotSchema().decode(readFileSync(fixtureUrl, 'utf8'));
    expect(snapshot.records.some((record) => record.kind === RecordKinds.SourceSpan)).toBe(true);
    expect(snapshot.provenance.facts[0]?.supports).not.toHaveLength(0);
  });

  it('rejects invalid text, unregistered fields and invalid date-times without coercion', () => {
    const schema = new SirSnapshotSchema();
    const snapshot = schema.decode(readFileSync(fixtureUrl, 'utf8'));
    expect(() => schema.decode('{')).toThrow(SirSchemaError);
    expect(() => schema.decode(JSON.stringify({ ...snapshot, unofficial: true }))).toThrow(
      SirSchemaError,
    );
    const provenance = {
      ...snapshot.provenance,
      runs: snapshot.provenance.runs.map((run) => ({ ...run, startedAt: '2026-02-31T12:00:00Z' })),
    };
    expect(() => schema.decode(JSON.stringify({ ...snapshot, provenance }))).toThrow(
      SirSchemaError,
    );
  });

  it('preserves the standard uniqueness rule for object order, nested arrays and numeric equality', () => {
    const ajv = new Ajv2020({ strict: true });
    const schema = { type: 'array', uniqueItems: true };
    const standard = ajv.compile(schema);
    const indexed = new Ajv2020({ strict: true });
    JsonSchemaUniqueItems.register(indexed);
    const fast = indexed.compile(schema);
    const cases = [
      [
        { x: 1, y: [1, 2] },
        { y: [1, 2], x: 1 },
      ],
      [
        { x: 1, y: [1, 2] },
        { y: [2, 1], x: 1 },
      ],
      [1, '1', false, null, [], {}, [1], { x: 1 }],
      [0, -0],
      [1.01, 1.01],
    ];
    for (const input of cases) expect(fast(input)).toBe(standard(input));
  });
});
