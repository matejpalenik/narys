import { describe, expect, it } from 'vitest';
import { readPinnedFixtureFiles, bankFixtureRevision } from './canonical-files';
import { canonicalFixture, canonicalLocation } from './canonical-provider';

describe('Canonical Files transport in Storybook', () => {
  const signal = new AbortController().signal;

  it('uses the scene snapshot and keeps directory and search continuations bound to their queries', async () => {
    const scene = await canonicalFixture().load(
      canonicalLocation('save-branch', 'Save account'),
      signal,
    );
    const read = readPinnedFixtureFiles(scene.request.scope.snapshotId);
    const base = { commit: bankFixtureRevision, signal };
    const root = await read(base);
    const directory = root.entries.find(({ mode }) => mode === '040000');
    if (!directory) throw new Error('Missing fixture directory.');

    const first = await read({ ...base, parent: directory.id });
    expect(first.entries.map(({ path }) => path)).toEqual([
      'fixtures/account notes.md',
      'fixtures/account policy.md',
    ]);
    if (!first.nextCursor) throw new Error('Missing directory continuation.');
    const final = await read({ ...base, parent: directory.id, cursor: first.nextCursor });
    expect(final.entries.map(({ path }) => path)).toEqual(['fixtures/bank-account.ts']);
    expect(final.nextCursor).toBeNull();
    await expect(read({ ...base, cursor: first.nextCursor })).rejects.toThrow(
      'Files are unavailable',
    );

    const search = await read({ ...base, search: 'account' });
    if (!search.nextCursor) throw new Error('Missing search continuation.');
    expect(search.nextCursor).not.toBe(first.nextCursor);
    await expect(read({ ...base, search: 'bank', cursor: search.nextCursor })).rejects.toThrow(
      'Files are unavailable',
    );
    await expect(
      read({ ...base, search: 'account', cursor: search.nextCursor }),
    ).resolves.toMatchObject({
      revision: bankFixtureRevision,
      entries: [{ path: 'fixtures/bank-account.ts' }],
      nextCursor: null,
    });
  });

  it('rejects a response at a different revision or a request for another snapshot', async () => {
    const { request } = canonicalLocation('save-branch', 'Save account');
    const read = readPinnedFixtureFiles(request.scope.snapshotId);
    await expect(read({ commit: '0'.repeat(40), signal })).rejects.toThrow(
      'Files belong to a different revision',
    );
    const other = readPinnedFixtureFiles(`urn:narys:sir:snapshot:${'0'.repeat(64)}`);
    await expect(other({ commit: bankFixtureRevision, signal })).rejects.toThrow(
      'Files are unavailable',
    );
  });
});
