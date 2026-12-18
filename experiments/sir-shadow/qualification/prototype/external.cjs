"use strict"
const {execFileSync}=require('node:child_process')
const {gunzipSync}=require('node:zlib')
const {assert,clock,hash,fs,log,SirDraft,TS}=require('../reference/baseline/env.cjs')
const {open,restore}=require('../reference/reader.cjs')
const {Scheduler}=require('./scheduler.cjs')
function read(archive,repository){
 const b=fs.readFileSync(archive)
 const tar=gunzipSync(b,{maxOutputLength:128*1024*1024})
 const revision=/comment=([0-9a-f]{40})\n/.exec(tar.subarray(512,1024).toString())[1]
 const get=(...args)=>execFileSync('/usr/bin/tar',args.map(a=>a==='-'?archive:a),{timeout:10000,maxBuffer:40*1024*1024})
 assert(tar.byteLength>1024)
 const paths=get('-tf','-').toString().trim().split('\n').filter(k=>!k.endsWith('/'))
 assert.equal(new Set(paths.map(k=>k.split('/')[0])).size,1)
 const inventoryPaths=paths.map(k=>k.slice(k.indexOf('/')+1))
 const files=[]
 for(const [j,path] of inventoryPaths.entries()){
    if(!/\.(?:tsx?|mts|cts)$|(^|\/)(?:package|tsconfig(?:\.[^/]+)?)\.json$/.test(path))continue
    assert(!path.startsWith('/')&&!path.split('/').includes('..')&&!/[\[\]*?]/.test(path))
    files.push({path,bytes:get('-xOf','-',paths[j])})
 }
 assert(files.length>0)
 const input={origin:{repository,revision},files,inventoryPaths,startedAt:clock,workspaceRoots:[]}
 return {input,meta:{repository,revision,tarHash:hash(b),paths:paths.length,files:files.length,lines:files.filter(x=>!x.path.endsWith('.json')).reduce((n,r)=>n+r.bytes.toString().trimEnd().split('\n').length,0)}}
}
async function run(){
 const [archive,repository]=process.argv.slice(2)
 const {input,meta}=read(archive,repository)
 const dir=fs.mkdtempSync(process.env.S+'/public-')
 const task=new Scheduler(dir,await require('../reference/trust.cjs').implementation())
 let v,phase='write'
 try{
   v=await task.step(input,{},0)
   phase='restore'
   const view=open(dir+'/history',0,{privateView:true}),d=SirDraft.deterministic(restore(view).body)
   view.db.close()
   const start=performance.now()
   phase='independent'
   const expected=new TS().extract(input),s=expected.candidate()
   const oracleMs=performance.now()-start
   phase='compare'
   assert.equal(d.assembly.id,expected.assembly.id)
   assert.equal(d.candidate().snapshotId,s.snapshotId)
   assert.deepEqual(d.candidate(),s)
   const counts=Object.fromEntries(['SourceModule','AnalysisGap','Callable','ControlFlowTransition'].map(kind=>[kind,s.records.filter(r=>r.kind===kind).length]))
   log({...meta,...v,oracleMs,counts,exact:true,physical:fs.statSync(dir+'/history/blocks.sqlite').size,assembly:d.assembly.id,facts:s.provenance.facts.length,oraclePeakKiB:process.resourceUsage().maxRSS})
 }catch(e){log({...meta,...v,failed:phase,reason:e.name,diagnostic:hash(e.message)});console.error(e.message.slice(0,118))}
}
run().catch(e=>{console.error(e);process.exitCode=1})
