import {
  PinnedFilesPageSchema,
  PinnedFilesRequestSchema,
  type PinnedFilesPage,
} from '../../../narys/src/feature/architecture/repository-files-contract';
import type { ReadRepositoryFiles } from '@narys/ui/legacy/workspace/code-map';
import { canonicalLocation } from './canonical-provider';

export const bankFixtureRevision = 'a'.repeat(40);
const snapshot = canonicalLocation('save-branch', 'Save account').request.scope.snapshotId;
const endpoint = '/api/workspaces/storybook-fixture/files';
const pageSize = 2;

class RecordedFilePages {
  private constructor() {}

  public static fixtureId(this: void, index: number): string {
    return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
  }

  public static readPinnedFixtureFiles(
    this: void,
    snapshotId: string,
  ): ({
    commit,
    parent,
    search,
    cursor,
    signal,
  }: Parameters<ReadRepositoryFiles>[0]) => Promise<PinnedFilesPage> {
    const fetchFiles = RecordedFilePages.#fixtureFilesTransport();
    return async ({
      commit,
      parent,
      search,
      cursor,
      signal,
    }: Parameters<ReadRepositoryFiles>[0]): Promise<PinnedFilesPage> => {
      const query = new URLSearchParams({ snapshotId });
      if (parent !== undefined) query.set('directory', parent);
      if (search !== undefined) query.set('search', search);
      if (cursor !== undefined) query.set('cursor', cursor);
      const response = fetchFiles(`${endpoint}?${query}`, { method: 'GET', signal });
      if (!response.ok) throw new Error('Files are unavailable.');
      const page = PinnedFilesPageSchema.parse(await response.json());
      if (page.revision !== commit) throw new Error('Files belong to a different revision.');
      return page;
    };
  }

  static #fixtureFilesTransport(): (input: string, init: RequestInit) => Response {
    const continuations = new Map<string, { query: string; offset: number }>();
    return (input: string, init: RequestInit) => {
      init.signal?.throwIfAborted();
      const url = new URL(input, 'https://storybook.invalid');
      if (url.pathname !== endpoint || init.method !== 'GET')
        return new Response(null, { status: 404 });
      const params = url.searchParams;
      const request = PinnedFilesRequestSchema.safeParse(Object.fromEntries(params));
      if (!request.success || params.size !== new Set(params.keys()).size)
        return new Response(null, { status: 400 });

      const { directory, search, cursor, snapshotId } = request.data;
      const folder =
        directory === undefined
          ? ''
          : entries.find(({ id, mode }) => id === directory && mode === '040000')?.path;
      if (snapshotId !== snapshot || folder === undefined)
        return new Response(null, { status: 404 });
      const prefix = folder ? `${folder}/` : '';
      const filter = search?.toLowerCase();
      const matches = entries.filter(
        ({ path }) =>
          path.startsWith(prefix) &&
          (filter === undefined
            ? !path.slice(prefix.length).includes('/')
            : path.toLowerCase().includes(filter)),
      );
      const query = JSON.stringify([directory, filter]);
      const continuation = cursor === undefined ? undefined : continuations.get(cursor);
      if (cursor !== undefined && continuation?.query !== query)
        return new Response(null, { status: 404 });
      const offset = continuation?.offset ?? 0;
      const nextOffset = offset + pageSize;
      let nextCursor: string | null = null;
      if (nextOffset < matches.length) {
        nextCursor =
          [...continuations].find(
            ([, page]) => page.query === query && page.offset === nextOffset,
          )?.[0] ?? RecordedFilePages.fixtureId(entries.length + continuations.size + 1);
        continuations.set(nextCursor, { query, offset: nextOffset });
      }
      return Response.json(
        PinnedFilesPageSchema.parse({
          revision: bankFixtureRevision,
          entries: matches.slice(offset, nextOffset),
          nextCursor,
        }),
      );
    };
  }
}

export const readPinnedFixtureFiles = RecordedFilePages.readPinnedFixtureFiles;

const entries = [
  { path: 'README.md', sourcePath: 'README.md', mode: '100644' },
  { path: 'fixtures', sourcePath: 'fixtures', mode: '040000' },
  { path: 'fixtures/account notes.md', sourcePath: 'fixtures/account%20notes.md', mode: '100644' },
  {
    path: 'fixtures/account policy.md',
    sourcePath: 'fixtures/account%20policy.md',
    mode: '100644',
  },
  { path: 'fixtures/bank-account.ts', sourcePath: 'fixtures/bank-account.ts', mode: '100644' },
].map((entry, index) => ({ ...entry, id: RecordedFilePages.fixtureId(index + 1) }));
