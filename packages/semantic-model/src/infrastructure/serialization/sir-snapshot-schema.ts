import type { ErrorObject, ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { Association, Context, Coverage, SirRecord, Snapshot } from '@narys/semantic-model';
import legacySchema from '@narys/semantic-model/snapshot.draft3.schema.json';
import schema from '@narys/semantic-model/snapshot.schema.json';
import { sirSchemaVersion } from '../../domain/generated/sir-pins';
import type { ReadableSirSnapshot } from '../../domain/sir-snapshot';
import { JsonSchemaUniqueItems } from './json-schema-unique-items';

/** A rejected JSON document or violation of the pinned canonical SIR schema. */
export class SirSchemaError extends Error {
  constructor(
    readonly violations: readonly ErrorObject[],
    options?: ErrorOptions,
  ) {
    super('Input does not conform to the canonical SIR snapshot schema', options);
    this.name = 'SirSchemaError';
  }
}

/** Decodes the authoritative SIR wire contract before domain admission. */
export class SirSnapshotSchema {
  private readonly validate: ValidateFunction<Snapshot>;
  private readonly documents: ReadonlyMap<string, ValidateFunction<ReadableSirSnapshot>>;
  private readonly records: ReadonlyMap<string, ValidateFunction<SirRecord>>;
  private readonly scopedAssociation: ValidateFunction<Association>;
  private readonly scopedCoverage: ValidateFunction<Coverage>;
  private readonly scopedContext: ValidateFunction<Context>;
  private readonly scopedProvenance: ValidateFunction<Snapshot['provenance']>;

  constructor() {
    const ajv = new Ajv2020({ strict: true, ownProperties: true, inlineRefs: false });
    addFormats(ajv);
    JsonSchemaUniqueItems.register(ajv);
    // The generator annotates reference fields; resolving their targets requires graph admission.
    ajv.addKeyword({ keyword: 'x-sir-targetKinds', schemaType: 'array', valid: true });
    this.validate = ajv.compile<Snapshot>(schema);
    this.scopedAssociation = this.fragment(ajv, 'Association');
    this.scopedCoverage = this.fragment(ajv, 'Coverage');
    this.scopedContext = this.fragment(ajv, 'Context');
    this.scopedProvenance = this.fragment(ajv, 'Snapshot/properties/provenance');
    const legacy = ajv.compile<ReadableSirSnapshot>(legacySchema);
    this.documents = new Map([
      [sirSchemaVersion, this.validate],
      ['0.1.0-draft.3', legacy],
    ]);
    this.records = new Map(
      [
        [sirSchemaVersion, schema.$id],
        ['0.1.0-draft.3', legacySchema.$id],
      ].map(([version, id]) => {
        const record = ajv.getSchema<SirRecord>(`${id}#/$defs/SirRecord`);
        if (record === undefined || version === undefined) throw new SirSchemaError([]);
        return [version, record];
      }),
    );
  }

  /** Returns a shape-checked payload without coercing or dropping fields. */
  decode(document: string): Snapshot {
    return this.decodeWith(this.validate, document);
  }

  /** Applies the same pinned schema to an already materialized JSON snapshot. */
  payload(value: unknown): Snapshot {
    if (!this.validate(value)) throw new SirSchemaError(this.validate.errors ?? []);
    return value;
  }

  /** Validates the exact stored payload with the contract used to seal it. */
  persisted(version: string, value: unknown): ReadableSirSnapshot {
    const validate = this.documents.get(version);
    if (validate === undefined || !validate(value))
      throw new SirSchemaError(validate?.errors ?? []);
    return value;
  }

  /** Validates one persisted record against its snapshot's release. */
  record(document: string, version: string): SirRecord {
    const validate = this.records.get(version);
    if (validate === undefined) throw new SirSchemaError([]);
    return this.decodeWith(validate, document);
  }

  /** Validates a canonical association from the supported current release. */
  association(value: unknown): Association {
    return this.checked(this.scopedAssociation, value);
  }

  /** Validates a canonical coverage entry from the supported current release. */
  coverage(value: unknown): Coverage {
    return this.checked(this.scopedCoverage, value);
  }

  /** Validates an explicitly selected canonical context from the current release. */
  context(document: string): Context {
    return this.decodeWith(this.scopedContext, document);
  }

  /** Validates the canonical provenance included by a scoped reader. */
  provenance(value: unknown): Snapshot['provenance'] {
    return this.checked(this.scopedProvenance, value);
  }

  private fragment<Value>(ajv: Ajv2020, path: string): ValidateFunction<Value> {
    const validate = ajv.getSchema<Value>(`${schema.$id}#/$defs/${path}`);
    if (validate === undefined) throw new SirSchemaError([]);
    return validate;
  }

  private checked<Value>(validate: ValidateFunction<Value>, value: unknown): Value {
    if (!validate(value)) throw new SirSchemaError(validate.errors ?? []);
    return value;
  }

  private decodeWith<Value>(validate: ValidateFunction<Value>, document: string): Value {
    let decoded: unknown;
    try {
      decoded = JSON.parse(document);
    } catch (cause) {
      throw new SirSchemaError([], { cause });
    }
    return this.checked(validate, decoded);
  }
}
