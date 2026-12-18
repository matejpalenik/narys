"use strict"
const {Blocks,Tree,successor,experimental:{v2,seal,resume}}=require('./navigation.cjs')
const {I,fs,app,log,hash,M,assert}=require('../reference/baseline/env.cjs')
const {ArchitectureOverview,BranchNavigation,WorkflowAccess,DirectCallers}=app('@narys/projection/engine')
const {execute,budget,paging}=require('../reference/requests.cjs')
const {connect}=require('../reference/direct.cjs')
const {open,split}=require('../reference/reader.cjs')
const {select}=require('../reference/binding.cjs')
const {S,SRCSTORE,LAB}=process.env
const t=()=>performance.now()
const dir=fs.mkdtempSync(LAB+'/private/actual-')
const context={kind:'contextless'}
function prepare(pin){
 const at=t(),view=open(SRCSTORE,pin.index),db=new Blocks(dir,true)
 const modules=Array.from(view.byType(M.classes.SourceModule.iri),k=>{
   const r=view.decode.record(k)
   assert.equal(r.kind,'SourceModule')
   assert.equal(r.identity.policy,'source-declaration')
   return [hash(r.identity.key),r.id,k]
 })
 const source={ms:t()-at,reads:view.db.reads,modules:modules.length}
 const roots={}
 for(const m of ['B','C']){
   db.counts={}
   const t0=t()
   db.begin()
   const root=new Tree(db,m).build(modules.map(([key,id,k])=>[m==='C'?key:id.slice(-64),k]))
   db.commit()
   roots[m]={root,ms:t()-t0,...db.counts['tree/'+m]}
 }
 const targets=[]
 for(const [kind,fn] of [['Decision',BranchNavigation],['MultiWaySelection',BranchNavigation],['Callable',WorkflowAccess],['Operation',WorkflowAccess],['Callable',DirectCallers]]){
   let i=0
   for(const k of view.byType(M.classes[kind].iri)){
     targets.push([fn.name,kind,fn,view.decode.publicId(k),k])
     if(++i===4)break
   }
 }
 view.db.close();db.close()
 return {modules,source,roots,targets}
}
async function pages(pin,m,prep){
 const root=prep.roots[m].root,query={snapshotId:pin.snapshotId,context,scope:{kind:'modules'},limit:8}
 const expected=prep.modules.slice().sort((x,y)=>{const j=m==='B'?1:0;return x[j]<y[j]?-1:1}).map(x=>x[1])
 const refs=JSON.parse(fs.readFileSync(S+'/cases-'+pin.index)).filter(t=>t.q.kind==='page'&&t.q.scope.kind==='modules')
 const samples=[],seen=[]
 let cursor,comparisons=0
 do{
   const begin=t(),q={...query,...(cursor&&{cursor})},control=budget(q)
   const db=new Blocks(dir),pos=new Map(),order=new Map()
   const a=open(SRCSTORE,pin.index,{pointOnly:true})
   const c=connect(SRCSTORE,SRCSTORE,pin,control,{compat:{bind(p){
     assert.deepEqual(p,pin)
     return (isAssoc,x)=>{if(isAssoc||!pos.has(x))throw Error('unbounded reverse');return [pos.get(x)]}
   }}})
   try{
    const reader={...c.reader,order(id){assert(order.has(id));return order.get(id)},seal,resume,
      orderedRecords({kinds,limit,after}){
       assert.deepEqual(kinds,['SourceModule'])
       control.charge('statements',1)
       const ids=[]
       for(const [key,k] of successor(new Tree(db,m),root,after?.slice(-64))){
         const rec=a.decode.record(k)
         assert.equal(rec.kind,'SourceModule')
         assert.equal(m==='B'?rec.id.slice(-64):hash(rec.identity.key),key)
         pos.set(rec.id,split(k));order.set(rec.id,key);ids.push(rec.id)
         if(ids.length===limit)break
       }
       control.charge('items',ids.length);control.charge('rows',ids.length);control.charge('bytes',ids.reduce((sum,id)=>sum+JSON.stringify(id).length,0))
       return ids
      }}
    const out=await (m==='C'?v2:ArchitectureOverview).read(reader,q,control,paging)
    const latency=t()-begin
    assert.equal(out.kind,'ready',out.reason)
    const stats=c.stats(),fetches=stats.blocks+a.db.reads+db.reads
    assert(fetches<=8192 && a.db.decoded+db.decoded+stats.decodedBytes<=128*1024*1024)
    samples.push({ms:latency,index:db.reads,fetches,decoded:stats.decodedBytes+db.decoded+a.db.decoded})
    if(m==='B'){
      const ref=refs.find(t=>t.q.cursor===cursor)
      if(ref){assert.equal(hash(JSON.stringify(out)),ref.digest);comparisons++}
    }
    for(const entry of out.value.entries){assert(entry.locations.length);seen.push(entry.recordId)}
    cursor=out.value.nextCursor
    assert(seen.length<=expected.length)
   }finally{db.close();a.db.close();c.close()}
 }while(cursor)
 assert.deepEqual(seen,expected)
 if(m==='B')assert(comparisons>0)
 return {samples,comparisons,count:seen.length,digest:hash(JSON.stringify(seen.sort()))}
}
async function run(){
 const last={}
 for(const i of [0,1,2,3]){
   const pin=select(SRCSTORE,i)
   const p=prepare(pin),B=await pages(pin,'B',p),C=await pages(pin,'C',p)
   assert.equal(B.digest,C.digest)
   const queries=[]
   for(const [name,kind,fn,targetId,k] of p.targets){
     const q={snapshotId:pin.snapshotId,context,targetId},control=budget(q)
     const hint={snapshotId:q.snapshotId,content:pin.content,root:pin.root,key:k,id:targetId}
     const start=t(),c=connect(SRCSTORE,SRCSTORE,pin,control,{hint})
     try{
       const r=await fn.read(c.reader,q,control)
       queries.push({name,kind,target:hash(targetId),readCount:r.value?.reads?.length,writeCount:r.value?.writes?.length,ms:t()-start,state:r.reason||r.kind,digest:hash(JSON.stringify(r)),blocks:c.stats().blocks,items:(r.value?.paths||r.value?.effects||r.value?.callers)?.length})
     }finally{c.close()}
   }
   if(i===3){assert.equal(last.C,p.roots.C.root);assert.notEqual(last.B,p.roots.B.root)}
   last.C=p.roots.C.root;last.B=p.roots.B.root
   log({i,build:p.source,roots:p.roots,B,C,queries})
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
