// Emails open high priority tasks that are overdue or due today or tomorrow.
// Token-only route for the unattended schedule: it takes no input, so a caller
// cannot choose the recipient or the content, and its replies name no task.
import {emptyBody} from '../../core/empty-body';
import {sameSecret} from '../../core/same-secret';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import type {OwnerPrimaryProductivityPolicy} from '../../core/owner-primary-productivity';
import {classifyDeadline,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {isUtcInstant} from '../../../../../packages/shared-core/contracts';
import {sendMail,SmtpError,type SmtpConnect} from './smtp';

export const TASK_DIGEST_PATH='/api/v1/scheduler/task-digest';
const DAY=86400000,IST=330*60000,LISTED=50;
export type TaskEmailSettings=Readonly<{PCC_TASK_EMAIL_SCHEDULER_TOKEN?:string;PCC_TASK_EMAIL_SENDER?:string;PCC_TASK_EMAIL_APP_PASSWORD?:string;PCC_TASK_EMAIL_RECIPIENT?:string}>;
export type TaskEmailConfig=Readonly<{token:string;sender:string;password:string;recipient:string}>;
// Plain addresses only: no spaces, line breaks or angle brackets can reach SMTP or a header.
const address=(x:unknown):x is string=>typeof x==='string'&&x.length<=254&&/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(x);
export function readTaskEmailConfig(env:TaskEmailSettings):TaskEmailConfig|null{
 const token=env.PCC_TASK_EMAIL_SCHEDULER_TOKEN,sender=env.PCC_TASK_EMAIL_SENDER,recipient=env.PCC_TASK_EMAIL_RECIPIENT;
 // Google shows an app password in groups of four separated by spaces.
 const password=typeof env.PCC_TASK_EMAIL_APP_PASSWORD==='string'?env.PCC_TASK_EMAIL_APP_PASSWORD.replace(/ /g,''):'';
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||token==='0'.repeat(64)||!address(sender)||!address(recipient)||!/^[\x21-\x7e]{8,128}$/.test(password))return null;
 return Object.freeze({token,sender,password,recipient});
}
// The 07:00 or 18:00 IST digest that is current now. A late run still belongs to its slot.
export function digestSlot(now:number):string{
 const shifted=new Date(now+IST-7*3600000),hour=shifted.getUTCHours();
 return shifted.toISOString().slice(0,10)+(hour<11?'-07':'-18');
}
type Bucket='Overdue'|'Due today'|'Due tomorrow';
export type DigestTask=Readonly<{title:string;due:string;bucket:Bucket}>;
export function digestTasks(rows:readonly unknown[],now:number):DigestTask[]{
 const tomorrow=indiaDateKey(now+DAY),out:DigestTask[]=[];
 for(const row of rows){
  const {title,due}=row as {title?:unknown;due?:unknown};
  if(typeof title!=='string'||!isUtcInstant(due))continue;
  const when=classifyDeadline(due,now);
  const bucket=when==='overdue'?'Overdue':when==='today'?'Due today':indiaDateKey(Date.parse(due))===tomorrow?'Due tomorrow':null;
  if(bucket)out.push({title:title.replace(/[\x00-\x1f\x7f]/g,' '),due,bucket});
 }
 return out.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:0);
}
const dueText=(due:string)=>{
 // The planner stores a date without a time as the last millisecond of that IST day.
 const dateOnly=new Date(Date.parse(due)+IST).toISOString().endsWith('T23:59:59.999Z');
 return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short',year:'numeric',...(dateOnly?{}:{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}).format(new Date(due))+(dateOnly?'':' IST');
};
// Base64 keeps any title inside the body: it cannot add a header, end the message or overrun a line.
const base64Lines=(text:string)=>btoa(Array.from(new TextEncoder().encode(text),b=>String.fromCharCode(b)).join('')).replace(/.{76}(?=.)/g,'$&\r\n');
export function digestMessage(tasks:readonly DigestTask[],config:Pick<TaskEmailConfig,'sender'|'recipient'>,now:number):string{
 const lines:string[]=[];
 let heading='';
 for(const task of tasks.slice(0,LISTED)){
  if(task.bucket!==heading){heading=task.bucket;lines.push('',heading);}
  lines.push('- '+task.title+' (due '+dueText(task.due)+')');
 }
 if(tasks.length>LISTED)lines.push('','And '+(tasks.length-LISTED)+' more.');
 return [
  'From: Personal Command Centre <'+config.sender+'>',
  'To: <'+config.recipient+'>',
  // Fixed, so that no task text shows in notifications or mail server subject logs.
  'Subject: High priority tasks',
  'Date: '+new Date(now).toUTCString().replace(/GMT$/,'+0000'),
  'Message-ID: <'+crypto.randomUUID()+'@'+config.sender.slice(config.sender.indexOf('@')+1)+'>',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: base64',
  'Auto-Submitted: auto-generated',
  '',
  base64Lines(lines.slice(1).join('\r\n'))
 ].join('\r\n');
}
// The same current-owner and retention conditions as the signed-in planner, without a session.
const ownerGuard='EXISTS(SELECT 1 FROM tx_authority t JOIN app_owner_scope s ON s.owner=t.owner AND s.recipient=t.recipient AND s.authority_epoch=t.authority_epoch AND s.recovery_epoch=t.recovery_epoch AND s.config_revision=t.config_revision JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE t.owner=? AND t.recipient=? AND t.authority_epoch=? AND t.recovery_epoch=? AND t.config_revision=? AND t.session IS NULL AND t.authority IS NULL AND t.enabled=1 AND t.reconciled=1 AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1)';
const openHigh="SELECT json_extract(s.payload,'$.title') AS title,json_extract(s.payload,'$.due') AS due FROM tx_source s JOIN tx_retention r ON r.source_key=s.source_key AND r.owner=s.owner WHERE s.owner=? AND s.kind='task' AND r.recipient=? AND r.recovery_epoch=? AND r.allowed=1 AND json_extract(s.payload,'$.priority')='high' AND json_extract(s.payload,'$.status')='open' AND json_type(s.payload,'$.deleted')='false' AND json_type(s.payload,'$.due')='text' AND "+ownerGuard+' ORDER BY due,s.id LIMIT 200';

const reply=(status:number,code?:string)=>new Response(code?JSON.stringify({code}):null,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...(code?{'Content-Type':'application/json'}:{})}});
export async function handleTaskDigest(request:Request,options:Readonly<{origin:string;config:TaskEmailConfig|null;policy:OwnerPrimaryProductivityPolicy|null;db:AdmissionDatabase;connect:SmtpConnect|undefined;clock:()=>number}>):Promise<Response>{
 try{
  const {origin,config,policy,db,connect,clock}=options;
  // Every refusal looks alike, so a caller learns nothing about the setup.
  if(!config||!policy||!connect||request.method!=='POST'||request.url!==origin+TASK_DIGEST_PATH||!await sameSecret(request.headers.get('Authorization')??'','Bearer '+config.token)||!await emptyBody(request))return reply(404);
  const now=clock(),slot=digestSlot(now);
  const scope=[policy.ownerId,policy.recipient,policy.authorityEpoch,policy.recoveryEpoch,policy.configRevision];
  const run=async(sql:string,args:(string|number)[])=>{
   const out=await db.batch([db.prepare(sql).bind(...args)]);
   if(out.length!==1||out[0]?.success!==true)throw Error('database');
   return out[0];
  };
  const found=await run(openHigh,[policy.ownerId,policy.recipient,policy.recoveryEpoch,...scope]);
  const tasks=digestTasks(found.results??[],now);
  if(!tasks.length)return reply(204);
  // Claim before sending: a repeated or concurrent run of this slot sends nothing.
  const claim=await run('INSERT INTO pcc_task_email_slot(slot,claimed_ms) SELECT ?,? WHERE '+ownerGuard+' ON CONFLICT DO NOTHING',[slot,now,...scope]);
  if(claim.meta?.changes!==1)return reply(204);
  try{await sendMail(connect,{...config,helo:new URL(origin).hostname,message:digestMessage(tasks,config,now)});}
  catch(error){
   const stage=error instanceof SmtpError?error.stage:'EMAIL_UNCONFIRMED';
   // Release the slot only when the message certainly did not go, so a re-run can send it.
   if(stage!=='EMAIL_UNCONFIRMED')await run('DELETE FROM pcc_task_email_slot WHERE slot=?',[slot]);
   return reply(503,stage);
  }
  return reply(204);
 }catch{return reply(503,'DATA_UNAVAILABLE');}
}
