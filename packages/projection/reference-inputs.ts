import { readFileSync } from 'node:fs';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
import requestSchema from './contract/generated/projection-request.schema.json' with { type: 'json' };
import type { PolicyPins, ProjectionReference } from './contract/src/reference.ts';
import { WireDocument } from './contract/src/wire-document.ts';
import { InspectorSchemaGate } from './inspector/src/schema-gate.ts';
import type { InspectorRequest, InspectorResponse } from './inspector/src/model.ts';

type Mapping = ConstructorParameters<typeof ProjectionReference>[1];

interface InspectionFixture {
  readonly request: InspectorRequest;
  readonly response: InspectorResponse;
}

const text = { type: 'string' };
const strings = { type: 'array', items: text };
const dictionary = { type: 'object', additionalProperties: text };

/** Checks retained reference inputs before using them as typed expectations. */
export class ReferenceInputs {
  static readonly #ajv: Ajv2020 = new Ajv2020({ strict: true });
  static readonly #policy: ValidateFunction<PolicyPins> = ReferenceInputs.#ajv.compile<PolicyPins>({
    type: 'object',
    required: ['version', 'policyDigest', 'sirSchemaVersion', 'pins'],
    properties: {
      version: requestSchema.$defs.Scope.properties.policyVersion,
      policyDigest: requestSchema.$defs.Scope.properties.policyDigest,
      sirSchemaVersion: text,
      pins: dictionary,
    },
  });
  static readonly #mapping: ValidateFunction<Mapping> = ReferenceInputs.#ajv.compile<Mapping>({
    type: 'object',
    required: [
      'version',
      'sirSchemaVersion',
      'sourcePins',
      'facets',
      'recordKinds',
      'associations',
    ],
    properties: {
      version: text,
      sirSchemaVersion: text,
      sourcePins: dictionary,
      facets: { type: 'object' },
      recordKinds: {
        type: 'object',
        additionalProperties: {
          type: 'object',
          required: ['disposition', 'rule', 'projectionKind', 'variant', 'perspectives'],
          properties: {
            disposition: text,
            rule: text,
            projectionKind: { anyOf: [text, { type: 'null' }] },
            variant: text,
            perspectives: strings,
          },
        },
      },
      associations: {
        type: 'object',
        additionalProperties: {
          type: 'object',
          required: ['disposition', 'family', 'ontologyIri', 'sourceIdKinds', 'targetIdKinds'],
          properties: {
            disposition: text,
            family: text,
            ontologyIri: text,
            sourceIdKinds: strings,
            targetIdKinds: strings,
          },
        },
      },
    },
  });
  static readonly #dictionary: ValidateFunction<Record<string, string>> =
    ReferenceInputs.#ajv.compile<Record<string, string>>(dictionary);

  private constructor() {}

  public static json(path: string | URL): unknown {
    return JSON.parse(readFileSync(path, 'utf8'));
  }

  public static policy(value: unknown): PolicyPins {
    return WireDocument.read(
      ReferenceInputs.#policy,
      value,
      () => new TypeError('Invalid reference policy pins.'),
    );
  }

  public static mapping(value: unknown): Mapping {
    return WireDocument.read(
      ReferenceInputs.#mapping,
      value,
      () => new TypeError('Invalid projection reference mapping.'),
    );
  }

  public static digests(value: unknown): Readonly<Record<string, string>> {
    return WireDocument.read(
      ReferenceInputs.#dictionary,
      value,
      () => new TypeError('Invalid reference input digests.'),
    );
  }

  public static inspections(value: unknown): Readonly<Record<string, InspectionFixture>> {
    if (!ReferenceInputs.#isObject(value)) throw TypeError('Invalid reference inspector cases.');
    const gate = new InspectorSchemaGate();
    return WireDocument.freeze(
      Object.fromEntries(
        Object.entries(value).map(([name, pair]) => {
          if (!ReferenceInputs.#isObject(pair)) throw TypeError(`Invalid inspector case ${name}.`);
          return [
            name,
            { request: gate.readRequest(pair.request), response: gate.readResponse(pair.response) },
          ];
        }),
      ),
    );
  }

  static #isObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
}
