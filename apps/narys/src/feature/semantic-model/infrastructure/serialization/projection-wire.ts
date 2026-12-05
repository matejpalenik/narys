import type { ValidateFunction } from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import type {
  ProjectionRequest,
  ProjectionScene,
} from '../../../../../../../docs/design/projection/contract/generated/model';
import projectionRequest from '../../../../../../../docs/design/projection/contract/generated/projection-request.schema.json';
import projectionScene from '../../../../../../../docs/design/projection/contract/generated/projection-scene.schema.json';
import inspectorRequest from '../../../../../../../docs/design/projection/inspector/schemas/inspector-request.schema.json';
import inspectorResponse from '../../../../../../../docs/design/projection/inspector/schemas/inspector-response.schema.json';
import type {
  InspectorRequest,
  InspectorResponse,
} from '../../../../../../../docs/design/projection/inspector/src/model';

/** A request or response does not satisfy its pinned projection transport contract. */
export class ProjectionWireError extends Error {
  constructor(
    readonly field: string | undefined,
    readonly boundary: 'request' | 'response',
  ) {
    super('Value does not satisfy the pinned projection contract');
    this.name = 'ProjectionWireError';
  }
}

/** Applies the versioned schemas on both sides of the projection and inspection boundary. */
export class ProjectionWire {
  private readonly project: ValidateFunction<ProjectionRequest>;
  private readonly view: ValidateFunction<ProjectionScene>;
  private readonly inspect: ValidateFunction<InspectorRequest>;
  private readonly response: ValidateFunction<InspectorResponse>;

  constructor() {
    const ajv = new Ajv2020({ strict: true, ownProperties: true });
    this.project = ajv.compile<ProjectionRequest>(projectionRequest);
    this.view = ajv.compile<ProjectionScene>(projectionScene);
    this.inspect = ajv.compile<InspectorRequest>(inspectorRequest);
    this.response = ajv.compile<InspectorResponse>(inspectorResponse);
  }

  /** Decodes a projection request from untrusted input. */
  projectionRequest(input: unknown): ProjectionRequest {
    return this.decode(this.project, input, 'request');
  }

  /** Checks the scene including kind and variant pairs derived from the mapping registry. */
  scene(input: unknown): ProjectionScene {
    return this.decode(this.view, input, 'response');
  }

  /** Decodes an inspector request from untrusted input. */
  inspectorRequest(input: unknown): InspectorRequest {
    return this.decode(this.inspect, input, 'request');
  }

  /** Checks the response before source or semantic information crosses the API boundary. */
  inspection(input: InspectorResponse): InspectorResponse {
    const raw: unknown = input;
    if (this.response(raw)) return raw;
    if (
      input.section === 'source' &&
      input.data.status === 'verified' &&
      this.response.errors?.some(
        ({ keyword, instancePath }) => keyword === 'maxLength' && instancePath === '/data/excerpt',
      )
    ) {
      return this.decode(
        this.response,
        { ...input, data: { location: input.data.location, status: 'too-large' } },
        'response',
      );
    }
    throw new ProjectionWireError(this.response.errors?.[0]?.instancePath, 'response');
  }

  private decode<Value>(
    check: ValidateFunction<Value>,
    input: unknown,
    boundary: ProjectionWireError['boundary'],
  ): Value {
    if (!check(input)) throw new ProjectionWireError(check.errors?.[0]?.instancePath, boundary);
    return input;
  }
}
