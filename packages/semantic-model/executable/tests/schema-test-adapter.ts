import { spawnSync } from 'node:child_process';
import type { Schema } from '../src/compiler.ts';
import {
  Ajv2020SchemaValidator,
  type JsonSchemaValidator,
  type Violation,
} from '../src/schema-adapter.ts';

/** Explicit test-only independent validator. Never used by production admission. */
export class IndependentDraft202012Validator implements JsonSchemaValidator {
  public validate(input: unknown, schema: Schema): readonly Violation[] {
    const program = String.raw`import json
import sys
from collections.abc import Mapping, Sequence
from typing import TYPE_CHECKING, TypeAlias, TypedDict, TypeGuard

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

if TYPE_CHECKING:
    from jsonschema.protocols import Validator

JsonValue: TypeAlias = (
    str | int | float | bool | Mapping[str, "JsonValue"] | Sequence["JsonValue"] | None
)


class Violation(TypedDict):
    code: str
    subject: str
    detail: str


class SchemaCheck:
    @staticmethod
    def validate(payload: object) -> list[Violation]:
        if not SchemaCheck._mapping(payload):
            raise ValueError("The validator requires an input and a schema.")
        fields = payload
        if not {"input", "schema"} <= fields.keys():
            raise ValueError("The validator requires an input and a schema.")
        supplied = fields["schema"]
        if isinstance(supplied, bool):
            schema = supplied
        elif SchemaCheck._mapping(supplied):
            entries = supplied
            schema = {
                key: value for key, value in entries.items() if isinstance(key, str)
            }
            if len(schema) != len(entries):
                raise ValueError("Schema property names must be strings.")
        else:
            raise ValueError("Expected a JSON Schema object or boolean.")
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema, format_checker=FormatChecker())
        instance = fields["input"]
        if not SchemaCheck._is_json(instance):
            raise ValueError("Expected a JSON input value.")
        error = SchemaCheck._first_error(validator, instance)
        if error is None:
            return []
        return [
            {
                "code": "json-schema:" + str(error.validator),
                "subject": "/" + "/".join(str(part) for part in error.absolute_path),
                "detail": str(error.validator) + " rejected input",
            }
        ]

    @staticmethod
    def _mapping(value: object) -> TypeGuard[Mapping[object, object]]:
        return isinstance(value, dict)

    @staticmethod
    def _array(value: object) -> TypeGuard[Sequence[object]]:
        return isinstance(value, list)

    @staticmethod
    def _is_json(value: object) -> TypeGuard[JsonValue]:
        if value is None or isinstance(value, (str, int, float, bool)):
            return True
        if SchemaCheck._array(value):
            return all(SchemaCheck._is_json(item) for item in value)
        if SchemaCheck._mapping(value):
            return all(
                isinstance(key, str) and SchemaCheck._is_json(item)
                for key, item in value.items()
            )
        return False

    @staticmethod
    def _first_error(
        validator: "Validator", instance: JsonValue
    ) -> ValidationError | None:
        return next(validator.iter_errors(instance), None)


try:
    result = SchemaCheck.validate(json.load(sys.stdin))
except Exception as error:
    result = [{"code": "json-schema:unavailable", "subject": "/", "detail": str(error)}]
print(json.dumps(result))
`;
    const process = spawnSync('python3', ['-c', program], {
      input: JSON.stringify({ input, schema }),
      encoding: 'utf8',
      maxBuffer: 2 ** 20,
      timeout: 60000,
    });
    if (process.status !== 0)
      return [
        {
          code: 'json-schema:unavailable',
          subject: '/',
          detail: process.error?.message ?? process.stderr,
        },
      ];
    const parsed: unknown = JSON.parse(process.stdout);
    if (!Array.isArray(parsed) || !parsed.every(IndependentDraft202012Validator.#isViolation)) {
      throw new Error('The independent schema validator returned invalid diagnostics.');
    }
    return parsed;
  }

  static #isViolation(value: unknown): value is Violation {
    return (
      typeof value === 'object' &&
      value !== null &&
      'code' in value &&
      typeof value.code === 'string' &&
      'subject' in value &&
      typeof value.subject === 'string' &&
      'detail' in value &&
      typeof value.detail === 'string'
    );
  }
}
export class TestSchema {
  public static create(): JsonSchemaValidator {
    return process.env.SIR_TEST_SCHEMA_BACKEND === 'python-jsonschema'
      ? new IndependentDraft202012Validator()
      : new Ajv2020SchemaValidator();
  }
}
