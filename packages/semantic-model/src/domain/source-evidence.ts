import { CanonicalIdentity, type SourceOrigin } from './canonical-identity';

/** Reads bytes only from pre-acquired and immutable repository or dependency origins. */
export interface PinnedSourceReader {
  /** Returns the authorized file bytes, or undefined when those bytes are unavailable. */
  read(origin: SourceOrigin, path: string): Uint8Array | undefined;
}

/** One-based inclusive lines and Unicode scalar columns in the original UTF-8 bytes. */
export interface EvidenceCoordinates {
  readonly startLine: number;
  readonly endLine: number;
  readonly startColumn?: number;
  readonly endColumn?: number;
}

/** Evidence whose exact file identity and half-open byte interval are known. */
export interface EvidenceSpan extends EvidenceCoordinates {
  readonly path: string;
  readonly fileSha256: string;
  readonly startByte: number;
  readonly endByteExclusive: number;
}

/** A checked byte interval retained with the immutable file and origin that established it. */
export interface RetainedSourceExcerpt {
  readonly origin: SourceOrigin;
  readonly span: EvidenceSpan;
  readonly bytes: Uint8Array;
  readonly excerptSha256: string;
}

/** Differentiates missing, unauthorized and invalid evidence when admission fails. */
export const EvidenceIssue = Object.freeze({
  UnauthorizedOrigin: 'unauthorized-origin',
  InvalidPath: 'invalid-path',
  Unavailable: 'source-unavailable',
  InvalidEncoding: 'invalid-utf8',
  DigestMismatch: 'digest-mismatch',
  InvalidRange: 'invalid-range',
} as const);
export type EvidenceIssue = (typeof EvidenceIssue)[keyof typeof EvidenceIssue];

/** A source trust or integrity check failed. */
export class EvidenceVerificationError extends Error {
  public constructor(
    readonly issue: EvidenceIssue,
    options?: ErrorOptions,
  ) {
    super(`Source evidence verification failed (${issue})`, options);
    this.name = 'EvidenceVerificationError';
  }
}

/** The source origins already authorized by the trusted acquisition manifest. */
export class EvidenceRevisions {
  readonly #origins: ReadonlyMap<string, SourceOrigin>;

  private constructor(origins: ReadonlyMap<string, SourceOrigin>) {
    this.#origins = origins;
  }

  /** Binds the primary revision and any independently acquired dependencies. */
  public static create(
    primary: SourceOrigin,
    dependencies: readonly SourceOrigin[],
  ): EvidenceRevisions {
    const origins = new Map<string, SourceOrigin>();
    for (const origin of [primary, ...dependencies]) {
      if (origin.repository.length === 0 || origin.revision.length === 0) {
        throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
      }
      origins.set(CanonicalIdentity.revisionKey(origin).key, Object.freeze({ ...origin }));
    }
    return new EvidenceRevisions(origins);
  }

  /** Resolves a requested origin using the trusted, immutable values from acquisition. */
  public authorize(requested: SourceOrigin): SourceOrigin {
    const origin = this.#origins.get(CanonicalIdentity.revisionKey(requested).key);
    if (origin === undefined) throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
    return origin;
  }
}

interface SourceLine {
  readonly text: string;
  readonly offset: number;
}

class PinnedFile {
  readonly #digest: string;
  readonly #lines: readonly SourceLine[];
  readonly #bytes: Uint8Array;

  public constructor(bytes: Uint8Array) {
    this.#bytes = bytes;

    this.#digest = CanonicalIdentity.sha256(bytes);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch (cause) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidEncoding, { cause });
    }
    const lines: string[] = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (text.endsWith('\n') || text.length === 0) lines.push('');
    let offset = 0;
    this.#lines = lines.map((line) => {
      const start = offset;
      offset += Buffer.byteLength(line, 'utf8');
      return { text: line, offset: start };
    });
  }

  public excerpt(span: EvidenceSpan): string {
    if (span.fileSha256 !== this.#digest) {
      throw new EvidenceVerificationError(EvidenceIssue.DigestMismatch);
    }
    const { startByte, endByteExclusive } = this.locate(span.path, span);
    if (span.startByte !== startByte || span.endByteExclusive !== endByteExclusive) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      this.#bytes.subarray(startByte, endByteExclusive),
    );
  }

  public locate(path: string, coordinates: EvidenceCoordinates): EvidenceSpan {
    const { startLine: startNumber, endLine: endNumber, startColumn, endColumn } = coordinates;
    const startLine = this.#lines[startNumber - 1];
    const endLine = this.#lines[endNumber - 1];
    if (startLine === undefined || endLine === undefined || endNumber < startNumber) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    let start = startLine.offset;
    let end = endLine.offset + Buffer.byteLength(endLine.text, 'utf8');
    if (startColumn !== undefined && endColumn !== undefined) {
      start += this.#columnOffset(startLine.text, startColumn, false);
      end = endLine.offset + this.#columnOffset(endLine.text, endColumn, true);
    } else if (startColumn !== undefined || endColumn !== undefined) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    if (start >= end) throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    return {
      startLine: startNumber,
      endLine: endNumber,
      ...(startColumn === undefined ? {} : { startColumn }),
      ...(endColumn === undefined ? {} : { endColumn }),
      path,
      fileSha256: this.#digest,
      startByte: start,
      endByteExclusive: end,
    };
  }

  #columnOffset(text: string, column: number, inclusive: boolean): number {
    if (!Number.isSafeInteger(column) || column < 1) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    const content = text.replace(/\r?\n$/, '');
    let scalarIndex = 0;
    let offset = 0;
    for (const scalar of content) {
      scalarIndex++;
      const width = Buffer.byteLength(scalar, 'utf8');
      if (scalarIndex === column) return inclusive ? offset + width : offset;
      offset += width;
    }
    throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
  }
}

/** Verifies and reads exact source from the authorized origin of a canonical evidence span. */
export class PinnedEvidence {
  readonly #files: Map<string, PinnedFile> = new Map<string, PinnedFile>();
  readonly #revisions: EvidenceRevisions;
  readonly #source: PinnedSourceReader;
  readonly #retained:
    ((origin: SourceOrigin, span: EvidenceSpan) => RetainedSourceExcerpt | undefined) | undefined;

  public constructor(
    revisions: EvidenceRevisions,
    source: PinnedSourceReader,
    retained?: (origin: SourceOrigin, span: EvidenceSpan) => RetainedSourceExcerpt | undefined,
  ) {
    this.#revisions = revisions;
    this.#source = source;
    this.#retained = retained;
  }

  /** Verifies the pinned origin before a caller can disclose its identity or locations. */
  public authorizeOrigin(origin: SourceOrigin): void {
    this.#revisions.authorize(origin);
  }

  /** Checks the full file digest and exact UTF-8 byte interval before returning source. */
  public verify(requestedOrigin: SourceOrigin, span: EvidenceSpan): string {
    const origin = this.#revisions.authorize(requestedOrigin);
    PinnedEvidence.assertPath(span.path);
    const excerpt = this.#retained?.(origin, span);
    if (excerpt !== undefined) return this.#verifyRetained(origin, span, excerpt);
    return this.#pinnedFile(requestedOrigin, span.path).excerpt(span);
  }

  #verifyRetained(
    origin: SourceOrigin,
    span: EvidenceSpan,
    excerpt: RetainedSourceExcerpt,
  ): string {
    const { span: retained, bytes } = excerpt;
    if (
      excerpt.origin.repository !== origin.repository ||
      excerpt.origin.revision !== origin.revision ||
      retained.path !== span.path ||
      retained.fileSha256 !== span.fileSha256 ||
      retained.startByte !== span.startByte ||
      retained.endByteExclusive !== span.endByteExclusive ||
      retained.startLine !== span.startLine ||
      retained.endLine !== span.endLine ||
      retained.startColumn !== span.startColumn ||
      retained.endColumn !== span.endColumn ||
      bytes.byteLength !== span.endByteExclusive - span.startByte ||
      CanonicalIdentity.sha256(bytes) !== excerpt.excerptSha256
    )
      throw new EvidenceVerificationError(EvidenceIssue.DigestMismatch);
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch (cause) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidEncoding, { cause });
    }
  }

  /** Computes exact coordinates from the already authorized source rather than a producer digest. */
  public locate(
    requestedOrigin: SourceOrigin,
    path: string,
    coordinates: EvidenceCoordinates,
  ): EvidenceSpan {
    return this.#pinnedFile(requestedOrigin, path).locate(path, coordinates);
  }

  #pinnedFile(requestedOrigin: SourceOrigin, path: string): PinnedFile {
    const origin = this.#revisions.authorize(requestedOrigin);
    PinnedEvidence.assertPath(path);
    const key = CanonicalIdentity.tuple([origin.repository, origin.revision, path]);
    let file = this.#files.get(key);
    if (file === undefined) {
      const bytes = this.#source.read(origin, path);
      if (bytes === undefined) throw new EvidenceVerificationError(EvidenceIssue.Unavailable);
      file = new PinnedFile(Uint8Array.from(bytes));
      this.#files.set(key, file);
    }
    return file;
  }

  /** Rejects paths that would escape a pinned source origin or lose their canonical spelling. */
  public static assertPath(path: string): void {
    if (
      /^[a-z]:/iu.test(path) ||
      path.includes('\\') ||
      path.includes('\0') ||
      path.split('/').some((part) => part === '' || part === '.' || part === '..')
    ) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidPath);
    }
  }
}
