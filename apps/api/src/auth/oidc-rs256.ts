import type {CallbackMark} from './callback-diagnostic';
// Server-only OIDC code exchange and RS256 verification; no default provider or credentials.
export type VerifierConfig=Readonly<{issuer:string;clientId:string;redirectUri:string;tokenEndpoint:string;jwksUri:string;clientSecret?:string}>;
export type ExchangeInput=Readonly<{code:string;issuer:string;clientId:string;redirectUri:string;verifier:string;nonce:string}>;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x20\x7f]/.test(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function bytes(s:string,max:number){if(!s||s.length>max||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error('encoding');const a=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));if(b64(a)!==s)throw Error('encoding');return a;}
function url(s:string){const u=new URL(s);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||s.length>2048||!(u.href===s||u.href===s+'/'))throw Error('endpoint');return u;}
async function json(r:Response,max:number){if(r.status!==200||r.redirected||!/^application\/(?:json|[a-z0-9.+-]+\+json)(?:;|$)/i.test(r.headers.get('content-type')??'')||!r.body)throw Error('response');const rd=r.body.getReader(),parts:Uint8Array[]=[];let n=0;try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>max)throw Error('size');parts.push(x.value);}}finally{await rd.cancel().catch(()=>{});rd.releaseLock();}const all=new Uint8Array(n);let at=0;for(const p of parts){all.set(p,at);at+=p.length;}const v:unknown=JSON.parse(dec.decode(all));if(!obj(v))throw Error('json');return v;}
// Fetch is trusted server transport; fixed configured HTTPS endpoints, no redirects or token-driven URLs.
export function createRs256OidcVerifier(config:VerifierConfig,transport:typeof fetch=fetch,clock:()=>number=Date.now,mark:CallbackMark=()=>{}){
 const c=Object.freeze({...config}),issuer=url(c.issuer),token=url(c.tokenEndpoint),jwks=url(c.jwksUri);url(c.redirectUri);
 if(token.origin!==issuer.origin||jwks.origin!==issuer.origin||token.href===jwks.href||!str(c.clientId,512)||(c.clientSecret!==undefined&&!str(c.clientSecret,4096)))throw Error('configuration');
 return Object.freeze({async exchangeVerified(x:ExchangeInput):Promise<unknown>{
  try{mark('TOKEN_INPUT');const start=clock();if(!integer(start)||x.issuer!==c.issuer||x.clientId!==c.clientId||x.redirectUri!==c.redirectUri||!str(x.code,4096)||!str(x.nonce,128)||!(/^[A-Za-z0-9._~-]{43,128}$/).test(x.verifier))return null;
   const signal=AbortSignal.timeout(8000),form=new URLSearchParams({grant_type:'authorization_code',client_id:c.clientId,redirect_uri:c.redirectUri,code:x.code,code_verifier:x.verifier});if(c.clientSecret!==undefined)form.set('client_secret',c.clientSecret);
   mark('TOKEN_TRANSPORT');const response=await transport(c.tokenEndpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:form,redirect:'error',cache:'no-store',signal});
   mark('TOKEN_RESPONSE');const t=await json(response,65536);mark('TOKEN_SHAPE');if(!str(t.id_token,32768))return null;
   mark('JWT_HEADER');const seg=t.id_token.split('.');if(seg.length!==3)return null;const [h,p,s]=seg as [string,string,string];
   const header:unknown=JSON.parse(dec.decode(bytes(h,4096))),claims:unknown=JSON.parse(dec.decode(bytes(p,24576)));
   if(!obj(header)||!obj(claims)||header.alg!=='RS256'||!str(header.kid,256)||Object.keys(header).some(k=>!['alg','kid','typ'].includes(k))||(header.typ!==undefined&&header.typ!=='JWT'))return null;
   mark('JWKS_TRANSPORT');const jwksResponse=await transport(c.jwksUri,{method:'GET',headers:{Accept:'application/json'},redirect:'error',cache:'no-store',signal});mark('JWKS_RESPONSE');const set=await json(jwksResponse,131072);mark('JWKS_KEY');
   if(!Array.isArray(set.keys)||set.keys.length>32)return null;const matches=set.keys.filter(k=>obj(k)&&k.kid===header.kid);if(matches.length!==1)return null;const key=matches[0];
   if(key.kty!=='RSA'||(key.alg!==undefined&&key.alg!=='RS256')||(key.use!==undefined&&key.use!=='sig')||(key.key_ops!==undefined&&(!Array.isArray(key.key_ops)||key.key_ops.length!==1||key.key_ops[0]!=='verify'))||!str(key.n,1024)||!str(key.e,16)||['d','p','q','dp','dq','qi','oth'].some(k=>Object.hasOwn(key,k)))return null;
   const modulus=bytes(key.n,1024),exponent=bytes(key.e,16);if(modulus.length<256||modulus.length>512||modulus[0]!<128||exponent.length!==3||exponent[0]!==1||exponent[1]!==0||exponent[2]!==1)return null;
   mark('SIGNATURE');const publicKey=await crypto.subtle.importKey('jwk',{kty:'RSA',n:key.n,e:key.e,alg:'RS256',ext:true},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
   if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',publicKey,bytes(s,1024),enc.encode(h+'.'+p)))return null;
   mark('CLAIMS');const end=clock(),now=Math.floor(end/1000),a=claims.aud;if(signal.aborted||!integer(end)||end<start||end-start>=8000||claims.iss!==c.issuer||!str(claims.sub,512)||!(a===c.clientId||(Array.isArray(a)&&a.length===1&&a[0]===c.clientId))||(claims.azp!==undefined&&claims.azp!==c.clientId)||claims.nonce!==x.nonce||!integer(claims.iat)||!integer(claims.exp)||claims.iat>now||now-claims.iat>300||claims.exp<=now||claims.exp<=claims.iat||!integer(claims.exp*1000)||(claims.nbf!==undefined&&(!integer(claims.nbf)||claims.nbf>now)))return null;
   mark('TOKEN_HASH');for(const [name,value] of [['at_hash',t.access_token],['c_hash',x.code]] as const){if(claims[name]!==undefined){if(!str(value,32768))return null;const d=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value)));if(claims[name]!==b64(d.slice(0,16)))return null;}}
   mark('TOKEN_TIME');const final=clock();if(signal.aborted||!integer(final)||final<end||final-start>=8000||final>=claims.exp*1000)return null;
   return Object.freeze({iss:claims.iss,sub:claims.sub,aud:c.clientId,nonce:claims.nonce,iat:claims.iat,exp:claims.exp});
  }catch{return null;}
 }});
}
