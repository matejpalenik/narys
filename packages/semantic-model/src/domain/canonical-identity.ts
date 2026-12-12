import { createHash } from 'node:crypto';
import type {
  AssociationId,
  IdentityKey,
  RecordId,
  RecordKind,
  Sha256,
  SnapshotId,
} from '@narys/semantic-model';

/** A source origin identified by repository or dependency and its immutable revision. */
export interface SourceOrigin {
  readonly repository: string;
  readonly revision: string;
}

/** The origin-relative identity basis of a source span. */
export interface SpanIdentity {
  readonly path: string;
  readonly startByte: number;
  readonly endByteExclusive: number;
  readonly granularity: string;
}

/** Allocates the deterministic instance identities defined by the SIR wire contract. */
export class CanonicalIdentity {
  private constructor() {}

  /** Hashes exact content before any textual normalization. */
  public static sha256(content: string | Uint8Array): Sha256 {
    return createHash('sha256').update(content).digest('hex') as Sha256;
  }

  /** Preserves the order of discriminators within an identity key. */
  public static tuple(parts: readonly (string | number | null)[]): string {
    return JSON.stringify(parts);
  }

  /** Identifies an instance within the primary revision, independently of its classification. */
  public static recordId<Kind extends RecordKind = RecordKind>(
    primary: SourceOrigin,
    identity: IdentityKey,
  ): RecordId<Kind> {
    const basis = this.tuple([primary.repository, primary.revision, identity.policy, identity.key]);
    return `urn:narys:sir:record:${this.sha256(basis)}` as RecordId<Kind>;
  }

  /** Identifies an ordinary association by its registered kind and canonical endpoints. */
  public static associationId(kind: string, sourceId: RecordId, targetId: RecordId): AssociationId {
    return `urn:narys:sir:association:${this.sha256(this.tuple([kind, sourceId, targetId]))}` as AssociationId;
  }

  /** Identifies a complete snapshot body. Its wire arrays represent sets. */
  public static snapshotId(body: unknown): SnapshotId {
    const hash = createHash('sha256');
    CanonicalIdentity.#write(body, 'set', (fragment) => {
      hash.update(fragment);
    });
    return `urn:narys:sir:snapshot:${hash.digest('hex')}` as SnapshotId;
  }

  /** Decodes a persisted or requested snapshot identity. */
  public static decodeSnapshotId(value: string): SnapshotId {
    if (!/^urn:narys:sir:snapshot:[a-f0-9]{64}$/.test(value)) {
      throw new TypeError('Invalid canonical snapshot identity');
    }
    return value as SnapshotId;
  }

  /** Decodes a persisted canonical record identifier. */
  public static decodeRecordId(value: string): RecordId {
    if (!/^urn:narys:sir:record:[a-f0-9]{64}$/.test(value))
      throw new TypeError('Invalid canonical record identity');
    return value as RecordId;
  }

  /** Decodes a persisted SHA-256 digest. */
  public static decodeSha256(value: string): Sha256 {
    if (!/^[a-f0-9]{64}$/.test(value)) throw new TypeError('Invalid canonical SHA-256 digest');
    return value as Sha256;
  }

  /** Identifies an immutable source origin admitted to the snapshot. */
  public static revisionKey(origin: SourceOrigin): IdentityKey {
    return { policy: 'revision', key: this.tuple([origin.repository, origin.revision]) };
  }

  /** Identifies a source module by its verified path in the primary revision. */
  public static sourceModuleKey(path: string): IdentityKey {
    return { policy: 'source-declaration', key: this.tuple(['module', path]) };
  }

  /** Includes the actual origin so equal paths and offsets in dependencies cannot alias. */
  public static spanKey(origin: SourceOrigin, span: SpanIdentity): IdentityKey {
    return {
      policy: 'source-span',
      key: this.tuple([
        origin.repository,
        origin.revision,
        span.path,
        span.startByte,
        span.endByteExclusive,
        span.granularity,
      ]),
    };
  }

  /** Serializes validated SIR JSON using the contract's key and set ordering. */
  public static serialize(value: unknown, order: 'set' | 'preserve' = 'set'): string {
    const fragments: string[] = [];
    CanonicalIdentity.#write(value, order, (fragment) => fragments.push(fragment));
    return fragments.join('');
  }

  /** Encodes an existing JSON document without changing member order or joining it into one string. */
  public static jsonBytes(value: unknown): Uint8Array {
    const buffers: Buffer[] = [];
    let pending = '';
    CanonicalIdentity.#write(value, 'document', (fragment) => {
      pending += fragment;
      if (pending.length >= 65_536) {
        buffers.push(Buffer.from(pending));
        pending = '';
      }
    });
    if (pending.length > 0) buffers.push(Buffer.from(pending));
    return Buffer.concat(buffers);
  }

  /** Freezes a canonical JSON tree in place before sharing it. */
  public static freeze<Value>(value: Value): Value {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) this.freeze(child);
    }
    return value;
  }

  static #write(
    value: unknown,
    order: 'set' | 'preserve' | 'document',
    append: (fragment: string) => void,
  ): void {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
      append(JSON.stringify(value));
      return;
    }
    if (typeof value === 'number' && Number.isSafeInteger(value)) {
      append(JSON.stringify(value));
      return;
    }
    if (Array.isArray(value)) {
      append('[');
      if (order === 'set') {
        const members = value.map((member: unknown) => this.serialize(member)).sort();
        for (const [index, member] of members.entries()) {
          if (index > 0) append(',');
          append(member);
        }
      } else {
        for (const [index, member] of value.entries()) {
          if (index > 0) append(',');
          CanonicalIdentity.#write(member, order, append);
        }
      }
      append(']');
      return;
    }
    if (typeof value === 'object' && value !== null) {
      const entries: [string, unknown][] = Object.entries(value);
      if (order !== 'document')
        entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
      append('{');
      for (const [index, [key, member]] of entries.entries()) {
        if (index > 0) append(',');
        append(JSON.stringify(key) + ':');
        CanonicalIdentity.#write(member, order, append);
      }
      append('}');
      return;
    }
    throw new TypeError('Canonical SIR requires JSON values and safe integers');
  }
}
