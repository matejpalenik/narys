import { HttpBrowserSourceFixture } from '../support/http-browser-source-fixture';

export const publicRepositoryReplay = new URLSearchParams(process.env.NARYS_TEST_PUBLIC_REPLAY);

export const browserWorkspace = {
  id: 'canonical-browser',
  repository: publicRepositoryReplay.get('repository') ?? 'demo/canonical',
  path: publicRepositoryReplay.get('path') ?? 'example.ts',
  initialRevision: publicRepositoryReplay.get('before') ?? 'a'.repeat(40),
  mergeRevision: publicRepositoryReplay.get('after') ?? 'b'.repeat(40),
  source: 'export function balance() { return 100 }\n',
  changedSource: 'export function balance() { return 200 }\n',
} as const;

export const architectureComparisonFixture = {
  path: 'reporting.ts',
  source: 'export function legacyReport() { return "weekly"; }\n',
  changedSource: 'export function renderReport() { return "weekly"; }\n',
} as const;

export const structurePagingFixture = {
  path: 'types.ts',
  source: Array.from({ length: 275 }, (_, index) => `export interface Entry${index} {}`).join('\n'),
};

const limitedMemberCount = 1_501;
export const structureLimitFixture = {
  path: 'large-module.ts',
  memberCount: limitedMemberCount,
  source: Array.from(
    { length: limitedMemberCount },
    (_, index) => `export interface LimitedEntry${index} { value: number }`,
  ).join('\n'),
};

export const groupedCallsFixture = {
  path: 'grouped-calls.ts',
  source: [
    'function target(index: number) { return index; }',
    'export function batch() {',
    ...Array.from({ length: 20 }, (_, index) => `  target(${index});`),
    '}',
  ].join('\n'),
};
export const requestJourneyFiles = Object.entries(HttpBrowserSourceFixture.sources).map(
  ([path, source]) => ({ path: HttpBrowserSourceFixture.workspaceRoot + path, source }),
);
