// Owner-operated one-shot HTTPS loopback bootstrap; no enrollment or seed writes.
import {createServer} from 'node:https';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline/promises';
const issuer='https://huggingface.co',path='/pcc-owner-callback',host='127.0.0.1';
const token=()=>randomBytes(32).toString('base64url');
const clean=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&!/[\x00-\x20\x7f-\x9f]/u.test(v);
const equal=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const headers={'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Connection':'close'};
export async function startOwnerBootstrap({clientId,clientSecret,tls,createVerifier,port=8765,clock=Date.now,timeoutMs=180000}){
 if(!clean(clientId,512)||!clean(clientSecret,4096)||typeof createVerifier!=='function'||!integer(port)||port<1024||port>65535||!integer(timeoutMs)||timeoutMs<1||timeoutMs>180000)throw Error('Invalid local configuration');
 const state=token(),nonce=token(),verifier=token(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const origin=`https://${host}:${port}`,redirectUri=origin+path,start=clock(),deadline=start+timeoutMs;
 if(!integer(start)||!integer(deadline))throw Error('Invalid clock');
 const oidc=createVerifier({issuer,clientId,redirectUri,tokenEndpoint:issuer+'/oauth/token',jwksUri:issuer+'/oauth/jwks',clientSecret});
 let consumed=false,settled=false,timer,finish;
 const result=new Promise(resolve=>{finish=resolve;});
 const live=()=>{const n=clock();return !settled&&integer(n)&&n>=start&&n<deadline;};
 const server=createServer({key:tls.key,cert:tls.cert,minVersion:'TLSv1.2',maxHeaderSize:16384},async(req,res)=>{
  const reply=(status,body)=>{if(!res.destroyed&&!res.headersSent)res.writeHead(status,headers).end(body);};
  try{
   if(!live()||consumed||req.socket.remoteAddress!==host||req.headers.host!==`${host}:${port}`||req.method!=='GET'||typeof req.url!=='string'||req.url.length>8192||!req.url.startsWith(path+'?')||req.headers['transfer-encoding']!==undefined||(req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')){reply(403,'Denied.');return;}
   const u=new URL(req.url,origin),q=u.searchParams,keys=[...q.keys()];
   if(u.origin!==origin||u.pathname!==path||u.hash||keys.length<2||keys.length>3||keys.some(k=>!['code','state','iss'].includes(k))||q.getAll('code').length!==1||q.getAll('state').length!==1||q.getAll('iss').length>1||(q.has('iss')&&q.get('iss')!==issuer)||!equal(q.get('state'),state)||!clean(q.get('code'),4096)){reply(403,'Denied.');return;}
   consumed=true; // one exchange, never retry the code
   const claims=await oidc.exchangeVerified({code:q.get('code'),issuer,clientId,redirectUri,verifier,nonce});
   const now=clock(),seconds=Math.floor(now/1000);
   if(!live()||!claims||claims.iss!==issuer||claims.aud!==clientId||claims.nonce!==nonce||!clean(claims.sub,512)||!integer(claims.iat)||!integer(claims.exp)||claims.iat>seconds||seconds-claims.iat>300||claims.exp<=seconds||claims.exp<=claims.iat){reply(403,'Verification failed.');complete(null);return;}
   reply(200,'Identity verified. Return to your local terminal.');complete(Object.freeze({issuer,subject:claims.sub}));
  }catch{reply(403,'Verification failed.');if(consumed)complete(null);}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;server.keepAliveTimeout=1000;
 function complete(value){if(settled)return;settled=true;clearTimeout(timer);server.close();finish(value);}
 server.on('error',()=>complete(null));
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});}catch{complete(null);throw Error('Loopback listener unavailable');}
 timer=setTimeout(()=>{complete(null);server.closeAllConnections();},timeoutMs);
 const url=new URL(issuer+'/oauth/authorize');url.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirectUri,scope:'openid',state,nonce,code_challenge:challenge,code_challenge_method:'S256'}).toString();
 return Object.freeze({authorizationUrl:url.href,redirectUri,result,close(){complete(null);server.closeAllConnections();}});
}
// Owner-only local directory is a prerequisite (Windows: verify its ACL first).
// Never print the verified subject or persist tokens; exclusive creation prevents overwrite.
export function privateIdentityOutput(output){
 const target=resolve(output),parent=dirname(target),info=lstatSync(parent);
 const repo=realpathSync(fileURLToPath(new URL('../',import.meta.url))),rel=relative(repo,target);
 if(rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))throw Error('Identity path must be outside repository');
 if(!info.isDirectory()||info.isSymbolicLink()||realpathSync(parent)!==parent||(process.platform!=='win32'&&(info.uid!==process.getuid()||(info.mode&0o077)!==0)))throw Error('Private local directory required');
 try{lstatSync(target);}catch(e){if(e?.code==='ENOENT')return target;throw e;}
 throw Error('Identity output already exists');
}
export function writeVerifiedSubject(value,output){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2||value.issuer!==issuer||!clean(value.subject,512)||Buffer.from(value.subject,'utf8').toString('utf8')!==value.subject)throw Error('Invalid verified identity');
 const target=privateIdentityOutput(output);
 writeFileSync(target,JSON.stringify({issuer,subject:value.subject}),{flag:'wx',mode:0o600});
}
// No environment/argv secret. Read masked input from a real local TTY.
async function secretInput(){if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Local terminal required');process.stdout.write('OAuth client secret (hidden): ');const input=process.stdin;let value='';input.setRawMode(true);input.resume();try{return await new Promise((resolve,reject)=>{const onData=b=>{for(const c of b.toString('utf8')){if(c==='\u0003'){input.off('data',onData);reject(Error('Cancelled'));return;}if(c==='\r'||c==='\n'){input.off('data',onData);resolve(value);return;}if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else if(c>=' '&&value.length<4096)value+=c;}};input.on('data',onData);});}finally{input.setRawMode(false);input.pause();process.stdout.write('\n');}}
async function main(){
 if(process.argv.length!==5||!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Local TTY, trusted loopback certificate/key and private output path required');
 const output=privateIdentityOutput(process.argv[4]);
 const tls={cert:readFileSync(process.argv[2]),key:readFileSync(process.argv[3])};
 const rl=createInterface({input:process.stdin,output:process.stdout});let clientId;try{clientId=await rl.question('OAuth client ID: ');}finally{rl.close();}
 const clientSecret=await secretInput();
 const {createRs256OidcVerifier}=await import('../apps/api/src/auth/oidc-rs256.ts');
 const flow=await startOwnerBootstrap({clientId,clientSecret,tls,createVerifier:createRs256OidcVerifier});
 const stop=()=>flow.close();process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{console.log('Open this URL only in your local browser; do not share it:\n'+flow.authorizationUrl);const verified=await flow.result;if(!verified)throw Error('Identity verification unavailable');writeVerifiedSubject(verified,output);console.log('Verified identity saved to the private local file. No account was enrolled.');}finally{flow.close();process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Bootstrap failed. No owner was enrolled.');process.exitCode=1;});
