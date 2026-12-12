import { createRequire } from 'node:module';
import type { Schema } from './compiler.ts';

export interface Violation {
  readonly code: string;
  readonly subject: string;
  readonly detail: string;
}
export interface JsonSchemaValidator {
  validate(input: unknown, schema: Schema): readonly Violation[];
}
export interface CompiledSchema {
  (input: unknown): boolean;
  readonly errors?:
    | readonly {
        readonly instancePath?: string;
        readonly keyword?: string;
        readonly message?: string;
      }[]
    | null;
}
export interface SchemaCompiler {
  compile(schema: Schema): CompiledSchema;
}

/** No coercion, default insertion, or removal of fields. A compiler failure rejects admission. */
export class StandardSchemaAdapter implements JsonSchemaValidator {
  readonly #compiled = new WeakMap<Schema, CompiledSchema>();
  readonly #compiler: SchemaCompiler;
  public constructor(compiler: SchemaCompiler) {
    this.#compiler = compiler;
  }
  public validate(input: unknown, schema: Schema): readonly Violation[] {
    try {
      let validate = this.#compiled.get(schema);
      if (!validate) {
        validate = this.#compiler.compile(schema);
        this.#compiled.set(schema, validate);
      }
      if (validate(input)) return [];
      return validate.errors?.length
        ? validate.errors.map((e) => ({
            code: `json-schema:${e.keyword ?? 'invalid'}`,
            subject: e.instancePath || '/',
            detail: e.message ?? 'Schema rejected input',
          }))
        : [{ code: 'json-schema:invalid', subject: '/', detail: 'Schema rejected input' }];
    } catch (error) {
      return [{ code: 'json-schema:unavailable', subject: '/', detail: String(error) }];
    }
  }
}
interface AjvCompiler extends SchemaCompiler {
  addKeyword(keyword: { keyword: string; schemaType: string; valid: boolean }): unknown;
}
/** Ajv 8 / Draft 2020-12. Requires installed pinned runtime dependencies. */
export class Ajv2020SchemaValidator extends StandardSchemaAdapter {
  public constructor() {
    const require = createRequire(import.meta.url);
    const Ajv = require('ajv/dist/2020').default as new (
      options: Readonly<Record<string, unknown>>,
    ) => AjvCompiler;
    const formats = require('ajv-formats').default as (compiler: AjvCompiler) => unknown;
    const compiler = new Ajv({
      strict: true,
      allErrors: false,
      validateSchema: true,
      validateFormats: true,
      coerceTypes: false,
      useDefaults: false,
      removeAdditional: false,
      ownProperties: true,
    });
    // Annotation used by the type emitter; actual endpoint membership is validated by the domain gate.
    compiler.addKeyword({ keyword: 'x-sir-targetKinds', schemaType: 'array', valid: true });
    formats(compiler);
    super(compiler);
  }
}
export class AdmissionError extends Error {
  public readonly violations: readonly Violation[];
  public constructor(violations: readonly Violation[]) {
    super(violations.map((v) => `${v.code} ${v.subject}: ${v.detail}`).join('\n'));
    this.name = 'AdmissionError';
    this.violations = violations;
  }
}
