import type { ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ProjectionRequest, ProjectionScene } from '../contract/generated/model';
import projectionRequest from '../contract/generated/projection-request.schema.json' with { type: 'json' };
import projectionScene from '../contract/generated/projection-scene.schema.json' with { type: 'json' };
import inspectorRequest from '../inspector/schemas/inspector-request.schema.json' with { type: 'json' };
import inspectorResponse from '../inspector/schemas/inspector-response.schema.json' with { type: 'json' };
import type { InspectorRequest, InspectorResponse } from '../inspector/src/model';
import { ProjectionWireError } from '../contract/src/projection-wire-error';
import { WireDocument } from '../contract/src/wire-document';

export { ProjectionWireError } from '../contract/src/projection-wire-error';

/** Applies the versioned schemas on both sides of the projection and inspection boundary. */
export class ProjectionWire {
  readonly #project: ValidateFunction<ProjectionRequest>;
  readonly #view: ValidateFunction<ProjectionScene>;
  readonly #inspect: ValidateFunction<InspectorRequest>;
  readonly #response: ValidateFunction<InspectorResponse>;

  public constructor() {
    const ajv = new Ajv2020({ strict: true, ownProperties: true });
    this.#project = ajv.compile<ProjectionRequest>(projectionRequest);
    this.#view = ajv.compile<ProjectionScene>(projectionScene);
    this.#inspect = ajv.compile<InspectorRequest>(inspectorRequest);
    this.#response = ajv.compile<InspectorResponse>(inspectorResponse);
  }

  /** Decodes a projection request from untrusted input. */
  public projectionRequest(input: unknown): ProjectionRequest {
    return this.#decode(this.#project, input, 'request');
  }

  /** Checks the scene including kind and variant pairs derived from the mapping registry. */
  public scene(input: unknown): ProjectionScene {
    return this.#decode(this.#view, input, 'response');
  }

  /** Decodes an inspector request from untrusted input. */
  public inspectorRequest(input: unknown): InspectorRequest {
    return this.#decode(this.#inspect, input, 'request');
  }

  /** Decodes a legacy inspector response. */
  public inspectionResponse(input: unknown): InspectorResponse {
    return this.#decode(this.#response, input, 'response');
  }

  /** Checks the response before source or semantic information crosses the API boundary. */
  public inspection(input: InspectorResponse): InspectorResponse {
    const copy = WireDocument.copy(input, (path) => new ProjectionWireError(path, 'response'));
    if (this.#response(copy)) return WireDocument.freeze(copy);
    if (
      input.section === 'source' &&
      input.data.status === 'verified' &&
      this.#response.errors?.some(
        ({ keyword, instancePath }) => keyword === 'maxLength' && instancePath === '/data/excerpt',
      )
    ) {
      return this.#decode(
        this.#response,
        { ...input, data: { location: input.data.location, status: 'too-large' } },
        'response',
      );
    }
    throw new ProjectionWireError(this.#response.errors?.[0]?.instancePath, 'response');
  }

  #decode<Value extends object>(
    check: ValidateFunction<Value>,
    input: unknown,
    boundary: ProjectionWireError['boundary'],
  ): Value {
    return WireDocument.read(check, input, (path) => new ProjectionWireError(path, boundary));
  }
}
