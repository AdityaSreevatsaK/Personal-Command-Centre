// Bind every selected-profile data operation to its original selection generation.
// This is an expectation, never a grant. The existing independently approved
// selection and HealthAdmission ports and the atomic SQL mirror remain authoritative.
export const HEALTH_SELECTION_HEADER='X-PCC-Health-Selection';
export function selectionRevision(r:Request):number|null{
 const v=r.headers.get(HEALTH_SELECTION_HEADER);if(v===null||! /^[1-9][0-9]{0,15}$/.test(v))return null;
 const n=Number(v);return Number.isSafeInteger(n)&&n<Number.MAX_SAFE_INTEGER&&String(n)===v?n:null;
}
type Selection=Readonly<{profileId:string;revision:number}>;
type VersionedGrant=Readonly<{profileId:string;authorityVersion:number}>;
export function createHealthSelectionFence<B,P,G extends VersionedGrant>(r:Request,port:Readonly<{
 list(b:B,signal:AbortSignal):Promise<Selection|null>;
 profile(b:B):Promise<string|null>;
 grant(p:P,id:string,now:number):Promise<G|null>;
}>){
 const revision=selectionRevision(r),signal=r.signal;
 let original:string|null=null,bound:{value:B}|null=null;
 const live=()=>revision!==null&&!signal.aborted;
 return Object.freeze({async profile(b:B):Promise<string|null>{
  if(!live())return null;
  const a=await port.list(b,signal);if(!live()||!a||a.revision!==revision||! /^[A-Za-z0-9_-]{1,128}$/.test(a.profileId))return null;
  if(original!==null&&original!==a.profileId)return null;
  const p=await port.profile(b);if(!live()||p!==a.profileId)return null;
  const z=await port.list(b,signal);if(!live()||!z||z.profileId!==p||z.revision!==revision)return null;
  if(original!==null&&original!==p)return null;original=p;bound={value:b};return p;
 },async grant(p:P,id:string,now:number):Promise<G|null>{
  if(!live()||original!==id||bound===null)return null;
  const captured=bound;const g=await port.grant(p,id,now);
  if(!live()||g?.profileId!==id||g.authorityVersion!==revision)return null;
  const z=await port.list(captured.value,signal);
  return live()&&original===id&&z?.profileId===id&&z.revision===revision?g:null;
 }});
}
