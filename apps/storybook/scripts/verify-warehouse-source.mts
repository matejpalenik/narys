import { strict as assert } from 'node:assert';
import { warehouse } from '../fixtures/warehouse/src/store';
import { reconcile } from '../fixtures/warehouse/src/reconcile';
import { available, receive, recount, retire } from '../fixtures/warehouse/src/stock';
import { zones, report } from '../fixtures/warehouse/src/zones';

// Exercise only the checked-in, isolated example. Extraction never executes input code.
try {
  assert.deepEqual(available(), []);
  warehouse.exec("INSERT INTO zones VALUES (7, 'East')");
  receive(7, 3);
  assert.deepEqual(
    available().map((row) => [row.id, row.units]),
    [[7, 3]],
  );
  recount(7, 9);
  assert.equal(reconcile(7, 2, true)[0]?.units, 9);
  assert.equal(reconcile(7, 5, false)[0]?.units, 9);
  assert.deepEqual(
    available().map((row) => [row.id, row.units]),
    [[7, 5]],
  );
  // The executable JOIN remains outside the static subset even when it returns a row.
  assert.deepEqual(
    report().map((row) => [row.id, row.name]),
    [[7, 'East']],
  );
  retire(7);
  assert.deepEqual(available(), []);
  assert.deepEqual(
    zones().map((row) => row.name),
    ['East'],
  );
} finally {
  warehouse.close();
}
