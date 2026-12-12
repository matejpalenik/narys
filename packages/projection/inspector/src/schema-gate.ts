import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020.js';
import type { InspectorRequest, InspectorResponse } from './model.ts';
import requestSchema from '../schemas/inspector-request.schema.json' with { type: 'json' };
import responseSchema from '../schemas/inspector-response.schema.json' with { type: 'json' };
import { WireDocument } from '../../contract/src/wire-document.ts';

export interface Violation {
  readonly code: string;
  readonly subject: string;
  readonly detail: string;
}

/** Validates the published inspector documents without coercion or defaults. */
export class InspectorSchemaGate {
  readonly #request: ValidateFunction<InspectorRequest>;
  readonly #response: ValidateFunction<InspectorResponse>;

  public constructor() {
    const ajv = new Ajv2020({ strict: true, allErrors: false, validateSchema: true });
    this.#request = ajv.compile<InspectorRequest>(requestSchema);
    this.#response = ajv.compile<InspectorResponse>(responseSchema);
  }

  public request(value: unknown): readonly Violation[] {
    return this.#validate(this.#request, value);
  }

  public response(value: unknown): readonly Violation[] {
    return this.#validate(this.#response, value);
  }

  public readRequest(value: unknown): InspectorRequest {
    return WireDocument.read(
      this.#request,
      value,
      (path) => new TypeError(`Invalid inspector request at ${path || '/'}`),
    );
  }

  public readResponse(value: unknown): InspectorResponse {
    return WireDocument.read(
      this.#response,
      value,
      (path) => new TypeError(`Invalid inspector response at ${path || '/'}`),
    );
  }

  #validate(fn: ValidateFunction, value: unknown): readonly Violation[] {
    if (fn(value)) return [];
    return (fn.errors ?? []).map((e) => ({
      code: `schema.${e.keyword}`,
      subject: e.instancePath || '/',
      detail: e.message ?? 'Schema violation',
    }));
  }
}
