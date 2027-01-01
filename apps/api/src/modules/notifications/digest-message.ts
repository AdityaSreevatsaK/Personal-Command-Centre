// The "What's due" email as a mail program receives it: the same list as HTML and as plain text.
import type {Item} from '../productivity/domain';
import {beforeToday,indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {plainTitle} from '../../../../../packages/shared-core/formatted-text';

const DAY=86400000,IST=330*60000;
export type DigestGroup='Overdue'|'Today'|'Tomorrow'|'Next 7 days';
export type DueItem=Item&Readonly<{due:string}>;
export type DigestEntry=Readonly<{item:DueItem;group:DigestGroup}>;
type Row=Readonly<{when:string;title:string;late:string|null;labels:readonly string[]}>;
type Section=Readonly<{group:DigestGroup;rows:readonly Row[]}>;

const inIndia=(ms:number,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'Asia/Kolkata'}).format(ms);
const daysBetween=(from:number,to:number)=>(Date.parse(indiaDateKey(to))-Date.parse(indiaDateKey(from)))/DAY;
const otherYear=(due:number,now:number)=>indiaDateKey(due).slice(0,4)!==indiaDateKey(now).slice(0,4);
function dayText(due:number,now:number):string{
 const away=daysBetween(now,due);
 if(away===0)return 'Today';
 if(away===1)return 'Tomorrow';
 if(away===-1)return 'Yesterday';
 return inIndia(due,{weekday:'short'})+', '+inIndia(due,{day:'numeric',month:'short',...(otherYear(due,now)?{year:'numeric'}:{})});
}
// Built by hand, because the 12-hour output of Intl differs between runtime versions.
function timeText(due:number):string|null{
 const local=new Date(due+IST),hour=local.getUTCHours();
 // The planner stores a date without a time as the last millisecond of that IST day.
 if(local.toISOString().endsWith('T23:59:59.999Z'))return null;
 return (hour%12||12)+':'+String(local.getUTCMinutes()).padStart(2,'0')+(hour<12?' AM':' PM');
}
function whenText(due:number,now:number):string{
 const time=timeText(due);
 return dayText(due,now)+(time?' · '+time:'');
}
// Nothing for an item due earlier today: its heading already says that it is overdue.
function lateText(due:string,now:number):string|null{
 if(!beforeToday(due,now))return null;
 const days=daysBetween(Date.parse(due),now);
 return days+(days===1?' day overdue':' days overdue');
}
// The words without formatting marks. Whatever a mail program may show as a line break, or that
// reverses the text after it, becomes a space, so a title stays within its own line.
const mailTitle=(title:string)=>plainTitle(title).replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu,' ');
const row=({item}:DigestEntry,now:number):Row=>({when:whenText(Date.parse(item.due),now),title:mailTitle(item.title),late:lateText(item.due,now),labels:[...(item.priority==='high'?['High priority']:[]),...(item.kind==='goal'?['Goal']:[])]});

const TITLE='What\'s due',FOOTER='Times are in India Standard Time (IST).';
const todayText=(now:number)=>inIndia(now,{weekday:'long'})+', '+inIndia(now,{day:'numeric',month:'long',year:'numeric'});
const moreText=(more:number)=>'And '+more+' more.';

function plainBody(sections:readonly Section[],more:number,now:number):string{
 const line=({when,title,late,labels}:Row)=>{const notes=[...(late?[late]:[]),...labels];return '- '+when+': '+title+(notes.length?' ('+notes.join(', ')+')':'');};
 return [todayText(now),...sections.flatMap(({group,rows})=>['',group.toUpperCase(),...rows.map(line)]),...(more>0?['',moreText(more)]:[]),'',FOOTER].join('\r\n');
}

// Inline styles only, because Gmail may drop a style sheet. Nothing is loaded from elsewhere.
// Five characters at most for each typed one, so 50 long titles stay below the 102 KB where Gmail cuts an email.
const escapeHtml=(text:string)=>text.replace(/[&<>"']/g,c=>c==='&'?'&amp;':c==='<'?'&lt;':c==='>'?'&gt;':c==='"'?'&#34;':'&#39;');
const FONT='Roboto,\'Segoe UI\',Arial,sans-serif',INK='#202124',QUIET='#5f6368',RED='#b3261e',BLUE='#32668f',TABLE='<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
// The due time floats to the left of the title. Where less than the title's minimum width is left
// beside it, as on a phone, the title moves below it, without a media query.
function htmlRow({when,title,late,labels}:Row,group:DigestGroup,column:number):string{
 const notes=[...(late?['<span style="color:'+RED+'">'+late+'</span>']:[]),...labels].join(' &nbsp; ');
 return '<tr><td style="padding:12px 0 4px;color:'+INK+';font:16px/24px '+FONT+'"><div style="float:left;width:'+column+'px;white-space:nowrap;font-weight:600;color:'+(group==='Overdue'?RED:BLUE)+'">'+when+'</div>'
  +'<div style="overflow:hidden;min-width:250px;word-break:break-word">'+escapeHtml(title)+(notes?'<div style="color:'+QUIET+';font-size:13px;line-height:20px">'+notes+'</div>':'')+'</div></td></tr>';
}
const htmlSection=({group,rows}:Section,column:number)=>'<h2 style="margin:24px 0 6px;color:'+(group==='Overdue'?RED:INK)+';font:600 17px/24px '+FONT+'">'+group+'</h2>'
 +TABLE+' style="border-top:1px solid #e3e5e8">'+rows.map(x=>htmlRow(x,group,column)).join('')+'</table>';
function htmlBody(sections:readonly Section[],more:number,now:number,column:number):string{
 const small=(text:string)=>'<p style="margin:24px 0 0;color:'+QUIET+';font:13px/20px '+FONT+'">'+text+'</p>';
 return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(TITLE)+'</title></head><body style="margin:0;padding:0;background:#ffffff">'
  +TABLE+' bgcolor="#ffffff"><tr><td align="center" style="padding:8px 0 16px">'+TABLE+' style="max-width:600px"><tr><td align="left">'
  +'<h1 style="margin:0;color:'+INK+';font:600 20px/28px '+FONT+'">'+todayText(now)+'</h1>'
  +sections.map(x=>htmlSection(x,column)).join('')+(more>0?small(moreText(more)):'')+small(FOOTER)
  +'</td></tr></table></td></tr></table></body></html>';
}

// Base64 keeps any title inside its part: it cannot add a header, end the message or overrun a line.
const base64Lines=(text:string)=>btoa(Array.from(new TextEncoder().encode(text),b=>String.fromCharCode(b)).join('')).replace(/.{76}(?=.)/g,'$&\r\n');
// Base64 has no hyphen, so this can never occur inside a part.
const BOUNDARY='taiyou-home-part';
const part=(type:'plain'|'html',text:string)=>['--'+BOUNDARY,'Content-Type: text/'+type+'; charset=utf-8','Content-Transfer-Encoding: base64','',base64Lines(text)];

// Lists these entries out of the total. The caller validates both addresses.
export function digestMessage(listed:readonly DigestEntry[],total:number,config:Readonly<{sender:string;recipient:string}>,now:number):string{
 const sections=[...new Set(listed.map(x=>x.group))].map((group):Section=>({group,rows:listed.filter(x=>x.group===group).map(x=>row(x,now))}));
 // One width for the whole email keeps the titles in line. A date with its year needs more.
 const more=total-listed.length,column=listed.some(({item})=>Math.abs(daysBetween(now,Date.parse(item.due)))>1&&otherYear(Date.parse(item.due),now))?240:192;
 return [
  'From: Taiyou Home <'+config.sender+'>',
  'To: <'+config.recipient+'>',
  // Fixed, so that no title shows in notifications or mail server subject logs.
  'Subject: '+TITLE,
  'Date: '+new Date(now).toUTCString().replace(/GMT$/,'+0000'),
  'Message-ID: <'+crypto.randomUUID()+'@'+config.sender.slice(config.sender.indexOf('@')+1)+'>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/alternative; boundary="'+BOUNDARY+'"',
  'Auto-Submitted: auto-generated',
  '',
  // The last form is the one a mail program prefers.
  ...part('plain',plainBody(sections,more,now)),
  ...part('html',htmlBody(sections,more,now,column)),
  '--'+BOUNDARY+'--'
 ].join('\r\n');
}
