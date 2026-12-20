// Pilot-only request-local stage sink. No raw provider values, logs, public endpoint,
// identifiers or per-request record. One independently armed slot in the existing D1.
import type {AuthDatabase} from './auth-storage';
import {secret,hashSecret} from './oidc-flow';
export const CALLBACK_STAGES=['CALLBACK_ENTERED','QUERY','COOKIE','ACTIVE_SESSION','FLOW_INPUT','LOGIN_CONSUME','LOGIN_ROW','LOGIN_DECRYPT','FLOW_BINDING','TOKEN_INPUT','TOKEN_TRANSPORT','TOKEN_HTTP','TOKEN_BODY','TOKEN_SHAPE','JWT_HEADER','JWKS_TRANSPORT','JWKS_HTTP','JWKS_BODY','JWKS_SELECTION','JWKS_KEY','SIGNATURE','CLAIMS_CLOCK','CLAIMS_ISSUER','CLAIMS_SUBJECT','CLAIMS_AUDIENCE','CLAIMS_NONCE','CLAIMS_TIME','TOKEN_HASH','TOKEN_TIME','FLOW_TIME','FLOW_IDENTITY','SESSION_ISSUE','COMPLETE'] as const;
export type CallbackStage=typeof CALLBACK_STAGES[number];
export type CallbackMark=(stage:CallbackStage)=>void;
export const noCallbackMark:CallbackMark=()=>{};
export async function beginPilotCallbackDiagnostic(db:AuthDatabase,request:Request,origin:string,enabled:boolean){
 if(!enabled||request.method!=='GET'||request.url.length>8192)return null;
 try{
  const url=new URL(request.url);if(url.origin!==origin||url.pathname!=='/api/v1/auth/callback'||url.searchParams.getAll('state').length!==1)return null;
  const state=url.searchParams.get('state');if(!secret(state))return null;
  // Only a callback matching a live stored state can consume the armed slot.
  // Never store state/hash or any other request-derived value in the diagnostic row.
  const h=await hashSecret(state);
  const result=await db.batch([db.prepare("UPDATE pcc_callback_diagnostic SET stage='CALLBACK_ENTERED' WHERE slot=1 AND stage='ARMED' AND EXISTS(SELECT 1 FROM auth_login WHERE state_hash=? AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER)))").bind(h)]);
  if(result.length!==1||result[0]?.success!==true||result[0]?.meta?.changes!==1)return null;
  let stage:CallbackStage='CALLBACK_ENTERED',finished=false;
  const mark:CallbackMark=value=>{if(!finished&&CALLBACK_STAGES.includes(value))stage=value;};
  return Object.freeze({mark,async finish(){if(finished)return;finished=true;try{await db.batch([db.prepare("UPDATE pcc_callback_diagnostic SET stage=? WHERE slot=1 AND stage='CALLBACK_ENTERED'").bind(stage)]);}catch{/* no log, no auth effect */}}});
 }catch{return null;}
}
