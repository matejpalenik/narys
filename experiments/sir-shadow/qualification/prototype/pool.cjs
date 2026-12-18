"use strict"
const {assert,fs,log,hash}=require('../reference/baseline/env.cjs')
const {write}=require('../reference/publish.cjs')
const {files,input}=require('./shapes.cjs')
async function run(w,rep){
 assert([1,2,4,8].includes(w))
 const cpu=process.cpuUsage(),at=performance.now()
 const base=fs.mkdtempDisposableSync(process.env.S+'/slots-')
 const results=[]
 let busy=0,next=0,peakJobs=0
 const watchdog=setInterval(()=>{
  if(process.memoryUsage.rss()>7.5*2**30||performance.now()-at>585000){
   log({w,rep,stop:'budget',peak:process.resourceUsage().maxRSS});process.exit(3)
  }
 },100)
 try{
   async function slot(){
    while(next<16){
      const i=next++
      const source=files('single',6000)
      source['last.ts']=files('single',1000)['m0.ts'].split('\n').slice(0,250).join('\n')+'\n'
      assert.equal(Object.values(source).reduce((a,r)=>a+r.split('\n').length-1,0),6250)
      const x=input(source,'single')
      x.origin.repository='workload/unit'+i
      peakJobs=Math.max(++busy,peakJobs)
      const r=await write(x,base.path+'/archive-'+i,base.path+'/work-'+i,0)
      busy--
      assert.equal(r.bodies,625)
      results[i]={id:[r.content,r.root],wire:r.queue.bytes,records:r.stats.records,bodies:r.bodies,bytes:r.bytes,stage:r.scratchAndJournal,writer:r.writerMs,programMs:r.readyMs}
    }
   }
   await Promise.all(Array.from({length:w},slot))
   const duration=performance.now()-at,usage=process.cpuUsage(cpu)
   const sum=k=>results.reduce((a,r)=>a+r[k],0)
   log({w,rep,peakJobs,count:results.length,ms:duration,cpu:(usage.user+usage.system)/1000,peakKiB:process.resourceUsage().maxRSS,digest:hash(JSON.stringify(results.map(r=>r.id))),...Object.fromEntries(['wire','records','bodies','bytes','stage','writer','programMs'].map(k=>[k,sum(k)]))})
 }finally{clearInterval(watchdog);base.remove()}
}
run(...process.argv.slice(2).map(Number)).catch(e=>{console.error(e);process.exitCode=1})
