// Local synthetic helpers; no deployment or provider configuration.
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function freeLoopbackPort(port=0){
 const server=createServer();
 return new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen({host:'127.0.0.1',port,exclusive:true},()=>{
   const chosen=server.address().port;
   server.close(error=>error?reject(error):resolve(chosen));
  });
 });
}
export function live(child){return !!child.pid&&child.exitCode===null&&child.signalCode===null&&!child.killed}
export async function waitForFixture(child,origin,marker,{timeoutMs=45000,delayMs=200}={}){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  assert.ok(live(child),'fixture child is not running');
  let response;
  try{response=await fetch(origin+'/__fixture_ready',{redirect:'manual',signal:AbortSignal.timeout(Math.max(1,Math.min(1000,deadline-Date.now())))})}catch{await pause(delayMs);continue}
  // An actual HTTP responder that does not prove current run identity is never retried/authenticated.
  assert.equal(response.status,204,'unexpected readiness responder');
  assert.ok(response.headers.get('X-Fixture-Run')===marker,'unexpected readiness marker');
  assert.ok(live(child),'fixture child exited during readiness');
  return;
 }
 throw Error('fixture readiness deadline exceeded');
}
export async function stopFixture(child){
 if(!child||!live(child))return;
 await new Promise((resolve,reject)=>{
  let killTimer,failTimer;
  const done=()=>{clearTimeout(killTimer);clearTimeout(failTimer);resolve()};
  child.once('close',done);
  killTimer=setTimeout(()=>child.kill('SIGKILL'),3000);
  failTimer=setTimeout(()=>{child.removeListener('close',done);reject(Error('fixture shutdown deadline exceeded'))},6000);
  child.kill('SIGTERM');
 });
}
export function verifyPersistedState(stdout,revision){
 // Wrangler --json emits a single array of statement results. Reject missing, extra or malformed rows.
 const payload=JSON.parse(stdout);
 assert.ok(Array.isArray(payload)&&payload.length===1&&payload[0].success===true&&Array.isArray(payload[0].results),'unexpected local D1 result');
 const owner={owner_id:'fixture-owner',theme:revision===1?'dark':'light',density:revision===1?'comfortable':'compact',revision,epoch:revision};
 const other={owner_id:'other-fixture',theme:'light',density:'compact',revision:1,epoch:1};
 assert.deepEqual(payload[0].results,[owner,other],'persisted fixture state mismatch');
}
