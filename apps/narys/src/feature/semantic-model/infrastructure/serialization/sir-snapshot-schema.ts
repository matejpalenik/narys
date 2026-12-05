import type { ErrorObject, ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { SirRecord, Snapshot } from '../../../../../../../docs/sir/executable/generated/model';
import schema from '../../../../../../../docs/sir/executable/generated/snapshot.schema.json';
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
  private readonly validateRecord: ValidateFunction<SirRecord>;

  constructor() {
    const ajv = new Ajv2020({ strict: true, ownProperties: true, inlineRefs: false });
    addFormats(ajv);
    JsonSchemaUniqueItems.register(ajv);
    // The generator annotates reference fields; resolving their targets requires graph admission.
    ajv.addKeyword({ keyword: 'x-sir-targetKinds', schemaType: 'array', valid: true });
    this.validate = ajv.compile<Snapshot>(schema);
    const record = ajv.getSchema<SirRecord>(`${schema.$id}#/$defs/SirRecord`);
    if (record === undefined) throw new SirSchemaError([]);
    this.validateRecord = record;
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

  /** Validates one persisted record without loading or validating the full snapshot. */
  record(document: string): SirRecord {
    return this.decodeWith(this.validateRecord, document);
  }

  private decodeWith<Value>(validate: ValidateFunction<Value>, document: string): Value {
    let decoded: unknown;
    try {
      decoded = JSON.parse(document);
    } catch (cause) {
      throw new SirSchemaError([], { cause });
    }
    if (!validate(decoded)) throw new SirSchemaError(validate.errors ?? []);
    return decoded;
  }
}
