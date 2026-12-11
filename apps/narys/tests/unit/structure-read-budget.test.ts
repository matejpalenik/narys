import * as fc from 'fast-check';
import { expect, it } from 'vitest';

import {
  StructureReadBudget,
  StructureReadError,
} from '@narys/projection/structural-projection-read';

const limits = { statements: 40, rows: 80, items: 120, bytes: 160, timeoutMs: 10_000 };

it('charges only accepted operations across generated histories', () => {
  const operation = fc.record({
    resource: fc.constantFrom('statements', 'rows', 'items', 'bytes'),
    units: fc.integer({ min: 0, max: 180 }),
  });
  const history = fc.array(operation, { minLength: 1, maxLength: 16 });

  fc.assert(
    fc.property(history, (history) => {
      const budget = new StructureReadBudget(limits);
      const accepted = { statements: 0, rows: 0, items: 0, bytes: 0 };
      for (const { resource, units } of history) {
        const used = accepted[resource] + units;
        if (used <= limits[resource]) {
          budget.charge(resource, units);
          accepted[resource] = used;
        } else {
          expect(() => budget.charge(resource, units)).toThrow(
            new StructureReadError('reader-limit'),
          );
        }
        expect(budget.metrics()).toMatchObject(accepted);
        expect(budget.remaining(resource)).toBe(limits[resource] - accepted[resource]);
      }
    }),
    { numRuns: 64 },
  );
});

it.each([-1, 0.5, Infinity, NaN])(
  'rejects invalid work units (%s) without charging them',
  (units) => {
    const budget = new StructureReadBudget(limits);
    budget.charge('rows', 1);

    expect(() => budget.charge('rows', units)).toThrow(RangeError);
    expect(budget.remaining('rows')).toBe(limits.rows - 1);
  },
);

it('owns the configured limits and reserved capacity for the life of a read', () => {
  const options = { ...limits };
  const reserved = { rows: 6 };
  const budget = new StructureReadBudget(options);
  const scope = StructureReadBudget.reserve(budget, reserved);
  options.rows = 100;
  reserved.rows = 0;

  expect(budget.remaining('rows')).toBe(limits.rows);
  expect(scope.remaining('rows')).toBe(limits.rows - 6);
});
