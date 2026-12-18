"use strict"
const {I,hash,R,assert,log,worker,fs}=require('../reference/baseline/env.cjs')
const {specimen,candidate}=require('./admission.cjs')
const {JenaSirOntology}=worker('./src/feature/semantic-model/infrastructure/ontology/jena-sir-ontology.ts')
const {spawnSync}=require('node:child_process')
async function run(){
 const x=specimen(),s=candidate(x).s
 const folder=fs.mkdtempSync(process.env.S+'/rule-')
 const rdf=[...JenaSirOntology.nTriples(R.assertedBy(s))].join('')
 fs.writeFileSync(folder+'/body.nt',rdf)
 assert(rdf.includes('<'+s.sourceRevisionId+'>'))
 const known=new Set(),release=await require('../reference/trust.cjs').implementation()
 for(const use of [1,1,0,1]){
   const rule='@prefix sh: <http://www.w3.org/ns/shacl#> .\n@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .\n<urn:probe> a sh:NodeShape ; sh:targetNode <'+s.sourceRevisionId+'> ; sh:property [ sh:path rdf:type ; '+(use?'sh:minCount 1':'sh:maxCount 0')+' ] .\n'
   fs.writeFileSync(folder+'/test.ttl',rule)
   const k=hash(JSON.stringify([x.origin,hash(rdf),hash(rule),release]))
   const verify=()=>{
     const r=spawnSync(process.env.NARYS_JENA_BIN+'/shacl',['validate','--shapes',folder+'/test.ttl','--data',folder+'/body.nt'],{encoding:'utf8',timeout:22000,env:{...process.env,JVM_ARGS:'-Xmx512m'}})
     assert([0,1].includes(r.status));assert.match(r.stdout,/sh:conforms\s+(true|false)/)
     return /sh:conforms\s+true/.test(r.stdout)
   }
   const at=performance.now(),ref=verify(),t=performance.now(),hit=known.has(k)
   const ok=hit||verify()
   assert.equal(ok,ref);assert.equal(ok,!!use)
   if(ok)known.add(k)
   log({k,hit,ref,ok,referenceMs:t-at,reuseMs:performance.now()-t})
 }
}
run().catch(e=>{console.error(e.message.slice(0,320),e.stack.split('\n').filter(l=>l.includes(' at ')).slice(0,2));process.exitCode=1})
