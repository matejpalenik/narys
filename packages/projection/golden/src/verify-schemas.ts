import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
import type { ProjectionScene } from '../../contract/generated/model.ts';
import sceneSchema from '../../contract/generated/projection-scene.schema.json' with { type: 'json' };
import requestSchema from '../../contract/generated/projection-request.schema.json' with { type: 'json' };
import inspectorRequestSchema from '../../inspector/schemas/inspector-request.schema.json' with { type: 'json' };
import inspectorResponseSchema from '../../inspector/schemas/inspector-response.schema.json' with { type: 'json' };
import { ReferenceInputs } from '../../reference-inputs.ts';

type InspectionFixtures = Readonly<
  Record<string, { readonly request: unknown; readonly response: unknown }>
>;
interface Manifest {
  readonly scenes: Readonly<Record<string, { readonly file: string }>>;
  readonly inspections: InspectionFixtures;
}

const inspectionFixtures = {
  type: 'object',
  additionalProperties: {
    type: 'object',
    required: ['request', 'response'],
    properties: { request: true, response: true },
  },
};

class SchemaVerification {
  private constructor() {}

  public static run(): void {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    const manifestCheck = ajv.compile<Manifest>({
      type: 'object',
      required: ['scenes', 'inspections'],
      properties: {
        scenes: {
          type: 'object',
          additionalProperties: {
            type: 'object',
            required: ['file'],
            properties: { file: { type: 'string' } },
          },
        },
        inspections: inspectionFixtures,
      },
    });
    const casesCheck = ajv.compile<InspectionFixtures>(inspectionFixtures);
    const sceneCheck = ajv.compile<ProjectionScene>(sceneSchema);
    const requestCheck = ajv.compile(requestSchema);
    const inspectorRequest = ajv.compile(inspectorRequestSchema);
    const inspectorResponse = ajv.compile(inspectorResponseSchema);
    const manifest = ReferenceInputs.json(resolve(root, 'journey.json'));
    assert(manifestCheck(manifest), 'Invalid golden journey manifest');
    const cases = ReferenceInputs.json(resolve(root, '../inspector/fixtures/inspector-cases.json'));
    assert(casesCheck(cases), 'Invalid golden inspector cases');
    let count = 0;
    const check = (fn: ValidateFunction, value: unknown, label: string): void => {
      assert(fn(value), `${label}: ${JSON.stringify(fn.errors)}`);
      count++;
    };
    for (const [name, entry] of Object.entries(manifest.scenes)) {
      const scene = ReferenceInputs.json(resolve(root, entry.file));
      assert(sceneCheck(scene), `${name} scene: ${JSON.stringify(sceneCheck.errors)}`);
      count++;
      check(requestCheck, scene.request, `${name} request`);
    }
    for (const [name, pair] of Object.entries({ ...cases, ...manifest.inspections })) {
      check(inspectorRequest, pair.request, `${name} inspector request`);
      check(inspectorResponse, pair.response, `${name} inspector response`);
    }
    console.log(`PASS ${count} schema validations`);
  }
}
SchemaVerification.run();
