import {opaque} from './domain';
import type {MedicalKind} from './medical';
export const wellnessOperations=Object.freeze({
 getWellnessHistory:{method:'GET',segment:'getWellnessHistory'},
 getAilments:{method:'GET',segment:'getAilments',kind:'ailments',tail:null},
 addAilment:{method:'POST',segment:'addAilment',kind:'ailments',tail:null},
 updateAilment:{method:'PATCH',segment:'updateAilment',kind:'ailments',tail:'id'},
 deleteAilment:{method:'DELETE',segment:'deleteAilment',kind:'ailments',tail:'id'},
 getAilmentWriteStatus:{method:'GET',segment:'getAilmentWriteStatus',kind:'ailments',tail:'write-status'},
 allocateAilment:{method:'POST',segment:'allocateAilment',kind:'ailments',tail:'create-target'},
 reconcileAilmentWrite:{method:'POST',segment:'reconcileAilmentWrite',kind:'ailments',tail:'reconcile'},
 getMedicines:{method:'GET',segment:'getMedicines',kind:'medicines',tail:null},
 addMedicine:{method:'POST',segment:'addMedicine',kind:'medicines',tail:null},
 updateMedicine:{method:'PATCH',segment:'updateMedicine',kind:'medicines',tail:'id'},
 deleteMedicine:{method:'DELETE',segment:'deleteMedicine',kind:'medicines',tail:'id'},
 getMedicineWriteStatus:{method:'GET',segment:'getMedicineWriteStatus',kind:'medicines',tail:'write-status'},
 allocateMedicine:{method:'POST',segment:'allocateMedicine',kind:'medicines',tail:'create-target'},
 reconcileMedicineWrite:{method:'POST',segment:'reconcileMedicineWrite',kind:'medicines',tail:'reconcile'}
} as const);
type MedicalOperation=Exclude<keyof typeof wellnessOperations,'getWellnessHistory'>;
const medicalOperations=Object.entries(wellnessOperations).filter(([key])=>key!=='getWellnessHistory').map(([,operation])=>operation as (typeof wellnessOperations)[MedicalOperation]);
export function getWellnessHistoryPath(profileId:string){if(!opaque(profileId))throw Error('INVALID_INPUT');return '/api/v1/health/'+profileId+'/'+wellnessOperations.getWellnessHistory.segment;}
export function parseMedicalOperation(path:string){
 const match=/^\/api\/v1\/health\/([A-Za-z0-9_-]{1,128})\/medical\/([A-Za-z]+)(?:\/([A-Za-z0-9_-]{1,128}))?$/.exec(path);
 if(!match)return null;const operation=medicalOperations.find(o=>o.segment===match[2]);if(!operation||(operation.tail==='id')!==!!match[3])return null;
 return {profileId:match[1]!,kind:operation.kind,tail:operation.tail==='id'?match[3]!:operation.tail,methods:[operation.method] as readonly string[]};
}
export function medicalOperationPath(profileId:string,kind:MedicalKind,tail:string,method:string){
 if(!opaque(profileId))throw Error('INVALID_INPUT');
 const [route,query]=tail.split('?');if(tail.split('?').length>2)throw Error('INVALID_INPUT');
 const id=route?.startsWith('/')?route.slice(1):route===''?null:undefined;
 const target=id===null?null:id==='write-status'||id==='create-target'||id==='reconcile'?id:id&&opaque(id)?'id':undefined;
 const operation=medicalOperations.find(o=>o.kind===kind&&o.method===method&&o.tail===target);
 if(!operation||(query!==undefined&&(method!=='GET'||target!==null)))throw Error('INVALID_INPUT');
 return '/api/v1/health/'+profileId+'/medical/'+operation.segment+(target==='id'?'/'+id:'')+(query===undefined?'':'?'+query);
}
