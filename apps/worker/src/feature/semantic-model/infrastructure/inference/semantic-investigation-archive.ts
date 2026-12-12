import { createReadStream, createWriteStream, type ReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { CanonicalIdentity } from '@narys/semantic-model/domain/canonical-identity';
import { PinnedEvidence } from '@narys/semantic-model/domain/source-evidence';

/** One range of the single gzip stream, sized for a provider file transfer. */
export interface SemanticArchivePart {
  readonly relativePath: string;
  readonly offset: number;
  readonly bytes: number;
}

interface RestoreArchive {
  readonly root: string;
  readonly digest: string;
  readonly parts: number;
}

/** A gzip stream of one JSON file manifest followed by its regular file bytes in manifest order. */
export class SemanticInvestigationArchive {
  readonly #directory: string;
  readonly #path: string;

  private constructor(
    directory: string,
    path: string,
    readonly digest: string,
    readonly parts: readonly SemanticArchivePart[],
  ) {
    this.#directory = directory;
    this.#path = path;
  }

  /** Spools deterministic compressed input without materializing another complete source buffer. */
  public static async create(
    files: ReadonlyMap<string, Uint8Array>,
    attachmentBytes: number,
    signal: AbortSignal,
  ): Promise<SemanticInvestigationArchive> {
    if (!Number.isSafeInteger(attachmentBytes) || attachmentBytes <= 0)
      throw new TypeError('Invalid provider attachment size');
    if (!files.has('inputs/run.json')) throw new TypeError('Missing source investigation manifest');
    const ordered = [...files.keys()].sort().map((path) => {
      PinnedEvidence.assertPath(path);
      if (!SemanticInvestigationArchive.#allowedPath(path))
        throw new TypeError('Invalid investigation archive path');
      const contents = files.get(path);
      if (contents === undefined) throw new TypeError('Missing investigation file');
      return {
        path,
        contents,
        bytes: contents.byteLength,
        sha256: CanonicalIdentity.sha256(contents),
      };
    });
    const manifest = Buffer.from(
      `${JSON.stringify({ version: 1, entries: ordered.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })) })}\n`,
    );
    const directory = await mkdtemp(join(tmpdir(), 'narys-semantic-input-'));
    const path = join(directory, 'source.gz');
    try {
      await pipeline(
        Readable.from([manifest, ...ordered.map(({ contents }) => contents)]),
        createGzip(),
        createWriteStream(path, { mode: 0o600 }),
        { signal },
      );
      const { size } = await stat(path);
      const hash = createHash('sha256');
      await pipeline(createReadStream(path), hash, { signal });
      const parts: SemanticArchivePart[] = [];
      for (let offset = 0; offset < size; offset += attachmentBytes) {
        parts.push({
          relativePath: `.narys-input/${parts.length}`,
          offset,
          bytes: Math.min(size - offset, attachmentBytes),
        });
      }
      return new SemanticInvestigationArchive(directory, path, hash.digest('hex'), parts);
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  /** Opens just one attachment's exact compressed bytes. */
  public open(part: SemanticArchivePart, signal?: AbortSignal): ReadStream {
    if (!this.parts.includes(part)) throw new TypeError('Unknown archive part');
    return createReadStream(this.#path, {
      start: part.offset,
      end: part.offset + part.bytes - 1,
      signal,
    });
  }

  /** Runs the bundled restorer in a hosted workspace with the expected compressed digest. */
  public restoreCommand(root: string): Promise<string> {
    return SemanticInvestigationArchive.restoreCommand({
      root,
      digest: this.digest,
      parts: this.parts.length,
    });
  }

  public static async restoreCommand(input: RestoreArchive): Promise<string> {
    if (
      !/^[a-f0-9]{64}$/u.test(input.digest) ||
      !Number.isSafeInteger(input.parts) ||
      input.parts < 1
    )
      throw new TypeError('Invalid compressed archive identity');
    const script = await readFile(new URL('./restore-semantic-investigation.mjs', import.meta.url));
    const root = Buffer.from(input.root).toString('base64');
    return `node -e 'import("data:text/javascript;base64," + process.argv[1])' -- ${script.toString('base64')} ${root} ${input.parts} ${input.digest}`;
  }

  /** Releases the temporary archive after upload or recovery. */
  public async dispose(): Promise<void> {
    await rm(this.#directory, { recursive: true, force: true });
  }

  static #allowedPath(path: string): boolean {
    return (
      path.startsWith('source/') ||
      path.startsWith('inputs/ontology-guidance/') ||
      path === 'inputs/run.json' ||
      path === 'inputs/repository-inventory.json' ||
      path === 'inputs/semantic-findings.schema.json' ||
      path === 'capabilities/skills/extract-semantic-model/SKILL.md' ||
      (path.startsWith('capabilities/skills/extract-semantic-model/references/') &&
        path.endsWith('.md'))
    );
  }
}
