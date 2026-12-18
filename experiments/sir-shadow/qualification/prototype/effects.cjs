"use strict"
const {app,log,hash,assert,fs,clock,TS}=require('../reference/baseline/env.cjs')
const {budget}=require('../reference/requests.cjs')
const {select}=require('../reference/binding.cjs')
const {alias}=require('../reference/identity.cjs')
const {WorkflowAccess}=app('@narys/projection/engine')
const {InMemoryStructureFacts}=app('@narys/projection/in-memory-structure-facts')
const {S}=process.env
async function run(){
 const docs={'db.ts':"import {DatabaseSync} from 'node:sqlite';\nexport const db=new DatabaseSync(':memory:');\ndb.exec('CREATE TABLE counters (id INTEGER PRIMARY KEY, total INTEGER)');\n",
 'handler.ts':"import {db} from './db';\nexport function register(){\n const prior = db.prepare('SELECT total FROM counters WHERE id=1').get();\n db.exec('UPDATE counters SET total=total+1 WHERE id=1');\n return prior;\n}\n"}
 const x={origin:{repository:'example/tally',revision:hash(JSON.stringify(docs)).slice(0,40)},startedAt:clock,workspaceRoots:[],files:Object.entries(docs).map(([path,data])=>({path,bytes:Buffer.from(data)})),inventoryPaths:Object.keys(docs)}
 if(!process.argv.includes('--arithmetic'))x.files[1].bytes=Buffer.from(docs['handler.ts'].replace("db.exec('UPDATE counters SET total=total+1 WHERE id=1')","db.prepare('UPDATE counters SET total = ? WHERE id = ?').run(2,1)"))
 if(!process.argv.includes('--arithmetic'))x.origin.revision=hash(JSON.stringify(x.files)).slice(0,40)
 const dir=S+'/blocks'
 if(process.argv[2]==='reference'){
   const d=new TS().extract(x),s=d.candidate(),snapshotId=alias(d.assembly.id)
   const {acquired,validators}=require('../reference/identity.cjs')
   const {deps,close}=await validators(x)
   try{
    await require('../reference/baseline/env.cjs').worker('@narys/semantic-model/domain/sir-snapshot').SirSnapshot.admitNative(d,d.assembly.id,acquired(x),deps.ontology,{validate:v=>deps.validate(v,d),reproduce:()=>({id:d.assembly.id,snapshotId:s.snapshotId})})
   }finally{close()}
   for(const {id:targetId} of s.records.filter(x=>x.kind==='Callable')){
      const q={snapshotId,context:{kind:'contextless'},targetId},c=budget(q)
      const r=await WorkflowAccess.read(new InMemoryStructureFacts({...s,snapshotId},c),q,c)
      log({stage:'full',assembly:d.assembly.id,reads:r.value?.reads?.length,writes:r.value?.writes?.length,digest:hash(JSON.stringify(r))})
   }
   return
 }
 if(process.argv[2]==='unmodified'){
   try{await require('../reference/publish.cjs').write(x,dir,S+'/work',0)}
   catch(e){assert.equal(e.message,'invalid record key');log({stage:'original',rejected:e.message});return}
   assert.fail('failure not reproduced')
 }
 if(process.argv[2]==='create'){
   await require('../reference/trust.cjs').initialize()
   const r=await require('../reference/publish.cjs').write(x,dir,S+'/work',0)
   log({stage:'write',bodies:r.bodies,records:r.stats.records})
   const a=await require('../reference/gate.cjs').admit(x,dir,0,S+'/check')
   log({stage:'admission',queries:a.ontology.queries,verified:a.report.verified,assembly:a.assembly})
   return
 }
 const pin=select(dir,0),d=new TS().extract(x),s=d.candidate()
 assert.equal(pin.assembly,d.assembly.id)
 const snapshotId=alias(d.assembly.id)
 const compat=require('../reference/public-ids.cjs').prepare(dir,pin)
 let found=0
 for(const {id:targetId} of s.records.filter(x=>x.kind==='Callable')){
   const q={snapshotId,context:{kind:'contextless'},targetId}
   const control=budget(q)
   const c=require('../reference/direct.cjs').connect(dir,dir,pin,control,{compat})
   try{
    const ref=budget(q)
    const full=await WorkflowAccess.read(new InMemoryStructureFacts({...s,snapshotId},ref),q,ref)
    const actual=await WorkflowAccess.read(c.reader,q,control)
    assert.deepEqual(actual,full)
    const reads=full.value?.reads||[],writes=full.value?.writes||[]
    log({stage:'effects',exact:true,status:actual.kind,reads:reads.length,writes:writes.length,blocks:c.stats().blocks,digest:hash(JSON.stringify(actual))})
    if(reads.length&&writes.length){
      assert(reads.concat(writes).every(r=>r.tableName==='counters'))
      found++
    }
   }finally{c.close()}
 }
 assert(found)
}
run().catch(e=>{console.error(e.message.slice(0,236),e.stack.split('\n').filter(l=>l.includes(' at ')).slice(0,3));process.exitCode=1})
