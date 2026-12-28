import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import type {FeatureId} from './application-scope';
import type {SessionClient} from './session-client';
export type FeatureSession=Pick<SessionClient,'verifyFeature'|'invalidate'|'canAccess'|'csrfFor'|'subscribe'|'getSnapshot'>;
export const featureTransport=(session:FeatureSession,instanceKey:string,id:FeatureId,allowed:(path:string)=>boolean,transport?:typeof fetch)=>createScopedReadTransport({verify:signal=>session.verifyFeature(instanceKey,id,signal),invalidate:()=>session.invalidate(instanceKey)},allowed,transport);
export const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export async function readData(read:typeof fetch,path:string,signal:AbortSignal):Promise<unknown>{
 const r=await read(path,{method:'GET',signal}),x:unknown=await r.json();
 if(!object(x)||x.ok!==true||Object.keys(x).length!==2||!Object.hasOwn(x,'data'))throw new ReadError('failed');
 return x.data;
}
