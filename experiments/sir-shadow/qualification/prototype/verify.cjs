"use strict"
// No credentials, source repositories, database, external files or running services required.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const dir=process.env.Q_EVIDENCE||path.join(__dirname,'../evidence')
const text=name=>fs.readFileSync(path.join(dir,name),'utf8')
const rows=f=>text(f+'.jsonl').trim().split('\n').map(JSON.parse)
const sum=(a,f=x=>x)=>a.reduce((s,x)=>s+f(x),0)
const max=(a,f=x=>x)=>Math.max(...a.map(f))
function distribution(ms){
 const all=ms.slice().sort((a,b)=>a-b)
 const pct=n=>Number(all[Math.ceil(all.length*n/100)-1].toFixed(3))
 assert(all.length&&all.every(t=>t>=0))
 return [all.length,pct(50),pct(95),pct(99)]
}
const checks={}
const baseline=JSON.parse(text('comparison.json'))
const refs=baseline.rows,real=rows('real'),ins=rows('inspect')
const navi=rows('a'),indexPages=rows('pins-repeat')
assert.equal(navi.find(r=>r.threshold).threshold,786431)
const nav=[]
for(const n of [435,1000,4350,10000,17000,50000,100000]){
 const row={n}
 for(const m of ['A','B','C']){
   const q=navi.find(x=>x.m===m&&x.n===n)
   assert(q)
   const {samples:s}=q
   if(m==='A'&&n>=10000){
     assert.equal(q.error,'block-limit');assert.equal(q.verified,0)
     assert.equal(s.length,3);assert(s.every(x=>x.reads===8193))
   }else{
     assert.equal(q.verified,n)
     for(const label of ['cold','warm','next','middle','last','resume'])assert.equal(s.filter(p=>p.label===label).length,3)
     assert(q.controls.stale&&q.controls.tamper)
     if(m!=='A'){
       assert.equal(q.points.length,48);assert(max(s,x=>x.reads)<=10)
       assert.equal(q.revision.count,m==='C'?0:q.base.count)
       if(m==='C')assert(q.controls.foreign&&q.controls.v1RejectsStable)
     }
   }
   row[m]={first:s[0].reads,max:max(s,x=>x.reads),blocks:q.base.count,rekey:q.revision?.count,rename:q.rename?.count,prepMs:q.base.ms,error:q.error,cold:distribution(s.filter(p=>p.label==='cold').map(x=>x.ms))}
 }
 nav.push(row)
}
checks.catalog=nav
const h=rows('history'),h2=rows('history-repeat')
const cold=rows('pins')
assert.equal(refs.length,4)
for(const [i,z] of refs.entries()){
 const r=z.candidate
 assert.equal(z.primary.revision,z.revision)
 assert.equal(z.primary.snapshotId,z.public)
 assert.equal(z.primary.facts,z.lanes.facts.n)
 assert.equal(z.primary.records,z.lanes.records.n)
 assert.equal(z.revision,r.revision);assert.equal(z.assembly,r.assembly);assert.equal(z.alias,r.alias);assert.notEqual(z.public,z.alias)
 assert.deepEqual(z.lanes,r.lanes)
 assert.equal(z.full.triples,r.triples);assert.equal(z.full.retained,r.retained)
 assert.equal(real[i].snapshotId,r.alias);assert.equal(ins[i].snapshotId,r.alias)
 assert.deepEqual(real[i].results.map(({stats,...x})=>x),z.requests)
 assert.deepEqual(ins[i].results,z.full.results)
 for(const x of [h[i],h2[i]]){
   assert.equal(x.label,z.revision.slice(0,7));assert.equal(x.content,r.content);assert.equal(x.root,r.root)
   if(i===3)for(const k of ['analyzed','replayed','materialized','programs','parses','blocks','index','wire'])assert.equal(x[k],0)
 }
 for(const p of [cold[i],indexPages[i]]){
   assert.equal(p.B.digest,p.C.digest);assert.equal(p.C.count,p.build.modules)
   assert.equal(p.B.comparisons,4);assert.equal(p.roots.C.added,i?0:17)
 }
 assert.deepEqual(cold[i].queries.map(a=>a.digest),indexPages[i].queries.map(a=>a.digest))
}
const oracles=rows('oracle')
assert.equal(new Set(oracles.map(o=>o.i)).size,4)
for(const o of oracles){
 assert.equal(o.legacy,refs[o.i].public)
 assert.deepEqual(o.results.map(r=>r.actual),indexPages[o.i].queries.map(q=>q.digest))
}
const pp=indexPages.flatMap(x=>x.queries)
checks.equivalence={pins:refs.length,requests:sum(real,r=>r.results.length),inspected:sum(ins,z=>z.results.length),verified:sum(ins,z=>z.results.filter(r=>r.status==='verified').length),verifiedSpans:sum(refs,r=>r.candidate.verified),retained:sum(refs,r=>r.candidate.retained),extra:pp.length,workflowAccess:pp.filter(q=>q.name==='WorkflowAccess').length,nonzeroAccess:pp.filter(q=>q.readCount||q.writeCount).length,compatibility:distribution(real.map(x=>x.compat.ms))}
for(const m of ['B','C']){
 const samples=indexPages.flatMap(r=>r[m].samples)
 checks[m]={ms:distribution(samples.map(x=>x.ms)),indexMax:max(samples,x=>x.index),totalMax:max(samples,x=>x.fetches),navigationCold:distribution(navi.filter(x=>x.m===m).flatMap(x=>x.samples.filter(q=>q.label==='cold'||q.label==='resume').map(z=>z.ms))),points:distribution(navi.filter(x=>x.m===m).flatMap(x=>x.points.map(z=>z.ms)))}
}
const before=rows('b'),after=rows('b-repeat')
assert.equal(after.length,15)
for(const [i,r] of after.entries()){assert.equal(before[i].snapshot,r.snapshot);assert.equal(r.reference,'fresh-full-and-assembly')}
assert.equal(rows('context-first').at(-1).exact,false)
assert.equal(rows('context-final').at(-1).exact,true)
assert.equal(rows('support').at(-1).secondRun,'rejected')
const c=rows('c')
assert.equal(c.length,111)
assert(c.every(r=>r.expected===r.ref.ok&&r.delta.ok===r.ref.ok))
assert.equal(c.filter(x=>x.delta.exact).length,2)
checks.validation={cases:c.length,denials:c.filter(r=>!r.ref.ok).length,reference:sum(c,r=>r.ref.ms),proposed:sum(c,r=>r.delta.ms),full:[sum(c,r=>r.ref.full),sum(c,r=>r.delta.full)],jena:[sum(c,r=>r.ref.jena),sum(c,r=>r.delta.jena)]}
for(const [f,w] of [['effects',1],['effects-arithmetic',0]]){
 const [a,b,,d,e]=rows(f)
 assert.equal(a.assembly,d.assembly)
 assert.equal(a.digest,e.digest)
 assert.equal(b.rejected,'invalid record key')
 assert.equal(e.reads,1);assert.equal(e.writes,w)
}
assert.deepEqual(rows('rules').map(x=>[x.hit,x.ref,x.ok]),[[false,true,true],[true,true,true],[false,false,false],[true,true,true]])
assert.equal(rows('oracle').find(v=>v.i===3).results.filter(x=>x.orderOnly).length,16)
assert.equal(JSON.parse(text('fan.json')).distinct,42000)
assert(JSON.parse(text('tail.json')).matched)
assert.equal(JSON.parse(text('pressure.json')).rejected.length,10)
assert.match(text('worker.txt'),/100 passed/)
assert.match(text('primary.txt'),/80 passed/)
const ext=rows('external')
assert.equal(ext.length,3);assert(ext.every(x=>x.exact))
const small=rows('shapes').filter(q=>q.lines<12000)
assert.equal(small.length,6);assert(small.every(x=>x.exact))
assert(rows('big').some(x=>x.why==='owner workspace overflow'))
const ladder=rows('ladder'),pool=rows('pool'),history=rows('long')
assert.equal(ladder.length,40)
for(const n of [1e5,5e5,1e6,5e6,1e7]){
 const r=ladder.filter(x=>x.n===n)
 assert.equal(new Set(r.map(x=>x.w+':'+x.rep)).size,8)
 const profiles=x=>x.profiles.map(({shape,root,bytes,compressed})=>[shape,root,bytes,compressed])
 for(const z of r)assert.deepEqual(profiles(z),profiles(r[0]))
}
assert.equal(pool.length,8)
assert.equal(new Set(pool.map(({wire,records,bodies,bytes,digest})=>JSON.stringify([wire,records,bodies,bytes,digest]))).size,1)
checks.pool=[1,2,4,8].map(w=>{
 const r=pool.filter(x=>x.w===w);assert.equal(r.length,2)
 return {w,meanMs:sum(r,x=>x.ms)/2,peakKiB:max(r,x=>x.peakKiB),meanCpu:sum(r,x=>x.cpu)/2,writerMs:sum(r,x=>x.writer)/2}
})
assert.equal(history.length,48)
for(const row of history.filter(x=>x.rep===1&&x.r)){
 const rep=history.find(x=>x.rep===2&&x.r===row.r&&x.n===row.n&&x.edit===row.edit&&x.mode===row.mode)
 assert.equal(row.root,rep.root)
 if(!row.edit&&row.mode==='C')assert.equal(row.blocks,0)
}
checks.historicalLookups=sum(history,x=>x.historical||0)
assert.equal(checks.historicalLookups,3072)
assert(rows('pg-original').some(x=>x.admittedIncomplete))
assert(rows('ui-no-locators').some(x=>x.status===404&&x.scope==='capabilities'))
for(const file of ['pg-pg','pg-ui']){
 const run=rows(file)
 assert.equal(run.filter(x=>x.stage&&x.case==='terminated').length,4)
 assert(run.some(x=>x.case==='fixed-digest'&&!x.admittedIncomplete))
 assert.equal(run.filter(x=>x.case==='pg-engine'&&x.exact).length,32)
 const notes=run.flatMap(x=>x.inspector||[])
 checks[file]={...run.find(x=>x.case==='storage'),inspected:notes.length,verified:notes.filter(x=>x==='verified').length,recovery:run.find(x=>x.case==='recovered').ms}
}
assert(rows('pg-ui').some(x=>x.whole===0&&x.revoked===404&&x.disjoint===18))
const metered=rows('pg-metered'),ordered=rows('pg-ordered')
assert(metered.some(r=>r.case==='physical-limit'&&r.status===422))
const anchor=rows('pg-ui').find(r=>r.case==='ui-result')
const seen=ordered.find(r=>r.case==='ui-result')
assert.equal(seen.selection,anchor.selection)
assert.equal(seen.disjoint,18)
assert.equal(seen.whole,0)
assert.equal(seen.revoked,404)
const widgets=ordered.filter(r=>r.case==='ui-api')
assert.equal(widgets.length,4)
assert(widgets.every(r=>r.directory&&r.metered&&r.sql<=400&&r.status===200))
checks.ui={requests:widgets.map(({scope,ms,sql,reads})=>({scope,ms,sql,reads})),extra:ordered.find(r=>r.case==='ordered-extra')}
const firstOrdered=rows('pg-ordered-first')
assert.deepEqual(firstOrdered.find(r=>r.case==='ui-result'),seen)
const physical=rs=>rs.filter(x=>x.case==='ui-api').map(({ms,...a})=>a)
assert.deepEqual(physical(firstOrdered),physical(ordered))
assert.equal(checks.validation.denials,105)
assert.deepEqual([checks.equivalence.requests,checks.equivalence.inspected,checks.equivalence.extra],[308,78,80])
const crashes=rows('crash')
assert.equal(crashes.length,10)
assert(crashes.every(r=>r.killed&&r.history&&r.unadmitted&&r.committed===(r.stage==='closed')))
checks.killRecoveryMs=distribution(crashes.map(z=>z.recovered))
// Final packaged runner. Recheck outcomes independently of timing.
const verdict=q=>[q.name,q.expected,q.ref.ok,q.delta.ok]
assert.deepEqual(rows('rerun/admission').map(verdict),c.map(verdict))
assert.deepEqual(rows('rerun/run-b').map(q=>q.snapshot),after.map(q=>q.snapshot))
const recovered=({stage,committed,killed,history,unadmitted})=>({stage,committed,killed,history,unadmitted})
assert.deepEqual(rows('rerun/crash').map(recovered),crashes.map(recovered))
assert.deepEqual(rows('rerun/context-fault'),rows('context-final'))
for(const mode of ['effects','effects-arithmetic']){
 const a=rows('rerun/'+mode),b=rows(mode)
 assert.deepEqual(a[0],b[0]);assert.deepEqual(a.at(-1),b.at(-1))
}
checks.rerun={admissions:c.length,recovered:crashes.length,generated:after.length,sql:2}
console.log(JSON.stringify(checks,null,2))
