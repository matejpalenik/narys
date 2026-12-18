"use strict"
// Separate full analysis process, never imported by the direct or browser readers.
const {I,TS,fs,app,log,hash,assert}=require('../reference/baseline/env.cjs')
const {input,revisions}=require('../reference/baseline/source.cjs')
const {alias}=require('../reference/identity.cjs')
const {budget}=require('../reference/requests.cjs')
const {InMemoryStructureFacts}=app('@narys/projection/in-memory-structure-facts')
const engine=app('@narys/projection/engine')
const line=(name,i)=>JSON.parse(fs.readFileSync(name,'utf8').trim().split('\n')[i])
async function run(i){
 const expected=line(process.env.OUT+'/pins-repeat.jsonl',i)
 const prior=line(process.env.NE+'/full.jsonl',i)
 const t=performance.now(),x=input(revisions[i]),d=new TS().extract(x),s=d.candidate()
 const snapshotId=alias(d.assembly.id)
 assert.equal(d.assembly.id,prior.assembly);assert.equal(s.snapshotId,prior.legacy)
 assert.equal(snapshotId,prior.snapshotId)
 const extract=performance.now()-t
 const map=new Map(expected.queries.map(q=>[q.target,null]))
 for(const row of s.records)if(['Callable','Decision','MultiWaySelection','Operation'].includes(row.kind)){
   const h=hash(row.id)
   if(map.has(h))map.set(h,row)
 }
 let c
 const reader=new InMemoryStructureFacts({...s,snapshotId},{charge:(...params)=>c.charge(...params)})
 const results=[]
 for(const j of expected.queries){
   const row=map.get(j.target)
   assert(row&&row.kind===j.kind)
   const q={snapshotId,context:{kind:'contextless'},targetId:row.id}
   c=budget(q)
   const r=await engine[j.name].read(reader,q,c)
   const actual=hash(JSON.stringify(r))
   let orderOnly
   if(i===3){
     const priorOrder=line(process.env.OUT+'/oracle-order.jsonl',0).results[results.length]
     const reordered={context:q.context,snapshotId,targetId:row.id}
     c=budget(reordered)
     const alternate=await engine[j.name].read(reader,reordered,c)
     assert.deepEqual(r,alternate)
     assert.equal(priorOrder.actual,hash(JSON.stringify(alternate)))
     orderOnly=priorOrder.actual!==actual
   }
   results.push({orderOnly,name:j.name,kind:j.kind,actual,exact:actual===j.digest})
 }
 const lines=x.files.filter(r=>/\.[mc]?tsx?$/.test(r.path)).reduce((a,r)=>a+r.bytes.toString().trimEnd().split('\n').length,0)
 log({i,lines,inputs:x.files.length,inventory:x.inventoryPaths.length,extract,total:performance.now()-t,peakKiB:process.resourceUsage().maxRSS,legacy:s.snapshotId,results})
 assert(results.every(v=>v.exact))
}
run(Number(process.argv[2])).catch(e=>{console.error(e);process.exitCode=1})
