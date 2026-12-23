// Relays one already saved publisher image to the signed-in owner, so the page
// keeps img-src 'self' and the publisher never sees the owner's browser. The
// request upstream is anonymous: no cookies, referrer, identity or story id.
const MAX_BYTES=700*1024,DECLARED=/^\s*image\/(?:jpeg|jpg|png|webp|avif)\s*(?:;|$)/i;
export const NEWS_IMAGE_TIMEOUT=6000;
const ORIGINS:ReadonlySet<string>=new Set(['https://www.hindustantimes.com','https://th-i.thgim.com']);
const TYPES:ReadonlySet<string>=new Set(['image/jpeg','image/png','image/webp','image/avif']);
const text=(b:Uint8Array,from:number,to:number)=>String.fromCharCode(...b.subarray(from,to));
// The bytes decide the type we send. Publishers mislabel JPEG files as WebP.
export function sniffImage(b:Uint8Array):string|null{
 if(b.length<16)return null;
 if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'image/jpeg';
 if(b[0]===0x89&&text(b,1,8)==='PNG\r\n\u001a\n')return 'image/png';
 if(text(b,0,4)==='RIFF'&&text(b,8,12)==='WEBP')return 'image/webp';
 return text(b,4,8)==='ftyp'&&['avif','avis'].includes(text(b,8,12))?'image/avif':null;
}
export async function fetchNewsImage(url:string,fetcher:typeof fetch,signal:AbortSignal):Promise<Response|null>{
 try{
  if(!ORIGINS.has(new URL(url).origin)||signal.aborted)return null;
  const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'image/avif,image/webp,image/jpeg,image/png'},signal});
  const length=r.headers.get('Content-Length');
  if(!r.ok||r.redirected||r.url!==url||!r.body||!DECLARED.test(r.headers.get('Content-Type')??'')||length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES)){void r.body?.cancel().catch(()=>{});return null;}
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES||signal.aborted)return null;chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  const type=sniffImage(bytes);return type?new Response(bytes,{headers:{'Content-Type':type}}):null;
 }catch{return null;}
}
// Final headers for the one API route that does not answer with JSON.
export function secureNewsImage(r:Response):Response{
 const type=r.headers.get('Content-Type')??'';if(r.status!==200||!TYPES.has(type))throw Error('invalid image response');
 return new Response(r.body,{status:200,headers:{'Content-Type':type,'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'}});
}
