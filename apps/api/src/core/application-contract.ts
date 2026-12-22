import {isUtcInstant,type Projection} from '../../../../packages/shared-core/contracts';
export const FEATURE_IDS=['intelligence','productivity','gateway','health','automation','finance','gateway-shortcuts','documents','sensitive-admin'] as const;
export type FeatureId=typeof FEATURE_IDS[number];
export type Preferences=Readonly<{theme:'light'|'dark';density:'comfortable'|'compact';revision:number}>;
export type Summary=Projection<Readonly<{count:number}>>;
export type ApplicationHome=Readonly<{preferences:Preferences;generatedAt:string;features:readonly Readonly<{id:FeatureId;enabled:boolean;summary:Summary}>[]}>;
export type ApplicationSession=Readonly<{capabilities:readonly FeatureId[];csrf:string;expiresAtMs:number;preferencesWritable?:true;displayName?:string}>;
export const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=128&&!/[^A-Za-z0-9_-]/.test(v);
export const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export function preferences(v:unknown):Preferences|null{
 if(!object(v)||(v.theme!=='light'&&v.theme!=='dark')||(v.density!=='comfortable'&&v.density!=='compact')||!positive(v.revision))return null;
 return {theme:v.theme,density:v.density,revision:v.revision};
}
export const unavailable=():Summary=>({freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null});
export function summary(v:unknown,now:number):Summary{
 if(!object(v)||!object(v.freshness))return unavailable();
 const f=v.freshness;if((f.status!=='fresh'&&f.status!=='stale')||!isUtcInstant(f.observedAt)||Date.parse(f.observedAt)>now||(v.coverage!=='complete'&&v.coverage!=='partial'&&v.coverage!=='unknown')||!object(v.data)||typeof v.data.count!=='number'||!Number.isSafeInteger(v.data.count)||v.data.count<0)return unavailable();
 return {freshness:{status:f.status,observedAt:f.observedAt},coverage:v.coverage,data:{count:v.data.count}};
}
