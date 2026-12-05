import { posix } from 'node:path';
import { z } from 'zod';
import type { RepositoryChoice } from '../../repository-selection-contract';
import { repositorySelectionId } from '../../repository-selection-contract';
import type { ReadIntegrationAt } from '../../application/merge-ports';
import { RepositoryPath } from '../../domain/identity';
import type { GitHubUserAccess, RepositoryAccessResult } from '../../application/workspace-access';
import type {
  ReadRepositoryAt,
  SourceCodeRepositoryDescriptor,
  RepositoryReadFile,
  RepositoryReader,
  RepositoryBranchSource,
  ResolveRepositoryArea,
} from '../../application/repository-reader';

const apiRoot = 'https://api.github.com';
const maxFiles = 80;
const maxFileBytes = 256_000;
const maxTotalBytes = 1_500_000;
const repositoryIdPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const repositoryMetadataSchema = z.object({
  full_name: z.string(),
  html_url: z.url(),
  default_branch: z.string().min(1),
});
const pickerRepositorySchema = z.object({
  full_name: z.string().refine((value) => repositorySelectionId.safeParse(value).success),
  default_branch: z.string().min(1).max(255),
});
const branchChoiceSchema = z.object({ name: z.string().min(1).max(255) });
const commitSchema = z.object({
  sha: z.string().regex(/^[a-f0-9]{40}$/i),
  commit: z.object({ tree: z.object({ sha: z.string() }) }),
});
const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(
    z.object({ path: z.string(), type: z.string(), sha: z.string(), size: z.number().optional() }),
  ),
});
const blobSchema = z.object({
  encoding: z.literal('base64'),
  content: z.string(),
  size: z.number().int().nonnegative(),
});

/** Checks a caller's current token against the exact private repository. */
export class GitHubUserRepositoryAccess implements GitHubUserAccess {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async verify(input: {
    readonly userId: string;
    readonly accessToken: string;
    readonly repositoryId: string;
    readonly signal: AbortSignal;
  }): Promise<RepositoryAccessResult> {
    if (!repositoryIdPattern.test(input.repositoryId)) return 'denied';
    try {
      const response = await this.fetcher(
        `${apiRoot}/repos/${input.repositoryId.split('/').map(encodeURIComponent).join('/')}`,
        {
          headers: githubHeaders(input.accessToken),
          signal: input.signal,
        },
      );
      if (response.ok) return 'allowed';
      if (response.status === 401 || response.status === 403 || response.status === 404)
        return 'denied';
      return 'unavailable';
    } catch {
      return input.signal.aborted ? 'unavailable' : 'unavailable';
    }
  }
}

export interface GitHubRepositoryReaderOptions {
  readonly accessToken: () => Promise<string | undefined>;
  readonly fetcher?: typeof fetch;
}

/** Reads a bounded set of text source files only from the exact selected Git commit. */
export class GitHubRepositoryReader implements RepositoryReader, RepositoryBranchSource {
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: GitHubRepositoryReaderOptions) {
    this.fetcher = options.fetcher ?? fetch;
  }

  /** Lists the repositories GitHub grants to both the user and the installation. */
  async listRepositoryChoices(
    installationId: string,
    signal: AbortSignal,
  ): Promise<readonly RepositoryChoice[]> {
    const repositories = await this.listPages(
      `${apiRoot}/user/installations/${encodeURIComponent(installationId)}/repositories`,
      signal,
      (raw) => z.object({ repositories: z.array(pickerRepositorySchema) }).parse(raw).repositories,
    );
    const choices = new Map(
      repositories.map(({ full_name, default_branch }) => [
        full_name.toLowerCase(),
        {
          repositoryId: full_name.toLowerCase(),
          fullName: full_name,
          defaultBranch: default_branch,
        },
      ]),
    );
    return [...choices.values()].sort((left, right) => left.fullName.localeCompare(right.fullName));
  }

  /** Lists branches after the caller has checked access to this installation repository. */
  async listBranchChoices(repositoryId: string, signal: AbortSignal): Promise<readonly string[]> {
    const branches = await this.listPages(
      `${repositoryUrl(repositoryId)}/branches`,
      signal,
      (raw) => z.array(branchChoiceSchema).parse(raw),
    );
    return [...new Set(branches.map(({ name }) => name))];
  }

  private async listPages<T>(
    url: string,
    signal: AbortSignal,
    decode: (raw: unknown) => readonly T[],
  ): Promise<T[]> {
    const token = await this.requireToken();
    const items: T[] = [];
    for (let page = 1; ; page += 1) {
      const response = await this.fetcher(`${url}?per_page=100&page=${page}`, {
        headers: githubHeaders(token),
        signal,
        redirect: 'error',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('GitHub choices are unavailable.');
      items.push(...decode(await response.json()));
      if (!/(?:^|,)\s*<[^>]+>;\s*rel="next"/.test(response.headers.get('link') ?? '')) return items;
    }
  }

  /** Pins a branch under the caller's access without interpreting it as a commit or tag. */
  async resolveBranch(input: Parameters<RepositoryBranchSource['resolveBranch']>[0]) {
    const token = await this.requireToken();
    const base = repositoryUrl(input.repositoryId);
    const metadata = await this.getJson(base, token, input.signal, repositoryMetadataSchema);
    const ref = await this.getJson(
      `${base}/git/ref/heads/${input.branch.split('/').map(encodeURIComponent).join('/')}`,
      token,
      input.signal,
      z.object({
        ref: z.string(),
        object: z.object({ type: z.literal('commit'), sha: z.string().regex(/^[a-f0-9]{40}$/i) }),
      }),
    );
    if (
      ref.ref !== `refs/heads/${input.branch}` ||
      metadata.full_name.toLowerCase() !== input.repositoryId
    )
      throw new Error('The exact repository branch could not be pinned.');
    const [owner = '', name = ''] = metadata.full_name.split('/');
    return {
      repository: { id: metadata.full_name.toLowerCase(), owner, name, url: metadata.html_url },
      revision: ref.object.sha.toLowerCase(),
    };
  }

  async resolveArea(input: ResolveRepositoryArea): Promise<{
    readonly repository: SourceCodeRepositoryDescriptor;
    readonly revision: string;
    readonly files: readonly RepositoryReadFile[];
  }> {
    const token = await this.requireToken();
    const metadata = await this.getJson(
      `${repositoryUrl(input.repositoryId)}`,
      token,
      input.signal,
      repositoryMetadataSchema,
    );
    const commit = await this.getJson(
      `${repositoryUrl(input.repositoryId)}/commits/${encodeURIComponent(metadata.default_branch)}`,
      token,
      input.signal,
      commitSchema,
    );
    const files = await this.readTree(
      input.repositoryId,
      commit.commit.tree.sha,
      input.path,
      token,
      input.signal,
    );
    return {
      repository: {
        id: metadata.full_name.toLowerCase(),
        owner: metadata.full_name.split('/')[0] ?? '',
        name: metadata.full_name.split('/')[1] ?? '',
        url: metadata.html_url,
      },
      revision: commit.sha.toLowerCase(),
      files,
    };
  }

  async readAt(input: ReadRepositoryAt): Promise<readonly RepositoryReadFile[]> {
    return this.readPinned(input, false);
  }

  /** Reads the requested revision and follows bounded relative imports for comparison evidence. */
  async readIntegrationAt(input: ReadIntegrationAt): Promise<readonly RepositoryReadFile[]> {
    return this.readPinned(input, true);
  }

  private async readPinned(
    input: ReadRepositoryAt,
    followImports: boolean,
  ): Promise<readonly RepositoryReadFile[]> {
    const token = await this.requireToken();
    const commit = await this.getJson(
      `${repositoryUrl(input.repositoryId)}/commits/${encodeURIComponent(input.revision)}`,
      token,
      input.signal,
      commitSchema,
    );
    if (commit.sha.toLowerCase() !== input.revision.toLowerCase())
      throw new Error('Pinned repository revision changed.');
    return this.readTree(
      input.repositoryId,
      commit.commit.tree.sha,
      input.path,
      token,
      input.signal,
      followImports,
    );
  }

  private async readTree(
    repositoryId: string,
    treeSha: string,
    selectedPath: string,
    token: string,
    signal: AbortSignal,
    followImports = false,
  ): Promise<readonly RepositoryReadFile[]> {
    const area = RepositoryPath.decode(selectedPath);
    if (area === undefined) throw new Error('The selected repository path is invalid.');
    const tree = await this.getJson(
      `${repositoryUrl(repositoryId)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`,
      token,
      signal,
      treeSchema,
    );
    if (tree.truncated) throw new Error('The selected repository tree exceeds the bounded reader.');
    const byPath = new Map(
      tree.tree
        .filter(
          (entry) =>
            entry.type === 'blob' &&
            isSupportedSource(entry.path) &&
            RepositoryPath.decode(entry.path) !== undefined,
        )
        .map((entry) => [entry.path, entry]),
    );
    const pending = [...byPath.values()]
      .filter(({ path }) => area.contains(path))
      .sort((left, right) => left.path.localeCompare(right.path));
    const primaryCount = pending.length;
    if ((!followImports && primaryCount === 0) || primaryCount > maxFiles)
      throw new Error('The selected area is empty or exceeds the bounded reader.');
    const selected = new Set(pending.map(({ path }) => path));
    let scheduledBytes = pending.reduce((bytes, entry) => bytes + (entry.size ?? 0), 0);
    let totalBytes = 0;
    const files: RepositoryReadFile[] = [];
    for (let index = 0; index < pending.length;) {
      const batch = pending.slice(index, index + 6);
      index += batch.length;
      for (const entry of batch) {
        if (entry.size === undefined || entry.size > maxFileBytes)
          throw new Error('A selected source file exceeds the bounded reader.');
        totalBytes += entry.size;
      }
      if (totalBytes > maxTotalBytes)
        throw new Error('The selected source area exceeds the bounded reader.');
      const loaded = await Promise.all(
        batch.map(async (entry) => {
          const blob = await this.getJson(
            `${repositoryUrl(repositoryId)}/git/blobs/${encodeURIComponent(entry.sha)}`,
            token,
            signal,
            blobSchema,
          );
          if (blob.size !== entry.size || blob.size > maxFileBytes)
            throw new Error('Repository blob size did not match its tree entry.');
          const bytes = Buffer.from(blob.content.replace(/\s/g, ''), 'base64');
          if (bytes.length !== blob.size) throw new Error('Repository blob was incomplete.');
          const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
          return { path: entry.path, content };
        }),
      );
      files.push(...loaded);
      if (!followImports) continue;
      for (const file of loaded) {
        for (const candidates of GitHubRepositoryReader.relativeImportPaths(file)) {
          const match = candidates.flatMap((candidate) => {
            const record = byPath.get(candidate);
            return record === undefined ? [] : [record];
          })[0];
          if (
            match === undefined ||
            match.size === undefined ||
            match.size > maxFileBytes ||
            scheduledBytes + match.size > maxTotalBytes ||
            selected.has(match.path)
          )
            continue;
          // Imports provide extra context; the selected-area inventory itself must always be complete.
          if (pending.length >= Math.min(primaryCount + 24, maxFiles)) break;
          scheduledBytes += match.size;
          selected.add(match.path);
          pending.push(match);
        }
      }
    }
    return files;
  }

  private static relativeImportPaths({ path, content }: RepositoryReadFile): readonly string[][] {
    const directory = posix.dirname(path);
    if (path.endsWith('.py')) {
      return [
        ...content.matchAll(
          /^\s*from[ \t]+(\.+)([A-Za-z_][\w.]*)?[ \t]+import[ \t]+([A-Za-z_]\w*)?/gm,
        ),
      ].flatMap((match) => {
        const level = match[1]?.length ?? 1;
        const name = match[2] ?? match[3];
        if (name === undefined || !/^[\w.]+$/.test(name)) return [];
        const prefix = posix.join(directory, '../'.repeat(level - 1), name.replaceAll('.', '/'));
        return [[`${prefix}.py`, `${prefix}/__init__.py`]];
      });
    }
    return [
      ...content.matchAll(/(?:\bfrom[ \t]+|\bimport[ \t]+)['"]((?:\.{1,2}\/|@\/)[^'"\s]+)['"]/g),
    ].flatMap((match) => {
      const specifier = match[1];
      if (specifier === undefined) return [];
      const root = path.includes('/src/')
        ? path.slice(0, path.lastIndexOf('/src/') + 5)
        : path.startsWith('src/')
          ? 'src/'
          : undefined;
      if (specifier.startsWith('@/') && root === undefined) return [];
      const prefix =
        specifier.startsWith('@/') && root !== undefined
          ? posix.join(root, specifier.slice(2))
          : posix.join(directory, specifier);
      const stem = prefix.replace(/\.js$/, '');
      return [[prefix, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`, `${stem}/index.tsx`]];
    });
  }

  private async requireToken(): Promise<string> {
    const token = await this.options.accessToken();
    if (token === undefined || token.length === 0)
      throw new Error('GitHub repository access is unavailable.');
    return token;
  }

  private async getJson<T>(
    url: string,
    token: string,
    signal: AbortSignal,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const response = await this.fetcher(url, {
      headers: githubHeaders(token),
      signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`GitHub source request returned ${response.status}.`);
    const raw: unknown = await response.json();
    return schema.parse(raw);
  }
}

function repositoryUrl(repositoryId: string): string {
  if (!repositoryIdPattern.test(repositoryId)) throw new Error('Repository identity is invalid.');
  const [owner, name] = repositoryId.split('/');
  return `${apiRoot}/repos/${encodeURIComponent(owner ?? '')}/${encodeURIComponent(name ?? '')}`;
}

function githubHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Narys',
  };
}

function isSupportedSource(path: string): boolean {
  return /\.(?:py|ts|tsx)$/.test(path);
}
