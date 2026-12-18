import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';
import type {
  AssociationId,
  IdentityKey,
  RecordId,
  RecordKind,
  Sha256,
  SnapshotId,
} from '@narys/semantic-model';

/** A private root over v1 content and bindings. It cannot address a published snapshot. */
export type AssemblyId = `urn:narys:sir:assembly:v1:${string}`;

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
    return `urn:narys:sir:snapshot:${CanonicalIdentity.#digest(body, '')}` as SnapshotId;
  }

  /** Domain separation prevents a content digest from being interpreted as a complete root. */
  public static assemblyId(manifest: unknown): AssemblyId {
    return `urn:narys:sir:assembly:v1:${CanonicalIdentity.#digest(manifest, 'narys:sir:assembly:v1\0')}`;
  }

  public static decodeAssemblyId(value: string): AssemblyId {
    if (!/^urn:narys:sir:assembly:v1:[a-f0-9]{64}$/.test(value))
      throw new TypeError('Invalid or unsupported SIR assembly identity');
    return value as AssemblyId;
  }

  static #digest(body: unknown, domain: string): string {
    const hash = createHash('sha256').update(domain);
    CanonicalIdentity.#write(body, 'set', (fragment) => {
      hash.update(fragment);
    });
    return hash.digest('hex');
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

  static #freezeField(parent: object, key: string | number): void {
    const field = Object.getOwnPropertyDescriptor(parent, key);
    if (!field?.enumerable || !('value' in field))
      throw new TypeError('Canonical JSON requires data properties');
    this.freeze(field.value);
  }

  /** Freezes a canonical JSON tree in place before sharing it. */
  public static freeze<Value>(value: Value): Value {
    if (typeof value !== 'object' || value === null) return value;
    // A frozen parent makes no guarantee about descendants. Visit shared subtrees too,
    // without allocating a second array of every assertion in the snapshot.
    if (isProxy(value)) throw new TypeError('Canonical JSON requires ordinary data');
    Object.freeze(value);
    if (Array.isArray(value)) {
      // Only length and the dense indices may be present. In particular iteration
      // must see the same evidence as indexing and canonical serialization.
      if (
        Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1
      )
        throw new TypeError('Canonical JSON requires plain arrays');
      for (let i = 0; i < value.length; i++) this.#freezeField(value, i);
    } else {
      // The RDF mapper reads own descriptors. Hidden or inherited state must
      // never influence a plan whose key is the enumerable JSON content.
      const prototype: unknown = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null)
        throw new TypeError('Canonical JSON requires plain objects');
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string') throw new TypeError('Canonical JSON requires string keys');
        this.#freezeField(value, key);
      }
    }
    return value;
  }

  /** Sort a large set by complete first-field prefixes before serializing each smaller run.
   * Including the delimiter makes the prefixes unambiguous even for numbers and singleton objects.
   */
  static *#ordered(values: readonly unknown[]): Generator<string> {
    if (values.length < 16_384) {
      yield* values.map((member) => this.serialize(member)).sort();
      return;
    }
    const buckets = new Map<string, unknown[]>();
    for (const value of values) {
      let prefix: string;
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const keys = Object.keys(value).sort();
        const key = keys[0];
        prefix =
          key === undefined
            ? '{}'
            : '{' +
              JSON.stringify(key) +
              ':' +
              this.serialize(Object.getOwnPropertyDescriptor(value, key)?.value) +
              (keys.length === 1 ? '}' : ',');
      } else {
        // Other JSON values need full ordering (for example 10 versus 100).
        prefix = this.serialize(value);
      }
      const bucket = buckets.get(prefix) ?? [];
      bucket.push(value);
      buckets.set(prefix, bucket);
    }
    for (const prefix of [...buckets.keys()].sort()) {
      const members = buckets.get(prefix);
      if (members === undefined) continue;
      buckets.delete(prefix);
      if (members.length === 1) yield this.serialize(members[0]);
      else yield* members.map((member) => this.serialize(member)).sort();
    }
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
      // Single supports and evidence sets have only one possible ordering. Stream them
      // directly rather than allocating and sorting a temporary array for each fact.
      if (value.length === 1) {
        CanonicalIdentity.#write(value[0], order, append);
      } else if (order === 'set' && value.length > 1) {
        let first = true;
        for (const member of this.#ordered(value)) {
          if (!first) append(',');
          first = false;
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
      const keys = Object.keys(value);
      if (order !== 'document') keys.sort();
      append('{');
      let first = true;
      for (const key of keys) {
        if (!first) append(',');
        first = false;
        append(JSON.stringify(key) + ':');
        CanonicalIdentity.#write((value as Record<string, unknown>)[key], order, append);
      }
      append('}');
      return;
    }
    throw new TypeError('Canonical SIR requires JSON values and safe integers');
  }
}
