import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const projection = new URL('../../../projection/', import.meta.url);

const auditPins = (directory: 'golden' | 'storybook', pins: Readonly<Record<string, string>>) => {
  let verified = 0;
  const missing: string[] = [];
  for (const [path, expected] of Object.entries(pins)) {
    const file = new URL(path, new URL(`${directory}/`, projection));
    if (path.startsWith('../inspector/') && !existsSync(file)) {
      missing.push(path);
      continue;
    }
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    assert.equal(actual, expected, `Pin mismatch: ${file.pathname}`);
    verified += 1;
  }
  console.log(
    `${directory}: ${verified} pins verified; ${missing.length} inspector inputs unavailable.`,
  );
  for (const path of missing) console.log(`  Missing ${path}`);
};

const journey = JSON.parse(readFileSync(new URL('golden/journey.json', projection), 'utf8'));
const story = JSON.parse(
  readFileSync(new URL('storybook/story-manifest.json', projection), 'utf8'),
);
assert.deepEqual(journey.steps, story.interactionTransitions);
auditPins('golden', journey.inputs);
auditPins('storybook', story.pins);
