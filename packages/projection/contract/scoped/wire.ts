import Ajv2020 from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv';
import type {
  ScopedExactScene,
  ScopedInspectorRequest,
  ScopedInspectorResponse,
  ScopedProjectionRequest,
  ScopedProjectionResult,
} from './model';
import legacyScene from '../generated/projection-scene.schema.json' with { type: 'json' };
import legacyInspectorRequest from '../../inspector/schemas/inspector-request.schema.json' with { type: 'json' };
import legacyInspectorResponse from '../../inspector/schemas/inspector-response.schema.json' with { type: 'json' };
import schema from './generated/projection.schema.json' with { type: 'json' };
import { ProjectionWireError } from '../src/projection-wire-error';
import { WireDocument } from '../src/wire-document';

/** Decodes the scoped wire contract without accepting an original-version request or response. */
export class ScopedProjectionWire {
  readonly #decodeRequest: ValidateFunction<ScopedProjectionRequest>;
  readonly #decodeResult: ValidateFunction<ScopedProjectionResult>;
  readonly #decodeScene: ValidateFunction<ScopedExactScene>;
  readonly #decodeInspectorRequest: ValidateFunction<ScopedInspectorRequest>;
  readonly #decodeInspection: ValidateFunction<ScopedInspectorResponse>;
  #originalSchema: Ajv2020 | undefined;
  #originalResult: ValidateFunction<ScopedProjectionResult> | undefined;
  #originalScene: ValidateFunction<ScopedExactScene> | undefined;

  public constructor() {
    const ajv = ScopedProjectionWire.#validator(true);
    this.#decodeResult = ajv.compile<ScopedProjectionResult>(schema);
    this.#decodeRequest = ajv.compile<ScopedProjectionRequest>({
      $ref: `${schema.$id}#/$defs/ProjectionRequest`,
    });
    this.#decodeScene = ajv.compile<ScopedExactScene>({ $ref: `${schema.$id}#/$defs/ExactScene` });
    this.#decodeInspectorRequest = ajv.compile<ScopedInspectorRequest>({
      $ref: `${schema.$id}#/$defs/InspectorRequest`,
    });
    this.#decodeInspection = ajv.compile<ScopedInspectorResponse>({
      $ref: `${schema.$id}#/$defs/InspectorResponse`,
    });
  }

  /** Validates the version and binds the syntax of a protected scope request. */
  public request(value: unknown): ScopedProjectionRequest {
    return WireDocument.read(
      this.#decodeRequest,
      value,
      (path) => new ProjectionWireError(path, 'request'),
    );
  }

  /** Validates the issued result and its exact or limited presentation. */
  public result(value: unknown): ScopedProjectionResult {
    const result = this.#sceneDocument(
      value,
      this.#decodeResult,
      () =>
        (this.#originalResult ??= this.#publishedSchema().compile<ScopedProjectionResult>(schema)),
    );
    // These documents can be decoded separately from the result that owns them.
    WireDocument.freeze(result.kind === 'exact' ? result.view : result.request);
    return result;
  }

  /** Validates the exact view before its request and progress are registered. */
  public scene(value: unknown): ScopedExactScene {
    return this.#sceneDocument(
      value,
      this.#decodeScene,
      () =>
        (this.#originalScene ??= this.#publishedSchema().compile<ScopedExactScene>({
          $ref: `${schema.$id}#/$defs/ExactScene`,
        })),
    );
  }

  /** Validates the handle-bound request before any protected selection is replayed. */
  public inspectorRequest(value: unknown): ScopedInspectorRequest {
    return WireDocument.read(
      this.#decodeInspectorRequest,
      value,
      (path) => new ProjectionWireError(path, 'request'),
    );
  }

  /** Validates the protected evidence against the exact scoped inspector contract. */
  public inspectionResponse(value: unknown): ScopedInspectorResponse {
    return WireDocument.read(
      this.#decodeInspection,
      value,
      (path) => new ProjectionWireError(path, 'response'),
    );
  }

  /** Bounds a materialized source excerpt before issuing the protected response. */
  public inspection(value: ScopedInspectorResponse): ScopedInspectorResponse {
    const invalid = (path?: string) => new ProjectionWireError(path, 'response');
    const copy = WireDocument.copy(value, invalid);
    if (this.#decodeInspection(copy)) return WireDocument.freeze(copy);
    if (
      value.section === 'source' &&
      value.data.status === 'verified' &&
      this.#decodeInspection.errors?.some(
        ({ keyword, instancePath }) => keyword === 'maxLength' && instancePath === '/data/excerpt',
      )
    ) {
      const bounded = {
        ...value,
        data: { location: value.data.location, status: 'too-large' },
      } as const;
      return WireDocument.read(this.#decodeInspection, bounded, invalid);
    }
    throw new ProjectionWireError(this.#decodeInspection.errors?.[0]?.instancePath, 'response');
  }

  static #validator(dispatchPrimary: boolean): Ajv2020 {
    const ajv = new Ajv2020({ strict: true, ownProperties: true, discriminator: dispatchPrimary });
    // Each published PrimaryNode alternative requires a different recordKind.
    // Ajv also verifies that the discriminator is required and unique when compiling it.
    const sceneValidation = {
      ...legacyScene,
      $defs: {
        ...legacyScene.$defs,
        PrimaryNode: {
          ...legacyScene.$defs.PrimaryNode,
          type: 'object',
          discriminator: { propertyName: 'recordKind' },
        },
      },
    };
    ajv.addSchema(dispatchPrimary ? sceneValidation : legacyScene);
    ajv.addSchema(legacyInspectorRequest);
    ajv.addSchema(legacyInspectorResponse);
    return ajv;
  }

  #publishedSchema(): Ajv2020 {
    if (this.#originalSchema === undefined) {
      this.#originalSchema = ScopedProjectionWire.#validator(false);
      this.#originalSchema.addSchema(schema);
    }
    return this.#originalSchema;
  }

  #sceneDocument<Document extends object>(
    input: unknown,
    dispatched: ValidateFunction<Document>,
    original: () => ValidateFunction<Document>,
  ): Document {
    const invalid = (path?: string) => new ProjectionWireError(path, 'response');
    const copy = WireDocument.copy(input, invalid);
    if (dispatched(copy)) return WireDocument.freeze(copy);
    // Preserve the published schema's error location on rejected documents.
    const check = original();
    if (!check(copy)) throw invalid(check.errors?.[0]?.instancePath);
    return WireDocument.freeze(copy);
  }
}
