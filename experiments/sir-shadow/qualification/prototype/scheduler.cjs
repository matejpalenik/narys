"use strict"
const {I,fs,worker,hash,assert,path}=require('../reference/baseline/env.cjs')
const {readNative}=require('../reference/receipt.cjs')
const {Blocks}=require('../reference/blocks.cjs')
const {pack}=require('../reference/baseline/store.cjs')
const t=()=>performance.now()
function once(code,from,to){
 assert.equal(code.split(from).length,2,from)
 return code.replace(from,()=>to)
}
// Isolated instrumentation. Keep pinned files untouched, including the reference.
function isolate(dir){
 const src=path.resolve(__dirname,'../reference')
 fs.cpSync(src,dir,{recursive:true})
 function change(name,apply){
   const f=dir+'/'+name+'.cjs'
   fs.writeFileSync(f,apply(fs.readFileSync(f,'utf8')))
 }
 change('bridge',s=>once(s,'const schedule = slice(',
    'text=replace(text,"ts.createSourceFile(path, text, target, true)","(globalThis.metrics.parsed++,ts.createSourceFile(path, text, target, true))");\n'+
    'text=replace(text,"return ts.createProgram(","globalThis.metrics.programs++; return ts.createProgram(");\n'+
    'const schedule = slice('))
 change('task',s=>once(once(once(s,'    find: readonly(db),','    find: ((read) => (id) => local?.get(id) ?? read(id))(readonly(db)),'),'    create().analyze(body);',
    '    globalThis.reuse.materialize(source,sha,body,checker,establish,create);'),
    'for (const { file, digest } of dir.iterate()) digests.set(file, digest);',
    'for (const { file, digest } of dir.iterate()) {globalThis.metrics.digestVisits++; digests.set(file, digest)}'))
 const helper=path.join(__dirname,'scheduler.cjs')
 change('analyzer',s=>once(once(s,'const planned = plan(', 'const finish = require('+JSON.stringify(helper)+').setup(folder);\nconst planned = plan('),
    '  cache: cache.stats,','  cache: {...cache.stats,...finish()},'))
 return require(dir+'/publish.cjs').write
}
function setup(folder){
 const ts=worker('typescript'),file=worker.resolve('./src/feature/semantic-model/infrastructure/analysis/typescript-body-cache.ts')
 const code=fs.readFileSync(file,'utf8')+'\nexport {BodyBuild};'
 const out=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,esModuleInterop:true,module:ts.ModuleKind.CommonJS}}).outputText
 const api={}
 new Function('require','exports',out)(require('node:module').createRequire(file),api)
 const v8=require('node:v8')
 const prev=process.env.QP
 let prior=new Map()
 if(prev){
    const buffer=fs.readFileSync(prev)
    assert.equal(hash(buffer),process.env.QH)
    prior=v8.deserialize(buffer)
 }
 globalThis.metrics={parsed:0,programs:0,digestVisits:0}
 const cache=globalThis.reuse=new api.BodyBuild(prior,750000)
 return ()=>{
    const b=v8.serialize(cache.files)
    fs.writeFileSync(folder+'/bodies',b,{mode:0o600,flag:'wx'})
    return {...globalThis.metrics,...cache.statistics,cacheBytes:b.length,digest:hash(b)}
 }
}
function plan(x,policy,release){
 // Capture the complete inventory, including absences. Pure data only.
 assert(!x.projects,'explicit compiler projects require separate policy')
 const rows=x.files.map(({path,bytes})=>[path,hash(bytes)])
 const inventory=x.inventoryPaths??rows.map(r=>r[0])
 assert.equal(new Set(inventory).size,inventory.length)
 assert.equal(new Set(rows.map(r=>r[0])).size,rows.length)
 const scope=hash(JSON.stringify([x.origin.repository,release,worker('typescript').version,policy.producer,policy.dependency,x.workspaceRoots??[]]))
 const analysis=hash(JSON.stringify([scope,rows,inventory]))
 const model=hash(JSON.stringify([analysis,policy.model]))
 const admission=hash(JSON.stringify([model,policy.ontology,x.origin,x.startedAt]))
 return {scope,analysis,model,admission}
}
function receipt(dir,i,x,prior){
 const db=new Blocks(dir,true)
 try{
   db.begin()
   const r=readNative(db,i-1)
   assert.equal(r.root,prior.content);assert.equal(r.indexRoot,prior.root)
   assert.equal(r.m.repository,x.origin.repository)
   const b=pack([3,r.root,x.origin.revision,r.indexRoot,{...r.run,startedAt:x.startedAt}])
   db.db.prepare("insert into revisions values(?,?)").run(i,b)
   assert.equal(readNative(db,i).revision,x.origin.revision)
   db.commit()
   return {content:r.root,root:r.indexRoot,cache:{parsed:0,programs:0,reused:0,built:0,digestVisits:0},archiveBlocks:0,indexBlocks:0,archiveBytes:0,indexBytes:0,queue:{bytes:0},stats:{records:0},bodies:0,receipt:b.length}
 }finally{db.close()}
}
class Scheduler{
 constructor(dir,release){
   this.dir=dir;this.release=release;this.write=isolate(dir+'/code')
 }
 async step(x,policy,i){
   const start=t(),p=plan(x,policy,this.release),ms=t()-start
   const dir=this.dir+'/history',folder=this.dir+'/step-'+i
   const reuse=p.analysis===this.previous?.analysis && this.result.contexts===0
   let r
   if(reuse) r=receipt(dir,i,x,this.result)
   else{
     if(p.scope===this.previous?.scope){
       process.env.QP=this.file;process.env.QH=this.digest
     }else{delete process.env.QP;delete process.env.QH}
     try{r=await this.write(x,dir,folder,i)}finally{delete process.env.QP;delete process.env.QH}
     this.digest=r.cache.digest;this.file=folder+'/bodies'
     assert.equal(r.bodies,r.cache.built+r.cache.reused)
   }
   const result={i,contexts:r.stats.contexts??0,planMs:ms,wallMs:t()-start,reuse,modelDirty:p.model!==this.previous?.model,admissionDirty:p.admission!==this.previous?.admission,analyzed:r.cache.built,replayed:r.cache.reused,parses:r.cache.parsed,programs:r.cache.programs,digests:r.cache.digestVisits,materialized:r.stats.records,wire:r.queue.bytes,blocks:r.archiveBlocks,index:r.indexBlocks,bytes:r.archiveBytes+r.indexBytes,cacheBytes:r.cache.cacheBytes||0,scratch:r.scratchAndJournal||0,peakKiB:process.resourceUsage().maxRSS,content:r.content,root:r.root,receipt:512}
   this.previous=p;this.result=result
   return result
 }
}
module.exports={setup,plan,Scheduler}
