"use strict"
const {hash,assert,log,worker,TS,I,SirDraft,fs,clock}=require('../reference/baseline/env.cjs')
const {acquired,validators}=require('../reference/identity.cjs')
const {SirSnapshot}=worker('@narys/semantic-model/domain/sir-snapshot')
const {SirSnapshotSchema}=worker('@narys/semantic-model/infrastructure/serialization/sir-snapshot-schema')
const t=()=>performance.now()
const digest=x=>hash(JSON.stringify(x))
function specimen(i=0){
 const sources={'a.ts':'export function check(value:number){if(value>0)return true;return false}\n',
 'b.ts':"import {check} from './a'; export function decide(x:number){return check(x)}\n",
 'c.ts':"import {test} from './optional'; export function exists(){return test()}\n"}
 if(i===1)sources['a.ts']=sources['a.ts'].replace('>0','>1')
 if(i===2)sources['optional.ts']='export function test(){return true}\n'
 return {origin:{repository:'example/service',revision:hash('rev'+i).slice(0,40)},startedAt:clock,workspaceRoots:[],files:Object.entries(sources).map(([path,src])=>({path,bytes:Buffer.from(src)})),inventoryPaths:Object.keys(sources)}
}
function candidate(x){
 const s=structuredClone(new TS().extract(x).candidate())
 return {s,parts:x.files.map(f=>[f.path,hash(f.bytes)]),index:s.records.map((r,j)=>[r.id,j]).sort(([a],[b])=>a<b?-1:1)}
}
const makePolicy=(release)=>({release,ontology:'locked',complete:true,workspace:'isolated',context:'compiler-closed',generation:1})
function key(x,p,payload){
 return digest([p,x.origin,x.startedAt,x.workspaceRoots,x.inventoryPaths,x.files.map(f=>[f.path,hash(f.bytes)]),payload])
}
function cover(x,p,v){
 assert(p.complete);assert.equal(p.ontology,'locked')
 assert.deepEqual(v.parts,x.files.map(f=>[f.path,hash(f.bytes)]))
 assert.equal(v.index.length,v.s.records.length)
 let last=''
 for(const [id,i] of v.index){assert(id>last&&v.s.records[i]?.id===id);last=id}
}
const schema=new SirSnapshotSchema()
async function canonical(x,p,v,stats){
 stats.full++
 cover(x,p,v)
 const d=SirDraft.reconstruct(schema.payload(v.s))
 const authority=new TS().extract(x)
 assert.equal(authority.candidate().snapshotId,v.s.snapshotId,'derived graph')
 assert.equal(d.assembly.id,authority.assembly.id)
 assert.equal(digest(v.s),digest(authority.candidate()),'ordered support')
 const {deps,close}=await validators(x)
 try{
   stats.jena++
   const grant=await SirSnapshot.admitNative(d,authority.assembly.id,acquired(x),deps.ontology,{
    validate:s=>deps.validate(s,d),reproduce:()=>({id:authority.assembly.id,snapshotId:authority.candidate().snapshotId})
   })
   assert(SirSnapshot.isAdmitted(grant))
   stats.queries=deps.ontology.checks?.executed?.length
 }finally{close()}
}
const counters=()=>({full:0,jena:0,local:0,hits:0,queries:0})
class Reuse {
 #grants=new Set()
 #checks=new Set()
 async check(x,p,v,stats){
   // Trusted, process-local positive results only. Bind full ordered bytes.
   const k=key(x,p,v)
   if(this.#grants.has(k)){stats.exact=true;return}
   cover(x,p,v)
   const staged=new Set()
   const ambient=digest([p.release,p.ontology,p.workspace,p.complete,p.context,x.origin.repository,v.s.schemaVersion,v.s.ontology])
   for(const r of v.s.records){
     const key=digest([ambient,r])
     if(this.#checks.has(key)) stats.hits++
     else {schema.record(JSON.stringify(r),v.s.schemaVersion);stats.local++;staged.add(key)}
   }
   for(const f of x.files){
     const k=digest([ambient,f.path,hash(f.bytes)])
     if(this.#checks.has(k))stats.hits++
     else {new TextDecoder('utf-8',{fatal:true}).decode(f.bytes);stats.local++;staged.add(k)}
   }
   // The global derivation and graph are still checked. No independent proof of a tighter scope.
   await canonical(x,p,v,stats)
   for(const e of staged)this.#checks.add(e)
   this.#grants.add(k)
 }
}
async function timed(fn){
 const metrics=counters(),at=t()
 try{await fn(metrics);return {ok:true,ms:t()-at,...metrics}}
 catch(e){return {ok:false,ms:t()-at,...metrics,reason:e.name,detail:String(e.message).slice(0,115)}}
}
const find=(s,kind)=>s.records.find(r=>r.kind===kind)
function corrupt(v,what,i=0){
 const initial=digest(v)
 const s=v.s,rec=find(s,'Decision'),a=s.records.filter(r=>r.kind==='ControlFlowTransition')
 switch(what){
 case 'missing-evidence':rec.evidenceIds=[];break
 case 'reference':rec.guardId='urn:narys:sir:record:'+'f'.repeat(64);break
 case 'polarity':for(const r of a)if(['true','false'].includes(r.transitionKind))r.transitionKind=r.transitionKind==='true'?'false':'true';break
 case 'fallthrough':a.find(r=>r.transitionKind==='return').targetId=rec.id;break
 case 'provenance':s.provenance.facts[0].supports[0].runId='unknown';break
 case 'cycle':{
   const [u,w]=s.records.filter(r=>r.kind==='Return').filter((r,j,arr)=>j===0||r.ownerId!==arr[0].ownerId)
   assert(u.ownerId!==w.ownerId)
   u.placement={kind:'child',parentId:w.id,sourceOrder:0};w.placement={kind:'child',parentId:u.id,sourceOrder:0}
   break
 }
 case 'duplicate-owner':s.records.push({...rec,ownerId:s.records.find(r=>r.kind==='Callable'&&r.id!==rec.ownerId).id});break
 case 'omit':v.parts.pop();break
 case 'wrong-index':v.index[2][1]=v.index[0][1];break
 case 'lost-fact':s.provenance.facts.splice(i%s.provenance.facts.length,1);break
 case 'evidence-target':s.provenance.facts[i%s.provenance.facts.length].supports[0].evidenceIds=['urn:narys:sir:record:'+hash(String(i))];break
 case 'duplicate-claim':s.provenance.facts.push(s.provenance.facts[i%s.provenance.facts.length]);break
 case 'bad-range':find(s,'SourceSpan').endByteExclusive+=1000000;break
 case 'foreign-producer':s.provenance.runs.push({...s.provenance.runs[0],id:'alternative',producer:'codex'});break
 case 'stale-receipt':s.coverage.pop();break
 }
 const {snapshotId,...body}=s
 s.snapshotId=I.snapshotId(body)
 assert.notEqual(digest(v),initial,what+' mutation was empty')
 return v
}
async function run(){
 const x=specimen(),p=makePolicy(await require('../reference/trust.cjs').implementation())
 const base=candidate(x),reuse=new Reuse()
 async function compare(name,x,p,v,expect){
   const ref=await timed(s=>canonical(x,p,v,s))
   const delta=await timed(s=>reuse.check(x,p,v,s))
   if(expect){if(!ref.ok||!delta.ok)console.error(name,ref,delta)}
   delete ref.detail;delete delta.detail
   log({name,ref,delta,expected:expect})
   assert.equal(ref.ok,expect,name);assert.equal(delta.ok,ref.ok,name)
 }
 await compare('cold',x,p,base,true)
 await compare('retry',x,p,structuredClone(base),true)
 await compare('changed-validator',x,{...p,release:hash(p.release)},base,true)
 await compare('unknown-ontology',x,{...p,ontology:'new-unregistered'},base,false)
 await compare('lost-completeness',x,{...p,complete:false},base,false)
 for(const i of [1,2]){
   const y=specimen(i)
   const v=candidate(y)
   await compare(i===1?'edit':'previously-absent',y,p,v,true)
   if(i===2)await compare('stale-absence',y,p,{...base,parts:v.parts},false)
 }
 for(const name of ['missing-evidence','reference','polarity','fallthrough','provenance','cycle','duplicate-owner','omit','wrong-index','bad-range','foreign-producer','stale-receipt']){
   await compare(name,x,p,corrupt(structuredClone(base),name),false)
 }
 let seed=93217
 for(let j=0;j<90;j++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0
   const kind=['lost-fact','evidence-target','duplicate-claim'][j%3]
   await compare(kind+'-'+seed,x,p,corrupt(structuredClone(base),kind,seed),false)
 }
 await compare('retry-after-faults',x,p,base,true)
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={Reuse,candidate,canonical,specimen,corrupt}
