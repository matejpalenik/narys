"use strict"
const {assert,app,log,hash}=require('../reference/baseline/env.cjs')
const {spawn}=require("node:child_process")
const {once}=require("node:events")
const {randomBytes}=require("node:crypto")
const {setTimeout:pause}=require('node:timers/promises')
const {budget}=require('../reference/requests.cjs')
const {SirReadEndpoint}=app('./src/feature/semantic-model/api/sir-read-endpoint.ts')
const {SirWorkspaceReads}=app('./src/feature/semantic-model/application/projection/sir-workspace-reads.ts')
const {AsyncLocalStorage}=require('node:async_hooks')
const {id:workspaceId}=app('./tests/browser/workspace-data.ts').browserWorkspace
const {chromium,expect}=app('@playwright/test')
async function free(){
 const s=require("node:net").createServer().listen(0,'127.0.0.1')
 await once(s,'listening')
 const p=s.address().port
 s.close()
 return p
}
module.exports=async({pin,n,root,read,connect,count,ordered,charge})=>{
 const metered=process.argv.includes('--metered')
 let sqlCalls=0
 const pay=(control,k,amount)=>{if(metered)control.charge(k,amount)}
 const ready=value=>({kind:'ready',value}),denied={kind:'failed',reason:'unavailable'}
 const exists=async c=>{
   pay(c,'statements',1);sqlCalls++
   const id=(await read.query("select id from readable where n=$1",[n])).rows[0]?.id
   if(id){pay(c,'bytes',id.length);pay(c,'rows',1)}
   return id===pin.snapshotId
 }
 // One local session, exact signed pin. Lose the navigation cache on restart.
 const request=new AsyncLocalStorage(),issued=new Map()
 const open=control=>{
   const slots=new Map()
   const bounds={hint:issued.get(request.getStore())}
   if(ordered)bounds.compat={bind:p=>{
     assert.deepEqual(p,pin)
     return (assoc,id)=>!assoc&&slots.has(id)?[slots.get(id)]:[]
   }}
   const c=charge.run(metered?control:undefined,()=>connect(root,root,pin,control,bounds))
   if(ordered){
     const old=c.reader.orderedRecords
     c.reader.orderedRecords=async function(q){
       if(q.kinds.length!==1||q.kinds[0]!=='SourceModule')return old.call(this,q)
       assert(q.limit>=1&&q.limit<=10)
       pay(control,'statements',1);sqlCalls++
       const r=await read.query('select rid,slot from visible_modules where n=$1 and rid>$2 order by rid limit $3',[n,Buffer.from(q.after?.slice(-64)||'','hex'),q.limit])
       pay(control,'rows',r.rowCount);pay(control,'items',r.rowCount)
       return r.rows.map(row=>{
         pay(control,'bytes',32+Buffer.byteLength(row.slot))
         const id='urn:narys:sir:record:'+row.rid.toString('hex')
         slots.set(id,require('../reference/reader.cjs').split(row.slot))
         return id
       })
     }
   }
   return c
 }
 const sample=open(budget({}))
 const {repository:repositoryId,revision}=sample.origin
 sample.close()
 assert.equal(revision,pin.revision)
 let fetched=0,permit=true,authorized=false,whole=0
 const store={
  async activeSnapshotId(w,control){return w===workspaceId&&await exists(control)?ready(pin.snapshotId):denied},
  async resolve(w,id,control){
   if(w!==workspaceId||id!==pin.snapshotId||!await exists(control))return denied
   const c=open(control)
   try{
    const snapshot=c.reader.snapshot
    return ready({snapshot,seal:{workspaceId},origins:c.reader.records([snapshot.sourceRevisionId])})
   }finally{c.close()}
  },
  async read(target,control,fn){
    if(target.snapshot.snapshotId!==pin.snapshotId||!await exists(control))return denied
    const c=open(control)
    try{
      const data=await fn(c.reader)
      if(!await exists(control))return denied
      if(data.kind==='ready'&&!process.argv.includes('--no-locator')){
       for(const entry of data.value.entries){
         const loc=c.locator(entry.recordId)
         assert(loc&&loc.snapshotId===pin.snapshotId)
         issued.set(entry.recordId,loc)
         if(issued.size>128)issued.delete(issued.keys().next().value)
       }
      }
      return data
    }finally{c.close()}
  }}
 const never=new Proxy({},{get(){whole++;throw Error('unexpected full read')}})
 const canonicalReads=new SirWorkspaceReads({},never,randomBytes(32).toString('hex'),undefined,store)
 const grant={workspaceId,repositoryId,sessionId:'test',userId:'local-test'}
 const endpoint=new SirReadEndpoint({forRequest:async()=>({workspaceId,repositoryId,targetSaved:true,session:{sessionId:grant.sessionId},canonicalReads,
    access:{authorize:async()=>authorized&&permit?{kind:'allow',grant}:{kind:'deny'}},
    prepareScopedWorkspace:async()=>({authorize:async repo=>repo===repositoryId&&permit?Date.now()+60000:undefined})})})
 const port=await free()
 const baseURL='http://127.0.0.1:'+port,tool='http://127.0.0.1:'+(port+1)
 const server=spawn(process.execPath,['--import','tsx','tests/browser/server.ts',baseURL,'scoped'],{
   cwd:process.env.TESTROOT+'/apps/narys',stdio:['ignore','ignore','pipe'],
   env:{PATH:process.env.PATH,HOME:process.env.HOME,CI:'1',NEXT_TELEMETRY_DISABLED:'1',
    NARYS_TEST_DATABASE_URL:process.env.NARYS_TEST_DATABASE_URL,NARYS_TEST_PUBLIC_REPLAY:new URLSearchParams({repository:repositoryId,before:revision,after:revision,path:'README.md'}).toString()}})
 let browser,errors='',failed,stage='setup'
 server.stderr.on('data',x=>{errors=(errors+String(x)).slice(-1000)})
 const stopped=once(server,'exit')
 const pages=[]
 try{
   for(let i=0;i<150;i++){
     if(server.exitCode!==null)throw Error('closed early '+errors.split('\n').filter(a=>/Error/.test(a))[0]?.split(' at ')[0]?.replace(/:?\/\/[^ ]*/g,'[redacted]'))
     if(await fetch(baseURL).then(()=>true).catch(()=>false))break
     await pause(120)
   }
   browser=await chromium.launch()
   const page=await browser.newPage({baseURL})
   page.setDefaultTimeout(11000)
   stage='sign-in'
   const auth=await page.request.post(tool+'/sign-in/maintainer',{headers:{Origin:tool},maxRedirects:0})
   assert.equal(auth.status(),303)
   stage='setup-app'
   // Same official picker, with a different source selection injected by the server.
   await page.goto('/')
   const repo=page.getByRole('combobox',{name:'Repository'})
   await repo.fill(repositoryId)
   await page.getByRole('option',{name:repositoryId,exact:true}).click()
   const branch=page.getByRole('combobox',{name:'Branch'})
   if((await branch.innerText())!=='main'){await branch.click();await page.getByRole('option',{name:'main'}).click()}
   const set=page.waitForResponse(r=>r.url().endsWith('/setup')&&r.request().method()==='POST')
   await page.getByRole('button',{name:'Build architecture map'}).press('Enter')
   const res=await set
   assert.equal(res.status(),200)
   assert.equal((await res.json()).revision,revision)
   await expect(page.getByRole('heading',{name:'Analysis pending'})).toBeVisible()
   const url=baseURL+'/api/workspaces/'+workspaceId+'/overview'
   assert.equal((await page.request.get(url+'?scope=overview')).status(),202)
   authorized=true
   await page.route(url+'?*',async route=>{
     try{
       const u=route.request().url(),scope=new URL(u).searchParams.get('scope')
       assert.equal(new URL(u).origin,baseURL)
       const t=performance.now(),initial=count(),start=sqlCalls
       const out=await request.run(new URL(u).searchParams.get('anchorId'),()=>endpoint.overview(new Request(u),workspaceId))
       assert.equal(out.headers.get('cache-control'),'private, no-store')
       const body=await out.text(),data=JSON.parse(body),ms=performance.now()-t
       log({case:'ui-api',sql:count()-initial+sqlCalls-start,metered,directory:!!ordered,status:out.status,scope,ms,reads:count()-initial,bytes:Buffer.byteLength(body),entries:data.entries?.length,fields:Object.keys(data)})
       if(metered&&!ordered&&scope==='modules'){
         assert.equal(out.status,422);assert.equal(data.error,"reader-limit")
       }else if(permit){
         assert.equal(out.status,200);assert.equal(data.snapshotId,pin.snapshotId)
         assert.equal(data.revision,revision)
         if(scope==='modules')pages.push(data.entries.map(x=>x.recordId))
       }else assert.equal(out.status,404)
       fetched++
       await route.fulfill({status:out.status,body,headers:{'cache-control':'private, no-store','content-type':'application/json'}})
     }catch(e){failed=e;await route.abort()}
   })
   stage='overview'
   await page.reload()
   const modules=page.getByRole('button',{name:'Modules',exact:true})
   await modules.waitFor()
   await page.getByTitle(revision).first().waitFor()
   stage='modules'
   if(metered&&!ordered){
     const denied=page.waitForResponse(r=>r.url().includes('scope=modules'))
     await modules.click()
     const result=await denied
     assert.equal(result.status(),422)
     log({case:'physical-limit',status:result.status(),whole})
     return
   }
   await modules.click()
   await page.getByRole('heading',{name:'Source modules'}).waitFor()
   stage='selection'
   const first=page.getByRole('button',{name:/^Inspect /}).first()
   await first.press('Enter')
   const panel=page.getByRole('complementary',{name:'Selection'})
   const title=await panel.getByRole('heading',{level:2}).innerText()
   assert(title.length&& (await first.innerText()+' '+await first.getAttribute('aria-label')).includes(title))
   await page.keyboard.press('Escape')
   await panel.waitFor({state:'detached'})
   stage='page-two'
   await page.getByRole('button',{name:'Next page'}).click()
   await page.getByText('Page 2',{exact:true}).waitFor()
   assert.equal(pages.length,2)
   assert.equal(new Set(pages.flat()).size,18)
   if(ordered)assert.deepEqual(pages.flat(),ordered)
   assert.equal(whole,0)
   stage='revoke'
   permit=false
   const deniedResult=await endpoint.overview(new Request(url+'?scope=overview'),workspaceId)
   assert.equal(deniedResult.status,404)
   log({case:'ui-result',scope:'intercepted-local-only',pin:pin.snapshotId,selection:hash(title),disjoint:18,revoked:404,issued:issued.size,whole,fetched})
 }catch(e){
   log({case:'ui-error',stage,category:(failed||e).name,whole,fetched});throw failed||e
 }finally{
   if(browser)await browser.close()
   if(server.exitCode===null)server.kill('SIGTERM')
   await stopped
 }
}
