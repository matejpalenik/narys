import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { ProjectionScene } from '../../contract/generated/model.ts';
import type { InspectorRequest, InspectorResponse } from '../../inspector/src/model.ts';
// Use a standards-compliant validator; this script requires npm install.
type Check = ((value: unknown) => boolean) & {errors?: unknown};
interface Validator { compile(schema:unknown):Check; }
interface Manifest {scenes:Record<string,{file:string}>;inspections:Record<string,{request:InspectorRequest;response:InspectorResponse}>;}
class SchemaVerification {
  static run():void {
    const root=fileURLToPath(new URL('../',import.meta.url));
    const read=<T>(path:string):T=>JSON.parse(readFileSync(resolve(root,path),'utf8')) as T;
    const Ajv=createRequire(import.meta.url)('ajv/dist/2020').default as new (options:Record<string,unknown>)=>Validator;
    const ajv=new Ajv({allErrors:true,strict:true});
    const manifest=read<Manifest>('journey.json');
    const sceneCheck=ajv.compile(read('../contract/generated/projection-scene.schema.json'));
    const requestCheck=ajv.compile(read('../contract/generated/projection-request.schema.json'));
    const inspectorRequest=ajv.compile(read('../inspector/schemas/inspector-request.schema.json'));
    const inspectorResponse=ajv.compile(read('../inspector/schemas/inspector-response.schema.json'));
    let count=0;
    const check=(fn:Check,value:unknown,label:string):void=>{assert(fn(value),`${label}: ${JSON.stringify(fn.errors)}`);count++;};
    for(const [name,entry] of Object.entries(manifest.scenes)){const scene=read<ProjectionScene>(entry.file);check(sceneCheck,scene,`${name} scene`);check(requestCheck,scene.request,`${name} request`);}
    for(const [name,pair] of Object.entries({...read<Manifest['inspections']>('../inspector/fixtures/inspector-cases.json'),...manifest.inspections})){check(inspectorRequest,pair.request,`${name} inspector request`);check(inspectorResponse,pair.response,`${name} inspector response`);}
    console.log(`PASS ${count} schema validations`);
  }
}
SchemaVerification.run();
