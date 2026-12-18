"use strict"
const {Blocks,Tree,patch,ArchitectureOverview,session,writer,modulePath,key,id,origin,limit,cursor,successor}=require('./navigation.cjs')
const {assert,fs,log,hash}=require('../reference/baseline/env.cjs')
const {Prefixes}=require('../reference/prefixes.cjs')
const t=()=>performance.now()
const counts=db=>Object.values(db.counts).reduce((a,c)=>({count:a.count+c.added,bytes:a.bytes+c.bytes}),{count:0,bytes:0})
const n=Number(process.argv[2]||435),o=origin(n),o2=origin(n,2)
const names=Array.from({length:n},(_,i)=>modulePath(i))
function prep(dir,m){
 const start=t(),db=new Blocks(dir,true)
 db.begin()
 const root=writer(db,m,n,o);db.commit()
 const base={...counts(db),ms:t()-start,disk:fs.statSync(dir+'/blocks.sqlite').size}
 let rename,revision,second
 if(m!=='A'){
   const tree=new Tree(db,m)
   db.counts={};let at=t();db.begin()
   second=m==='C'?root:writer(db,m,n,o2)
   db.commit();revision={...counts(db),ms:t()-at}
   assert.equal(root===second,m==='C')
   db.counts={};db.begin();at=t()
   const p=names[n>>>1],q='moved/'+p
   const changed=patch(tree,root,new Map([[key(m,o,p),null],[key(m,o,q),q]]))
   db.commit();rename={...counts(db),ms:t()-at}
   db.begin()
   const clean=tree.build(names.map(v=>{const x=v===p?q:v;return [key(m,o,x),x]}))
   assert.equal(changed,clean);db.commit()
   assert.equal(tree.find(root,key(m,o,p)),p)
   assert.equal(tree.find(changed,key(m,o,p)),undefined)
   assert.equal(tree.find(changed,key(m,o,q)),q)
   assert.equal(tree.find(second,key(m,o2,p)),p)
 }
 db.close();return {root,base,revision,rename,second}
}
async function run(m){
 const dir=fs.mkdtempSync(process.env.S+'/nav-')
 const {root,base,revision,rename,second}=prep(dir,m)
 const sorted=names.map(p=>[m==='C'?hash(JSON.stringify(['module',p])):id(o,p),p]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(r=>r[1])
 const expected=sorted.map(p=>id(o,p))
 assert.equal(new Set(expected).size,n)
 const samples=[],points=[]
 let error,controls={},verified=0
 const check=(v,j)=>{
   assert.equal(v.kind,'ready',JSON.stringify(v.reason))
   const entries=v.value.entries
   assert.deepEqual(entries.map(r=>r.recordId),expected.slice(j,j+limit))
   assert.deepEqual(entries.map(r=>r.locations[0].path),sorted.slice(j,j+limit))
   assert.equal(!!v.value.nextCursor,j+limit<n)
   if(j+limit<n)assert.equal(v.value.nextCursor,cursor(m,o,sorted[j+limit-1]))
   return v.value.nextCursor
 }
 const make=()=>session(dir,m,n,o,root)
 for(let rep=0;rep<3;rep++){
   let start=t()
   const h=make()
   const measure=async(label,token,j)=>{
     let v
     try{v=await h.page(token)}catch(e){if(!/limit/.test(e.message))throw e;error=e.message}
     const ms=t()-start
     samples.push({label,rep,ms,...h.metrics()})
     if(error){if(m!=='A')throw Error(error);return}
     return check(v,j)
   }
   error=undefined
   const token=await measure('cold',undefined,0)
   if(!error){
     start=t();await measure('warm',undefined,0)
     start=t();await measure('next',token,limit)
     for(const [label,j] of [['middle',n>>>1],['last',n-5]]){
       const tok=cursor(m,o,sorted[j-1])
       start=t();await measure(label,tok,j)
     }
     start=t();const other=make()
     const v=await other.page(token)
     samples.push({label:'resume',rep,ms:t()-start,...other.metrics()})
     check(v,limit);other.close()
   }
   h.close()
 }
 if(!error){
   const h=make()
   const token=cursor(m,o,sorted[limit-1])
   const reject=async(p)=>{try{return (await p).kind!=='ready'}catch(e){if(/wrong cursor/.test(e.message))return true;throw e}}
   controls.tamper=await reject(h.page(token.slice(0,-2)+'**'))
   const z=session(dir,m,n,o2,second||root)
   controls.stale=await reject(z.page(token));z.close()
   if(m==='C'){
     controls.v1RejectsStable=await reject(h.page(undefined,ArchitectureOverview))
     controls.foreign=await reject(h.page(cursor('B',o,sorted[0])))
     assert.throws(()=>h.lookup(expected[2]),/bare-ID/)
     assert.throws(()=>h.lookup(expected[2],key(m,o,sorted[0])),/invalid locator/)
   }
   assert(Object.values(controls).every(Boolean))
   if(m!=='A'){
     let seed=217
     for(let i=0;i<48;i++){
       seed=(Math.imul(seed,1664525)+1013904223)>>>0
       const j=seed%n
       const k=key(m,o,sorted[j])
       const s=t()
       assert.equal(h.lookup(expected[j],k),expected[j])
       points.push({ms:t()-s,...h.metrics()})
     }
   }
   let token2
   do{
    const v=await h.page(token2)
    token2=check(v,verified)
    verified+=v.value.entries.length
   }while(token2)
   assert.equal(verified,n);h.close()
 }
 log({m,n,base,revision,rename,error,verified,controls,samples,points,peakKiB:process.resourceUsage().maxRSS})
}
async function all(){
 for(const m of ['A','B','C'])await run(m)
 if(n===435){let p=new Prefixes(),i=0;const r=id(o,'probe')
 while(p.active)p.add(i++%2,r)
 log({threshold:i,lanes:p.n})}
}
all().catch(e=>{console.error(e);process.exitCode=1})
