// Owner-local, one read-only request. Input is a private canonical JSON
// object on stdin {origin,capability}, never arguments/environment/log output.
// Capability is the exact privately installed temporary diagnostic value.
// No retries, provider traffic, deployment, write, or raw response output.
import {pathToFileURL} from 'node:url';
import {createHmac,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
const stages=new Set(['CONFIG_MISSING','CONFIG_SIZE','CONFIG_JSON','CONFIG_FIELDS','CONFIG_CANONICAL','CONFIG_VALUES','CLOCK_INVALID','LEASE_INVALID','LEASE_NOT_YET_VALID','LEASE_EXPIRED','CONFIG_READY','DB_BINDING_UNAVAILABLE','ASSETS_BINDING_UNAVAILABLE','D1_QUERY_UNAVAILABLE','D1_RESULT_UNVERIFIED','D1_AUTHORITY_NOT_READY','D1_CLOCK_UNVERIFIED','COMPOSITION_UNAVAILABLE','ROOT_RESPONSE_UNVERIFIED','ROOT_READY','CONFIG_UNAVAILABLE','BINDINGS_UNAVAILABLE','KEY_UNAVAILABLE','CLIENT_UNAVAILABLE','CRYPTO_UNAVAILABLE','CONFIG_EXPIRED','REQUEST_FORBIDDEN','INITIALISATION_UNAVAILABLE']);
export async function probe(raw,transport=fetch,clock=Date.now){
 try{
  const q=JSON.parse(raw),u=new URL(q.origin);
  if(JSON.stringify({origin:q.origin,capability:q.capability})!==raw||u.protocol!=='https:'||u.origin!==q.origin||u.href!==u.origin+'/'||u.username||u.password||typeof q.capability!=='string')return 'PROBE_UNVERIFIED';
  const c=/^init-v1\.([a-f0-9]{64})\.([0-9]{13})\.([0-9]{13})$/.exec(q.capability),now=clock();
  if(!c||c[1]==='0'.repeat(64)||!Number.isSafeInteger(now)||now<Number(c[2])||now>=Number(c[3])||Number(c[3])-Number(c[2])>300000)return 'PROBE_UNVERIFIED';
  const key=Buffer.from(c[1],'hex');let requestKey,responseKey;
  try{requestKey=Buffer.from(hkdfSync('sha256',key,'PCC-init-v1','request',32));responseKey=Buffer.from(hkdfSync('sha256',key,'PCC-init-v1','response',32));}finally{key.fill(0);}
  try{
   const at=String(now),nonce=randomBytes(16).toString('hex'),aad=Buffer.from(JSON.stringify(['PCC-init-v1','GET',u.href,at,nonce]));
   const proof=at+'.'+nonce+'.'+createHmac('sha256',requestKey).update(aad).digest('hex');
   const r=await transport(u.href,{method:'GET',headers:{'X-PCC-Init-Proof':proof},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
   const result=/^([a-f0-9]{24})\.([a-f0-9]{160})$/.exec(r.headers.get('X-PCC-Init-Result')??'');
   void r.body?.cancel().catch(()=>{});
   if(r.status!==503||r.redirected||!result||clock()<now||clock()-now>30000||clock()>=Number(c[3]))return 'PROBE_UNVERIFIED';
   const cipher=Buffer.from(result[2],'hex'),dec=createDecipheriv('aes-256-gcm',responseKey,Buffer.from(result[1],'hex'));dec.setAAD(aad);dec.setAuthTag(cipher.subarray(64));
   const plain=Buffer.concat([dec.update(cipher.subarray(0,64)),dec.final()]);try{const end=plain.indexOf(0),stage=plain.subarray(0,end<0?64:end).toString('ascii');return end>0&&plain.subarray(end).every(x=>x===0)&&stages.has(stage)?stage:'PROBE_UNVERIFIED';}finally{plain.fill(0);}
  }finally{requestKey.fill(0);responseKey.fill(0);}
 }catch{return 'PROBE_UNVERIFIED';}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let size=0;const chunks=[];try{for await(const c of process.stdin){size+=c.length;if(size>4096)throw Error('invalid');chunks.push(c);}const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks));const stage=await probe(raw);console.log(stage);if(stage==='PROBE_UNVERIFIED')process.exitCode=1;}catch{console.log('PROBE_UNVERIFIED');process.exitCode=1;}
}
