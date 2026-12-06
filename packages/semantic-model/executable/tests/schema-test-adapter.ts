import {spawnSync} from 'node:child_process';
import type {Schema} from '../src/compiler.ts';
import {Ajv2020SchemaValidator,type JsonSchemaValidator,type Violation} from '../src/schema-adapter.ts';

/** Explicit test-only independent validator. Never used by production admission. */
export class IndependentDraft202012Validator implements JsonSchemaValidator {
  validate(input:unknown,schema:Schema):readonly Violation[]{
    const program=String.raw`import json,sys
from jsonschema import Draft202012Validator,FormatChecker
payload=json.load(sys.stdin)
try:
    schema=payload['schema']
    Draft202012Validator.check_schema(schema)
    validator=Draft202012Validator(schema,format_checker=FormatChecker())
    err=next(validator.iter_errors(payload['input']),None)
    if err is None: print('[]')
    else:
        print(json.dumps([{'code':'json-schema:'+str(err.validator),'subject':'/'+'/'.join(str(p) for p in err.absolute_path),'detail':str(err.validator)+' rejected input'}]))
except Exception as error:
    print(json.dumps([{'code':'json-schema:unavailable','subject':'/','detail':str(error)}]))
`;
    const process=spawnSync('python3',['-c',program],{input:JSON.stringify({input,schema}),encoding:'utf8',maxBuffer:2**20,timeout:60000});
    if(process.status!==0)return [{code:'json-schema:unavailable',subject:'/',detail:process.error?.message??process.stderr}];
    return JSON.parse(process.stdout) as readonly Violation[];
  }
}
export class TestSchema {
  static create():JsonSchemaValidator{
    return process.env.SIR_TEST_SCHEMA_BACKEND==='python-jsonschema'?new IndependentDraft202012Validator():new Ajv2020SchemaValidator();
  }
}
