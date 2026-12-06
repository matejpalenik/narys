import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { GitInventory } from '@narys/workspace/architecture/infrastructure/analysis/git-inventory';
import type { LocalExtractionArtifacts } from '@narys/workspace/architecture/infrastructure/analysis/local-extraction-artifacts';
import {
  PinnedSourceTemporarilyUnavailable,
  RepositoryInventory,
  type PinnedSourceCodeRepositorySource,
  type PinnedSourceWindow,
  type ReadPinnedSourceWindow,
} from '@narys/workspace/architecture/application/pinned-repository-source';
import type {
  ArtifactDigest,
  AnalysisRunReference,
} from '@narys/workspace/architecture/application/repository-analysis-contract';
import { GitTreePath } from '@narys/workspace/architecture/domain/git-tree-path';
import { CommitSha } from '@narys/workspace/architecture/domain/identity';
import type { TrackedRepositoryEntry } from '@narys/workspace/architecture/domain/repository-analysis';

const runFile = promisify(execFile);
const regularModes = new Set(['100644', '100755']);
const objectHeader = /^(040000|100644|100755|120000|160000) (?:tree|blob|commit) ([a-f0-9]{40})$/;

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
    private readonly token: (
      run: AnalysisRunReference,
      signal: AbortSignal,
    ) => Promise<string | undefined>,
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
    const origin = GitInventory.origin(run);
    const digest = await this.artifacts.write(
      Buffer.from(
        JSON.stringify({
          pathEncoding: 1,
          runId: run.runId,
          ...origin,
          entries,
        }),
      ),
    );
    await this.artifacts.pinInventory(origin, digest);
    return digest;
  }

  /** Resolves the durable, verified inventory only for its original run. */
  async readInventory(
    run: AnalysisRunReference,
    digest: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]> {
    await this.open(run, signal);
    const bytes = await this.artifacts.read(digest);
    const parsed = GitInventory.read(bytes, GitInventory.origin(run));
    if (parsed.runId !== run.runId)
      throw new Error('The inventory does not belong to the accepted revision.');
    const { entries } = parsed;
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
    const blob = await this.trackedBlob(run, inventory, path, signal);
    return blob && this.git(blob.directory, ['cat-file', 'blob', blob.objectId], signal);
  }

  /** Streams the original object without materializing the full blob in worker memory. */
  async readFileWindow(input: ReadPinnedSourceWindow): Promise<PinnedSourceWindow | undefined> {
    const { run, inventory, path, signal, startByte, maximumBytes } = input;
    if (
      !Number.isSafeInteger(startByte) ||
      startByte < 0 ||
      !Number.isSafeInteger(maximumBytes) ||
      maximumBytes < 1 ||
      maximumBytes > 1024 * 1024
    )
      throw new Error('Invalid pinned source window.');
    const blob = await this.trackedBlob(run, inventory, path, signal);
    if (!blob) return undefined;
    const { directory, objectId } = blob;
    const size = Number(
      (await this.git(directory, ['cat-file', '-s', objectId], signal)).toString().trim(),
    );
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      startByte > size ||
      (startByte === size && size > 0)
    )
      throw new Error('Invalid pinned Git object size or cursor.');
    const hash = createHash('sha256');
    const objectHash = createHash('sha1').update(`blob ${size}\0`);
    const buffer = Buffer.alloc(Math.min(maximumBytes + 1, size - startByte));
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    const child = spawn('git', ['cat-file', 'blob', objectId], {
      cwd: directory,
      signal,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        NODE_ENV: 'production',
        PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_OPTIONAL_LOCKS: '0',
      },
    });
    const closed = once(child, 'close').then((details): unknown => details[0]);
    let position = 0;
    let binary = false;
    let startLine = 1;
    let prefix = 'blank';
    const [exit] = await Promise.all([
      closed,
      (async () => {
        for await (const chunk of child.stdout) {
          if (!Buffer.isBuffer(chunk))
            throw new Error('Git object stream did not return byte buffers.');
          objectHash.update(chunk);
          hash.update(chunk);
          if (!binary) {
            try {
              decoder.decode(chunk, { stream: true });
              binary = chunk.includes(0);
            } catch {
              binary = true;
            }
          }
          const first = Math.max(startByte, position);
          const end = Math.min(startByte + buffer.length, position + chunk.length);
          for (const byte of chunk.subarray(0, Math.max(0, startByte - position))) {
            if (byte === 10) startLine++;
            if (prefix === 'code') continue;
            if (prefix === 'comment') {
              if (byte === 10) prefix = 'blank';
            } else if (prefix === 'slash') prefix = byte === 47 ? 'comment' : 'code';
            else if (byte === 47) prefix = 'slash';
            else if (byte !== 10 && byte !== 13 && byte !== 32 && byte !== 9) prefix = 'code';
          }
          if (end > first) chunk.copy(buffer, first - startByte, first - position, end - position);
          position += chunk.length;
        }
      })(),
    ]);
    if (exit !== 0 || position !== size || objectHash.digest('hex') !== objectId)
      throw new Error('Git object stream does not match the pinned blob.');
    if (binary) return undefined;
    try {
      decoder.decode();
    } catch {
      return undefined;
    }
    let length = Math.min(buffer.length, maximumBytes);
    while (length < buffer.length && ((buffer[length] ?? 0) & 0xc0) === 0x80) length--;
    if ((buffer.length > 0 && length === 0) || ((buffer[0] ?? 0) & 0xc0) === 0x80)
      throw new Error('Pinned source window is not on a UTF-8 boundary.');
    const endByte = startByte + length;
    return {
      bytes: buffer.subarray(0, length),
      endByte,
      fileSha256: hash.digest('hex'),
      hasMore: endByte < size,
      startLine,
      triviaPrefix: prefix === 'blank',
    };
  }

  private async trackedBlob(
    run: AnalysisRunReference,
    inventory: ArtifactDigest,
    path: ReadPinnedSourceWindow['path'],
    signal: AbortSignal,
  ) {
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
    return { directory, objectId: entry.objectId };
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
      await this.fetchRevision(directory, repositoryId, run.source.commit, signal, token);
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

  private async fetchRevision(
    directory: string,
    repositoryId: string,
    revision: string,
    signal: AbortSignal,
    token: string | undefined,
  ): Promise<void> {
    try {
      await this.git(
        directory,
        [
          'fetch',
          '--depth=1',
          '--no-tags',
          '--no-recurse-submodules',
          `https://github.com/${repositoryId}.git`,
          revision,
        ],
        signal,
        token,
      );
    } catch (error) {
      signal.throwIfAborted();
      const stderr =
        typeof error === 'object' && error !== null && 'stderr' in error ? error.stderr : undefined;
      if (
        Buffer.isBuffer(stderr) &&
        /The requested URL returned error: 5[0-9]{2}\b/u.test(stderr.toString('utf8'))
      )
        throw new PinnedSourceTemporarilyUnavailable();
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
        // Full-revision inventory and blob reads preserve the complete Git output.
        maxBuffer: Infinity,
        env: {
          NODE_ENV: 'production',
          LC_ALL: 'C',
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
