import { z } from 'zod';
import type { GitHubUserAccess, RepositoryAccessResult } from '../../application/workspace-access';
import type {
  ReadRepositoryAt,
  RepositoryDescriptor,
  RepositoryReadFile,
  RepositoryReader,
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
export class GitHubRepositoryReader implements RepositoryReader {
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: GitHubRepositoryReaderOptions) {
    this.fetcher = options.fetcher ?? fetch;
  }

  async resolveArea(input: ResolveRepositoryArea): Promise<{
    readonly repository: RepositoryDescriptor;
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
    );
  }

  private async readTree(
    repositoryId: string,
    treeSha: string,
    selectedPath: string,
    token: string,
    signal: AbortSignal,
  ): Promise<readonly RepositoryReadFile[]> {
    const normalized = selectedPath.endsWith('/') ? selectedPath.slice(0, -1) : selectedPath;
    const tree = await this.getJson(
      `${repositoryUrl(repositoryId)}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`,
      token,
      signal,
      treeSchema,
    );
    if (tree.truncated) throw new Error('The selected repository tree exceeds the bounded reader.');
    const sourceFiles = tree.tree
      .filter(
        (entry) =>
          entry.type === 'blob' &&
          isSupportedSource(entry.path) &&
          isWithinArea(normalized, entry.path),
      )
      .sort((left, right) => left.path.localeCompare(right.path));
    if (sourceFiles.length === 0 || sourceFiles.length > maxFiles)
      throw new Error('The selected area is empty or exceeds the bounded reader.');
    let totalBytes = 0;
    const files: RepositoryReadFile[] = [];
    for (const entry of sourceFiles) {
      if (entry.size === undefined || entry.size > maxFileBytes)
        throw new Error('A selected source file exceeds the bounded reader.');
      totalBytes += entry.size;
      if (totalBytes > maxTotalBytes)
        throw new Error('The selected source area exceeds the bounded reader.');
      const blob = await this.getJson(
        `${repositoryUrl(repositoryId)}/git/blobs/${encodeURIComponent(entry.sha)}`,
        token,
        signal,
        blobSchema,
      );
      if (blob.size !== entry.size || blob.size > maxFileBytes)
        throw new Error('Repository blob size did not match its tree entry.');
      const content = Buffer.from(blob.content.replace(/\s/g, ''), 'base64').toString('utf8');
      if (Buffer.byteLength(content) !== blob.size)
        throw new Error('Repository source is not bounded UTF-8 text.');
      files.push({ path: entry.path, content });
    }
    return files;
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
    const response = await this.fetcher(url, { headers: githubHeaders(token), signal });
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

function isWithinArea(selectedPath: string, sourcePath: string): boolean {
  return sourcePath === selectedPath || sourcePath.startsWith(`${selectedPath}/`);
}
