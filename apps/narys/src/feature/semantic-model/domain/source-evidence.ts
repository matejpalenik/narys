import { CanonicalIdentity, type SourceOrigin } from './canonical-identity';

/** Reads bytes only from pre-acquired and immutable repository or dependency origins. */
export interface PinnedSourceReader {
  /** Returns the authorized file bytes, or undefined when those bytes are unavailable. */
  read(origin: SourceOrigin, path: string): Uint8Array | undefined;
}

/** Evidence coordinates use one-based inclusive lines and Unicode scalar columns. */
export interface EvidenceSpan {
  readonly path: string;
  readonly fileSha256: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly startColumn?: number;
  readonly endColumn?: number;
  readonly startByte: number;
  readonly endByteExclusive: number;
}

/** Differentiates missing, unauthorized and invalid evidence when admission fails. */
export enum EvidenceIssue {
  UnauthorizedOrigin = 'unauthorized-origin',
  InvalidPath = 'invalid-path',
  Unavailable = 'source-unavailable',
  InvalidEncoding = 'invalid-utf8',
  DigestMismatch = 'digest-mismatch',
  InvalidRange = 'invalid-range',
}

/** A source trust or integrity check failed. */
export class EvidenceVerificationError extends Error {
  constructor(
    readonly issue: EvidenceIssue,
    options?: ErrorOptions,
  ) {
    super(`Source evidence verification failed (${issue})`, options);
    this.name = 'EvidenceVerificationError';
  }
}

/** The source origins already authorized by the trusted acquisition manifest. */
export class EvidenceRevisions {
  private constructor(private readonly origins: ReadonlyMap<string, SourceOrigin>) {}

  /** Binds the primary revision and any independently acquired dependencies. */
  static create(primary: SourceOrigin, dependencies: readonly SourceOrigin[]): EvidenceRevisions {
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
  authorize(requested: SourceOrigin): SourceOrigin {
    const origin = this.origins.get(CanonicalIdentity.revisionKey(requested).key);
    if (origin === undefined) throw new EvidenceVerificationError(EvidenceIssue.UnauthorizedOrigin);
    return origin;
  }
}

interface SourceLine {
  readonly text: string;
  readonly offset: number;
}

class PinnedFile {
  private readonly digest: string;
  private readonly lines: readonly SourceLine[];

  constructor(private readonly bytes: Uint8Array) {
    this.digest = CanonicalIdentity.sha256(bytes);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch (cause) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidEncoding, { cause });
    }
    const lines: string[] = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    if (text.endsWith('\n') || text.length === 0) lines.push('');
    let offset = 0;
    this.lines = lines.map((line) => {
      const start = offset;
      offset += Buffer.byteLength(line, 'utf8');
      return { text: line, offset: start };
    });
  }

  excerpt(span: EvidenceSpan): string {
    if (span.fileSha256 !== this.digest) {
      throw new EvidenceVerificationError(EvidenceIssue.DigestMismatch);
    }
    const startLine = this.lines[span.startLine - 1];
    const endLine = this.lines[span.endLine - 1];
    if (startLine === undefined || endLine === undefined || span.endLine < span.startLine) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    let start = startLine.offset;
    let end = endLine.offset + Buffer.byteLength(endLine.text, 'utf8');
    const { startColumn, endColumn } = span;
    if (startColumn !== undefined && endColumn !== undefined) {
      start += this.columnOffset(startLine.text, startColumn, false);
      end = endLine.offset + this.columnOffset(endLine.text, endColumn, true);
    } else if (startColumn !== undefined || endColumn !== undefined) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    if (start >= end || span.startByte !== start || span.endByteExclusive !== end) {
      throw new EvidenceVerificationError(EvidenceIssue.InvalidRange);
    }
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      this.bytes.subarray(start, end),
    );
  }

  private columnOffset(text: string, column: number, inclusive: boolean): number {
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
  private readonly files = new Map<string, PinnedFile>();

  constructor(
    private readonly revisions: EvidenceRevisions,
    private readonly source: PinnedSourceReader,
  ) {}

  /** Verifies the pinned origin before a caller can disclose its identity or locations. */
  authorizeOrigin(origin: SourceOrigin): void {
    this.revisions.authorize(origin);
  }

  /** Checks the full file digest and exact UTF-8 byte interval before returning source. */
  verify(requestedOrigin: SourceOrigin, span: EvidenceSpan): string {
    const origin = this.revisions.authorize(requestedOrigin);
    PinnedEvidence.assertPath(span.path);
    const key = CanonicalIdentity.tuple([origin.repository, origin.revision, span.path]);
    let file = this.files.get(key);
    if (file === undefined) {
      const bytes = this.source.read(origin, span.path);
      if (bytes === undefined) throw new EvidenceVerificationError(EvidenceIssue.Unavailable);
      file = new PinnedFile(Uint8Array.from(bytes));
      this.files.set(key, file);
    }
    return file.excerpt(span);
  }

  /** Rejects paths that would escape a pinned source origin or lose their canonical spelling. */
  static assertPath(path: string): void {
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
