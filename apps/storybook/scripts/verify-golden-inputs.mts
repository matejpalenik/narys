import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const manifest = new URL(import.meta.resolve('@narys/projection/fixtures/golden-journey.json'));
const journey = JSON.parse(readFileSync(manifest, 'utf8')) as {
  readonly inputs: Readonly<Record<string, string>>;
};
for (const [path, expected] of Object.entries(journey.inputs)) {
  const file = path.startsWith('@narys/semantic-model/')
    ? new URL(import.meta.resolve(path))
    : new URL(path, manifest);
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(actual, expected, `Pin mismatch: ${file.pathname}`);
}
console.log(
  `Verified ${Object.keys(journey.inputs).length} pinned inputs for the active golden journey.`,
);
