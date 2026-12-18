"use strict"
const {readFileSync}=require('node:fs')
const here=process.env.Q_EVIDENCE||__dirname+'/../evidence'
const read=f=>readFileSync(here+'/'+f,'utf8')
const rows=f=>read(f+'.jsonl').trim().split('\n').map(JSON.parse)
const cohort=JSON.parse(read('comparison.json')),p=cohort.rows.at(-1),loc=rows('loc').at(-1).lines
const million=rows('big').find(x=>x.lines===1e6)
const units=1e7/loc,stage=rows('pg-pg').filter(r=>r.case==='staged')
const price=(cores,gib)=>cores*.05+gib*.006
const month=(edits,deltaMiB)=>{
 const at=price(8,32)
 const compute=at*(30+2970*edits/3600)
 const baseGB=stage[0].bytes/1e9*(1e7/rows('loc')[0].lines)
 const growth=deltaMiB*2970*2**20/1e9
 const storage=.25*(baseGB+growth/2)
 return {editSeconds:edits,editMiB:deltaMiB,compute,baseGB,finalGB:baseGB+growth,storage,combined:compute+storage}
}
const estimates={warning:'Linear sensitivity calculations and assumed rates only. No measured 10M semantic capacity or hosted bill.',factor:units,
 density:{records:p.lanes.records.n*units,associations:p.lanes.associations.n*units,assertions:p.lanes.facts.n*units,triples:p.full.triples*units,spans:p.candidate.verified*units,stagingWireGB:rows('history-repeat')[2].wire*units/1e9,
 archiveGB:p.candidate.physical*units/1e9,pgHistoryGB:rows('pg-pg').find(r=>r.case==='storage').durable*units/1e9,mainGB:cohort.totals.incremental.bytes*units/1e9,
 lastEditMins:rows('history-repeat')[2].wallMs*units/60000,lastGateMins:p.candidate.ms*units/60000,
 compatibilityMiB:rows('real')[3].compat.tableBytes*units/2**20},
 shapes:[5,10].map(k=>({lines:1e6*k,wallMin:million.wallMs*k/6e4,coreHours:million.cpuMs*k/36e5,writerGB:k*million.db/1e9,ipcGB:k*million.wire/1e9,scratchGB:k*million.scratch/1e9})),
 months:[month(60,1),month(60,10),month(600,10),month(3600,100)],
 maximumSecondsAt100:(100/price(8,32)-30)*3600/2970}
console.log(JSON.stringify(estimates,null,2))
