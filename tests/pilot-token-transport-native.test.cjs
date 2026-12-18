// Exact production verifier under native Workerd fetch, no injected verifier transport.
// Outbound service is a closed synthetic HTTPS-URL provider: no network fallback.
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript');
const {Miniflare,convertV4MiniflareOptions,Response:MFResponse}=require('node:module').createRequire(path.join(__dirname,'../node_modules/wrangler/package.json'))('miniflare');
const source=fs.readFileSync(path.join(__dirname,'../apps/api/src/auth/oidc-rs256.ts'),'utf8');
const verifier=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const worker=verifier+`
export default {async fetch(request){
 let stage=null;
 const issuer='https://provider.invalid',clientId='fixture-client',redirectUri='https://pilot.invalid/api/v1/auth/callback';
 const v=createRs256OidcVerifier({issuer,clientId,redirectUri,tokenEndpoint:issuer+'/token',jwksUri:issuer+'/jwks',clientSecret:'synthetic-only'},undefined,Date.now,s=>stage=s);
 const result=await v.exchangeVerified({issuer,clientId,redirectUri,code:'fixture-code',verifier:'v'.repeat(43),nonce:'fixture-nonce'});
 return Response.json({verified:result!==null,stage});
}};
`;
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048,publicExponent:65537});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'};
const token=(bad=false)=>{const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url'),iat=Math.floor(Date.now()/1000),h=b64({alg:'RS256',kid:'fixture-key',typ:'JWT'}),p=b64({iss:'https://provider.invalid',sub:'fixture-subject',aud:'fixture-client',nonce:bad?'wrong':'fixture-nonce',iat,exp:iat+300});return h+'.'+p+'.'+crypto.sign('RSA-SHA256',Buffer.from(h+'.'+p),privateKey).toString('base64url');};
async function fixture(t,flags){
 let mode='positive',post=0,get=0,redirects=0,unexpected=0;
 const outboundService=async r=>{
  const u=new URL(r.url);
  if(u.origin==='https://redirect.invalid'){redirects++;return new MFResponse(null,{status:500});}
  if(u.origin!=='https://provider.invalid'){unexpected++;return new MFResponse(null,{status:500});}
  const json=(x,status=200)=>new MFResponse(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});
  if(u.pathname==='/token'&&r.method==='POST'){
   post++;
   const form=new URLSearchParams(await r.text());
   if(form.get('code')!=='fixture-code'||form.get('client_secret')!=='synthetic-only'||form.get('code_verifier')!=='v'.repeat(43)||form.get('grant_type')!=='authorization_code'||form.get('client_id')!=='fixture-client'||form.get('redirect_uri')!=='https://pilot.invalid/api/v1/auth/callback'){unexpected++;return json({},400);}
   if(mode.startsWith('token-redirect-')){const [, ,status,location]=mode.split('-');return new MFResponse(null,{status:Number(status),headers:location==='yes'?{location:'https://redirect.invalid/forward'}:{}});}
   if(mode==='token-http')return json({},401);
   if(mode==='token-malformed')return new MFResponse('invalid',{headers:{'content-type':'application/json'}});
   if(mode==='timeout')await new Promise(resolve=>setTimeout(resolve,8500));
   return json({id_token:token(mode==='nonce'),access_token:'fixture-access'});
  }
  if(u.pathname==='/jwks'&&r.method==='GET'){
   get++;
   if(mode.startsWith('jwks-redirect-')){const [, ,status,location]=mode.split('-');return new MFResponse(null,{status:Number(status),headers:location==='yes'?{location:'https://redirect.invalid/forward'}:{}});}
   if(mode==='jwks-http')return json({},503);
   if(mode==='jwks-malformed')return json({keys:[]});
   return json({keys:[jwk]});
  }
  unexpected++;return json({},500);
 };
 const opts=convertV4MiniflareOptions({modules:true,script:worker,host:'127.0.0.1',port:0,cf:false,compatibilityDate:'2025-12-01',compatibilityFlags:flags,outboundService});
 const mf=new Miniflare({...opts,enableDevRegistry:false});
 t.after(()=>mf.dispose());
 return async m=>{mode=m;post=get=redirects=unexpected=0;const r=await mf.dispatchFetch('http://localhost/check');a.equal(r.status,200);const value=await r.json();return {...value,post,get,redirects,unexpected};};
}
test('native baseline rejects before dispatch at exact old compatibility date', {timeout:30000},async t=>{
 const run=await fixture(t,[]);a.deepEqual(await run('positive'),{verified:false,stage:'token_transport',post:0,get:0,redirects:0,unexpected:0});
});
test('native flag preserves verifier and denies redirects, bad responses and timeout', {timeout:120000},async t=>{
 const run=await fixture(t,['fetch_redirect_error']);
 const cases=[['positive',true,null,1,1],['token-http',false,'token_http',1,0],['token-malformed',false,'token_body',1,0],['jwks-http',false,'jwks_http',1,1],['jwks-malformed',false,'jwk_selection',1,1],['nonce',false,'claims_nonce',1,1],['timeout',false,'token_transport',1,0]];
 for(const status of [301,302,303,307,308])for(const location of ['yes','no']){cases.push(['token-redirect-'+status+'-'+location,false,'token_transport',1,0],['jwks-redirect-'+status+'-'+location,false,'jwks_transport',1,1]);}
 for(const [mode,verified,stage,post,get] of cases){const result=await run(mode);a.deepEqual(result,{verified,stage,post,get,redirects:0,unexpected:0},mode);}
 console.log(JSON.stringify({nativeDefaultFetch:true,compatibilityDate:'2025-12-01',flag:'fetch_redirect_error',cases:cases.length,noRedirectForwarding:true,noRemote:true}));
});
