import test from 'node:test';import a from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {seal,verify,makeConfig} from '../scripts/pcc-release-package.mjs';import {publish} from '../scripts/pcc-release-publish.mjs';
import {targetStatus} from '../scripts/pcc-release-target.mjs';
import {evidence,responseFor,versionInfo,settings,sub,workerInfo,script,schedules,newVersion} from './pcc-release-target-fixture.mjs';
const source='a'.repeat(64),tree='b'.repeat(64),lock='c'.repeat(64),db='00000000-0000-4000-8000-000000000004',version='00000000-0000-4000-8000-000000000005';
const fixture=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcc-release-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));fs.mkdirSync(path.join(dir,'web/assets'),{recursive:true});fs.writeFileSync(path.join(dir,'worker.js'),'export default {fetch(){return new Response(null,{status:503})}}');fs.writeFileSync(path.join(dir,'web/index.html'),'<html></html>');fs.writeFileSync(path.join(dir,'web/assets/index-fixture.js'),'console.log("fixture")');const digest=seal(dir,source,tree,lock);return {dir,source,tree,lock,digest};};
test('immutable package rejects tampered bytes, extra files, wrong digest and symlinks',t=>{const x=fixture(t);a.equal(verify(x.dir,source,tree,lock,x.digest),true);a.throws(()=>verify(x.dir,source,tree,lock,'d'.repeat(64)));fs.writeFileSync(path.join(x.dir,'extra.txt'),'bad');a.throws(()=>verify(x.dir,source,tree,lock,x.digest));fs.rmSync(path.join(x.dir,'extra.txt'));fs.symlinkSync(path.join(x.dir,'worker.js'),path.join(x.dir,'web/assets/index-link.js'));a.throws(()=>verify(x.dir,source,tree,lock,x.digest));fs.unlinkSync(path.join(x.dir,'web/assets/index-link.js'));fs.writeFileSync(path.join(x.dir,'worker.js'),'changed');a.throws(()=>verify(x.dir,source,tree,lock,x.digest));});
test('a festival picture is packaged only with its reviewed bytes',t=>{const x=fixture(t),name='festival-holi.webp',copy=path.join(x.dir,'web/assets',name);fs.rmSync(path.join(x.dir,'manifest.json'));fs.copyFileSync(new URL('../apps/web/public/assets/'+name,import.meta.url),copy);const digest=seal(x.dir,source,tree,lock);a.equal(verify(x.dir,source,tree,lock,digest),true);fs.appendFileSync(copy,'x');a.throws(()=>verify(x.dir,source,tree,lock,digest));fs.rmSync(copy);fs.writeFileSync(path.join(x.dir,'web/assets/festival-other.webp'),'x');a.throws(()=>verify(x.dir,source,tree,lock,digest));});
test('documented target contract requires authoritative active version and rejects contradictory legacy metadata',()=>{
 a.equal(targetStatus(evidence,db),'OK');
 for(const [patch,expected] of [[{sub:{...sub,enabled:true}},'TARGET_SUBDOMAIN_UNVERIFIED'],[{workerInfo:{...workerInfo,observability:{enabled:true}}},'TARGET_OBSERVABILITY_UNVERIFIED'],[{version:{...versionInfo,bindings:versionInfo.bindings.slice(1)}},'TARGET_BINDING_SET_UNVERIFIED'],[{version:{...versionInfo,bindings:versionInfo.bindings.map(x=>x.name==='DB'?{...x,id:version}:x)}},'TARGET_DB_UNVERIFIED'],[{settings:{...settings,bindings:[...settings.bindings,{name:'PCC_CALLBACK_DIAGNOSTIC',type:'plain_text'}]}},'TARGET_BINDING_SET_UNVERIFIED'],[{version:{...versionInfo,assets:{config:{run_worker_first:false}}}},'TARGET_ASSETS_ROUTING_UNVERIFIED'],[{version:{...versionInfo,compatibility_flags:[]}},'TARGET_COMPATIBILITY_FLAGS_UNVERIFIED'],[{script:{...script,logpush:true}},'TARGET_LOG_EXPORT_UNVERIFIED'],[{schedules:{schedules:[{}]}},'TRIGGERS_UNVERIFIED']])a.equal(targetStatus({...evidence,...patch},db),expected);
 const c=makeConfig('/tmp/synthetic',db);a.deepEqual(c.routes,[]);a.equal(c.workers_dev,false);a.equal(c.preview_urls,false);a.equal(c.keep_vars,true);
});
test('actual publish operator uses same active-version preflight and postflight, one deploy and version readback',async t=>{const x=fixture(t);let calls=0,deployed=0;const api=async(url,init)=>{a.equal(init.method,'GET');a.equal(init.redirect,'error');calls++;return responseFor(url,{deployed:!!deployed});};const cli=(cmd,args,options)=>{deployed++;a.equal(deployed,1);a.deepEqual(args.slice(0,3),['deploy','--no-bundle','--config']);const cfg=JSON.parse(fs.readFileSync(args[3],'utf8'));a.equal(cfg.name,'pcc-hosted-synthetic-pilot');a.equal(cfg.d1_databases[0].database_id,db);a.deepEqual(cfg.routes,[]);a.equal(cfg.preview_urls,false);a.equal(options.env.CLOUDFLARE_API_TOKEN,'fixture-token-not-real-1234');return {status:0,stdout:'Current Version ID: '+newVersion+'\n'};};a.equal(await publish({...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',targetsConfirmed:true,transport:api,execute:cli}),true);a.equal(calls,16);a.equal(deployed,1);});
test('preflight refuses live target without dispatch; postflight mismatch is unverified, never repeats',async t=>{const x=fixture(t);let deployed=0;const run={...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',targetsConfirmed:true,execute:()=>{deployed++;return {status:0,stdout:'Current Version ID: '+newVersion};}};await a.rejects(publish({...run,transport:async u=>responseFor(u,{overrides:{subdomain:{...sub,enabled:true}}})}));a.equal(deployed,0);await a.rejects(publish({...run,transport:async u=>responseFor(u)}));a.equal(deployed,1);});
test('no owner-confirmed disabled target means no API access',async t=>{const x=fixture(t);let called=0;await a.rejects(publish({...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',transport:async()=>{called++;throw Error('forbidden')},execute:()=>{called++;throw Error('forbidden')}}));a.equal(called,0);});

test('publisher stage codes reject before upload; no raw provider or package error data',async t=>{
 const x=fixture(t);let reads=0,invocations=0;
 const args={...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',targetsConfirmed:true,transport:async u=>{reads++;return responseFor(u,{overrides:{subdomain:{...sub,enabled:true}}});},execute:()=>{invocations++;throw Error('private fake secret');}};
 const expect=async(options,code)=>a.rejects(publish(options),e=>e.message===code&&e.stage===code&&!String(e).includes('private fake secret'));
 await expect({...args,targetsConfirmed:false},'INPUT_DENIED');a.equal(reads,0);
 await expect({...args,digest:'d'.repeat(64)},'PACKAGE_UNVERIFIED');a.equal(reads,0);
 await expect(args,'PREFLIGHT_TARGET_SUBDOMAIN_UNVERIFIED_TFFF');a.ok(reads>0);a.equal(invocations,0);
 await expect({...args,transport:async()=>{throw Error('private fake secret');}},'PREFLIGHT_REFERENCES_UNAVAILABLE');a.equal(invocations,0);
});
test('all CLI invocation and output failures remain uncertain, no automatic retry or postflight claim',async t=>{
 const x=fixture(t),secret='private fake secret',code='Current Version ID: '+newVersion;
 const cases=[
  [()=>{throw Error(secret)},'UPLOAD_INVOCATION_UNVERIFIED'],
  [()=>({status:null,error:{code:'ETIMEDOUT',message:secret},stdout:code}),'UPLOAD_TIMEOUT_UNVERIFIED'],
  [()=>({status:1,stdout:secret,stderr:secret}),'UPLOAD_EXIT_UNVERIFIED'],
  [()=>({status:0,signal:'SIGTERM',stdout:code}),'UPLOAD_RESULT_UNVERIFIED'],
  [()=>({status:0,error:{code:'ENOBUFS',message:secret},stdout:code}),'UPLOAD_RESULT_UNVERIFIED'],
  [()=>null,'UPLOAD_RESULT_UNVERIFIED'],
  [()=>({status:0,stdout:secret}),'VERSION_OUTPUT_UNVERIFIED'],
  [()=>({status:0,stdout:code+'\n'+code}),'VERSION_OUTPUT_UNVERIFIED'],
  [()=>({status:0,stdout:Buffer.from(code)}),'VERSION_OUTPUT_UNVERIFIED']
 ];
 for(const [result,expected] of cases){let reads=0,calls=0;await a.rejects(publish({...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',targetsConfirmed:true,transport:async u=>{reads++;return responseFor(u)},execute:()=>{calls++;return result()}}),e=>e.message===expected&&e.stage===expected&&!String(e).includes(secret));a.equal(calls,1);a.equal(reads,8);}
});
test('postflight reports exact target denial, unchanged deployment/version or wrong version; never repeats upload',async t=>{
 const x=fixture(t);
 for(const [kind,expected] of [['denied','POSTFLIGHT_TARGET_SUBDOMAIN_UNVERIFIED_TFFF'],['unchanged','POSTFLIGHT_ACTIVE_UNCHANGED'],['same-version','POSTFLIGHT_VERSION_UNCHANGED'],['wrong-version','POSTFLIGHT_VERSION_MISMATCH'],['unavailable','POSTFLIGHT_REFERENCES_UNAVAILABLE']]){
  let calls=0;
  const run={...x,db,account:'a'.repeat(32),token:'fixture-token-not-real-1234',targetsConfirmed:true,execute:()=>{calls++;return {status:0,stdout:'Current Version ID: '+(kind==='wrong-version'?version:newVersion)}},transport:async u=>{
   if(!calls||kind==='unchanged')return responseFor(u);
   if(kind==='unavailable')throw Error('private fake secret');
   if(kind==='same-version')return responseFor(u,{overrides:{deployments:{deployments:[{id:'00000000-0000-4000-8000-000000000007',versions:[{version_id:version,percentage:100}]}]}}});
   return responseFor(u,{deployed:true,overrides:kind==='denied'?{subdomain:{...sub,enabled:true}}:{}});
  }};
  await a.rejects(publish(run),e=>e.stage===expected&&e.message===expected);a.equal(calls,1);
 }
});

import {subdomainEvidence,safeSubdomainEvidence} from '../scripts/pcc-release-target.mjs';
test('fixed field evidence never changes disabled scope',()=>{const values={A:undefined,F:false,M:'false',T:true};const p=(x,y)=>({...x==='A'?{}:{enabled:values[x]},...y==='A'?{}:{previews_enabled:values[y]}});for(const x of 'AFMT')for(const y of 'AFMT')for(const z of 'AFMT')for(const w of 'AFMT'){const code=x+y+z+w;a.equal(subdomainEvidence(p(x,y),p(z,w)),code);a.equal(safeSubdomainEvidence(code),code!=='FFFF');a.equal(targetStatus({...evidence,sub:p(x,y),workerInfo:{...workerInfo,subdomain:p(z,w)}},db),code==='FFFF'?'OK':'TARGET_SUBDOMAIN_UNVERIFIED');}a.equal(safeSubdomainEvidence('private fixture value'),false);a.equal(subdomainEvidence(undefined,null),'AAMM');});

import {checkEvidence,pins} from '../scripts/pcc-release-source.mjs';
test('a release may change only the three package files at the root, and they must equal master',()=>{
 const h=x=>x.repeat(64),files=['package-lock.json','package.json','reviewed-lock.sha256'];
 const policy=allowedDelta=>({version:2,base:h('a'),source:h('b'),releaseParent:h('f'),releasePR:1,tree:h('c'),lock:h('d'),allowedDelta});
 const evidence=delta=>({source:h('0'),parents:[h('f'),h('b')],tree:h('c'),lock:h('d'),controlLock:h('d'),ancestor:true,delta,clean:true,controlClean:true,controlSha:h('e'),expectedControlSha:h('e'),equalPins:Object.fromEntries(pins.map(x=>[x,true]))});
 a.equal(checkEvidence(policy(files),evidence(files)),true);
 for(const name of ['apps/web/package.json','apps/web/package-lock.json','package.json.bak','./package.json','/package.json','../package.json','Package.json','package.json/x','npm-shrinkwrap.json','reviewed-lock.sha256.txt','.npmrc'])a.equal(checkEvidence(policy([name]),evidence([name])),false,name);
 for(const name of files){const e=evidence(files);e.equalPins[name]=false;a.equal(checkEvidence(policy(files),e),false,name);}
 for(const key of ['lock','controlLock'])a.equal(checkEvidence(policy(files),{...evidence(files),[key]:h('9')}),false,key);
});
