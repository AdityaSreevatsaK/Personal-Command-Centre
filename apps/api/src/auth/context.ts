export type Purpose = 'export' | 'manage-device' | 'purge';
export type Principal = Readonly<{ kind:'owner'; ownerId:string; sessionId:string; expiresAtMs:number; revoked:boolean; issuer:string; subject:string; csrf:string; elevation:{purpose:Purpose;expiresAtMs:number}|null }> | Readonly<{kind:'device';ownerId:string;profileId:string;deviceId:string;authorityEpoch:number;expiresAtMs:number;revoked:boolean}>;
export type VerifiedResource = Readonly<{ownerId:string;profileId?:string;authorityEpoch?:number}>;
export type Policy = Readonly<{kind:'owner';purpose?:Purpose}> | Readonly<{kind:'device'}>;
function validOpaqueId(value:unknown):value is string {return typeof value==='string' && value.length>=1 && value.length<=128 && !/[^A-Za-z0-9_-]/.test(value)}
export function authorize(principal:Principal|null, policy:Policy|undefined, resource:VerifiedResource, now:number):'allow'|'UNAUTHENTICATED'|'FORBIDDEN'|'STEP_UP_REQUIRED' {
  if (!policy || !Number.isSafeInteger(now) || now < 0) return 'FORBIDDEN';
  if (!principal || principal.revoked || !Number.isSafeInteger(principal.expiresAtMs) || principal.expiresAtMs<=now) return 'UNAUTHENTICATED';
  if (!principal.ownerId || principal.ownerId!==resource.ownerId || principal.kind!==policy.kind) return 'FORBIDDEN';
  if (principal.kind==='device') return validOpaqueId(principal.deviceId) && validOpaqueId(principal.profileId) && validOpaqueId(resource.profileId) && resource.profileId===principal.profileId && Number.isSafeInteger(principal.authorityEpoch) && principal.authorityEpoch>0 && principal.authorityEpoch===resource.authorityEpoch ? 'allow':'FORBIDDEN';
  if (!principal.issuer || !principal.subject || !principal.sessionId) return 'FORBIDDEN';
  if (policy.kind==='owner' && policy.purpose && (!principal.elevation || principal.elevation.purpose!==policy.purpose || !Number.isSafeInteger(principal.elevation.expiresAtMs) || principal.elevation.expiresAtMs<=now || principal.elevation.expiresAtMs>principal.expiresAtMs)) return 'STEP_UP_REQUIRED';
  return 'allow';
}
