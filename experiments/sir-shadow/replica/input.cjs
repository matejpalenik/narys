'use strict';
const { hash, clock } = require('../qualification/reference/baseline/env.cjs');

// Several modules force pagination without any application-specific names.
function sample(index) {
  const entries = {
    'decision.ts':
      'export function choose(count: number) {\n if (count < 1) return 0;\n return count;\n}\n',
    'handle.ts':
      "import { choose } from './decision';\nexport function processValue(x: number) {\n return choose(x);\n}\n",
    'strategy.ts':
      'export function resolve(code: number) {\n switch (code) {\n case 1: return 7;\n default: return 4;\n }\n}\n',
    'index.ts': "export {processValue} from './handle';\n",
  };
  if (index === 2) entries['decision.ts'] = entries['decision.ts'].replace('< 1', '< 2');
  return {
    origin: {
      repository: 'example/allocation',
      revision: hash('source commit ' + index).slice(0, 40),
    },
    startedAt: clock,
    workspaceRoots: [],
    inventoryPaths: Object.keys(entries),
    files: Object.entries(entries).map(([path, code]) => ({ path, bytes: Buffer.from(code) })),
  };
}
module.exports = { sample };
