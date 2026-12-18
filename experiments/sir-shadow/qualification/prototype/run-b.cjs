"use strict"
const {worker,fs,hash,TS,SirDraft,assert,log,clock}=require('../reference/baseline/env.cjs')
const {restore,open}=require('../reference/reader.cjs')
const {Scheduler}=require('./scheduler.cjs')
const t=()=>performance.now()
const dir=fs.mkdtempSync(process.env.LAB+'/private/compute-')
function generated(rows=12){
 const consumers=Object.fromEntries(Array.from({length:rows},(_,i)=>['use'+i+'.ts',"import {check, type Value} from './api'; export function accept"+i+"(v:Value){return check(v)}\n"]))
 const files={...consumers,"api.ts":"export interface Value { count: number }; export function check(v:Value){if(v.count>0)return true;return false}\n",
 "local.ts":"export function next(n:number){ return n+1 }\n","removable.ts":"export const previous=(n:number)=>n-1;\n",
 "lookup.ts":"import {apply} from './missing'; export function resolve(v:number){return apply(v)}\n",
 "alias.ts":"import {next} from './local'; export function convert(v:number){return next(v)}\n",
 "package.json":JSON.stringify({name:"catalog",version:"0.1.0",dependencies:{ext:"1.0.0"}})}
 const p={producer:'p1',ontology:'o1',dependency:'ext1',model:{claims:[]}}
 const out=[]
 function add(label){
   const inventoryPaths=Object.keys(files)
   const x={files:inventoryPaths.map(path=>({path,bytes:Buffer.from(files[path])})),origin:{repository:'example/catalog',revision:hash(String(out.length)).slice(0,40)},startedAt:clock,workspaceRoots:[],inventoryPaths}
   out.push({label,x,p:structuredClone(p)})
 }
 add('initial');add('unchanged')
 files['local.ts']+='// new comment\n';add('comment')
 files['local.ts']=files['local.ts'].replace('n+1','n+2');add('expression')
 files['local.ts']=files['local.ts'].replace('n:number','n:number, step=1');add('signature')
 files['api.ts']=files['api.ts'].replace('count: number','count: number, tag?:string');add('shared interface')
 files['missing.ts']='export function apply(v:number){return 2*v}\n';add('missing import now present')
 files['prior.ts']=files['removable.ts'];delete files['removable.ts'];add('rename')
 delete files['prior.ts'];add('delete')
 files['copy.ts']='export function next(n:number){return n*2}\n'
 files['alias.ts']=files['alias.ts'].replace('./local','./copy');add('resolution')
 files['tsconfig.json']=JSON.stringify({compilerOptions:{strict:true,module:'NodeNext'},include:['*.ts']});add('configuration')
 p.dependency='ext2';files['package.json']=files['package.json'].replace('1.0.0','2.1.0');add('dependency')
 p.producer='p2';add('producer')
 p.ontology='o2';add('ontology')
 p.model={claims:[{subject:'api.ts',kind:'hypothetical'}]};add('model metadata')
 return out
}
async function run(){
 const production=process.argv[2]==='history'
 const release=await require('../reference/trust.cjs').implementation()
 const scheduler=new Scheduler(dir,release)
 let workload=generated()
 if(production){
   const {input,revisions}=require('../reference/baseline/source.cjs')
   workload=revisions.map(revision=>({label:revision.slice(0,7),x:()=>input(revision),p:{}}))
 }
 const expected=production?fs.readFileSync(process.env.NE+'/native.jsonl','utf8').trim().split('\n').map(JSON.parse):null
 for(const [i,{label,p,x:source}] of workload.entries()){
   const start=t(),x=typeof source==='function'?source():source,loadMs=t()-start
   const v=await scheduler.step(x,p,i)
   const a=t()
   if(production){
     assert.deepEqual([x.origin.revision,v.content,v.root],[expected[i].revision,expected[i].content,expected[i].root])
   }else{
     const view=open(dir+'/history',i,{privateView:true})
     const restored=SirDraft.deterministic(restore(view).body)
     view.db.close()
     const fresh=new TS().extract(x)
     assert.equal(fresh.assembly.id,restored.assembly.id)
     const s=fresh.candidate()
     assert.deepEqual(restored.candidate(),s)
     v.records=s.records.length;v.facts=s.provenance.facts.length;v.snapshot=s.snapshotId
   }
   log({label,loadMs,...v,oracleMs:t()-a,reference:production?'retained-native-roots':'fresh-full-and-assembly'})
 }
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={generated}
