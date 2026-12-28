// A planner save reserves its attempt, commits and then confirms, in three transactions. If it breaks
// off in between, its open attempt would keep out every later save. The next save settles it here,
// without the key that the first browser held.
import {canonicalLive,type AdmissionDatabase} from './productivity-admission';
import {settleableAttempt,storedAttempt,unusedAttempt} from './productivity-attempt-integrity';
import type {CurrentBinding} from './productivity-reconciliation';
// Nothing stored says when an attempt was made, so one that has saved nothing yet is first given time to
// finish. It normally needs one more database trip. The pauses stay well below the page's 15 seconds.
const PAUSE_MS=1000,UNCHANGED_LOOKS=2,MOST_LOOKS=5;
const pause=()=>new Promise<void>(done=>{setTimeout(done,PAUSE_MS);});
/** True once no open attempt is left, so that the caller may ask again for its own admission.
 *
 * Stored but not confirmed: marked committed, on the exact receipt its commit wrote. Never applied again.
 * Reserved but not stored: the row is deleted after the pauses. If its commit is still on the way it can
 * no longer store anything, because its transaction requires this exact row and fails as a whole. That
 * save is then answered as unconfirmed, as it was before, and never as saved.
 * Every decision is made in one statement, under the current session and authority. */
export async function settleOpenAttempt(db:AdmissionDatabase,binding:CurrentBinding,deadline:number):Promise<boolean>{
 const owner=binding.principal.ownerId,live=canonicalLive(binding,deadline);
 const open=db.prepare(`SELECT t.receipt_key AS key,${settleableAttempt} AS settles,t.execution_used AS stored FROM (SELECT ? AS owner) o LEFT JOIN tx_attempt t ON t.owner=o.owner AND t.state='open' WHERE ${live.sql}`).bind(owner,...live.args);
 let held:unknown=null,unchanged=0;
 for(let look=0;look<MOST_LOOKS;look++){
  if(look)await pause();
  const [found]=await db.batch([open]),row=found?.success===true&&found.results?.length===1?found.results[0] as {key?:unknown;settles?:unknown;stored?:unknown}:null;
  if(!row)return false;
  if(row.key===null)return true;
  if(typeof row.key!=='string'||row.settles!==1)return false;
  unchanged=row.key===held?unchanged+1:0;held=row.key;
  const stored=row.stored===1;if(!stored&&unchanged<UNCHANGED_LOOKS)continue;
  const settle=stored?`UPDATE tx_attempt AS t SET state='committed' WHERE t.receipt_key=? AND t.owner=? AND t.state='open' AND ${storedAttempt} AND ${live.sql}`
   :`DELETE FROM tx_attempt AS t WHERE t.receipt_key=? AND t.owner=? AND t.state='open' AND ${unusedAttempt} AND ${live.sql}`;
  const [done]=await db.batch([db.prepare(settle).bind(row.key,owner,...live.args)]);
  if(done?.success===true&&done.meta?.changes===1)return true;
 }
 return false;
}
