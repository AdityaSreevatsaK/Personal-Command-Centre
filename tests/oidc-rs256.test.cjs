const {test}=require('node:test'),a=require('node:assert/strict');
const {createRs256OidcVerifier}=require('../.build/apps/api/src/auth/oidc-rs256');
const now=1800000000000,issuer='https://issuer.invalid',c={issuer,clientId:'client',redirectUri:'https://pcc.invalid/api/v1/auth/callback',tokenEndpoint:issuer+'/token',jwksUri:issuer+'/jwks'},x={code:'synthetic-code',issuer,clientId:'client',redirectUri:c.redirectUri,verifier:'a'.repeat(64),nonce:'b'.repeat(64)};
const b64=v=>Buffer.from(v).toString('base64url'),encode=v=>b64(JSON.stringify(v));
const keys=crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
async function fixture({claim={},header={},changeKey=k=>k,alter=false,tokenChange={},status=200,clock=()=>now,duplicate=false}={}){
 const k=await keys,jwk={...await crypto.subtle.exportKey('jwk',k.publicKey),kid:'current',use:'sig',alg:'RS256'};
 const h=encode({alg:'RS256',kid:'current',typ:'JWT',...header}),p=encode({iss:issuer,sub:'synthetic-owner',aud:'client',nonce:x.nonce,iat:now/1000,exp:now/1000+300,...claim});
 const sig=b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',k.privateKey,Buffer.from(h+'.'+p))));
 const token=h+'.'+p+'.'+(alter?(sig[0]==='A'?'B':'A')+sig.slice(1):sig);let requests=[];
 const fetcher=async (u,o)=>{requests.push([u,o]);a.equal(o.redirect,'error');a.equal(o.cache,'no-store');if(u===c.tokenEndpoint){a.equal(o.method,'POST');a.equal(o.body.get('code_verifier'),x.verifier);a.equal(o.body.get('redirect_uri'),c.redirectUri);a.equal(o.body.get('code'),x.code);return Response.json({id_token:token,access_token:'synthetic-access',...tokenChange},{status});}a.equal(u,c.jwksUri);return Response.json({keys:duplicate?[jwk,jwk]:[changeKey(jwk)]});};
 return {v:createRs256OidcVerifier(c,fetcher,clock),requests};
}
test('real signed JWT code exchange returns only verified claims',async()=>{const f=await fixture(),p=await f.v.exchangeVerified(x);a.deepEqual(p,{iss:issuer,sub:'synthetic-owner',aud:'client',nonce:x.nonce,iat:now/1000,exp:now/1000+300});a.equal(f.requests.length,2);a.equal(f.requests[0][1].body.has('client_secret'),false)});
test('bad signature, algorithm confusion and remote key hints deny',async()=>{for(const opts of [{alter:true},{header:{alg:'none'}},{header:{alg:'HS256'}},{header:{jku:'https://foreign.invalid'}},{header:{crit:['unknown']}}])a.equal(await (await fixture(opts)).v.exchangeVerified(x),null)});
test('wrong scope, nonce, audience, azp and temporal claims deny',async()=>{for(const claim of [{iss:'https://foreign.invalid'},{nonce:'wrong'},{aud:['client','other']},{azp:'other'},{exp:now/1000},{iat:now/1000+1},{iat:now/1000-301},{nbf:now/1000+1}])a.equal(await (await fixture({claim})).v.exchangeVerified(x),null)});
test('unknown duplicate and inappropriate keys deny',async()=>{for(const opts of [{duplicate:true},{changeKey:k=>({...k,kid:'other'})},{changeKey:k=>({...k,use:'enc'})},{changeKey:k=>({...k,kty:'oct'})}])a.equal(await (await fixture(opts)).v.exchangeVerified(x),null)});
test('reject mismatched request before network and foreign endpoint config',async()=>{const f=await fixture();a.equal(await f.v.exchangeVerified({...x,clientId:'foreign'}),null);a.equal(f.requests.length,0);a.throws(()=>createRs256OidcVerifier({...c,jwksUri:'https://foreign.invalid/keys'}))});
test('invalid token response, access token substitution and code hash deny',async()=>{for(const opts of [{status:401},{tokenChange:{id_token:'bad'}},{claim:{at_hash:'incorrect'}},{claim:{c_hash:'incorrect'}}])a.equal(await (await fixture(opts)).v.exchangeVerified(x),null)});
test('correct optional hash claims accepted',async()=>{const hash=async s=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',Buffer.from(s))).slice(0,16));const f=await fixture({claim:{at_hash:await hash('synthetic-access'),c_hash:await hash(x.code)}});a.ok(await f.v.exchangeVerified(x))});
test('clock rollback and elapsed deadline deny',async()=>{for(const end of [now-1,now+8000]){let n=0;const f=await fixture({clock:()=>n++?end:now});a.equal(await f.v.exchangeVerified(x),null)}});
