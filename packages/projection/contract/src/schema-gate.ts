import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
import type { ProjectionRequest, ProjectionScene } from '../generated/model.ts';
import requestSchema from '../generated/projection-request.schema.json' with { type: 'json' };
import sceneSchema from '../generated/projection-scene.schema.json' with { type: 'json' };
import type { ProjectionSchemaGate, Violation } from './reference.ts';
import { WireDocument } from './wire-document.ts';

/** Validates exact published projection wire types without coercion or defaults. */
export class Draft202012SchemaGate implements ProjectionSchemaGate {
  readonly #request: ValidateFunction<ProjectionRequest>;
  readonly #scene: ValidateFunction<ProjectionScene>;

  public constructor() {
    const ajv = new Ajv2020({ strict: true, allErrors: false, validateSchema: true });
    this.#request = ajv.compile<ProjectionRequest>(requestSchema);
    this.#scene = ajv.compile<ProjectionScene>(sceneSchema);
  }

  public validateRequest(value: unknown): readonly Violation[] {
    return this.#validate(this.#request, value);
  }

  public validateScene(value: unknown): readonly Violation[] {
    return this.#validate(this.#scene, value);
  }

  /** Decodes a published scene for a fixture consumer. */
  public readScene(value: unknown): ProjectionScene {
    return WireDocument.read(
      this.#scene,
      value,
      (path) => new TypeError(`Invalid published projection scene at ${path || '/'}`),
    );
  }

  #validate(check: ValidateFunction, value: unknown): readonly Violation[] {
    if (check(value)) return [];
    return (check.errors ?? []).map((error) => ({
      code: `schema.${error.keyword}`,
      subject: error.instancePath || '/',
      detail: error.message ?? 'Schema violation',
    }));
  }
}
