import { globSync, readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import designs from '../.storybook/figma.json' with { type: 'json' };

const index = JSON.parse(
  readFileSync(new URL('../storybook-static/index.json', import.meta.url), 'utf8'),
) as {
  entries: Record<string, { type: string; tags: string[]; importPath: string }>;
};
const stories = Object.entries(index.entries).filter(([, entry]) => entry.type === 'story');
const sources = globSync('src/**/*.stories.{ts,tsx,js,jsx,mts,mjs}', {
  cwd: new URL('../', import.meta.url),
});
assert.deepEqual(
  [...new Set(stories.map(([, story]) => story.importPath.replace(/^\.\//, '')))].sort(),
  sources.map((path) => path.replaceAll('\\', '/')).sort(),
  'Every story file must appear in the built catalog.',
);
for (const [id, story] of stories) {
  assert(
    story.tags.includes('narys-catalog') && story.tags.includes('test'),
    `Untested story: ${id}`,
  );
}
const visible = stories
  .filter(([, entry]) => entry.tags.includes('dev'))
  .map(([id]) => id)
  .sort();
assert.deepEqual(
  visible,
  Object.keys(designs).sort(),
  'Update the Figma links for added, renamed or removed stories.',
);
for (const [id, nodeId] of Object.entries(designs)) assert.match(nodeId, /^\d+:\d+$/, id);
console.log(`Matched ${visible.length} visible stories to the Narys Figma inventory.`);
