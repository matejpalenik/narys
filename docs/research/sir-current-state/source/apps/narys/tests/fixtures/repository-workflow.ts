/** Two first-party workflows whose combined source exceeds one hosted bundle. */
export const repositoryWorkflowSource = new Map<string, string>([
  ['services/api/package.json', '{"name":"fixture-api","dependencies":{"fastify":"5.0.0"}}'],
  ['services/api/tsconfig.json', '{"include":["src"]}'],
  [
    'services/api/src/route.ts',
    "import fastify from 'fastify';\nconst app = fastify();\napp.post('/orders', () => orders());\napp.post('/refunds', () => refunds());\nimport { orders } from './orders';\nimport { refunds } from './refunds';",
  ],
  [
    'services/api/src/orders.ts',
    `import { store } from './storage';\nexport function orders() { return store(); }\n// ${'o'.repeat(220_000)}`,
  ],
  [
    'services/api/src/refunds.ts',
    `import { store } from './storage';\nexport function refunds() { return store(); }\n// ${'r'.repeat(220_000)}`,
  ],
  ['services/api/src/storage.ts', 'export function store() { return "stored"; }'],
]);
