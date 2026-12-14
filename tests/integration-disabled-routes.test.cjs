const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createWorker,default:locked}=require('../.build/apps/api/src/worker.js');
const {foundationRoute,acceptsMethod}=require('../.build/apps/api/src/core/routes.js');
const owner={kind:'owner',ownerId:'fixture-owner',sessionId:'fixture-session',issuer:'fixture',subject:'fixture',csrf:'fixture-csrf',expiresAtMs:Date.now()+600000,revoked:false,elevation:null};
const device={kind:'device',ownerId:'fixture-owner',profileId:'fixture-profile',deviceId:'fixture-device',authorityEpoch:1,expiresAtMs:Date.now()+600000,revoked:false};
const deniedEnv={DB:{prepare(){assert.fail('disabled route touched database')}},ASSETS:{fetch(){assert.fail('disabled route fetched asset')}}};
const request=(path,method='GET')=>new Request('http://127.0.0.1:8787'+path,{method});
const reserved=['/api/v1/tasks','/api/v1/tasks/item','/api/v1/goals','/api/v1/goals/item','/api/v1/launcher/links','/api/v1/launcher/links/item','/api/v1/launcher/categories','/api/v1/launcher/categories/item','/api/v1/intelligence/briefing','/api/v1/health/ingest','/api/v1/health/profile/device-ingest','/api/v1/jobs','/api/v1/finance'];
test('registry remains exact, immutable, and has no inherited or reserved entries',()=>{
  for(const path of [...reserved,'/api/v1/me/','/api/v1/preferences/item','__proto__','constructor'])assert.equal(foundationRoute(path),null);
  for(const [path,allow] of [['/api/v1/me','GET'],['/api/v1/home','GET'],['/api/v1/preferences','GET, PATCH']]){
    const route=foundationRoute(path);assert.equal(route.allow,allow);assert.equal(Object.isFrozen(route),true);assert.equal(acceptsMethod(route,'GET'),true);assert.equal(acceptsMethod(route,'PATCH'),allow==='GET, PATCH');assert.equal(acceptsMethod(route,'POST'),false);
  }
});
test('authenticated reservation paths remain opaque 404, no DB/assets and private response',async()=>{
  const worker=createWorker(async()=>owner);
  for(const path of reserved)for(const method of ['GET','POST','PATCH','DELETE']){
    const r=await worker.fetch(request(path,method),deniedEnv);assert.equal(r.status,404,`${method} ${path}`);assert.equal(r.headers.get('Cache-Control'),'private, no-store');assert.equal((await r.json()).error.code,'NOT_FOUND');
  }
});
test('default entry and device cannot use future health route',async()=>{
  for(const path of ['/api/v1/health/ingest','/api/v1/health/profile/device-ingest']){
    assert.equal((await locked.fetch(request(path,'POST'),deniedEnv)).status,401);
    assert.equal((await createWorker(async()=>device).fetch(request(path,'POST'),deniedEnv)).status,403);
  }
});
test('existing capability and method boundaries unchanged',async()=>{
  const worker=createWorker(async()=>owner);
  const r=await worker.fetch(request('/api/v1/me'),deniedEnv);assert.equal(r.status,200);assert.deepEqual((await r.json()).data.capabilities,['home','preferences']);
  for(const [path,allow] of [['/api/v1/me','GET'],['/api/v1/home','GET'],['/api/v1/preferences','GET, PATCH']]){
    const result=await worker.fetch(request(path,'POST'),deniedEnv);assert.equal(result.status,405);assert.equal(result.headers.get('Allow'),allow);
  }
});
