"use strict"
const {Blocks,Tree,patch,modulePath,key,origin}=require('./navigation.cjs')
const {assert,fs,log}=require('../reference/baseline/env.cjs')
const t=()=>performance.now()
function run(rep,n,mode,edit){
 const dir=fs.mkdtempSync(process.env.S+'/history-index-')
 let db=new Blocks(dir,true),tree=new Tree(db,mode)
 db.db.exec('create table snapshots(seq int primary key, revision blob, root blob) without rowid')
 const pin=db.db.prepare('insert into snapshots values(?,?,?)')
 const size=()=>fs.statSync(dir+'/blocks.sqlite').size
 const names=Array.from({length:n},(_,i)=>modulePath(i)),rows=o=>names.map(p=>[key(mode,o,p),p])
 let root,base,ms=0,bs=0,bytes=0
 for(let r=1;r<=1000;r++){
   const o=origin(n,r),j=(r*113)%n,old=names[j],p='move/'+r+'.ts'
   db.counts={}
   const at=t()
   db.begin()
   if(r>1&&edit)names[j]=p
   if(r===1||mode==='B')root=tree.build(rows(o))
   else if(edit)root=patch(tree,root,new Map([[key(mode,o,old),null],[key(mode,o,p),p]]))
   pin.run(r,Buffer.from(o.revision,'hex'),Buffer.from(root,'hex'));db.commit();ms+=t()-at
   if(r===1)base=size()
   else for(const c of Object.values(db.counts)){bs+=c.added;bytes+=c.bytes}
   if([10,100,1000].includes(r)){
     const disk=size()
     const rebuilt=tree.build(rows(o).sort(([a],[b])=>a<b?-1:1))
     assert.equal(rebuilt,root)
     if(!edit&&mode==='C')assert.equal(bs,0)
     log({rep,n,mode,edit,r,base,disk,extra:disk-base,blocks:bs,bytes,ms,root})
   }
 }
 db.close()
 db=new Blocks(dir);tree=new Tree(db,mode)
 for(let q=1;q<=256;q++){
   const r=(q*827)%1000+1,j=(q*37)%n,o=origin(n,r)
   let p=modulePath(j)
   if(edit)for(let a=r;a>1;a--)if((a*113)%n===j){p='move/'+a+'.ts';break}
   const stored=db.db.prepare('select revision,root from snapshots where seq=?').get(r)
   assert.equal(Buffer.from(stored.revision).toString('hex'),o.revision)
   assert.equal(tree.find(Buffer.from(stored.root).toString('hex'),key(mode,o,p)),p)
 }
 log({rep,n,mode,edit,historical:256,reads:db.reads});db.close()
}
for(const rep of [1,2])for(const [n,mode] of [[435,'B'],[435,'C'],[50000,'C']])for(const edit of [false,true])run(rep,n,mode,edit)
