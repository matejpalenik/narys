'use strict';
const { hash, clock } = require('../qualification/reference/baseline/env.cjs');

// One generated edit history. Every edit changes the analysis problem.
// A prior miss in an unedited body must be reconsidered when the ambient
// declaration arrives. Replayed call sites must resolve in the new program.
function cases() {
  const config = (target) =>
    JSON.stringify({
      compilerOptions: { strict: true, baseUrl: '.', paths: { '@port': [target] } },
    });
  const contract = (arg) => 'export interface Port { send(value: ' + arg + '): void }\n';
  const files = {
    'tsconfig.json': config('port.ts'),
    'calc.ts': 'export function rate(n:number) { return n * 2; }\n',
    'flag.ts': "function enabled() { return typeof supplied === 'string'; }\n",
    'port.ts': contract('number'),
    'other.ts': contract('number'),
    'late.ts': "import { fee } from './provider'; export function total() { return fee(); }\n",
    ...Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [
        'use' + i + '.ts',
        "import type { Port } from '@port'; import {rate} from './calc'; export function dispatch" +
          i +
          '(p:Port){ p.send(rate(' +
          i +
          ')); }\n',
      ]),
    ),
  };
  const rows = [];
  const step = (name) =>
    rows.push({
      name,
      x: {
        origin: {
          repository: 'example/delivery',
          revision: hash('delivery ' + rows.length).slice(0, 40),
        },
        startedAt: clock,
        workspaceRoots: [],
        inventoryPaths: Object.keys(files),
        files: Object.entries(files).map(([path, code]) => ({ path, bytes: Buffer.from(code) })),
      },
    });
  step('initial');
  files['calc.ts'] = files['calc.ts'].replace('* 2', '* 3');
  step('local');
  files['calc.ts'] = files['calc.ts'].replace('n:number', 'n:number, scale=1');
  step('signature');
  files['port.ts'] = contract('number | string');
  step('shared');
  files['provider.ts'] = 'export function fee(){ return 1; }\n';
  step('implementation');
  files['tsconfig.json'] = config('other.ts');
  step('resolution');
  files['moved.ts'] = files['other.ts'];
  delete files['other.ts'];
  step('rename');
  delete files['provider.ts'];
  step('delete');
  files['ambient.ts'] = 'export {}; declare global { const supplied: string; }\n';
  step('ambient');
  files['calc.ts'] = '// revised\n' + files['calc.ts'];
  step('comment');
  return rows;
}
module.exports = { cases };
