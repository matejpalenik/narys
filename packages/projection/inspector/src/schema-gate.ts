import { createRequire } from 'node:module';
export interface Violation {readonly code:string;readonly subject:string;readonly detail:string;}
type SchemaError={instancePath:string;keyword:string;message?:string};
type Validate=((data:unknown)=>boolean)&{errors?:readonly SchemaError[]|null};
type AjvConstructor=new(options:{strict:boolean;allErrors:boolean;validateSchema:boolean})=>{compile(schema:unknown):Validate};
/** Standards-compliant admission boundary: never coerce, remove or default input. */
export class InspectorSchemaGate {
  readonly #request:Validate;readonly #response:Validate;
  constructor(requestSchema:unknown,responseSchema:unknown){
    const require=createRequire(import.meta.url);const module=require('ajv/dist/2020') as {default:AjvConstructor};
    const ajv=new module.default({strict:true,allErrors:false,validateSchema:true});
    this.#request=ajv.compile(requestSchema);this.#response=ajv.compile(responseSchema);
  }
  private validate(fn:Validate,value:unknown):readonly Violation[]{if(fn(value))return [];return (fn.errors??[]).map(e=>({code:`schema.${e.keyword}`,subject:e.instancePath||'/',detail:e.message??'Schema violation'}));}
  request(value:unknown):readonly Violation[]{return this.validate(this.#request,value);}
  response(value:unknown):readonly Violation[]{return this.validate(this.#response,value);}
}
