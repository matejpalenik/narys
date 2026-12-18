"use strict"
const {hash,clock,fs,log,assert}=require('../reference/baseline/env.cjs')
const {Scheduler}=require('./scheduler.cjs')
const {TS,SirDraft}=require('../reference/baseline/env.cjs')
const {restore,open}=require('../reference/reader.cjs')
function files(shape,n){
 const code={}
 const chunk=['giant','monster'].includes(shape)?n:1000
 for(let k=0;k<n/chunk;k++){
    let p='m'+k+'.ts',v=''
    if(shape==='packages'||shape==='overlap'){
       const d='p'+k+'/'
       p=d+'index.ts'
       code[d+'tsconfig.json']=JSON.stringify({compilerOptions:{strict:true,noLib:true},files:shape==='overlap'?['index.ts','../s.ts']:['index.ts']})
    }
    const graph=['shared','cycle','overlap'].includes(shape)
    const target=shape==='cycle'?'./m'+((k+1)%(n/chunk)):shape==='overlap'?'../s':'./s'
    if(graph)v+="import {f0 as child} from '"+target+"';\n"
    if(shape==='function'||shape==='monster'){
        v="export function big(n:number){\n"
        for(let i=0;i<chunk-3;i++)v+=" n++\n"
        v+=" return n\n}\n"
    }else{
      for(let j=0;j<chunk/10;j++){
        v+='export function f'+j+'(n: number) {\n  let a = n;\n  if (a > '+j+') {\n    a++;\n  }\n  if (a < 0) {\n    return 0;\n  }\n  return '+(graph?'child(a)':'a')+';\n}\n'
      }
    }
    code[p]=v
 }
 if(shape==='shared'||shape==='overlap')code['s.ts']='export function f0(a:number){return a}\n'
 return code
}
function input(code,shape){
 const files=Object.entries(code).map(([path,text])=>({path,bytes:Buffer.from(text)}))
 return {files,workspaceRoots:[],inventoryPaths:files.map(r=>r.path),origin:{repository:'example/shape',revision:hash(JSON.stringify(code)).slice(0,40)},startedAt:clock}
}
async function run(){
 const shape=process.argv[2],n=Number(process.argv[3])
 const source=files(shape,n)
 const x=input(source,shape)
 let lines=x.files.filter(f=>f.path.endsWith('.ts')).reduce((a,r)=>a+r.bytes.toString().split('\n').length-1,0)
 const dir=fs.mkdtempSync(process.env.S+'/shape-')
 const task=new Scheduler(dir,await require('../reference/trust.cjs').implementation())
 const cpu=process.cpuUsage()
 const monitor=setInterval(()=>{if(process.memoryUsage.rss()>7.5*2**30||performance.now()>585000){log({shape,lines,status:'budget-stop',rss:process.memoryUsage.rss()});process.exit(3)}},100);monitor.unref()
 try{
  const v=await task.step(x,{},0)
  const used=process.cpuUsage(cpu)
  let exact
  if(lines<12000){
    const view=open(dir+'/history',0,{privateView:true})
    const d=SirDraft.deterministic(restore(view).body)
    view.db.close()
    const oracle=new TS().extract(x)
    assert.deepEqual(d.candidate(),oracle.candidate());exact=true
  }
  log({shape,lines,...v,exact,cpuMs:(used.user+used.system)/1000,db:fs.statSync(dir+'/history/blocks.sqlite').size})
 }catch(e){log({shape,lines,failed:e.name,why:e.message.slice(0,94),peakKiB:process.resourceUsage().maxRSS})}
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1})
module.exports={files,input}
