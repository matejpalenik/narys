"use strict"
const {assert,fs,log}=require('../reference/baseline/env.cjs')
const {write}=require('../reference/publish.cjs')
const {readNative}=require('../reference/receipt.cjs')
const {open}=require('../reference/reader.cjs')
const {Blocks}=require('../reference/blocks.cjs')
const {specimen}=require('./admission.cjs')
const {spawnSync}=require('node:child_process')
const t=()=>performance.now()
function requireRoots(dir,one,two){
 const db=new Blocks(dir,true)
 try{
   assert.equal(db.db.prepare('pragma integrity_check').get().integrity_check,'ok')
   const read=i=>{const r=readNative(db,i);return [r.root,r.indexRoot]}
   assert.deepEqual(read(0),[one.content,one.root])
   if(!two)assert.throws(()=>read(1),/absent receipt/)
   else assert.deepEqual(read(1),[two.content,two.root])
 }finally{db.close()}
 assert.throws(()=>open(dir,1))
}
async function run(){
 const w=fs.mkdtempSync(process.env.S+'/crash-')
 const first=await write(specimen(0),w+'/v0',w+'/a',0)
 fs.cpSync(w+'/v0',w+'/latest',{recursive:true})
 const second=await write(specimen(1),w+'/latest',w+'/b',1)
 const stages=second.marks.map(r=>r.label)
 assert.equal(new Set(stages).size,stages.length)
 for(const stage of stages){
    const dir=w+'/staged-'+stage
    fs.cpSync(w+'/v0',dir,{recursive:true})
    const r=spawnSync(process.execPath,[...process.execArgv,__filename,'child',dir,stage],{timeout:25000})
    assert.equal(r.signal,'SIGKILL',r.stderr?.toString().slice(-300))
    const tick=t()
    requireRoots(dir,first,stage==='closed'?second:null)
    if(stage!=='closed')await write(specimen(1),dir,dir+'-recovered',1)
    requireRoots(dir,first,second)
    log({stage,committed:stage==='closed',killed:true,recovered:t()-tick,history:true,unadmitted:true})
 }
}
function child(){
 const [dir,label]=process.argv.slice(3)
 assert(dir.startsWith(process.env.S+'/crash-'))
 return write(specimen(1),dir,dir+'-crashed',1,{fault:at=>{if(at===label)process.kill(process.pid,'SIGKILL')}})
}
;(process.argv[2]==='child'?child():run()).catch(e=>{console.error(e);process.exitCode=1})
