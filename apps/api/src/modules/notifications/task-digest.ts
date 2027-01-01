// Emails what the homepage's "What's due?" card lists: open tasks and goals that are overdue or due
// within seven days. Nothing is sent when there is none.
// Token-only route for the unattended schedule: it takes no input, so a caller
// cannot choose the recipient or the content, and its replies name no item.
import {isSchedulerCall,readSchedulerToken} from '../../core/scheduler-call';
import type {AdmissionDatabase} from '../../core/productivity-admission';
import type {OwnerPrimaryProductivityPolicy} from '../../core/owner-primary-productivity';
import type {PrivateRecordBox} from '../../core/private-records';
import type {Item} from '../productivity/domain';
import {readDueWithoutSession} from '../productivity/read-storage';
import {DAILY_PRIORITIES_HORIZON,classifyDeadline,comparePriorities,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';
import {sendMail,SmtpError,type SmtpConnect} from './smtp';

export const TASK_DIGEST_PATH='/api/v1/scheduler/task-digest';
const DAY=86400000,IST=330*60000,LISTED=50;
export type TaskEmailSettings=Readonly<{PCC_TASK_EMAIL_SCHEDULER_TOKEN?:string;PCC_TASK_EMAIL_SENDER?:string;PCC_TASK_EMAIL_APP_PASSWORD?:string;PCC_TASK_EMAIL_RECIPIENT?:string}>;
export type TaskEmailConfig=Readonly<{token:string;sender:string;password:string;recipient:string}>;
// Plain addresses only: no spaces, line breaks or angle brackets can reach SMTP or a header.
const address=(x:unknown):x is string=>typeof x==='string'&&x.length<=254&&/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(x);
export function readTaskEmailConfig(env:TaskEmailSettings):TaskEmailConfig|null{
 const token=readSchedulerToken(env.PCC_TASK_EMAIL_SCHEDULER_TOKEN),sender=env.PCC_TASK_EMAIL_SENDER,recipient=env.PCC_TASK_EMAIL_RECIPIENT;
 // Google shows an app password in groups of four separated by spaces.
 const password=typeof env.PCC_TASK_EMAIL_APP_PASSWORD==='string'?env.PCC_TASK_EMAIL_APP_PASSWORD.replace(/ /g,''):'';
 if(!token||!address(sender)||!address(recipient)||!/^[\x21-\x7e]{8,128}$/.test(password))return null;
 return Object.freeze({token,sender,password,recipient});
}
// The 07:00 or 18:00 IST email that a call at this time belongs to. A late call still
// counts, but none before 07:00: a run held up overnight must not send at 3 am.
export function digestSlot(now:number):string|null{
 const hour=new Date(now+IST).getUTCHours();
 return hour<7?null:indiaDateKey(now)+(hour<18?'-07':'-18');
}
type Group='Overdue'|'Due today'|'Due tomorrow'|'Next 7 days';
type DueItem=Item&Readonly<{due:string}>;
type DigestEntry=Readonly<{item:DueItem;group:Group}>;
// The first instant after the homepage's last day.
const horizonEnd=(now:number)=>new Date(Date.parse(indiaDateKey(now+(DAILY_PRIORITIES_HORIZON+1)*DAY)+'T00:00:00+05:30')).toISOString();
const isDue=(item:Item):item is DueItem=>item.due!==null&&item.status==='open'&&!item.deleted;
function digestGroup(due:string,now:number):Group|null{
 const when=classifyDeadline(due,now);
 if(when==='later')return null;
 return when==='overdue'?'Overdue':when==='today'?'Due today':indiaDateKey(Date.parse(due))===indiaDateKey(now+DAY)?'Due tomorrow':'Next 7 days';
}
// The tasks and goals of the homepage's "What's due?" card, in its order. It uses only fields that
// stay readable when an item is sealed. Empty means that no email is sent.
export function digestEntries(items:readonly Item[],now:number):readonly DigestEntry[]{
 return items.filter(isDue).flatMap((item):DigestEntry[]=>{const group=digestGroup(item.due,now);return group?[{item,group}]:[];}).sort((a,b)=>comparePriorities(a.item,b.item));
}
const dueText=(due:string)=>{
 // The planner stores a date without a time as the last millisecond of that IST day.
 const dateOnly=new Date(Date.parse(due)+IST).toISOString().endsWith('T23:59:59.999Z');
 return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short',year:'numeric',...(dateOnly?{}:{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}).format(new Date(due))+(dateOnly?'':' IST');
};
// Base64 keeps any title inside the body: it cannot add a header, end the message or overrun a line.
const base64Lines=(text:string)=>btoa(Array.from(new TextEncoder().encode(text),b=>String.fromCharCode(b)).join('')).replace(/.{76}(?=.)/g,'$&\r\n');
// The words without formatting marks. Whatever a mail program may show as a line break, or that
// reverses the text after it, becomes a space, so a title stays within its own line.
const mailTitle=(title:string)=>plainTitle(title).replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu,' ');
const itemLine=({title,kind,priority,due}:DueItem)=>'- '+mailTitle(title)+' ('+[...(kind==='goal'?['Goal']:[]),...(priority==='high'?['High priority']:[]),'due '+dueText(due)].join(', ')+')';
function digestMessage(listed:readonly DigestEntry[],more:number,config:Pick<TaskEmailConfig,'sender'|'recipient'>,now:number):string{
 const lines:string[]=[];
 let heading='';
 for(const {item,group} of listed){
  if(group!==heading){heading=group;lines.push('',heading);}
  lines.push(itemLine(item));
 }
 if(more>0)lines.push('','And '+more+' more.');
 return [
  'From: Taiyou Home <'+config.sender+'>',
  'To: <'+config.recipient+'>',
  // Fixed, so that no title shows in notifications or mail server subject logs.
  'Subject: What\'s due',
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
// The current-owner conditions of the signed-in planner, without a session.
const ownerGuard='EXISTS(SELECT 1 FROM tx_authority t JOIN app_owner_scope s ON s.owner=t.owner AND s.recipient=t.recipient AND s.authority_epoch=t.authority_epoch AND s.recovery_epoch=t.recovery_epoch AND s.config_revision=t.config_revision JOIN auth_owner_authority a ON a.owner=s.owner AND a.epoch=s.authority_epoch WHERE t.owner=? AND t.recipient=? AND t.authority_epoch=? AND t.recovery_epoch=? AND t.config_revision=? AND t.session IS NULL AND t.authority IS NULL AND t.enabled=1 AND t.reconciled=1 AND s.enabled=1 AND s.reconciled=1 AND a.active=1 AND a.reconciled=1)';

const reply=(status:number,code?:string)=>new Response(code?JSON.stringify({code}):null,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...(code?{'Content-Type':'application/json'}:{})}});
export async function handleTaskDigest(request:Request,options:Readonly<{origin:string;config:TaskEmailConfig|null;policy:OwnerPrimaryProductivityPolicy|null;db:AdmissionDatabase;box:()=>Promise<PrivateRecordBox|null>;connect:SmtpConnect|undefined;clock:()=>number}>):Promise<Response>{
 try{
  const {origin,config,policy,db,box,connect,clock}=options;
  // Every refusal looks alike, so a caller learns nothing about the setup.
  if(!config||!policy||!connect||!await isSchedulerCall(request,origin+TASK_DIGEST_PATH,config.token))return reply(404);
  const now=clock(),slot=digestSlot(now);
  if(!slot)return reply(204);
  const guard={sql:ownerGuard,args:[policy.ownerId,policy.recipient,policy.authorityEpoch,policy.recoveryEpoch,policy.configRevision]};
  const {items,open}=await readDueWithoutSession(db,policy,guard,await box(),horizonEnd(now)),entries=digestEntries(items,now);
  if(!entries.length)return reply(204);
  // Only what the email names is opened, and before the claim, so a wrong key uses up no slot.
  const listed=await Promise.all(entries.slice(0,LISTED).map(async({item,group})=>({item:{...await open(item),due:item.due},group})));
  const write=async(sql:string,args:(string|number)[])=>{
   const [out]=await db.batch([db.prepare(sql).bind(...args)]);
   if(out?.success!==true)throw Error('database');
   return out.meta?.changes;
  };
  // Claim before sending: a repeated or concurrent run of this slot sends nothing.
  if(await write('INSERT INTO pcc_task_email_slot(slot,claimed_ms) SELECT ?,? WHERE '+guard.sql+' ON CONFLICT DO NOTHING',[slot,now,...guard.args])!==1)return reply(204);
  try{await sendMail(connect,{...config,helo:new URL(origin).hostname,message:digestMessage(listed,entries.length-listed.length,config,now)});}
  catch(error){
   const stage=error instanceof SmtpError?error.stage:'EMAIL_UNCONFIRMED';
   // Release the slot only when the message certainly did not go, so a later run can send it.
   if(stage!=='EMAIL_UNCONFIRMED')await write('DELETE FROM pcc_task_email_slot WHERE slot=?',[slot]);
   return reply(503,stage);
  }
  return reply(204);
 }catch{return reply(503,'DATA_UNAVAILABLE');}
}
