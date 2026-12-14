import { HTTP_STATUS, parseIfMatch, revisionHeader, type ErrorCode } from '../../../packages/shared-core/contracts';
import {authorize,type Principal} from './auth/context';
import {projectHome,preferences,readState,updateState,type Database} from './core/home';
export interface Bindings {DB:Database;ASSETS:{fetch(request:Request):Promise<Response>}}
export type Verify<E extends Bindings> = (request:Request, env:E)=>Promise<Principal|null>;
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
function secure(response:Response):Response {const h=new Headers(response.headers);h.set('Cache-Control','private, no-store');h.set('Content-Security-Policy',CSP);h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer');return new Response(response.body,{status:response.status,headers:h});}
function error(code:ErrorCode,id:string){return secure(Response.json({ok:false,error:{code,correlationId:id}},{status:HTTP_STATUS[code]}))}
function success(data:unknown,revision?:number){const h=new Headers();if(revision!==undefined)h.set('ETag',revisionHeader(revision));return secure(Response.json({ok:true,data},{headers:h}))}
const paths=new Set(['/api/v1/me','/api/v1/home','/api/v1/preferences']);
async function boundedJson(request:Request):Promise<unknown>{
  if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/json')throw Error('content');
  const reader=request.body?.getReader();if(!reader)throw Error('body');let bytes=0;const chunks:Uint8Array[]=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024){await reader.cancel();throw Error('size')}chunks.push(value)}}finally{reader.releaseLock()}
  const body=new Uint8Array(bytes);let at=0;for(const c of chunks){body.set(c,at);at+=c.byteLength}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body));
}
export function createWorker<E extends Bindings>(verify:Verify<E>){return {async fetch(request:Request,env:E):Promise<Response>{
  const id=crypto.randomUUID();
  try{
    const url=new URL(request.url), path=url.pathname, now=Date.now();
    const principal=await verify(request,env);
    if(!principal)return error('UNAUTHENTICATED',id);
    const auth=authorize(principal,{kind:'owner'},{ownerId:principal.ownerId},now);if(auth!=='allow')return error(auth,id);
    if(principal.kind!=='owner')return error('FORBIDDEN',id);
    if(url.search)return error('INVALID_INPUT',id);
    if(path.startsWith('/api/')){
      if(!paths.has(path))return error('NOT_FOUND',id);
      const allowPatch=path==='/api/v1/preferences';
      if(request.method!=='GET' && !(allowPatch&&request.method==='PATCH'))return secure(new Response(null,{status:405,headers:{Allow:allowPatch?'GET, PATCH':'GET'}}));
      if(path==='/api/v1/me')return success({capabilities:['home','preferences']});
      if(request.method==='PATCH'){
        if(request.headers.get('Origin')!==url.origin || !principal.csrf || request.headers.get('X-CSRF-Token')!==principal.csrf)return error('FORBIDDEN',id);
        const expected=parseIfMatch(request.headers.get('If-Match'));if(!expected.ok)return error(expected.code,id);
        let body:unknown;try{body=await boundedJson(request)}catch{return error('INVALID_INPUT',id)}
        if(!body||typeof body!=='object'||Array.isArray(body))return error('INVALID_INPUT',id);
        const p=body as Record<string,unknown>;if(Object.keys(p).length!==2||!Object.hasOwn(p,'theme')||!Object.hasOwn(p,'density')||(p.theme!=='dark'&&p.theme!=='light')||(p.density!=='compact'&&p.density!=='comfortable'))return error('INVALID_INPUT',id);
        const row=await updateState(env.DB,principal.ownerId,expected.revision,{theme:p.theme,density:p.density});
        if(!row)return error('PRECONDITION_FAILED',id);return success(preferences(row),row.revision);
      }
      const row=await readState(env.DB,principal.ownerId);if(!row)return error('UNAVAILABLE',id);
      return path==='/api/v1/home'?success(projectHome(row,now)):success(preferences(row),row.revision);
    }
    // No SPA fallback or public assets: only the registered home and hashed build assets.
    if(request.method!=='GET'||!(path==='/'||/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(path)))return error('NOT_FOUND',id);
    const asset=await env.ASSETS.fetch(request);return secure(asset);
  }catch{return error('INTERNAL',id)}
}}}
// No production verifier or credentials exist. Default entry is deliberately locked.
export default createWorker<Bindings>(async()=>null);
