import { createRequire } from 'node:module';
import type { ProjectionSchemaGate, Violation } from './reference.ts';

type SchemaError={instancePath:string;keyword:string;message?:string};
type Validate=((data:unknown)=>boolean)&{errors?:readonly SchemaError[]|null};
type AjvConstructor=new(options:{strict:boolean;allErrors:boolean;validateSchema:boolean})=>{compile(schema:unknown):Validate};
/** Production-shaped standards-compliant boundary. No coercion, defaults, removal or custom subset checker. */
export class Draft202012SchemaGate implements ProjectionSchemaGate {
  private readonly request:Validate;
  private readonly scene:Validate;
  constructor(requestSchema:unknown,sceneSchema:unknown){
    const require=createRequire(import.meta.url);
    const module=require('ajv/dist/2020') as {default:AjvConstructor};
    const ajv=new module.default({strict:true,allErrors:false,validateSchema:true});
    this.request=ajv.compile(requestSchema);this.scene=ajv.compile(sceneSchema);
  }
  private validate(fn:Validate,value:unknown):readonly Violation[]{
    if(fn(value))return [];
    return (fn.errors??[]).map(e=>({code:`schema.${e.keyword}`,subject:e.instancePath||'/',detail:e.message??'Schema violation'}));
  }
  validateRequest(value:unknown):readonly Violation[]{return this.validate(this.request,value);}
  validateScene(value:unknown):readonly Violation[]{return this.validate(this.scene,value);}
}
