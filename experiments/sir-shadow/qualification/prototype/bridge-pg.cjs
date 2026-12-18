"use strict"
const {parentPort,workerData}=require("node:worker_threads")
const {Client}=require('node:module').createRequire(process.cwd()+'/apps/narys/package.json')('pg')
const client=new Client()
const state=new Int32Array(workerData,0,2),data=new Uint8Array(workerData,8)
function complete(n){
 Atomics.store(state,1,n);Atomics.store(state,0,1);Atomics.notify(state,0)
}
async function run(){
 await client.connect()
 await client.query('set role trial_reader')
 parentPort.on('message',async msg=>{
   if(msg===null){await client.end();parentPort.close();return}
   try{
     const r=await client.query({name:'fetch',text:'select v from permitted_blocks where n=$1 and k=$2',values:[msg.n,Buffer.from(msg.k)]})
     if(r.rows.length!==1)throw Error('closed')
     const bytes=r.rows[0].v
     data.set(bytes);complete(bytes.length)
   }catch{complete(-1)}
 })
 complete(0)
}
run().catch(()=>{complete(-1);process.exitCode=1})
