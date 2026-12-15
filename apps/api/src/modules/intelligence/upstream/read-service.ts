import {projectRecorded,type Batch,type Rights} from './recorded-sources.ts';
export type IntelligenceView=ReturnType<typeof projectRecorded>;
/** The server implementation must authorize the owner and atomically obtain independent authority + immutable admitted batches. */
export interface IntelligenceReadStore {
  readVerified(ownerScope:string):Promise<Readonly<{ownerScope:string;reconciled:boolean;revoked:boolean;rights:readonly Rights[];batches:readonly Batch[];runFailed:boolean}>|null>;
}
export async function readIntelligence(store:IntelligenceReadStore,ownerScope:string,now:string,day:string):Promise<IntelligenceView>{
  const empty=()=>projectRecorded([],[],now,day,false);
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(ownerScope))return empty();
  try{const state=await store.readVerified(ownerScope);if(!state||state.ownerScope!==ownerScope||state.reconciled!==true||state.revoked!==false)return empty();return projectRecorded(state.batches,state.rights,now,day,state.runFailed);}catch{return empty();}
}
