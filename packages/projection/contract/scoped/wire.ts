import Ajv2020 from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv';
import type {
  ScopedExactScene,
  ScopedInspectorRequest,
  ScopedInspectorResponse,
  ScopedProjectionRequest,
  ScopedProjectionResult,
} from './model';
import legacyScene from '../generated/projection-scene.schema.json';
import legacyInspectorRequest from '../../inspector/schemas/inspector-request.schema.json';
import legacyInspectorResponse from '../../inspector/schemas/inspector-response.schema.json';
import schema from './generated/projection.schema.json';
import { ProjectionWireError } from '../src/projection-wire-error';

/** Decodes the scoped wire contract without accepting an original-version request or response. */
export class ScopedProjectionWire {
  private readonly decodeRequest: ValidateFunction<ScopedProjectionRequest>;
  private readonly decodeResult: ValidateFunction<ScopedProjectionResult>;
  private readonly decodeScene: ValidateFunction<ScopedExactScene>;
  private readonly decodeInspectorRequest: ValidateFunction<ScopedInspectorRequest>;
  private readonly decodeInspection: ValidateFunction<ScopedInspectorResponse>;

  constructor() {
    const ajv = new Ajv2020({ strict: true, ownProperties: true });
    ajv.addSchema(legacyScene);
    ajv.addSchema(legacyInspectorRequest);
    ajv.addSchema(legacyInspectorResponse);
    this.decodeResult = ajv.compile<ScopedProjectionResult>(schema);
    this.decodeRequest = ajv.compile<ScopedProjectionRequest>({
      $ref: `${schema.$id}#/$defs/ProjectionRequest`,
    });
    this.decodeScene = ajv.compile<ScopedExactScene>({ $ref: `${schema.$id}#/$defs/ExactScene` });
    this.decodeInspectorRequest = ajv.compile<ScopedInspectorRequest>({
      $ref: `${schema.$id}#/$defs/InspectorRequest`,
    });
    this.decodeInspection = ajv.compile<ScopedInspectorResponse>({
      $ref: `${schema.$id}#/$defs/InspectorResponse`,
    });
  }

  /** Validates the version and binds the syntax of a protected scope request. */
  request(value: unknown): ScopedProjectionRequest {
    if (!this.decodeRequest(value))
      throw new ProjectionWireError(this.decodeRequest.errors?.[0]?.instancePath, 'request');
    return value;
  }

  /** Validates the issued result and its exact or limited presentation. */
  result(value: unknown): ScopedProjectionResult {
    if (!this.decodeResult(value))
      throw new ProjectionWireError(this.decodeResult.errors?.[0]?.instancePath, 'response');
    return value;
  }

  /** Validates the exact view before its request and progress are registered. */
  scene(value: unknown): ScopedExactScene {
    if (!this.decodeScene(value))
      throw new ProjectionWireError(this.decodeScene.errors?.[0]?.instancePath, 'response');
    return value;
  }

  /** Validates the handle-bound request before any protected selection is replayed. */
  inspectorRequest(value: unknown): ScopedInspectorRequest {
    if (!this.decodeInspectorRequest(value))
      throw new ProjectionWireError(
        this.decodeInspectorRequest.errors?.[0]?.instancePath,
        'request',
      );
    return value;
  }

  /** Validates the protected evidence against the exact scoped inspector contract. */
  inspectionResponse(value: unknown): ScopedInspectorResponse {
    if (!this.decodeInspection(value))
      throw new ProjectionWireError(this.decodeInspection.errors?.[0]?.instancePath, 'response');
    return value;
  }

  /** Bounds a materialized source excerpt before issuing the protected response. */
  inspection(value: ScopedInspectorResponse): ScopedInspectorResponse {
    const raw: unknown = value;
    if (this.decodeInspection(raw)) return raw;
    if (
      value.section === 'source' &&
      value.data.status === 'verified' &&
      this.decodeInspection.errors?.some(
        ({ keyword, instancePath }) => keyword === 'maxLength' && instancePath === '/data/excerpt',
      )
    ) {
      const bounded = {
        ...value,
        data: { location: value.data.location, status: 'too-large' },
      } as const;
      if (this.decodeInspection(bounded)) return bounded;
    }
    throw new ProjectionWireError(this.decodeInspection.errors?.[0]?.instancePath, 'response');
  }
}
