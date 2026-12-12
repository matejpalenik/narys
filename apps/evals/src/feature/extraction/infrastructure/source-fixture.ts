import { createHash } from 'node:crypto';
import { lstat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { PinnedGitSource } from '@narys/worker/extraction';
import {
  type AnalysisRunReference,
  type ArtifactDigest,
  ArtifactIdentity,
  GitTreePath,
  type PinnedSourceCodeRepositorySource,
  type TrackedRepositoryEntry,
} from '@narys/shared/architecture';

import { LocalExtractionArtifacts } from '@narys/shared/architecture/infrastructure/analysis/local-extraction-artifacts';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';
import { SafeFiles } from '../../../infrastructure/safe-files';
import type { Secrets } from '../../../infrastructure/secrets';
import { REVIEWED_EQUIVALENTS_FILE } from '../domain/reviewed-equivalents';

const gitRepository = z.string().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/u);
const sourceInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('local'), path: z.literal('repository') }),
  z.strictObject({
    kind: z.literal('github'),
    repository: gitRepository,
    revision: z.string().regex(/^[0-9a-f]{40}$/u),
    include: z.array(z.string().min(1)).min(1),
  }),
]);
type SourceEntry = {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly mode: '100644' | '100755';
};
type Reference = z.output<typeof sourceInput>;
const policyFiles = new Set(['.narysignore', 'narys.toml']);

/** Gives production preparation a scoped snapshot rather than a checkout or a Git history. */
class IsolatedSource implements PinnedSourceCodeRepositorySource {
  readonly #entries: readonly TrackedRepositoryEntry[];
  readonly #byPath: ReadonlyMap<string, SourceEntry>;
  readonly #digest: ArtifactDigest;
  readonly #run: AnalysisRunReference;

  public constructor(run: AnalysisRunReference, entries: readonly SourceEntry[]) {
    this.#run = run;

    this.#byPath = new Map(entries.map((entry) => [GitTreePath.fromText(entry.path), entry]));
    this.#entries = [...this.#byPath].map(([path, { mode, bytes }]) => ({
      path,
      mode,
      objectId: createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex'),
    }));
    // This local inventory is addressed by its canonical SHA-256, like the Git source.
    this.#digest = ArtifactIdentity.digest(CanonicalIdentity.serialize(this.#entries));
  }

  public inventory(run: AnalysisRunReference, signal: AbortSignal): Promise<ArtifactDigest> {
    this.#verify(run, signal);
    return Promise.resolve(this.#digest);
  }

  public readInventory(
    run: AnalysisRunReference,
    digest: ArtifactDigest,
    signal: AbortSignal,
  ): Promise<readonly TrackedRepositoryEntry[]> {
    this.#verify(run, signal, digest);
    return Promise.resolve(this.#entries);
  }

  public readFile(
    input: Parameters<PinnedSourceCodeRepositorySource['readFile']>[0],
  ): Promise<Uint8Array | undefined> {
    this.#verify(input.run, input.signal, input.inventory);
    const key =
      input.path.kind === 'text' ? GitTreePath.fromText(input.path.value) : input.path.value;
    return Promise.resolve(this.#byPath.get(key)?.bytes);
  }

  #verify(run: AnalysisRunReference, signal: AbortSignal, digest = this.#digest): void {
    signal.throwIfAborted();
    if (run !== this.#run || digest !== this.#digest)
      throw new Error('Isolated inventory identity mismatch.');
  }
}

/** Resolves fixture identity without retrieving external repositories during offline validation. */
export class SourceFixture {
  readonly #directory: string;
  readonly #reference: Reference;
  readonly #secrets: Secrets;

  private constructor(
    directory: string,
    reference: Reference,
    readonly digest: string,
    secrets: Secrets,
  ) {
    this.#directory = directory;
    this.#reference = reference;
    this.#secrets = secrets;
  }

  public static async load(
    directory: string,
    value: unknown,
    secrets: Secrets,
  ): Promise<SourceFixture> {
    const reference = sourceInput.parse(value);
    if (reference.kind === 'local') {
      const fixture = await SafeFiles.directory(directory, reference.path);
      const entries = await SourceFixture.#local(fixture, '', secrets);
      if (entries.length === 0) throw new Error('Fixture repository has no source files.');
      return new SourceFixture(directory, reference, SourceFixture.#fingerprint(entries), secrets);
    }
    const include = [...new Set(reference.include)].sort();
    if (include.length !== reference.include.length)
      throw new Error('Duplicate GitHub fixture include path.');
    for (const path of include) SourceFixture.#allowPath(path);
    const pinned = { ...reference, include };
    return new SourceFixture(
      directory,
      pinned,
      CanonicalIdentity.sha256(CanonicalIdentity.serialize(pinned)),
      secrets,
    );
  }

  public async materialize(
    workspaceId: string,
    runId: string,
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<{ run: AnalysisRunReference; source: IsolatedSource; sourceDigest: string }> {
    const reference = this.#reference;
    const repository = reference.kind === 'local' ? 'fixture/source' : reference.repository;
    const [owner = '', name = ''] = repository.split('/');
    const revision = reference.kind === 'local' ? this.digest.slice(0, 40) : reference.revision;
    const run: AnalysisRunReference = {
      workspaceId,
      runId,
      source: {
        branch: 'HEAD',
        commit: revision,
        sourceCodeRepository: {
          id: repository,
          owner,
          name,
          url: `https://github.com/${repository}`,
        },
      },
    };
    const entries =
      reference.kind === 'local'
        ? await SourceFixture.#local(
            await SafeFiles.directory(this.#directory, reference.path),
            '',
            this.#secrets,
            signal,
          )
        : await this.#github(run, reference.include, token, signal);
    const sourceDigest = SourceFixture.#fingerprint(entries);
    if (reference.kind === 'local' && sourceDigest !== this.digest)
      throw new Error('Local source fixture changed after planning.');
    return { run, source: new IsolatedSource(run, entries), sourceDigest };
  }

  async #github(
    run: AnalysisRunReference,
    include: readonly string[],
    token: string | undefined,
    signal: AbortSignal,
  ): Promise<SourceEntry[]> {
    const scratch = await mkdtemp(join(tmpdir(), 'narys-eval-git-'));
    const git = new PinnedGitSource(
      () => Promise.resolve(token),
      new LocalExtractionArtifacts(scratch),
    );
    try {
      const digest = await git.inventory(run, signal);
      const entries = await git.readInventory(run, digest, signal);
      const matched = new Set<string>();
      const snapshot: SourceEntry[] = [];
      for (const entry of entries) {
        const path = GitTreePath.toText(entry.path);
        if (path === undefined || (entry.mode !== '100644' && entry.mode !== '100755')) continue;
        const matching = include.filter((scope) => path === scope || path.startsWith(`${scope}/`));
        if (matching.length === 0 && !policyFiles.has(path)) continue;
        if (SourceFixture.#protectedPath(path)) continue;
        SourceFixture.#allowPath(path);
        const bytes = await git.readFile({
          run,
          inventory: digest,
          signal,
          path: { kind: 'inventory', value: entry.path },
        });
        if (bytes === undefined) throw new Error('Selected GitHub blob is unavailable.');
        SourceFixture.#checkBytes(bytes, this.#secrets);
        snapshot.push({ path, bytes, mode: entry.mode });
        for (const scope of matching) matched.add(scope);
      }
      if (matched.size !== include.length)
        throw new Error('A GitHub fixture include path selected no permitted files.');
      return snapshot;
    } finally {
      try {
        await git.close();
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    }
  }

  static async #local(
    root: string,
    prefix: string,
    secrets: Secrets,
    signal?: AbortSignal,
  ): Promise<SourceEntry[]> {
    const output: SourceEntry[] = [];
    const directory = prefix === '' ? root : await SafeFiles.directory(root, prefix);
    for (const entry of await SafeFiles.entries(directory)) {
      signal?.throwIfAborted();
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      SourceFixture.#allowPath(path);
      if (entry.isDirectory()) {
        output.push(...(await SourceFixture.#local(root, path, secrets, signal)));
      } else {
        if (!entry.isFile()) throw new Error('Fixture contains a link or non-regular file.');
        const bytes = await SafeFiles.read(root, path);
        SourceFixture.#checkBytes(bytes, secrets);
        const { mode } = await lstat(join(root, path));
        output.push({ path, bytes, mode: (mode & 0o111) !== 0 ? '100755' : '100644' });
      }
    }
    return output;
  }

  static #allowPath(path: string): void {
    SafeFiles.segments(path);
    PinnedEvidence.assertPath(path);
    if (SourceFixture.#protectedPath(path))
      throw new Error('Fixture path contains evaluation-only or credential material.');
  }

  static #protectedPath(path: string): boolean {
    const parts = path.toLowerCase().split('/');
    return (
      parts.some(
        (name) =>
          [
            '.git',
            '.artifacts',
            '.aws',
            '.codex',
            'evals',
            'holdout',
            'ground-truth.json',
            REVIEWED_EQUIVALENTS_FILE,
            'evaluation-expectations.json',
            'sir-extraction-evaluation.test.ts',
            'node_modules',
          ].includes(name) || /^\.env(?:\.|$)|\.(?:pem|p12|pfx|key)$/u.test(name),
      ) ||
      /^(?:docs\/(?:goals|research)\/|docs\/extraction\/evaluation\.md$|docs\/implementation\/source-first-semantic-extraction\/(?:evaluation|report|progress|plan)\.md$)/u.test(
        path.toLowerCase(),
      )
    );
  }

  static #checkBytes(bytes: Uint8Array, secrets: Secrets): void {
    const text = Buffer.from(bytes).toString('utf8');
    if (secrets.text(text) !== text)
      throw new Error('Fixture source contains recognizable credential material.');
  }

  static #fingerprint(entries: readonly SourceEntry[]): string {
    return CanonicalIdentity.sha256(
      CanonicalIdentity.serialize(
        entries.map(({ path, mode, bytes }) => ({
          path,
          mode,
          content: CanonicalIdentity.sha256(bytes),
        })),
      ),
    );
  }
}
