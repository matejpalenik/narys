export const browserWorkspace = {
  id: 'canonical-browser',
  repository: 'demo/canonical',
  path: 'example.ts',
  initialRevision: 'a'.repeat(40),
  mergeRevision: 'b'.repeat(40),
  source: 'export function balance() { return 100 }\n',
  changedSource: 'export function balance() { return 200 }\n',
} as const;
