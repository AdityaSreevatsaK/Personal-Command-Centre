// One private Hugging Face dataset. Commit messages are fixed, and no failure keeps
// or passes on what the provider answered.
const SITE='https://huggingface.co',TIMEOUT=30000,MAX_REPLY=1024*1024;
export type StoreView=Readonly<{state:'private';head:string;files:ReadonlyMap<string,number>}>|Readonly<{state:'public'|'denied'|'unavailable'}>;
type Reply=Readonly<{status:number;body:unknown}>;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
async function readJson(response:Response):Promise<unknown>{
 if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder(),parts:string[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_REPLY)return null;parts.push(decoder.decode(value,{stream:true}));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return JSON.parse(parts.join('')+decoder.decode());
}
export function createBackupStore(dataset:string,token:string,transport:typeof fetch){
 const root=SITE+'/api/datasets/'+dataset;
 async function send(path:string,body?:string,type='application/json'):Promise<Reply|null>{
  try{
   // A renamed dataset answers with a redirect. It is reported, and the key never follows it.
   const response=await transport(root+path,{method:body===undefined?'GET':'POST',redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(TIMEOUT),headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body===undefined?{}:{'Content-Type':type})},...(body===undefined?{}:{body})});
   if(response.status!==200){void response.body?.cancel().catch(()=>{});return {status:response.status,body:null};}
   return {status:200,body:await readJson(response)};
  }catch{return null;}
 }
 // The parent makes Hugging Face refuse a commit if anything changed since the listing.
 const commit=async(head:string,lines:readonly string[]):Promise<boolean>=>{
  const reply=await send('/commit/main',[JSON.stringify({key:'header',value:{summary:'Backup',description:'',parentCommit:head}}),...lines].join('\n'),'application/x-ndjson');
  return record(reply?.body)&&reply.body.success===true;
 };
 return Object.freeze({
  async view():Promise<StoreView>{
   const reply=await send('?blobs=true');
   if(!reply)return {state:'unavailable'};
   if([401,403,404].includes(reply.status)||reply.status>=300&&reply.status<400)return {state:'denied'};
   const x=reply.body;
   if(!record(x)||x.id!==dataset||typeof x.private!=='boolean')return {state:'unavailable'};
   if(!x.private)return {state:'public'};
   if(typeof x.sha!=='string'||!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x.sha)||!Array.isArray(x.siblings))return {state:'unavailable'};
   const files=new Map<string,number>();
   for(const file of x.siblings){if(!record(file)||typeof file.rfilename!=='string')return {state:'unavailable'};files.set(file.rfilename,typeof file.size==='number'?file.size:0);}
   return {state:'private',head:x.sha,files};
  },
  // Sealed text has only letters, digits, '-', '_' and '.', so it needs no JSON
  // escaping. Leaving that out saves CPU time on several megabytes.
  add:(head:string,name:string,sealed:string)=>commit(head,[`{"key":"file","value":{"path":"${name}","encoding":"utf-8","content":"${sealed}"}}`]),
  remove:(head:string,names:readonly string[])=>commit(head,names.map(path=>JSON.stringify({key:'deletedFile',value:{path}}))),
  // Irreversible: replaces the whole history with one commit, so deleted backups leave it too.
  forgetHistory:async():Promise<boolean>=>(await send('/super-squash/main',JSON.stringify({message:'Backup'})))?.status===200
 });
}
export type BackupStore=ReturnType<typeof createBackupStore>;
