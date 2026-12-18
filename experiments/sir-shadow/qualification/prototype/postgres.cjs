"use strict"
const {fs,app,hash,assert,log}=require('../reference/baseline/env.cjs')
const {Worker}=require('node:worker_threads')
const {DatabaseSync}=require('node:sqlite')
const {zstdDecompressSync}=require('node:zlib')
const {Client}=app('pg')
const {S,LAB,SRCSTORE}=process.env
const early=process.argv.includes('--original')
const t=()=>performance.now()
const bin=h=>Buffer.from(h,'hex')
const hex=b=>Buffer.from(b).toString('hex')
const clients=new Set()
async function create(read=false){
 const c=new Client()
 c.on('error',()=>{})
 await c.connect();clients.add(c)
 if(read)await c.query('set role trial_reader')
 return c
}
async function one(c,text,values=[]){
 const r=await c.query(text,values)
 assert.equal(r.rows.length,1,text)
 return Object.values(r.rows[0])[0]
}
const lsn=c=>one(c,'select pg_current_wal_insert_lsn()')
const written=async(c,prev)=>Number(await one(c,'select pg_wal_lsn_diff(pg_current_wal_insert_lsn(),$1)',[prev]))
const physical=async c=>Number(await one(c,"select sum(pg_total_relation_size(oid)) from pg_class where relnamespace='public'::regnamespace and relname in ('payload','membership','verified','attempts','visible','head','permits')"))
const show=c=>c.query('select n,id from readable order by n').then(r=>r.rows)
const advance=(c,n,id,gen=2)=>one(c,'select advance($1,$2,$3)',[n,id,gen])
const bytes=(c,n,k)=>one(c,'select v from permitted_blocks where n=$1 and k=$2',[n,k])
async function killed(admin,stage,fn){
 const c=await create(),at=t()
 const pid=await one(c,'select pg_backend_pid()')
 await c.query('begin')
 await fn(c)
 assert.equal(await one(admin,'select pg_terminate_backend($1,2000)',[pid]),true)
 await assert.rejects(c.query('commit'))
 log({case:'terminated',stage,ms:t()-at})
}
function inputs(){
 const {select}=require('../reference/binding.cjs'),start=t()
 const db=new DatabaseSync(SRCSTORE+'/blocks.sqlite',{readOnly:true})
 const lookup=new Map()
 for(const {k,v} of db.prepare('select k,v from blocks').iterate())lookup.set(hex(k),Buffer.from(v))
 const manifests=[],adj=new Map()
 for(const {n,b} of db.prepare('select n,b from revisions order by n').all()){
   const pin=select(SRCSTORE,n)
   const signature=Buffer.from(db.prepare('select b from native_grants where n=?').get(n).b)
   const keys=new Set([pin.content,pin.root])
   for(const k of keys){
     if(!adj.has(k)){
       const data=zstdDecompressSync(lookup.get(k),{maxOutputLength:32*1024*1024})
       assert.equal(hash(data),k)
       const children=[...new Set(Array.from(data.toString().matchAll(/"([0-9a-f]{64})"/g),m=>m[1]).filter(h=>lookup.has(h)))]
       adj.set(k,children)
     }
     for(const child of adj.get(k))keys.add(child)
   }
   manifests.push({n,receipt:Buffer.from(b),signature,pin,keys,root:bin(hash(JSON.stringify([pin.root,pin.content])))})
 }
 db.close()
 log({case:'prepare',ms:t()-start,blocks:lookup.size,visited:adj.size,manifests:manifests.map(r=>r.keys.size)})
 return {lookup,manifests}
}
async function stage(c,manifest,loaded,lookup){
 const {root,keys,receipt,signature,n,pin}=manifest
 const first=t(),start=await lsn(c),before=await physical(c)
 const delta=Array.from(keys).filter(k=>!loaded.has(k))
 await c.query('begin')
 for(let j=0;j<delta.length;j+=256){
   const b=delta.slice(j,j+256)
   await c.query('insert into payload select k,v,sha256(v) from unnest($1::bytea[],$2::bytea[]) as r(k,v)',[b.map(bin),b.map(k=>lookup.get(k))])
 }
 let members=0
 if(!await one(c,'select exists(select from membership where root=$1)',[root])){
   const rows=Array.from(keys)
   for(let j=0;j<rows.length;j+=2048){const part=rows.slice(j,j+2048);await c.query('insert into membership select $1,k from unnest($2::bytea[]) as k',[root,part.map(bin)]);members+=part.length}
 }
 const fields=[n,pin.snapshotId,root,receipt,signature,keys.size]
 if(!early)fields.push(bin(hash(Buffer.concat([...keys].sort().map(bin)))))
 await c.query('insert into verified values('+fields.map((_,j)=>'$'+(j+1)).join(',')+')',fields)
 await c.query("insert into attempts values($1,2,clock_timestamp()+interval '10 minutes')",[n])
 await c.query('commit')
 for(const k of delta)loaded.add(k)
 log({case:'staged',n,ms:t()-first,newBlocks:delta.length,membershipWrites:members,bytes:(await physical(c))-before,wal:await written(c,start)})
}
// Bridge true compact block reads into the synchronous experimental reader.
// Metadata is request scoped. The SQLite copy contains zero data/index blocks.
async function project(read,manifests,ordered){
 const charge=new (require('node:async_hooks').AsyncLocalStorage)()
 const mem=new SharedArrayBuffer(32*1024*1024+8)
 const worker=new Worker(__dirname+'/bridge-pg.cjs',{workerData:mem,execArgv:[]})
 const state=new Int32Array(mem,0,2)
 const wait=()=>{if(Atomics.wait(state,0,0,10000)==='timed-out'||state[1]<0)throw Error('denied PG block')}
 const store=require('../reference/blocks.cjs')
 const {Blocks}=store
 let index,total=0
 store.Blocks=class extends Blocks{
    constructor(dir){
     super(dir)
     const control=charge.getStore()
     this.lookup={get:k=>{
       control?.charge('statements',1)
       Atomics.store(state,0,0);worker.postMessage({n:index,k});wait();total++
       control?.charge('rows',1);control?.charge('bytes',state[1]);return {v:Buffer.from(new Uint8Array(mem,8,state[1]))}
     }}
    }
 }
 try{
   wait()
   const {connect}=require('../reference/direct.cjs')
   const {execute,budget}=require('../reference/requests.cjs')
   const {inspect}=require('../reference/inspect.cjs')
   for(const {pin,n} of manifests){
     const root=fs.mkdtempSync(LAB+'/private/read-')
     const meta=new Blocks(root,true)
     meta.db.exec('create table revisions(n int primary key,b blob);create table native_grants(n int primary key,b blob);create table directory(content blob primary key,digest blob)')
     const r=(await read.query("select * from readable where n=$1",[n])).rows[0]
     assert.equal(r.id,pin.snapshotId)
     meta.db.prepare('insert into revisions values(?,?)').run(n,r.receipt)
     meta.db.prepare('insert into native_grants values(?,?)').run(n,r.signature)
     meta.db.prepare('insert into directory values(?,?)').run(bin(pin.content),bin(pin.root))
     meta.close()
     index=n
     const cases=JSON.parse(fs.readFileSync(S+'/cases-'+n)),hints=JSON.parse(fs.readFileSync(S+'/hints-'+n))
     const picks=[cases.findIndex(r=>r.q.kind==='page'&&r.q.scope.kind==='modules'),...cases.flatMap((r,i)=>r.q.kind==='body'&&r.status==='graph'?[i]:[]).slice(0,6),cases.findIndex(r=>r.q.kind==='callers'&&r.status==='ready')]
     for(const j of picks){
       if(j<0)continue
       const q=cases[j].q,control=budget(q),at=t();total=0
       const c=connect(root,root,pin,control,{hint:hints[j]})
       try{
         const r=await execute(c.reader,control,q)
         const ms=t()-at,count=total
         assert.equal(r.digest,cases[j].digest)
         const notes=q.kind==='body'?await inspect(c.reader,control,q,{...c,source:{read:(o,p)=>{
           assert.deepEqual(o,c.origin)
           return require('node:child_process').execFileSync('git',['--no-replace-objects','--no-lazy-fetch','cat-file','blob',o.revision+':'+p])
         }}}):[]
         log({case:'pg-engine',n,kind:q.kind,ms,reads:count,exact:true,inspector:notes.map(r=>r.status),allReads:total})
       }finally{c.close()}
     }
     if(n===manifests.length-1&&process.argv.includes('--ui'))await require('./browser.cjs')({pin,n,root,read,connect,count:()=>total,ordered,charge})
   }
 }finally{store.Blocks=Blocks;worker.postMessage(null);await worker.terminate()}
}
async function directory(admin,read,manifests){
 const {open}=require('../reference/reader.cjs'),{M}=require('../reference/baseline/env.cjs')
 const start=await lsn(admin)
 await admin.query(`create table module_search(n int references verified(n),rid bytea,slot text,primary key(n,rid));
 create view visible_modules with(security_barrier=true) as select n,rid,slot from readable join module_search using(n);
 grant select on visible_modules to trial_reader`)
 let expected
 for(const {pin,n} of manifests){
   const at=t(),v=open(SRCSTORE,n)
   const result=[]
   try{
    assert.equal(v.snapshotId,pin.snapshotId)
    for(const slot of v.byType(M.classes.SourceModule.iri))result.push([v.decode.publicId(slot),slot])
    await admin.query('insert into module_search select $1,* from unnest($2::bytea[],$3::text[])',[n,result.map(r=>bin(r[0].slice(-64))),result.map(r=>r[1])])
    expected=result.map(r=>r[0]).sort().slice(0,18)
    log({case:'ordered-built',n,ms:t()-at,reads:v.db.reads,rows:result.length})
   }finally{v.db.close()}
 }
 log({case:'ordered-extra',bytes:Number(await one(admin,"select pg_total_relation_size('module_search')")),wal:await written(admin,start)})
 await admin.query('delete from permits')
 assert.equal((await read.query("select * from visible_modules limit 1")).rowCount,0)
 await admin.query("insert into permits values('test','trial_reader')")
 return expected
}
async function main(){
 assert.equal(process.env.PGHOST,'127.0.0.1')
 assert.equal(process.env.PGDATABASE,'narys_test')
 const admin=await create()
 assert.equal(await one(admin,'select current_user'),'narys_temp')
 const {lookup,manifests:m}=inputs()
 const dbBefore=await physical(admin),start=await lsn(admin)
 await admin.query(fs.readFileSync(__dirname+(early?'/count-only.sql':'/visibility.sql'),'utf8'))
 const read=await create(true),peer=await create()
 const seen=new Set()
 await assert.rejects(read.query('select * from payload'),/permission denied/)
 const first=m[0],root=bin(first.pin.content)
 await killed(admin,'payload',async c=>{
   await c.query('insert into payload values ($1,$2,sha256($2))',[root,lookup.get(first.pin.content)])
   assert.deepEqual(await show(read),[])
 })
 assert.equal(await one(admin,'select count(*) from payload'),'0')
 for(const row of m)await stage(admin,row,seen,lookup)
 assert.deepEqual(await show(read),[])
 const id=i=>m[i].pin.snapshotId
 await assert.rejects(advance(peer,1,id(1)),/out of order/)
 await assert.rejects(advance(peer,0,id(0),1),/stale/)
 await assert.rejects(advance(peer,0,id(1)),/conflict/)
 await admin.query("update attempts set expiry=clock_timestamp()-interval '1 minute' where n=0")
 await assert.rejects(advance(peer,0,id(0)),/stale/)
 await admin.query("update attempts set expiry=clock_timestamp()+interval '10 minutes' where n=0")
 await admin.query('delete from membership where root=$1 and k=$2',[first.root,root])
 await assert.rejects(advance(peer,0,id(0)),/incomplete/)
 await admin.query('insert into membership values($1,$2)',[first.root,root])
 await admin.query("begin")
 try{
   assert.equal((await admin.query('delete from membership where root=$1 and k=$2',[first.root,root])).rowCount,1)
   assert.equal((await admin.query('insert into membership select $1,k from payload where k<>$2 and k not in(select k from membership where root=$1) limit 1',[first.root,root])).rowCount,1)
   if(early){
     assert.equal(await advance(admin,0,id(0)),'advanced')
     log({case:'counterexample',sameCount:true,admittedIncomplete:true,rolledBack:true})
   }else{
     await assert.rejects(advance(admin,0,id(0)),/wrong membership/)
     log({case:'fixed-digest',sameCount:true,admittedIncomplete:false,rolledBack:true})
   }
 }finally{await admin.query('rollback')}
 await killed(admin,'partial-activation',async c=>{
   await c.query("insert into visible values ('test',0,$1)",[id(0)])
   assert.deepEqual(await show(read),[])
 })
 await killed(admin,'before-commit',async c=>{
   await advance(c,0,id(0));assert.deepEqual(await show(read),[])
 })
 assert.equal(await one(admin,'select n from head'),-1)
 const recovery=t()
 const results=await Promise.all([advance(admin,0,id(0)),advance(peer,0,id(0))])
 assert.deepEqual(results.sort(),['advanced','already'])
 log({case:'recovered',ms:t()-recovery,tests:['stale','expired','order','conflicting-id','missing-member','duplicate-concurrent','partial','post-rollback']})
 await assert.rejects(advance(admin,0,id(1)),/conflict/)
 assert.deepEqual(await show(read),[{n:0,id:id(0)}])
 for(const {n,pin} of m.slice(1)){
   const stamp=await lsn(admin),now=t()
   assert.equal(await advance(admin,n,pin.snapshotId),'advanced')
   log({case:'activated',n,ms:t()-now,wal:await written(admin,stamp)})
 }
 assert.deepEqual(await show(read),m.map(({n,pin})=>({n,id:pin.snapshotId})))
 const retained=await bytes(read,0,root)
 assert.equal(hash(zstdDecompressSync(retained)),first.pin.content)
 await admin.query('update payload set v=$2 where k=$1',[root,Buffer.from('bad')])
 assert.equal((await read.query('select * from permitted_blocks where k=$1 and n=0',[root])).rowCount,0)
 await admin.query('update payload set v=$2 where k=$1',[root,retained])
 await admin.query('delete from permits')
 assert.deepEqual(await show(read),[])
 assert.equal((await read.query('select * from permitted_blocks where k=$1',[root])).rowCount,0)
 await admin.query("insert into permits values('test','trial_reader')")
 await assert.rejects(admin.query('delete from payload where k=$1',[root]),/foreign key/)
 await admin.query("insert into payload values(sha256('orphan'), 'bad',sha256('bad'))")
 const clean='delete from payload p where not exists(select from membership m where m.k=p.k)'
 await killed(admin,'gc',async c=>{assert.equal((await c.query(clean)).rowCount,1)})
 assert.equal((await admin.query(clean)).rowCount,1)
 assert.equal((await admin.query(clean)).rowCount,0)
 assert.deepEqual(await bytes(read,0,root),retained)
 log({case:'storage',durable:(await physical(admin))-dbBefore,wal:await written(admin,start),rows:seen.size,tests:['acl-revoke','historical','corrupt','gc-reachability','gc-resume']})
 const ordered=process.argv.includes('--ordered')?await directory(admin,read,m):undefined
 // The offline builder imports reader.cjs with the file-backed Blocks class.
 // Re-load the connector for the PostgreSQL-only consumer after bootstrap.
 if(ordered)delete require.cache[require.resolve('../reference/reader.cjs')]
 await project(read,m,ordered)
 log({case:'end',peakKiB:process.resourceUsage().maxRSS})
}
main().catch(e=>{console.error(e.message.slice(0,170),e.stack?.split('\n').slice(1,3));process.exitCode=1}).finally(async()=>{for(const c of clients)await c.end().catch(()=>{})})
