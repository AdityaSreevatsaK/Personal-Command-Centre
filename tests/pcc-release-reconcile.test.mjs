import test from 'node:test';import a from 'node:assert/strict';import {reconcileFailedRelease,reconcileVersionEvidence} from '../scripts/pcc-release-reconcile.mjs';
import {db,version,id,newVersion,newId,responseFor,sub,workerInfo} from './pcc-release-target-fixture.mjs';
const now=Date.parse('2026-12-19T19:00:00Z'),source='a'.repeat(64),incident={source,startedAt:now-120000,endedAt:now-60000};
const entry=(v,at=now-90000,message='pcc-verified-'+source)=>({id:v,created_on:new Date(at).toISOString(),annotations:{'workers/message':message},author_email:'private fixture email',bindings:[{text:'private fixture value'}]});
function fixture(rows,options={}){let calls=0;const routes=[];return {args:{account:'a'.repeat(32),token:'fixture-token-not-real-1234',db,incident,clock:()=>now,transport:async(u,i)=>{calls++;routes.push(u);a.equal(i.method,'GET');a.equal(i.redirect,'error');a.equal(i.cache,'no-store');a.equal(new URL(u).origin,'https://api.cloudflare.com');if(u.includes('/versions?')){a.match(u,/\/workers\/pcc-hosted-synthetic-pilot\/versions\?page=1&per_page=10$/);return rows instanceof Response?rows:Response.json({success:true,result:rows});}if(options.drift&&calls===10)return responseFor(u,{deployed:true});return responseFor(u,{overrides:options.denied?{subdomain:{...sub,enabled:true}}:{}});}},stats:()=>({calls,routes})};}
test('read-only exact disabled target, staged or active annotation evidence only; no values or IDs returned',async()=>{
 for(const [rows,expected] of [[[entry(newVersion)],'MATCH_INACTIVE_IDENTITY_UNVERIFIED'],[[entry(version)],'MATCH_ACTIVE_IDENTITY_UNVERIFIED'],[[entry(newVersion,now-90000,'private fixture message')],'NO_MATCH_OBSERVED_WRITE_UNKNOWN'],[[entry(newVersion,now-300000)],'NO_MATCH_OBSERVED_WRITE_UNKNOWN'],[[],'NO_MATCH_OBSERVED_WRITE_UNKNOWN'],[[entry(newVersion),entry(version)],'VERSION_MATCH_AMBIGUOUS']]){
  const f=fixture(rows);a.equal(await reconcileFailedRelease(f.args),expected);a.equal(f.stats().calls,10);
 }
});
test('preflight denial short-circuits, malformed/oversize history and active drift never authorise a write',async()=>{
 const f=fixture([],{denied:true});a.equal(await reconcileFailedRelease(f.args),'PREFLIGHT_TARGET_SUBDOMAIN_UNVERIFIED_TFFF');a.equal(f.stats().calls,3);
 const g=fixture([entry(newVersion)],{drift:true});a.equal(await reconcileFailedRelease(g.args),'ACTIVE_CHANGED_UNVERIFIED');a.equal(g.stats().calls,10);
 for(const rows of [null,[{id:'private invalid id'}],Array.from({length:11},()=>entry(newVersion)),new Response('x'.repeat(262145)),new Response('private provider error',{status:403})]){const h=fixture(rows);a.equal(await reconcileFailedRelease(h.args),'VERSION_EVIDENCE_UNAVAILABLE');a.ok(h.stats().calls<=10);}
 const k=fixture([]);a.equal(await reconcileFailedRelease({...k.args,incident:{...incident,source:'private invalid source'}}),'RECONCILIATION_INPUT_DENIED');a.equal(k.stats().calls,0);
});

import {subdomainEvidence,safeSubdomainEvidence,inspectScopedTarget} from '../scripts/pcc-release-target.mjs';
test('fixed subdomain field classification preserves explicit disabled proof',async()=>{
 const values={F:false,T:true,A:undefined,M:'false'},projection=(x,y)=>({...x==='A'?{}:{enabled:values[x]},...y==='A'?{}:{previews_enabled:values[y]}});
 for(const l of 'AFMT')for(const p of 'AFMT')for(const m of 'AFMT')for(const n of 'AFMT'){const code=l+p+m+n;a.equal(subdomainEvidence(projection(l,p),projection(m,n)),code);a.equal(safeSubdomainEvidence(code),code!=='FFFF');}
 a.equal(subdomainEvidence(undefined,null),'AAMM');a.equal(subdomainEvidence([],sub),'MMFF');
 for(const [legacy,modern,expected] of [[{enabled:false,previews_enabled:true},sub,'FTFF'],[sub,{enabled:true,previews_enabled:false},'FFTF'],[sub,undefined,'FFAA'],[null,sub,'MMFF']]){
  let calls=0;const transport=async(url,init)=>{calls++;a.equal(init.method,'GET');return responseFor(url,{overrides:{subdomain:legacy,'pcc-hosted-synthetic-pilot':{...workerInfo,subdomain:modern}}});};
  const args={account:'a'.repeat(32),token:'fixture-token-not-real-1234',db,transport};
  a.deepEqual(await inspectScopedTarget({...args,diagnoseSubdomain:true}),{status:'TARGET_SUBDOMAIN_UNVERIFIED',subdomainEvidence:expected});a.equal(calls,3);
  calls=0;a.equal(await reconcileFailedRelease({...args,incident,clock:()=>now}),'PREFLIGHT_TARGET_SUBDOMAIN_UNVERIFIED_'+expected);a.equal(calls,3);
 }
});
