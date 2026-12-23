// Browser side of the optional link icons: the bulk file, the downscaling and the
// state the tiles draw from. Nothing here is fetched from anywhere but this app.
import {httpsUrl,type Directory,type Link} from '../../../../api/src/modules/gateway/domain';
import {same as sameScope,validScope,type ViewScope} from '../../../../api/src/modules/gateway/view-acceptance';
import {decodeDataUrl,parseIcon,sniffIcon,ICON_LIMITS,ICON_PATH,type IconChange} from '../../../../../packages/shared-core/link-icons';
import {featureTransport,object,readData,type FeatureSession} from '../workspace/feature-read';
import {createStore} from '../workspace/resilient-read';
export const ICON_FILE_LIMIT=4*1024*1024;
export type IconFileEntry=Readonly<{url:string;icon:string}>;
export type IconReply=Readonly<{available:boolean;icons:readonly Readonly<{linkId:string;icon:string}>[]}>;
export type IconWrite=(changes:readonly IconChange[],signal:AbortSignal)=>Promise<IconReply>;
// A JSON list of {url, icon}. Anything else is refused as a whole.
export function parseIconFile(raw:unknown):readonly IconFileEntry[]|null{
 if(!Array.isArray(raw)||!raw.length||raw.length>300)return null;
 const entries:IconFileEntry[]=[];
 for(const x of raw){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==2)return null;
  const {url,icon}=x as {url?:unknown;icon?:unknown};
  if(typeof url!=='string'||typeof icon!=='string')return null;
  entries.push({url,icon});
 }
 return entries;
}
export type IconPlan=Readonly<{matches:readonly Readonly<{link:Link;icon:string}>[];unmatched:readonly string[];repeated:number}>;
// Exact address only, after the same normalisation that saved links went through.
// The first entry for an address wins, and every link with that address gets it.
export function planIcons(directory:Directory,entries:readonly IconFileEntry[]):IconPlan{
 const matches:{link:Link;icon:string}[]=[],unmatched:string[]=[],seen=new Set<string>();let repeated=0;
 for(const entry of entries){
  const url=httpsUrl(entry.url)?.url??entry.url;
  if(seen.has(url)){repeated++;continue;}
  seen.add(url);
  const links=directory.links.filter(l=>l.url===url);
  if(!links.length)unmatched.push(entry.url);
  else for(const link of links)matches.push({link,icon:entry.icon});
 }
 return {matches,unmatched,repeated};
}
// Redraws a chosen PNG, ICO or WebP at tile size, which also drops its metadata.
// Returns null when the content is something else or cannot be made small enough.
export async function shrinkIcon(bytes:Uint8Array<ArrayBuffer>):Promise<string|null>{
 const media=bytes.length<=ICON_LIMITS.source?sniffIcon(bytes):null;if(!media)return null;
 let text='';for(const byte of bytes)text+=String.fromCharCode(byte);
 const image=new Image();image.src='data:'+media+';base64,'+btoa(text);
 try{await image.decode();}catch{return null;}
 const {naturalWidth:width,naturalHeight:height}=image;if(!width||!height)return null;
 for(const side of [ICON_LIMITS.pixels,48,32]){
  const scale=Math.min(1,side/Math.max(width,height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const context=canvas.getContext('2d');if(!context)return null;
  context.drawImage(image,0,0,canvas.width,canvas.height);
  for(const type of ['image/png','image/webp']){const icon=canvas.toDataURL(type);if(parseIcon(icon))return icon;}
 }
 return null;
}
export const shrinkIconUrl=async(value:string):Promise<string|null>=>{const source=decodeDataUrl(value,ICON_LIMITS.source);return source?shrinkIcon(source.bytes):null;};
export type LinkIconState=Readonly<{available:boolean;icons:ReadonlyMap<string,string>;busy:boolean;failed:boolean}>;
// The icons of one scope. Never shown for another.
export type ScopedIcons=LinkIconState&Readonly<{scope:ViewScope}>;
export const ICONS_FRESH_MS=5*60*1000;
export function decodeIcons(x:unknown):IconReply|null{
 return object(x)&&Object.keys(x).length===2&&typeof x.available==='boolean'&&Array.isArray(x.icons)&&x.icons.every(y=>object(y)&&Object.keys(y).length===2&&typeof y.linkId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(y.linkId)&&typeof y.icon==='string')?x as IconReply:null;
}
export const iconsIn=(held:ScopedIcons|null,scope:ViewScope|null):LinkIconState|undefined=>held&&scope&&sameScope(held.scope,scope)?held:undefined;
// One store for each session instance, shared by the homepage and Applications. It is
// held in memory only, ends with the session, and never holds back or fails a list.
export function createLinkIconStore(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch,clock:()=>number=Date.now){
 const read=featureTransport(session,instanceKey,'gateway',path=>path===ICON_PATH,transport),current=()=>session.canAccess(instanceKey,'gateway');
 const store=createStore<ScopedIcons|null>(null),ended=new AbortController();
 let readAt:number|null=null,loading:Readonly<{scope:ViewScope;abort:AbortController}>|null=null;
 const cancel=()=>{loading?.abort.abort();loading=null;};
 const stop=session.subscribe(()=>{if(current())return;stop();ended.abort();cancel();store.set(null);});
 const usable=(reply:IconReply)=>({available:reply.available,failed:false,icons:new Map(reply.icons.flatMap(x=>parseIcon(x.icon)?[[x.linkId,x.icon] as const]:[]))});
 async function load(scope:ViewScope):Promise<void>{
  if(ended.signal.aborted||!current())return;
  const held=store.getSnapshot(),same=!!held&&sameScope(held.scope,scope),age=readAt===null?-1:clock()-readAt;
  if(held&&!same){readAt=null;store.set(null);}
  else if(held?.busy||same&&age>=0&&age<ICONS_FRESH_MS)return;
  if(loading&&sameScope(loading.scope,scope))return;
  cancel();const mine={scope,abort:new AbortController()};loading=mine;
  let reply:IconReply|null=null,moved=false;
  try{
   const x=await readData(read,ICON_PATH,mine.abort.signal);
   if(object(x)){const {scope:answered,...rest}=x;if(validScope(answered)){moved=!sameScope(answered,scope);if(!moved)reply=decodeIcons(rest);}}
  }catch{/* Initials remain. */}
  if(loading!==mine||!current())return;
  loading=null;readAt=reply?clock():null;
  const kept:LinkIconState=(moved?null:store.getSnapshot())??{available:false,icons:new Map(),busy:false,failed:true};
  store.set({...kept,scope,...(reply?usable(reply):{failed:true})});
 }
 // Saving is idempotent, so after a failure the same choice can simply be made again.
 async function save(scope:ViewScope,changes:readonly IconChange[],write:IconWrite):Promise<boolean>{
  const held=store.getSnapshot();
  if(!held||!sameScope(held.scope,scope)||held.busy||!held.available||!changes.length)return false;
  // An answer read before this save must not replace what it stores.
  cancel();
  const settle=(change:Partial<LinkIconState>)=>{const now=store.getSnapshot();if(now&&sameScope(now.scope,scope))store.set({...now,...change});};
  settle({busy:true});
  try{
   for(let at=0;at<changes.length;at+=ICON_LIMITS.batch){const reply=await write(changes.slice(at,at+ICON_LIMITS.batch),ended.signal);settle(usable(reply));}
   settle({busy:false});readAt=clock();return true;
  }catch{readAt=null;settle({busy:false});await load(scope);return false;}
 }
 return Object.freeze({getSnapshot:store.getSnapshot,subscribe:store.subscribe,load,save});
}
export type LinkIconStore=ReturnType<typeof createLinkIconStore>;
