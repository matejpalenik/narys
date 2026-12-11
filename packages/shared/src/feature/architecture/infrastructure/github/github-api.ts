import { z } from 'zod';
import type { RepositoryChoice } from '../../repository-selection-contract';
import { repositorySelectionId } from '../../repository-selection-contract';
import type { GitHubUserAccess, RepositoryAccessResult } from '../../application/workspace-access';
import type { RepositoryVisibility } from '../../application/workspace-publication';
import type {
  ReadRepositoryAt,
  RepositoryBranchSource,
  RepositoryChoiceSource,
} from '../../application/repository-reader';
import { BoundedBody } from '../adapters/http/bounded-body';

const apiRoot = 'https://api.github.com';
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

const publicRepositorySchema = z.object({
  full_name: z.string(),
  private: z.boolean(),
  visibility: z.string(),
});

/** Checks and reads public GitHub repositories without accessing any signed-in credential. */
export class GitHubPublicRepository {
  readonly #fetcher: typeof fetch;

  public constructor(fetcher: typeof fetch = fetch) {
    this.#fetcher = fetcher;
  }

  public async verify(repositoryId: string, signal: AbortSignal): Promise<RepositoryVisibility> {
    if (!repositoryIdPattern.test(repositoryId)) return 'private';
    try {
      const response = await this.#fetcher(GitHubRequest.repositoryUrl(repositoryId), {
        headers: GitHubRequest.headers(),
        signal,
        redirect: 'error',
        cache: 'no-store',
      });
      if (response.status === 404) return 'private';
      if (!response.ok) return 'unavailable';
      const bytes = await BoundedBody.read(response.body, 128 * 1024, signal);
      const repository = publicRepositorySchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
      return repository.full_name.toLowerCase() === repositoryId.toLowerCase() &&
        !repository.private &&
        repository.visibility === 'public'
        ? 'public'
        : 'private';
    } catch {
      return 'unavailable';
    }
  }

  public async readEvidenceAt(
    input: ReadRepositoryAt,
    maxBytes: number,
  ): Promise<Uint8Array | undefined> {
    const endpoint = GitHubEvidenceFile.endpoint(input);
    return endpoint === undefined
      ? undefined
      : GitHubEvidenceFile.read(this.#fetcher, endpoint, input.signal, maxBytes);
  }
}
/** Checks a caller's current token against the exact private repository. */
export class GitHubUserRepositoryAccess implements GitHubUserAccess {
  readonly #fetcher: typeof fetch;

  public constructor(fetcher: typeof fetch = fetch) {
    this.#fetcher = fetcher;
  }

  public async verify(input: {
    readonly userId: string;
    readonly accessToken: string;
    readonly repositoryId: string;
    readonly signal: AbortSignal;
  }): Promise<RepositoryAccessResult> {
    if (!repositoryIdPattern.test(input.repositoryId)) return 'denied';
    try {
      const response = await this.#fetcher(
        `${apiRoot}/repos/${input.repositoryId.split('/').map(encodeURIComponent).join('/')}`,
        {
          headers: GitHubRequest.headers(input.accessToken),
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

/** Pins authorized branches and reads exact source evidence for the canonical workspace. */
export class GitHubRepositoryReader implements RepositoryBranchSource, RepositoryChoiceSource {
  readonly #fetcher: typeof fetch;
  readonly #options: GitHubRepositoryReaderOptions;

  public constructor(options: GitHubRepositoryReaderOptions) {
    this.#options = options;

    this.#fetcher = options.fetcher ?? fetch;
  }

  /** Lists the repositories GitHub grants to both the user and the installation. */
  public async listRepositoryChoices(
    installationId: string,
    signal: AbortSignal,
  ): Promise<readonly RepositoryChoice[]> {
    const repositories = await this.#listPages(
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
    return Object.freeze(
      [...choices.values()]
        .sort((left, right) => left.fullName.localeCompare(right.fullName))
        .map((choice) => Object.freeze(choice)),
    );
  }

  /** Lists branches after the caller has checked access to this installation repository. */
  public async listBranchChoices(
    repositoryId: string,
    signal: AbortSignal,
  ): Promise<readonly string[]> {
    const branches = await this.#listPages(
      `${GitHubRequest.repositoryUrl(repositoryId)}/branches`,
      signal,
      (raw) => z.array(branchChoiceSchema).parse(raw),
    );
    return Object.freeze([...new Set(branches.map(({ name }) => name))]);
  }

  async #listPages<T>(
    url: string,
    signal: AbortSignal,
    decode: (raw: unknown) => readonly T[],
  ): Promise<T[]> {
    const token = await this.#requireToken();
    const items: T[] = [];
    for (let page = 1; ; page += 1) {
      const response = await this.#fetcher(`${url}?per_page=100&page=${page}`, {
        headers: GitHubRequest.headers(token),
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
  public async resolveBranch(
    input: Parameters<RepositoryBranchSource['resolveBranch']>[0],
  ): Promise<{
    repository: { id: string; owner: string; name: string; url: string };
    revision: string;
  }> {
    const token = await this.#requireToken();
    const base = GitHubRequest.repositoryUrl(input.repositoryId);
    const metadata = await this.#getJson(base, token, input.signal, repositoryMetadataSchema);
    const ref = await this.#getJson(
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

  /** Resolves the repository's current default branch name under the caller's access. */
  public async defaultBranch(repositoryId: string, signal: AbortSignal): Promise<string> {
    const token = await this.#requireToken();
    const metadata = await this.#getJson(
      GitHubRequest.repositoryUrl(repositoryId),
      token,
      signal,
      repositoryMetadataSchema,
    );
    if (metadata.full_name.toLowerCase() !== repositoryId)
      throw new Error('GitHub returned a different repository.');
    return metadata.default_branch;
  }

  /** Reads one authorized evidence file at its exact commit without applying selected-area quotas. */
  public async readEvidenceAt(
    input: ReadRepositoryAt,
    maxBytes?: number,
  ): Promise<Uint8Array | undefined> {
    const endpoint = GitHubEvidenceFile.endpoint(input);
    if (endpoint === undefined) return undefined;
    const token = await this.#requireToken();
    return await GitHubEvidenceFile.read(this.#fetcher, endpoint, input.signal, maxBytes, token);
  }

  async #requireToken(): Promise<string> {
    const token = await this.#options.accessToken();
    if (token === undefined || token.length === 0)
      throw new Error('GitHub repository access is unavailable.');
    return token;
  }

  async #getJson<T>(
    url: string,
    token: string,
    signal: AbortSignal,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const response = await this.#fetcher(url, {
      headers: GitHubRequest.headers(token),
      signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`GitHub source request returned ${response.status}.`);
    const raw: unknown = await response.json();
    return schema.parse(raw);
  }
}

class GitHubEvidenceFile {
  public static endpoint({ repositoryId, revision, path }: ReadRepositoryAt): string | undefined {
    const segments = path.split('/');
    if (
      !/^[a-f0-9]{40}$/i.test(revision) ||
      segments.some(
        (segment) =>
          segment === '' ||
          segment === '.' ||
          segment === '..' ||
          segment.includes('\\') ||
          segment.includes('\0'),
      )
    )
      return undefined;
    return `${GitHubRequest.repositoryUrl(repositoryId)}/contents/${segments.map(encodeURIComponent).join('/')}?ref=${revision}`;
  }

  public static async read(
    fetcher: typeof fetch,
    endpoint: string,
    signal: AbortSignal,
    maxBytes?: number,
    token?: string,
  ): Promise<Uint8Array | undefined> {
    const headers = new Headers(GitHubRequest.headers(token));
    headers.set('Accept', 'application/vnd.github.raw+json');
    const response = await fetcher(endpoint, {
      headers,
      signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) return undefined;
    return maxBytes === undefined
      ? new Uint8Array(await response.arrayBuffer())
      : await BoundedBody.read(response.body, maxBytes, signal);
  }
}

/** Prepares requests for the fixed GitHub REST API origin. */
class GitHubRequest {
  private constructor() {}

  public static repositoryUrl(repositoryId: string): string {
    if (!repositoryIdPattern.test(repositoryId)) throw new Error('Repository identity is invalid.');
    const [owner, name] = repositoryId.split('/');
    return `${apiRoot}/repos/${encodeURIComponent(owner ?? '')}/${encodeURIComponent(name ?? '')}`;
  }

  public static headers(token?: string): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Narys',
    };
  }
}
