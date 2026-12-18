import type { ValidateFunction } from 'ajv';
import type Ajv2020 from 'ajv/dist/2020.js';
import type { Snapshot } from '@narys/semantic-model';
import schema from '@narys/semantic-model/snapshot.schema.json' with { type: 'json' };
import { SirDraft } from '../../domain/sir-draft';
import { JsonSchemaUniqueItems } from '@narys/semantic-model/infrastructure/serialization/json-schema-unique-items';
import {
  SirSchemaError,
  SirSnapshotSchema,
} from '@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema';

/** Adds native producer validation without loading assembly code into wire readers. */
export class SirDraftSchema extends SirSnapshotSchema {
  #native?: DraftValidator;

  /** Only a finalized draft has deeply immutable JSON. Never memoize a wire payload. */
  public validateDraft(draft: SirDraft) {
    if (!SirDraft.checked(draft)) throw new SirSchemaError([]);
    this.#native ??= new DraftValidator(this.ajv);
    return this.#native.check(draft.candidate());
  }
}

/** Specialize only the internal validation plan. Ajv checks the original fragments on every miss. */
class DraftValidator {
  readonly #validate: ValidateFunction<Snapshot>;
  readonly #terms = new WeakMap<object, { accepted: boolean }>();
  #pass = { accepted: false };
  #stats = { checkedTerms: 0, repeatedTerms: 0, reusedTerms: 0, repeatedSupports: 0 };
  #lastSupports: unknown;
  #lastSubject: unknown;

  public constructor(ajv: Ajv2020) {
    const install = (
      name: string,
      field: string,
      check: (v: unknown, validate: ValidateFunction) => boolean,
    ) => {
      const validator = ajv.getSchema(`${schema.$id}#/$defs/FactProvenance/properties/${field}`);
      if (!validator) throw new SirSchemaError([]);
      ajv.addKeyword({
        keyword: name,
        errors: false,
        schema: false,
        validate: (v: unknown) => check(v, validator),
      });
      return { [name]: true };
    };
    const predicates = new Set<string>();
    const properties = {
      ...schema.$defs.FactProvenance.properties,
      subjectId: install('sirSubject', 'subjectId', (v, validate) => {
        if (typeof v === 'string' && v === this.#lastSubject) return true;
        if (!validate(v)) return false;
        this.#lastSubject = v;
        return true;
      }),
      predicateIri: install('sirPredicate', 'predicateIri', (v, validate) => {
        if (typeof v !== 'string') return false;
        if (predicates.has(v)) return true;
        if (!validate(v)) return false;
        predicates.add(v);
        return true;
      }),
      supports: install('sirSupportGroup', 'supports', (v, validate) => {
        if (v !== undefined && v === this.#lastSupports) {
          this.#stats.repeatedSupports++;
          return true;
        }
        if (!validate(v)) return false;
        this.#lastSupports = v;
        return true;
      }),
      object: install('sirTerm', 'object', (v, validate) => {
        if (typeof v !== 'object' || v === null) return false;
        const prior = this.#terms.get(v);
        if (prior === this.#pass) this.#stats.repeatedTerms++;
        else if (prior?.accepted) this.#stats.reusedTerms++;
        else {
          if (!validate(v)) return false;
          this.#stats.checkedTerms++;
          this.#terms.set(v, this.#pass);
        }
        return true;
      }),
    };
    const defs = schema.$defs;
    const envelope = defs.Snapshot.properties;
    const provenance = envelope.provenance.properties;
    ajv.addKeyword({
      keyword: 'sirUniqueFacts',
      type: 'array',
      schema: false,
      errors: false,
      validate: (value: Snapshot['provenance']['facts']) =>
        JsonSchemaUniqueItems.uniqueFacts(value),
    });
    const facts = { ...provenance.facts, uniqueItems: false, sirUniqueFacts: true };
    // Ajv verifies disjoint required kind constants before compiling either discriminator.
    const dispatch = { type: 'object', discriminator: { propertyName: 'kind' } };
    this.#validate = ajv.compile<Snapshot>({
      ...schema,
      $id: schema.$id + ':native-validation-v1',
      $defs: {
        ...defs,
        Snapshot: {
          ...defs.Snapshot,
          properties: {
            ...envelope,
            provenance: { ...envelope.provenance, properties: { ...provenance, facts } },
          },
        },
        SirRecord: { ...defs.SirRecord, ...dispatch },
        Association: { ...defs.Association, ...dispatch },
        FactProvenance: { ...defs.FactProvenance, properties },
      },
    });
  }

  public check(snapshot: Snapshot) {
    this.#pass = { accepted: false };
    this.#stats = { checkedTerms: 0, repeatedTerms: 0, reusedTerms: 0, repeatedSupports: 0 };
    try {
      if (!this.#validate(snapshot)) throw new SirSchemaError(this.#validate.errors ?? []);
      this.#pass.accepted = true;
      return this.#stats;
    } finally {
      this.#lastSubject = undefined;
      this.#lastSupports = undefined;
    }
  }
}
