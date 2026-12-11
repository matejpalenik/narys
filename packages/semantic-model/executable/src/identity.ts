import { createHash } from 'node:crypto';
import type {
  AssociationId,
  IdentityKey,
  RecordId,
  Snapshot,
  SnapshotId,
} from '../generated/model.ts';

/** All wire arrays are sets; ordering information is represented explicitly on records. */
export class CanonicalJson {
  public static encode(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'boolean')
      return JSON.stringify(value);
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) throw Error('Non-safe integer in SIR');
      return JSON.stringify(value);
    }
    if (Array.isArray(value))
      return (
        '[' +
        value
          .map((v) => this.encode(v))
          .sort()
          .join(',') +
        ']'
      );
    if (typeof value === 'object')
      return (
        '{' +
        Object.entries(value)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => JSON.stringify(k) + ':' + this.encode(v))
          .join(',') +
        '}'
      );
    throw Error('Non-JSON value');
  }
  /** Identity tuples are ordered; use ordinary JSON array encoding of scalar parts. */
  public static tuple(parts: readonly (string | number | null)[]): string {
    return JSON.stringify(parts);
  }
  public static sha(text: string | Uint8Array): string {
    return createHash('sha256').update(text).digest('hex');
  }
}

export class IdentityAllocator {
  public static record(repository: string, revision: string, identity: IdentityKey): RecordId {
    return `urn:narys:sir:record:${CanonicalJson.sha(CanonicalJson.tuple([repository, revision, identity.policy, identity.key]))}` as RecordId;
  }
  public static association(kind: string, sourceId: string, targetId: string): AssociationId {
    return `urn:narys:sir:association:${CanonicalJson.sha(CanonicalJson.tuple([kind, sourceId, targetId]))}` as AssociationId;
  }
  public static snapshot(body: Omit<Snapshot, 'snapshotId'>): SnapshotId {
    return `urn:narys:sir:snapshot:${CanonicalJson.sha(CanonicalJson.encode(body))}` as SnapshotId;
  }
  public static revisionKey(repository: string, revision: string): IdentityKey {
    return { policy: 'revision', key: CanonicalJson.tuple([repository, revision]) };
  }
  public static sourceModuleKey(path: string): IdentityKey {
    return { policy: 'source-declaration', key: CanonicalJson.tuple(['module', path]) };
  }
  public static spanKey(
    sourceRepository: string,
    sourceRevision: string,
    path: string,
    start: number,
    end: number,
    granularity: string,
  ): IdentityKey {
    return {
      policy: 'source-span',
      key: CanonicalJson.tuple([sourceRepository, sourceRevision, path, start, end, granularity]),
    };
  }
}

/** Read only from the requested immutable repository revision, never the live working tree. */
export interface SourceReader {
  read(repository: string, revision: string, path: string): Uint8Array | undefined;
}
/** One cache per validation invocation; never share cached bytes across snapshots. */
export class PinnedSourceCache {
  readonly #files = new Map<string, PreparedSource | undefined>();
  readonly #reader: SourceReader;
  readonly #repository: string;
  readonly #revision: string;
  public constructor(reader: SourceReader, repository: string, revision: string) {
    this.#reader = reader;
    this.#repository = repository;
    this.#revision = revision;
  }
  public file(path: string): PreparedSource | undefined {
    if (!SourceCoordinates.validPath(path)) return undefined;
    if (!this.#files.has(path)) {
      const bytes = this.#reader.read(this.#repository, this.#revision, path);
      this.#files.set(
        path,
        bytes === undefined ? undefined : new PreparedSource(Uint8Array.from(bytes)),
      );
    }
    return this.#files.get(path);
  }
}
export interface SpanRange {
  readonly startByte: number;
  readonly endByteExclusive: number;
  readonly fileSha256: string;
}

/** One-based inclusive lines/columns; columns count Unicode scalar values, not UTF-16 code units. */
export class SourceCoordinates {
  public static validPath(path: string): boolean {
    return (
      !path.startsWith('/') &&
      !/^[A-Za-z]:/.test(path) &&
      !path.includes('\\') &&
      !path.split('/').some((s) => s === '' || s === '.' || s === '..') &&
      !path.includes('\u0000')
    );
  }
  public static range(
    bytes: Uint8Array,
    startLine: number,
    endLine: number,
    startColumn?: number,
    endColumn?: number,
  ): SpanRange {
    return new PreparedSource(bytes).range(startLine, endLine, startColumn, endColumn);
  }
}

/** A verified immutable file value; decode, hash and index line starts once. */
export class PreparedSource {
  readonly #lines: readonly string[];
  readonly #offsets: readonly number[];
  readonly #digest: string;
  public constructor(bytes: Uint8Array) {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const lines: string[] = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (text.endsWith('\n') || text.length === 0) lines.push('');
    const offsets: number[] = [0];
    for (const line of lines) offsets.push(offsets.at(-1)! + Buffer.byteLength(line, 'utf8'));
    this.#lines = lines;
    this.#offsets = offsets;
    this.#digest = CanonicalJson.sha(bytes);
  }
  public range(
    startLine: number,
    endLine: number,
    startColumn?: number,
    endColumn?: number,
  ): SpanRange {
    const lines = this.#lines;
    if (
      !Number.isSafeInteger(startLine) ||
      !Number.isSafeInteger(endLine) ||
      startLine < 1 ||
      endLine < startLine ||
      endLine > lines.length
    )
      throw Error('Invalid source line interval');
    const offset = (line: number) => this.#offsets[line - 1]!;
    let startByte = offset(startLine);
    let endByteExclusive = this.#offsets[endLine]!;
    if ((startColumn === undefined) !== (endColumn === undefined))
      throw Error('Supply both columns or neither');
    if (startColumn !== undefined && endColumn !== undefined) {
      const startChars = [...lines[startLine - 1]!.replace(/\r?\n$/, '')];
      const endChars = [...lines[endLine - 1]!.replace(/\r?\n$/, '')];
      if (
        !Number.isSafeInteger(startColumn) ||
        !Number.isSafeInteger(endColumn) ||
        startColumn < 1 ||
        endColumn < 1 ||
        startColumn > startChars.length ||
        endColumn > endChars.length ||
        (startLine === endLine && endColumn < startColumn)
      )
        throw Error('Invalid source column interval');
      startByte += Buffer.byteLength(startChars.slice(0, startColumn - 1).join(''), 'utf8');
      endByteExclusive =
        offset(endLine) + Buffer.byteLength(endChars.slice(0, endColumn).join(''), 'utf8');
    }
    if (endByteExclusive <= startByte) throw Error('Empty source interval');
    return { startByte, endByteExclusive, fileSha256: this.#digest };
  }
}
