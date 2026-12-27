// Shared by the only routes that work without a session. Each accepts one method,
// one exact URL, its own secret and no input.
import {emptyBody} from './empty-body';
export const readSchedulerToken=(raw:unknown):string|null=>typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)&&raw!=='0'.repeat(64)?raw:null;
// Digests have equal length, so comparing them takes the same time for any guess.
async function sameSecret(given:string,expected:string):Promise<boolean>{
 const [x,y]=await Promise.all([given,expected].map(async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))));
 let difference=0;for(let i=0;i<x!.length;i++)difference|=x![i]!^y![i]!;
 return difference===0;
}
export const isSchedulerCall=async(request:Request,url:string,token:string):Promise<boolean>=>request.method==='POST'&&request.url===url&&await sameSecret(request.headers.get('Authorization')??'','Bearer '+token)&&await emptyBody(request);
// Every refusal looks alike, so a caller learns nothing about the setup.
export const schedulerReply=(status:number,body?:Readonly<{ok:true}>&Readonly<Record<string,unknown>>)=>new Response(body?JSON.stringify(body):null,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...(body?{'Content-Type':'application/json'}:{})}});
