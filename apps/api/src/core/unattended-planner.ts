// Planner saves that the app makes by itself, without a signed-in session. There is no browser that
// could ask about a lost reply, so such a save keeps no attempt and no receipt. Everything else is
// as for the owner's own saves: the limit, the key check, sealing, the event and the mutation epoch.
import type {AdmissionDatabase} from './productivity-admission';
import type {OwnerPrimaryProductivityPolicy} from './owner-primary-productivity';
import type {PrivateRecordBox} from './private-records';
import {noBlockingAttempts} from './productivity-attempt-integrity';
import {isSealed,keyFits,SEALING_ON,sealTask,taskKeyId} from './task-content';
import type {Plan} from '../modules/productivity/domain';
import {PLANNER_LIMIT} from '../../../../packages/shared-core/planner-limit';
type Value=string|number|null;
type Condition=Readonly<{sql:string;args:readonly Value[]}>;
export type UnattendedScope=Pick<OwnerPrimaryProductivityPolicy,'ownerId'|'recipient'|'authorityEpoch'|'recoveryEpoch'|'configRevision'>;
// The current-owner conditions of the signed-in planner, without a session.
const ownerGuard='EXISTS(SELECT 1 FROM tx_authority t JOIN app_owner_scope s ON s.owner=t.owner AND s.recipient=t.recipient AND s.authority_epoch=t.authority_epoch AND s.recovery_epoch=t.recovery_epoch AND s.config_revision=t.config_revision JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE t.owner=? AND t.recipient=? AND t.authority_epoch=? AND t.recovery_epoch=? AND t.config_revision=? AND t.session IS NULL AND t.authority IS NULL AND t.enabled=1 AND t.reconciled=1 AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1)';
export const unattendedGuard=(p:UnattendedScope):Readonly<{sql:string;args:readonly (string|number)[]}>=>({sql:ownerGuard,args:[p.ownerId,p.recipient,p.authorityEpoch,p.recoveryEpoch,p.configRevision]});
// Stores one planned item in one transaction, or throws and changes nothing. `before` is the stored
// payload the plan was made from, or null for a new item. `sealing` is the switch as it was read.
// An open save of the owner comes first: this one is refused, because it would make that one fail.
export async function saveWithoutSession(db:AdmissionDatabase,scope:UnattendedScope,box:PrivateRecordBox,plan:Plan,before:string|null,sealing:boolean):Promise<void>{
 const {item}=plan,owner=scope.ownerId,key=JSON.stringify([owner,item.kind,item.id]),guard=unattendedGuard(scope),fits=keyFits(owner,await taskKeyId(box));
 const payload=sealing||before!==null&&isSealed(JSON.parse(before))?await sealTask(item,box):JSON.stringify(item);
 const unchanged:Condition=before===null
  ?{sql:"NOT EXISTS(SELECT 1 FROM tx_source WHERE source_key=?) AND (SELECT COUNT(*) FROM tx_source WHERE owner=? AND kind=? AND json_type(payload,'$.deleted') IS NOT 'true')<?",args:[key,owner,item.kind,PLANNER_LIMIT]}
  :{sql:'EXISTS(SELECT 1 FROM tx_source s JOIN tx_retention r ON r.source_key=s.source_key AND r.owner=s.owner WHERE s.source_key=? AND s.payload=? AND r.recipient=? AND r.recovery_epoch=? AND r.allowed=1)',args:[key,before,scope.recipient,scope.recoveryEpoch]};
 const run=(sql:string,args:readonly Value[])=>db.prepare(sql).bind(...args);
 const statements=[
  // A condition that does not hold breaks the CHECK, which undoes the whole batch.
  run(`INSERT INTO tx_batch_guard(id,ok) VALUES(1,CASE WHEN ${guard.sql} AND ${unchanged.sql} AND ${fits.sql} AND ${SEALING_ON}=? AND ${noBlockingAttempts()} THEN 1 ELSE 0 END)`,[...guard.args,...unchanged.args,...fits.args,sealing?1:0,owner]),
  ...(before===null?[
   run('INSERT INTO tx_retention(source_key,owner,recipient,recovery_epoch,allowed) VALUES(?,?,?,?,1)',[key,owner,scope.recipient,scope.recoveryEpoch]),
   run('INSERT INTO tx_source(source_key,owner,kind,id,revision,generation,payload) VALUES(?,?,?,?,?,?,?)',[key,owner,item.kind,item.id,item.revision,item.generation,payload])
  ]:[run('UPDATE tx_source SET revision=?,payload=? WHERE source_key=?',[item.revision,payload,key])]),
  run('UPDATE tx_authority SET mutation_epoch=mutation_epoch+1 WHERE owner=?',[owner]),
  run('INSERT INTO tx_event(owner,epoch,source_key,payload) SELECT owner,mutation_epoch,?,? FROM tx_authority WHERE owner=?',[key,JSON.stringify(plan.event),owner]),
  run('INSERT INTO tx_outbox(owner,epoch,source_key) SELECT owner,mutation_epoch,? FROM tx_authority WHERE owner=?',[key,owner]),
  run('DELETE FROM tx_batch_guard WHERE id=1',[])
 ];
 const out=await db.batch(statements);
 if(out.length!==statements.length||out.some(x=>x.success!==true))throw Error('unattended save');
}
