// Browser side of the optional link icons: the bulk file, the downscaling and the
// state the tiles draw from. Nothing here is fetched from anywhere but this app.
import {httpsUrl,type Directory,type Link} from '../../../../api/src/modules/gateway/domain';
import {decodeDataUrl,parseIcon,sniffIcon,ICON_LIMITS,type IconChange} from '../../../../../packages/shared-core/link-icons';
export const ICON_FILE_LIMIT=4*1024*1024;
export type IconFileEntry=Readonly<{url:string;icon:string}>;
export type IconReply=Readonly<{available:boolean;icons:readonly Readonly<{linkId:string;icon:string}>[]}>;
export type IconPort=Readonly<{read(signal:AbortSignal):Promise<IconReply>;save(changes:readonly IconChange[],signal:AbortSignal):Promise<IconReply>}>;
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
export function createLinkIconStore(port:IconPort){
 let state:LinkIconState={available:false,icons:new Map(),busy:false,failed:false};
 const listeners=new Set<()=>void>(),abort=new AbortController();
 const publish=(next:Partial<LinkIconState>)=>{if(abort.signal.aborted)return;state={...state,...next};for(const listener of listeners)listener();};
 const accept=(reply:IconReply)=>publish({available:reply.available,failed:false,icons:new Map(reply.icons.flatMap(x=>parseIcon(x.icon)?[[x.linkId,x.icon] as const]:[]))});
 async function load():Promise<void>{
  try{accept(await port.read(abort.signal));}catch{publish({failed:true});}
 }
 // Saving is idempotent, so after a failure the same choice can simply be made again.
 async function save(changes:readonly IconChange[]):Promise<boolean>{
  if(state.busy||!state.available||!changes.length)return false;
  publish({busy:true});
  try{
   for(let at=0;at<changes.length;at+=ICON_LIMITS.batch)accept(await port.save(changes.slice(at,at+ICON_LIMITS.batch),abort.signal));
   return true;
  }catch{await load();return false;}
  finally{publish({busy:false});}
 }
 return Object.freeze({getSnapshot:()=>state,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},load,save,dispose:()=>abort.abort()});
}
export type LinkIconStore=ReturnType<typeof createLinkIconStore>;
