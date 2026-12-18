"use strict"
const {I,app,worker,assert,hash,R,fs,clock,path}=require('../reference/baseline/env.cjs')
const {Tree}=require('../reference/baseline/store.cjs')
const {Blocks}=require('../reference/blocks.cjs')
const {ledger,salt,patch}=require('../reference/directory.cjs')
const {load}=require('../reference/routes.cjs')
const {budget,paging}=require('../reference/requests.cjs')
const {ArchitectureOverview}=app('@narys/projection/engine')
const {createHmac,randomBytes,timingSafeEqual}=require('node:crypto')
const {ProjectionKeys}=require(path.resolve('packages/projection/src/projection-keys.ts'))
const {ProjectionPaging}=require(path.resolve('packages/projection/src/projection-paging.ts'))
const pins=app('@narys/projection/scoped-policy-pins.json')
const secret=randomBytes(32)
const pageContext={...paging,cursorSecret:secret.toString('hex')}
const scope={kind:'modules'},context={kind:'contextless'},limit=12
const kind='SourceModule'
const origin=(n,r=1)=>({repository:'workload/modules',revision:hash([n,r].join('/')).slice(0,40)})
const modulePath=i=>'f'+i+'.ts'
const identity=p=>({policy:'source-declaration',key:I.tuple(['module',p])})
const id=(o,p)=>I.recordId(o,identity(p))
const key=(mode,o,p)=>mode==='C'?hash(I.tuple(['module',p])):id(o,p).slice(-64)
const profile=(m)=>m==='C'?'private/stable-module/2':'architecture-overview/v1'
const sid=(o)=>'urn:narys:sir:snapshot:'+hash('private/fixture'+JSON.stringify(o))
const sig=(k,b)=>createHmac('sha256',secret).update(JSON.stringify([pageContext.workspaceId,profile('C'),b,k])).digest('base64url')
function seal(k,b){return 's2.'+k+'.'+sig(k,b)}
function resume(token,b){
 const ok=/^s2\.([0-9a-f]{64})\.([\w-]{43})$/.exec(token)
 if(!ok||!timingSafeEqual(Buffer.from(ok[2]),Buffer.from(sig(ok[1],b))))throw Error('wrong cursor')
 return ok[1]
}
function cursor(m,o,p){
 const binding=ProjectionKeys.key('scope',[profile(m),pins.policyDigest,sid(o),context,scope,limit])
 return m==='C'?seal(key(m,o,p),binding):new ProjectionPaging(pageContext).issue(id(o,p),binding)
}
// Private policy fork. Never bypass the stricter order check on v1.
function stableProjection(){
 const file=path.resolve('packages/projection/src/architecture-overview.ts')
 const ts=worker('typescript')
 let code=fs.readFileSync(file,'utf8')
 for(const [a,b] of [
 ["'architecture-overview/v1'",JSON.stringify(profile('C'))],
 ['CanonicalIdentity.decodeRecordId(cursors.verify(query.cursor, binding))','reader.resume(query.cursor,binding)'],
 ['cursors.issue(last, binding)','reader.seal(reader.order(last),binding)'],
 ["key <= (keys[i - 1] ?? after ?? '')","reader.order(key) <= (i ? reader.order(keys[i-1]) : (after ?? ''))"]
 ]){assert.equal(code.split(a).length,2);code=code.replace(a,b)}
 const output=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText
 const exports={}
 new Function('require','exports',output)(require('node:module').createRequire(file),exports)
 return exports.ArchitectureOverview
}
const v2=stableProjection()
function* successor(tree,root,after='',depth=0){
 const [branch,rows]=tree.get(root)
 if(!branch){for(const r of rows)if(r[0]>after)yield r;return}
 const prefix=after[depth]||''
 for(const [ch,h] of rows){
   if(ch<prefix)continue
   yield* successor(tree,h,ch===prefix?after:'',depth+1)
 }
}
function writer(db,mode,n,o){
 const tree=new Tree(db,mode==='A'?'catalog/'+kind:mode)
 const rows=Array.from({length:n},(_,i)=>{
   const p=modulePath(i)
   if(mode!=='A')return [key(mode,o,p),p]
   const digest=db.put('catalog',[[0,identity(p)]])
   return [digest,digest]
 })
 const root=tree.build(rows)
 if(mode!=='A')return root
 const content=hash('files'+n)
 const digest=db.put(salt,{content,files:content,catalog:{[kind]:root}})
 ledger(db,true).insert(content,digest)
 return digest
}
function session(dir,mode,n,o,root){
 const db=new Blocks(dir)
 const tree=new Tree(db,mode)
 let identities,work,records,order,control,initial,materialized
 const reset=()=>{
   initial=[db.reads,db.decoded,db.byteReads]
   work=0;identities=0;records=new Map();order=new Map();control=budget({});materialized=0
 }
 reset()
 const tick=()=>{if(++work>350000)throw Error('work-limit');if(!(work&63))control.charge('items',0)}
 db.onFetch=()=>{if(db.reads-initial[0]>8192||db.decoded-initial[1]>128*1024*1024)throw Error('block-limit');control.charge('items',0)}
 const decode=(_,v)=>{if(++identities>50000)throw Error('identity-limit');return I.recordId(o,v.identity)}
 const content=hash('files'+n)
 const routes=mode==='A'?load(db,{root},{root:content,m:{files:content},decode:{fromPage:decode}},tick):null
 const r={policy:'revision',key:I.tuple([o.repository,o.revision])}
 const rev={id:I.recordId(o,r),identity:r,kind:'SourceRevision',repositoryIdentifier:o.repository,revisionIdentifier:o.revision,evidenceIds:[]}
 const run={id:'ts-'+hash(o.revision).slice(0,43),producer:'typescript',producerVersion:worker('typescript').version,inputSha256:hash('generated'+n),startedAt:clock}
 function materialize(p){
   const evidence={policy:'source-span',key:I.tuple([o.repository,o.revision,p,0,21,'line'])}
   const e={id:I.recordId(o,evidence),kind:'SourceSpan',identity:evidence,path:p,startByte:0,endByteExclusive:21,granularity:'line',revisionId:rev.id,fileSha256:hash('export function a(){}'),startLine:1,endLine:1,evidenceIds:[]}
   const m={kind,id:id(o,p),identity:identity(p),descriptiveName:p,evidenceIds:[e.id]}
   records.set(m.id,m);records.set(e.id,e);materialized+=2
   return m.id
 }
 function orderedRecords(q){
   assert.deepEqual(q.kinds,[kind]);control.charge('statements',1)
   const result=[]
   if(routes){
     const rows=routes.catalog(kind,true)
     const file=i=>JSON.parse(db.get('catalog',rows[i][0])[0][1].key)[1]
     let lo=0,hi=rows.length
     if(q.after)while(lo<hi){
       const j=(lo+hi)>>>1;control.charge('items',1)
       if(id(o,file(j))<=q.after)lo=j+1;else hi=j
     }
     for(let i=lo;i<Math.min(rows.length,lo+q.limit);i++){tick();result.push(materialize(file(i)))}
   }else{
     for(const [k,p] of successor(tree,root,q.after?.slice(-64))){
       tick();const record=materialize(p)
       assert.equal(key(mode,o,p),k);order.set(record,k);result.push(record)
       if(result.length===q.limit)break
     }
   }
   control.charge('items',result.length);return result
 }
 const fromId=x=>{if(x===rev.id)return rev;assert(records.has(x),'unknown entry');return records.get(x)}
 const reader={snapshot:{snapshotId:sid(o),schemaVersion:'0.1.0-draft.4',sourceRevisionId:rev.id},contextless:true,order(x){assert(order.has(x));return order.get(x)},resume,seal,orderedRecords,
   records:ids=>ids.map(fromId),associations:()=>[],coverage:()=>[],contexts:()=>[],
   provenance({subjectIds}){
     const facts=subjectIds.flatMap(x=>Array.from(R.local(fromId(x)),st=>({subjectId:x,predicateIri:st.predicate,object:st.object,supports:[{runId:run.id,basis:'deterministic',evidenceIds:fromId(x).evidenceIds}]})))
     return {runs:[run],facts,associations:[]}
   }}
 function metrics(){return {reads:db.reads-initial[0],decoded:db.decoded-initial[1],bytes:db.byteReads-initial[2],work,identities,materialized}}
 return {reader,db,metrics,close:()=>db.close(),
   async page(token,engine=mode==='C'?v2:ArchitectureOverview){
    reset();routes?.clear(true)
    return engine.read(reader,{snapshotId:sid(o),context,scope,limit,cursor:token},control,pageContext)
   },
   lookup(publicId,locator){
     reset()
     if(mode==='A'||(mode==='C'&&!locator))throw Error('bare-ID-unavailable')
     const p=tree.find(root,mode==='B'?publicId.slice(-64):locator)
     if(!p||id(o,p)!==publicId)throw Error('invalid locator')
     return materialize(p)
   }}
}
module.exports={Blocks,Tree,patch,ArchitectureOverview,session,writer,modulePath,key,id,origin,limit,cursor,successor}

module.exports.experimental={v2,seal,resume}
