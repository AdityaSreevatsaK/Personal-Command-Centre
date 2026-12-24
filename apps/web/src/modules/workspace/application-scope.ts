import {ownerDisplayName} from '../../../../../packages/shared-core/owner-presentation';
// Strict /me decoder. Cookie status alone never admits protected modules.
export const FEATURE_IDS=['intelligence','productivity','notes','gateway','health','automation','finance','gateway-shortcuts'] as const;
export type FeatureId=typeof FEATURE_IDS[number];
export type ScopeStatus=Readonly<{csrf:string;expiresAtMs:number;capabilities:readonly FeatureId[];preferencesWritable:boolean;displayName?:string;remembered?:true}>;
export function decodeScope(value:unknown,status:Readonly<{csrf:string;expiresAtMs:number}>,now:number):ScopeStatus|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const envelope=value as Record<string,unknown>;
 if(Object.keys(envelope).length!==2||envelope.ok!==true||!envelope.data||typeof envelope.data!=='object'||Array.isArray(envelope.data))return null;
 const r=envelope.data as Record<string,unknown>;
 const displayName=ownerDisplayName(r.displayName);
 if(Object.keys(r).some(k=>!['capabilities','csrf','expiresAtMs','preferencesWritable','displayName','remembered'].includes(k))||(Object.hasOwn(r,'remembered')&&r.remembered!==true)||(Object.hasOwn(r,'preferencesWritable')&&r.preferencesWritable!==true)||(Object.hasOwn(r,'displayName')&&displayName===null)||r.csrf!==status.csrf||r.expiresAtMs!==status.expiresAtMs||!Number.isSafeInteger(status.expiresAtMs)||status.expiresAtMs<=now||!Array.isArray(r.capabilities)||r.capabilities.length>FEATURE_IDS.length||r.capabilities.some(v=>!FEATURE_IDS.some(id=>id===v))||new Set(r.capabilities).size!==r.capabilities.length)return null;
 return Object.freeze({...(displayName===null?{}:{displayName}),...(r.remembered===true?{remembered:true as const}:{}),csrf:status.csrf,expiresAtMs:status.expiresAtMs,preferencesWritable:r.preferencesWritable===true,capabilities:Object.freeze(FEATURE_IDS.filter(id=>(r.capabilities as unknown[]).includes(id)))});
}
export const sameCapabilities=(a:readonly FeatureId[],b:readonly FeatureId[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
