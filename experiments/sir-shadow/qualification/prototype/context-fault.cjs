"use strict"
const {assert,hash,fs,clock,TS,SirDraft,log}=require('../reference/baseline/env.cjs')
const {Scheduler}=require('./scheduler.cjs')
const {open,restore}=require('../reference/reader.cjs')
const ex=require('../reference/example.cjs')
async function run(){
 const dir=fs.mkdtempSync(process.env.S+'/context-')
 const task=new Scheduler(dir,await require('../reference/trust.cjs').implementation())
 const rows=ex.examples[0]
 for(let i=0;i<2;i++){
   const x={origin:{repository:ex.repository,revision:String(i+1).repeat(40)},files:Object.entries(rows).map(([path,v])=>({path,bytes:Buffer.from(v)})),inventoryPaths:Object.keys(rows),workspaceRoots:ex.workspaceRoots,startedAt:clock}
   const r=await task.step(x,{},i)
   const v=open(dir+'/history',i,{privateView:true}),b=restore(v).body
   v.db.close()
   const full=new TS().extract(x).candidate()
   let exact=false,reason
   try{const s=SirDraft.deterministic(b).candidate();exact=JSON.stringify(s)===JSON.stringify(full);if(!exact)assert.deepEqual(s,full);exact=true}catch(e){reason=e.name}
   const changedKinds=[...new Set(full.records.filter((row,j)=>JSON.stringify(row)!==JSON.stringify(b.records[j])).map(r=>r.kind))]
   log({i,reused:r.reuse,expectedContexts:full.contexts.length,changedContexts:full.contexts.filter(row=>!b.contexts.find(c=>c.id===row.id)).length,changedKinds,exact,reason})
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
