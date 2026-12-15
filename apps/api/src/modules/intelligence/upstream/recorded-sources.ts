import type { Category } from './fixture-adapter.ts';
const CATEGORIES = ['national','international','politics','ai_ml','technology','economy'] as const satisfies readonly Category[];

/** Offline source import. Neither a fetch adapter nor permission to activate a source. */
export const SOURCES = Object.freeze({
  arxiv: {publisher:'arXiv',rights:'https://info.arxiv.org/help/api/tou.html',document:'https://info.arxiv.org/help/bulk_data.html',kind:'research_preprint'},
  'cag-holidays': {publisher:'Comptroller and Auditor General of India',rights:'https://www.cag.gov.in/en/page-copyright',document:'https://cag.gov.in/en/pages/single/page-defence-new-delhi-holidaylist',kind:'office_holiday'}
} as const);
export type Source = keyof typeof SOURCES;
export type Rights = Readonly<{source:Source; revision:number; validUntil:string; display:boolean; store:boolean; verifiedFirstParty:boolean; document:string; edition:string; region:string; kind:'recorded'|'test'}>;
export type Headline = Readonly<{id:string;title:string;category:Category;submittedAt:string;eventDate:null;url:string;publisher:string;kind:'research_preprint'}>;
export type CalendarEvent = Readonly<{id:string;title:string;date:string;publisher:string;url:string;region:string;edition:string;kind:'office_holiday';classification:'gazetted'|'restricted'}>;
export type Batch = Readonly<{rights:Rights;observedAt:string;headlines:readonly Headline[];events:readonly CalendarEvent[]} >;
export type ImportResult = {ok:true;batch:Batch}|{ok:false;reason:'RIGHTS'|'INVALID'|'EMPTY'};
const encoder=new TextEncoder();
const plain=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length>0&&x.length<=max&&x.trim()===x&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&instant(`${x}T00:00:00.000Z`);
const bounded=(x:unknown):x is string=>typeof x==='string'&&x.length<=32768&&encoder.encode(x).length<=32768;
export function validRights(r:Rights|null,now:string,allowTest=false):r is Rights {
  return !!r&&Object.hasOwn(SOURCES,r.source)&&Number.isSafeInteger(r.revision)&&r.revision>0&&instant(now)&&instant(r.validUntil)&&r.validUntil>now&&r.display===true&&r.store===true&&r.verifiedFirstParty===true&&r.document===SOURCES[r.source].document&&plain(r.edition,32)&&plain(r.region,96)&&(r.source!=='cag-holidays'||(r.edition==='2026'&&r.region==='New Delhi office'))&&(r.kind==='recorded'||(allowTest&&r.kind==='test'));
}
const copyRights=(r:Rights):Rights=>({source:r.source,revision:r.revision,validUntil:r.validUntil,display:r.display,store:r.store,verifiedFirstParty:r.verifiedFirstParty,document:r.document,edition:r.edition,region:r.region,kind:r.kind});
const sameRights=(a:Rights,b:Rights)=>a.source===b.source&&a.revision===b.revision&&a.validUntil===b.validUntil&&a.display===b.display&&a.store===b.store&&a.verifiedFirstParty===b.verifiedFirstParty&&a.document===b.document&&a.edition===b.edition&&a.region===b.region&&a.kind===b.kind;
const fail=(reason:'RIGHTS'|'INVALID'|'EMPTY'):ImportResult=>({ok:false,reason});
function add<T extends {id:string}>(map:Map<string,T>,row:T):boolean {const old=map.get(row.id);if(old)return JSON.stringify(old)===JSON.stringify(row);map.set(row.id,row);return true;}
/** arXiv metadata JSONL export subset. Ignores paper bodies, abstracts and author fields. */
export function importArxiv(text:unknown,rights:Rights|null,observedAt:string,now:string,allowTest=false):ImportResult {
  if(!validRights(rights,now,allowTest)||rights.source!=='arxiv')return fail('RIGHTS');
  if(!bounded(text)||!instant(observedAt)||observedAt>now)return fail('INVALID');
  const lines=text.trim().split(/\r?\n/);if(lines.length>4)return fail('INVALID');const map=new Map<string,Headline>();
  for(const line of lines){if(!line.trim())continue;let row:unknown;try{row=JSON.parse(line)}catch{return fail('INVALID')}
    if(!obj(row)||typeof row.id!=='string'||!/^\d{4}\.\d{4,5}$/.test(row.id)||typeof row.title!=='string'||row.title.length>512||typeof row.categories!=='string'||row.categories.length>256||!Array.isArray(row.versions)||row.versions.length<1||row.versions.length>64)return fail('INVALID');
    const v=row.versions[0];if(!obj(v)||v.version!=='v1'||typeof v.created!=='string'||!/^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(v.created))return fail('INVALID');
    const ms=Date.parse(v.created);if(!Number.isFinite(ms))return fail('INVALID');const submittedAt=new Date(ms).toISOString();const canonical=new Date(ms).toUTCString().replace(/, 0(\d) /,', $1 ');if(canonical!==v.created.replace(/, 0(\d) /,', $1 ')||submittedAt>observedAt)return fail('INVALID');
    const title=row.title.replace(/\s+/g,' ').trim();if(!plain(title,240))return fail('INVALID');
    const cats=row.categories.split(/\s+/);if(!cats.some(c=>['cs.AI','cs.LG','stat.ML','cs.CL','cs.CV'].includes(c)))continue;
    if(!add(map,{id:`arxiv-${row.id}`,title,category:'ai_ml',submittedAt,eventDate:null,url:`https://arxiv.org/abs/${row.id}`,publisher:SOURCES.arxiv.publisher,kind:'research_preprint'}))return fail('INVALID');
  }
  if(!map.size)return fail('EMPTY');return {ok:true,batch:{rights:copyRights(rights),observedAt,headlines:[...map.values()].sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)||a.id.localeCompare(b.id)),events:[]}};
}
/** Reviewed, manually extracted calendar CSV subset: date,title,classification. No inference, recurrence or religious-date calculation. */
export function importCalendar(text:unknown,rights:Rights|null,observedAt:string,now:string,allowTest=false):ImportResult {
  if(!validRights(rights,now,allowTest)||rights.source!=='cag-holidays')return fail('RIGHTS');
  if(!bounded(text)||!instant(observedAt)||observedAt>now||!/^\d{4}$/.test(rights.edition))return fail('INVALID');
  const lines=text.trimEnd().split(/\r?\n/);if(lines.shift()!=='date,title,classification'||lines.length>100)return fail('INVALID');const map=new Map<string,CalendarEvent>();
  for(const line of lines){const m=/^(\d{4}-\d{2}-\d{2}),"((?:[^"\r\n]|"")*)",(gazetted|restricted)$/.exec(line);if(!m||!date(m[1])||!m[1].startsWith(rights.edition+'-'))return fail('INVALID');const title=m[2]!.replace(/""/g,'"');if(!plain(title,160))return fail('INVALID');const day=m[1];const id=`cag:${day}:${title}`;const classification=m[3] as 'gazetted'|'restricted';if(!add(map,{id,title,date:day,publisher:SOURCES['cag-holidays'].publisher,url:rights.document,region:rights.region,edition:rights.edition,kind:'office_holiday',classification}))return fail('INVALID');}
  if(!map.size)return fail('EMPTY');return {ok:true,batch:{rights:copyRights(rights),observedAt,headlines:[],events:[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))}};
}
export type ReadResult<T> = {freshness:{status:'fresh'|'stale';observedAt:string};coverage:'partial';data:readonly T[]}|{freshness:{status:'unavailable';observedAt:null};coverage:'unknown';data:null};
/** Exact current rights and independently guarded persisted batches must be supplied by the trusted store. */
export function projectRecorded(batches:readonly Batch[],current:readonly Rights[],now:string,day:string,runFailed:boolean,allowTest=false):{briefing:ReadResult<Headline>;calendar:ReadResult<CalendarEvent>;categories:Record<Category,'partial'|'unknown'>} {
  const unavailable={freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null};const categories=Object.fromEntries(CATEGORIES.map(c=>[c,'unknown'])) as Record<Category,'partial'|'unknown'>;
  const result={briefing:unavailable as ReadResult<Headline>,calendar:unavailable as ReadResult<CalendarEvent>,categories};
  if(!instant(now)||!date(day)||new Date(Date.parse(now)+330*60000).toISOString().slice(0,10)!==day||typeof runFailed!=='boolean'||batches.length>2||current.length>2||new Set(batches.map(x=>x.rights.source)).size!==batches.length||new Set(current.map(x=>x.source)).size!==current.length)return result;
  const used=new Set<Source>();for(const batch of batches){const r=batch.rights;const matches=current.filter(x=>x.source===r.source);if(matches.length!==1||!validRights(matches[0]!,now,allowTest)||!validRights(r,now,allowTest)||!sameRights(matches[0]!,r)||!instant(batch.observedAt)||batch.observedAt>now||used.has(r.source))continue;used.add(r.source);
    const stale=runFailed||new Date(Date.parse(batch.observedAt)+330*60000).toISOString().slice(0,10)!==day;const freshness={status:stale?'stale' as const:'fresh' as const,observedAt:batch.observedAt};
    if(r.source==='arxiv'&&batch.headlines.length>0&&batch.headlines.length<=4&&batch.events.length===0&&batch.headlines.every(x=>/^arxiv-\d{4}\.\d{4,5}$/.test(x.id)&&plain(x.title,240)&&x.category==='ai_ml'&&instant(x.submittedAt)&&x.submittedAt<=batch.observedAt&&x.eventDate===null&&x.url===`https://arxiv.org/abs/${x.id.slice(6)}`&&x.publisher===SOURCES.arxiv.publisher&&x.kind==='research_preprint')&&new Set(batch.headlines.map(x=>x.id)).size===batch.headlines.length){result.briefing={freshness,coverage:'partial',data:batch.headlines.map(x=>({id:x.id,title:x.title,category:x.category,submittedAt:x.submittedAt,eventDate:null,url:x.url,publisher:x.publisher,kind:x.kind}))};categories.ai_ml='partial';}
    if(r.source==='cag-holidays'&&batch.events.length>0&&batch.events.length<=100&&batch.headlines.length===0&&batch.events.every(x=>date(x.date)&&x.date.startsWith(r.edition+'-')&&plain(x.title,160)&&x.id===`cag:${x.date}:${x.title}`&&x.url===r.document&&x.publisher===SOURCES['cag-holidays'].publisher&&x.region===r.region&&x.edition===r.edition&&x.kind==='office_holiday'&&['gazetted','restricted'].includes(x.classification))&&new Set(batch.events.map(x=>x.id)).size===batch.events.length)result.calendar={freshness,coverage:'partial',data:batch.events.map(x=>({id:x.id,title:x.title,date:x.date,publisher:x.publisher,url:x.url,region:x.region,edition:x.edition,kind:x.kind,classification:x.classification}))};
  }return result;
}
