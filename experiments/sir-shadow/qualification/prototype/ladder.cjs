"use strict"
// Source ingest only. No compiler, semantic graph or validation.
const {parentPort,Worker,workerData,isMainThread}=require('node:worker_threads')
const {Tree,hex}=require('../reference/baseline/store.cjs')
const {Blocks}=require('../reference/blocks.cjs')
const fs=require('node:fs'),assert=require('node:assert/strict')
const z=require('node:zlib')
const shapes=['project','packages','shared','generated','cycle','contexts']
const span=10000,t=()=>performance.now()
function make(shape,k,total){
 const lines=[]
 const next=(k+1)%total
 if(shape==='generated'){
   for(let i=0;i<span;i++)lines.push('export const v'+(k*span+i)+'='+i)
 }else{
   const source=shape==='shared'?0:next
   const ref=shape==='packages'?'lib'+source:'./m'+source
   const header=shape==='cycle'||shape==='shared'||shape==='packages'?'import * as other from "'+ref+'";':'export const chunk='+k
   lines.push(header)
   for(let i=0;i<span/5-1;i++){
     lines.push('export function f'+i+'(n:number){','  let x=n+'+(k+i),'  if(x>0) return x;','  return 0;','}')
   }
   lines.push('export function step(n:number){',header.startsWith('import')?'  return other.f0(n)':'  return f1(n)','}','export const key='+k)
 }
 assert.equal(lines.length,span)
 const text=Buffer.from(lines.join('\n')+'\n')
 const claims=shape==='contexts'?[['structural',k],['hypothesis',k%9],['hypothesis',k%17]]:[]
 const profile=shape==='packages'?Math.floor(k/4):0
 return {i:k,bytes:text.byteLength,compressed:z.zstdCompressSync(text).byteLength,digest:hex(text),profile,claims}
}
if(!isMainThread){
 parentPort.on('message',([s,k,n])=>parentPort.postMessage(make(s,k,n)))
}else{
 const cpu=()=>process.cpuUsage()
 async function run(n,w,rep){
   const start=t(),c=cpu()
   const home=fs.mkdtempSync(process.env.S+'/ladder-'),db=new Blocks(home,true)
   const workers=Array.from({length:w},()=>new Worker(__filename,{execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}}))
   const total=n/span,profiles=[],rss=[]
   const poll=setInterval(()=>rss.push(process.memoryUsage.rss()),25)
   const ready=t()
   try{
    for(const shape of shapes){
     const rows=new Array(total)
     let head=0,bytes=0,compressed=0,ipc=0
     const at=t()
     await Promise.all(workers.map(worker=>new Promise((yes,no)=>{
       const send=()=>{
         if(head===total){worker.off('message',receive);worker.off('error',no);yes();return}
         const msg=[shape,head++,total];ipc+=Buffer.byteLength(JSON.stringify(msg));worker.postMessage(msg)
       }
       const receive=r=>{
         assert(!rows[r.i])
         ipc+=Buffer.byteLength(JSON.stringify(r));bytes+=r.bytes;compressed+=r.compressed
         rows[r.i]=[hex(shape+'/'+r.i),r]
         send()
       }
       worker.on('error',no);worker.on('message',receive);send()
     })))
     const writer=t()
     db.begin()
     const root=new Tree(db,'ingest').build(rows)
     db.commit()
     profiles.push({shape,root,bytes,compressed,ipc,ms:t()-at,writer:t()-writer})
    }
   }finally{await Promise.all(workers.map(x=>x.terminate()));db.close();clearInterval(poll)}
   const u=process.cpuUsage(c)
   console.log(JSON.stringify({n,w,rep,profiles,totalMs:t()-start,cpuMs:(u.user+u.system)/1000,peakRss:process.resourceUsage().maxRSS*1024,sampledRss:Math.max(...rss),disk:fs.statSync(home+'/blocks.sqlite').size,workersCreatedMs:ready-start}))
 }
 run(...process.argv.slice(2).map(Number)).catch(e=>{console.error(e);process.exitCode=1})
}
