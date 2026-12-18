"use strict"
// Select only aggregate, digest and ID fields from the authenticated local study.
const fs=require('node:fs'),path=require('node:path')
const {NE,P,OUT}=process.env
function read(base,name){return fs.readFileSync(path.join(base,name+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse)}
const whole=read(NE,'full'),native=read(NE,'native'),app=read(P,'audit-quiet'),cases=read(NE,'reference-cases')
const rows=whole.map((v,i)=>{
 const r=native[i]
 return {revision:v.revision,public:v.legacy,alias:v.snapshotId,assembly:v.assembly,lanes:v.lanes,
   full:{results:v.results,ms:v.ms,extractMs:v.extractMs,retained:v.retained,triples:v.ontology.graph.triples},
   candidate:{alias:r.snapshotId,assembly:r.assembly,revision:r.revision,content:r.content,root:r.root,lanes:r.report.lanes,verified:r.report.verified,retained:r.report.retained,retainedBytes:r.report.retainedBytes,ms:r.ms,physical:r.bytes,triples:r.ontology.graph.triples},
   primary:{revision:app[i].revision,snapshotId:app[i].snapshotId,facts:app[i].semantic.facts,records:app[i].semantic.records.n},
   requests:cases[i].results}
})
const totals=JSON.parse(fs.readFileSync(path.join(P,'summary.json'))).totals
fs.writeFileSync(OUT+'/comparison.json',JSON.stringify({rows,totals})+'\n')
