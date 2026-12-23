// Optional small pictures for application links. They are the owner's private data:
// PNG, ICO or WebP bytes only, never SVG and never an address to fetch from.
export const ICON_PATH='/api/v1/launcher/icons';
// bytes: one stored icon. links: all stored icons, so one reply stays under 2 MiB.
// batch and requestBytes: one save. source: a chosen image before it is downscaled.
export const ICON_LIMITS=Object.freeze({bytes:8192,links:150,batch:40,requestBytes:524288,source:262144,pixels:64});
export type IconMedia='image/png'|'image/x-icon'|'image/webp';
export type IconChange=Readonly<{linkId:string;icon:string|null}>;
const starts=(b:Uint8Array,at:number,expected:readonly number[])=>expected.every((v,i)=>b[at+i]===v);
// The content decides the type, never a file name or a declared media type.
export function sniffIcon(b:Uint8Array):IconMedia|null{
 if(b.length>=33&&starts(b,0,[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))return 'image/png';
 if(b.length>=22&&starts(b,0,[0,0,1,0])&&(b[4]!|b[5]!<<8)>0)return 'image/x-icon';
 if(b.length>=20&&starts(b,0,[0x52,0x49,0x46,0x46])&&starts(b,8,[0x57,0x45,0x42,0x50]))return 'image/webp';
 return null;
}
export function decodeDataUrl(value:unknown,limit:number):{declared:string;bytes:Uint8Array<ArrayBuffer>}|null{
 if(typeof value!=='string'||value.length>Math.ceil(limit/3)*4+64)return null;
 const match=/^data:(image\/(?:png|x-icon|vnd\.microsoft\.icon|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match||match[2]!.length%4!==0)return null;
 let text:string;try{text=atob(match[2]!);}catch{return null;}
 if(text.length>limit)return null;
 return {declared:match[1]!,bytes:Uint8Array.from(text,c=>c.charCodeAt(0))};
}
// The only form that is stored or drawn: small, and truthfully labelled.
export function parseIcon(value:unknown):{media:IconMedia;data:string}|null{
 const decoded=decodeDataUrl(value,ICON_LIMITS.bytes);if(!decoded)return null;
 const media=sniffIcon(decoded.bytes);
 return media&&media===decoded.declared?{media,data:(value as string).slice((value as string).indexOf(',')+1)}:null;
}
export function iconChanges(raw:unknown):readonly IconChange[]|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1)return null;
 const list=(raw as {icons?:unknown}).icons;
 if(!Array.isArray(list)||!list.length||list.length>ICON_LIMITS.batch)return null;
 const seen=new Set<string>();
 for(const x of list){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==2)return null;
  const {linkId,icon}=x as {linkId?:unknown;icon?:unknown};
  if(typeof linkId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(linkId)||seen.has(linkId)||(icon!==null&&!parseIcon(icon)))return null;
  seen.add(linkId);
 }
 return list as readonly IconChange[];
}
