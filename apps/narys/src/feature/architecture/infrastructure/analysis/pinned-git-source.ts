import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { LocalExtractionArtifacts } from './local-extraction-artifacts';
import {
  RepositoryInventory,
  type ArtifactDigest,
  type AnalysisRunReference,
  type PinnedSourceCodeRepositorySource,
} from '../../application/repository-analysis';
import { GitTreePath } from '../../domain/git-tree-path';
import { CommitSha } from '../../domain/identity';
import type { TrackedRepositoryEntry } from '../../domain/repository-analysis';

const runFile = promisify(execFile);
const regularModes = new Set(['100644', '100755']);
const objectHeader = /^(040000|100644|100755|120000|160000) (?:tree|blob|commit) ([a-f0-9]{40})$/;

const storedInventory = z.object({
  pathEncoding: z.literal(1).optional(),
  runId: z.string(),
  workspaceId: z.string(),
  repositoryId: z.string(),
  commit: z.string(),
  entries: z.array(
    z.object({
      path: z.string(),
      mode: z.enum(['040000', '100644', '100755', '120000', '160000']),
      objectId: z.string(),
    }),
  ),
});

/** Fetches Git objects under installation access and reads exact objects without checking out or running source. */
export class PinnedGitSource implements PinnedSourceCodeRepositorySource {
  private stage: { readonly directory: string; readonly run: AnalysisRunReference } | undefined;

  private inventoryCache:
    | {
        readonly runId: string;
        readonly workspaceId: string;
        readonly repositoryId: string;
        readonly commit: string;
        readonly digest: ArtifactDigest;
        readonly entries: ReadonlyMap<string, TrackedRepositoryEntry>;
      }
    | undefined;

  constructor(
    private readonly token: (run: AnalysisRunReference, signal: AbortSignal) => Promise<string>,
    private readonly artifacts: LocalExtractionArtifacts,
  ) {}

  /** Enumerates files and tree entries from the checked commit rather than a bounded source selection. */
  async inventory(run: AnalysisRunReference, signal: AbortSignal): Promise<ArtifactDigest> {
    const directory = await this.open(run, signal);
    const bytes = await this.git(
      directory,
      ['ls-tree', '-r', '-t', '--full-tree', '-z', run.source.commit],
      signal,
    );
    const entries: TrackedRepositoryEntry[] = [];
    for (let start = 0; start < bytes.length;) {
      const end = bytes.indexOf(0, start);
      if (end === -1) throw new Error('Incomplete Git tree.');
      const entry = bytes.subarray(start, end);
      const separator = entry.indexOf(9);
      const header = objectHeader.exec(entry.subarray(0, separator).toString('ascii'));
      const [mode, objectId] = [header?.[1], header?.[2]];
      if (separator <= 0 || !isGitMode(mode) || objectId === undefined)
        throw new Error('Unsupported Git tree entry.');
      entries.push({ path: GitTreePath.fromBytes(entry.subarray(separator + 1)), mode, objectId });
      start = end + 1;
    }
    RepositoryInventory.verify(entries);
    return this.artifacts.write(
      Buffer.from(
        JSON.stringify({
          pathEncoding: 1,
          runId: run.runId,
          workspaceId: run.workspaceId,
          repositoryId: run.source.sourceCodeRepository.id,
          commit: run.source.commit,
          entries,
        }),
      ),
    );
  }

  /** Resolves the durable, verified inventory only for its original run. */
  async readInventory(
    run: AnalysisRunReference,
    digest: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]> {
    await this.open(run, signal);
    const bytes = await this.artifacts.read(digest);
    const parsed = storedInventory.parse(JSON.parse(bytes.toString('utf8')));
    if (
      parsed.runId !== run.runId ||
      parsed.workspaceId !== run.workspaceId ||
      parsed.repositoryId !== run.source.sourceCodeRepository.id ||
      parsed.commit !== run.source.commit
    )
      throw new Error('The inventory does not belong to the accepted revision.');
    const entries =
      parsed.pathEncoding === 1
        ? parsed.entries
        : parsed.entries.map((entry) => ({
            ...entry,
            path: entry.path.replaceAll('%', '%25'),
          }));
    RepositoryInventory.verify(entries);
    this.inventoryCache = {
      ...parsed,
      digest,
      entries: new Map(entries.map((entry) => [entry.path, entry])),
    };
    return entries;
  }

  /** Reads the regular blob identified by the original, sealed inventory. */
  async readFile({
    run,
    inventory,
    path,
    signal,
  }: Parameters<PinnedSourceCodeRepositorySource['readFile']>[0]): Promise<Uint8Array | undefined> {
    const directory = await this.open(run, signal);
    const cached = this.inventoryCache;
    if (
      cached?.digest !== inventory ||
      cached.runId !== run.runId ||
      cached.commit !== run.source.commit ||
      cached.workspaceId !== run.workspaceId ||
      cached.repositoryId !== run.source.sourceCodeRepository.id
    )
      await this.readInventory(run, inventory, signal);
    const inventoryPath = path.kind === 'inventory' ? path.value : GitTreePath.fromText(path.value);
    const entry = this.inventoryCache?.entries.get(inventoryPath);
    if (entry === undefined || !regularModes.has(entry.mode)) return undefined;
    return this.git(directory, ['cat-file', 'blob', entry.objectId], signal);
  }

  /** Releases the temporary object database after each worker invocation. */
  async close(): Promise<void> {
    const stage = this.stage;
    this.stage = undefined;
    this.inventoryCache = undefined;
    if (stage !== undefined) await rm(stage.directory, { force: true, recursive: true });
  }

  private async open(run: AnalysisRunReference, signal: AbortSignal): Promise<string> {
    if (
      this.stage?.run.runId === run.runId &&
      this.stage.run.workspaceId === run.workspaceId &&
      this.stage.run.source.sourceCodeRepository.id === run.source.sourceCodeRepository.id &&
      this.stage.run.source.commit === run.source.commit
    )
      return this.stage.directory;
    const repositoryId = run.source.sourceCodeRepository.id;
    if (
      !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repositoryId) ||
      CommitSha.decode(run.source.commit) === undefined
    )
      throw new Error('Invalid pinned source identity.');
    await this.close();
    const directory = await mkdtemp(join(tmpdir(), 'narys-git-'));
    try {
      await this.git(directory, ['init', '--bare', '--template='], signal);
      const token = await this.token(run, signal);
      await this.git(
        directory,
        [
          'fetch',
          '--depth=1',
          '--no-tags',
          '--no-recurse-submodules',
          `https://github.com/${repositoryId}.git`,
          run.source.commit,
        ],
        signal,
        token,
      );
      const fetched = await this.git(
        directory,
        ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'],
        signal,
      );
      if (fetched.toString('utf8').trim() !== run.source.commit)
        throw new Error('Git fetch changed the pinned revision.');
      this.stage = { directory, run };
      return directory;
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  private async git(
    directory: string,
    command: readonly string[],
    signal: AbortSignal,
    token?: string,
  ) {
    const { stdout } = await runFile(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'http.followRedirects=false',
        '-c',
        'credential.helper=',
        ...command,
      ],
      {
        cwd: directory,
        signal,
        encoding: 'buffer',
        maxBuffer: 128 * 1024 * 1024,
        env: {
          NODE_ENV: 'production',
          PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
          GIT_TERMINAL_PROMPT: '0',
          GIT_ALLOW_PROTOCOL: 'https',
          GIT_OPTIONAL_LOCKS: '0',
          ...(token === undefined
            ? {}
            : {
                GIT_CONFIG_COUNT: '1',
                GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
                GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
              }),
        },
      },
    );
    return stdout;
  }
}

function isGitMode(mode: string | undefined): mode is TrackedRepositoryEntry['mode'] {
  return (
    mode === '040000' ||
    mode === '100644' ||
    mode === '100755' ||
    mode === '120000' ||
    mode === '160000'
  );
}
