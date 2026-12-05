import type { ErrorObject } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import type { FactProposalBatch, FactTaskGrant } from '../../domain/fact-proposals';
import mapping from '../../domain/generated/admission-mapping.json';

type JsonSchema = Readonly<Record<string, unknown>>;

/** The submitted evidence and proposal content do not match the caller's task grant. */
export class FactProposalError extends Error {
  constructor(readonly violations: readonly ErrorObject[]) {
    super('Invalid semantic fact-proposal artifact');
    this.name = 'FactProposalError';
  }
}

/** Compiles one closed draft.3-compatible schema for an exact trusted task grant. */
export class SirFactProposalSchema {
  private readonly coreRules = new Map(mapping.fields.map((field) => [field.predicate, field]));
  private readonly extensionRules = new Map(
    mapping.extensions.map((field) => [field.predicate, field]),
  );

  /** Validates an entire artifact without arbitrary proposal, handle or evidence counts. */
  decode(task: FactTaskGrant, artifact: unknown): FactProposalBatch {
    const ajv = new Ajv2020({ strict: true, ownProperties: true });
    const validate = ajv.compile<FactProposalBatch>(this.schema(task));
    if (!validate(artifact)) throw new FactProposalError(validate.errors ?? []);
    return artifact;
  }

  /** Generates a closed schema with exact permitted identity, evidence and predicate choices. */
  schema(task: FactTaskGrant): JsonSchema {
    const subjects = [...task.subjects, ...task.slots.map((slot) => slot.handle)];
    const handles = [...subjects, ...task.evidence, ...task.contexts];
    if (
      new Set(handles).size !== handles.length ||
      task.evidence.length === 0 ||
      subjects.length === 0 ||
      [task.taskId, ...handles].some((value) => !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value))
    ) {
      throw new FactProposalError([]);
    }
    const subjectHandle = { $ref: '#/$defs/subject' };
    const support = {
      evidenceHandles: {
        type: 'array',
        items: { $ref: '#/$defs/evidence' },
        uniqueItems: true,
        minItems: 1,
      },
      contextHandle: { $ref: '#/$defs/context' },
    };
    const variant = (kind: string, fields: Readonly<Record<string, JsonSchema>>): JsonSchema =>
      this.object({ kind: { const: kind }, ...fields, ...support });
    const variants: JsonSchema[] = [
      variant('withhold', { subjectHandle, reason: { type: 'string', pattern: '\\S' } }),
    ];
    for (const slot of task.slots) {
      if (
        !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(slot.anchor) ||
        slot.kinds.length === 0 ||
        slot.kinds.some(
          (kind) => kind === 'SourceRevision' || kind === 'SourceSpan' || kind === 'EffectClaim',
        )
      ) {
        throw new FactProposalError([]);
      }
    }
    if (task.slots.length > 0)
      variants.push({
        allOf: [
          variant('proposeRecord', {
            handle: { type: 'string' },
            recordKind: { type: 'string' },
            anchorHandle: { type: 'string' },
          }),
          this.slotDecision(task.slots),
        ],
      });
    if (task.facets.length > 0)
      variants.push(variant('attachFacet', { subjectHandle, facetKind: this.oneOf(task.facets) }));
    if (task.associations.length > 0)
      variants.push(
        variant('assertAssociation', {
          associationKind: this.oneOf(task.associations),
          sourceHandle: subjectHandle,
          targetHandle: subjectHandle,
        }),
      );
    for (const { iri, type } of task.literals) {
      const rule = this.coreRules.get(iri) ?? this.extensionRules.get(iri);
      if (rule?.datatype !== `http://www.w3.org/2001/XMLSchema#${type}`)
        throw new FactProposalError([]);
      const value =
        type === 'integer'
          ? { type, minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER }
          : { type };
      variants.push(
        variant('assertLiteral', { subjectHandle, predicateIri: { const: iri }, value }),
      );
    }
    for (const { iri, targets } of task.references) {
      const rule = this.coreRules.get(iri) ?? this.extensionRules.get(iri);
      if (
        rule?.datatype !== null ||
        targets.some((handle) => !subjects.includes(handle) && !task.evidence.includes(handle))
      )
        throw new FactProposalError([]);
      variants.push(
        variant('assertReference', {
          subjectHandle,
          predicateIri: { const: iri },
          targetHandle: this.oneOf(targets),
        }),
      );
    }
    for (const { iri, values } of task.vocabulary) {
      if (this.coreRules.get(iri)?.vocabulary !== true) throw new FactProposalError([]);
      variants.push(
        variant('assertVocabulary', {
          subjectHandle,
          predicateIri: { const: iri },
          valueIri: this.oneOf(values),
        }),
      );
    }
    return {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: {
        subject: this.oneOf(subjects),
        evidence: this.oneOf(task.evidence),
        context:
          task.contexts.length === 0
            ? { type: 'null' }
            : { anyOf: [this.oneOf(task.contexts), { type: 'null' }] },
      },
      ...this.object({
        taskId: { const: task.taskId },
        proposals: { type: 'array', items: { anyOf: variants }, uniqueItems: true },
      }),
    };
  }

  private slotDecision(slots: FactTaskGrant['slots']): JsonSchema {
    const [slot] = slots;
    if (slot === undefined) throw new FactProposalError([]);
    if (slots.length === 1)
      return {
        type: 'object',
        properties: {
          handle: { const: slot.handle },
          recordKind: this.oneOf(slot.kinds),
          anchorHandle: { const: slot.anchor },
        },
      };
    // A flat alternative for every slot multiplies support schema size and compiler stack depth.
    // Split only on the trusted handle, with the exact grant still checked at each leaf.
    const middle = Math.floor(slots.length / 2);
    const left = slots.slice(0, middle);
    return {
      type: 'object',
      if: { properties: { handle: this.oneOf(left.map(({ handle }) => handle)) } },
      then: this.slotDecision(left),
      else: this.slotDecision(slots.slice(middle)),
    };
  }

  private oneOf(values: readonly string[]): JsonSchema {
    if (values.length === 0) throw new FactProposalError([]);
    return { enum: [...new Set(values)] };
  }

  private object(properties: Readonly<Record<string, JsonSchema>>): JsonSchema {
    return {
      type: 'object',
      additionalProperties: false,
      properties,
      required: Object.keys(properties),
    };
  }
}
