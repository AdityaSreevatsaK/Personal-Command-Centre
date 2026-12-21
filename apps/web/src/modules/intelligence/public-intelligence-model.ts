// Exact v2 response decoder. No source acquisition, storage, or v1 type coercion.
export const CATEGORIES=['national','international','politics','ai_ml','technology','economy'] as const;
export type Category=typeof CATEGORIES[number];
export const LABELS:Record<Category,string>={national:'India national',international:'International',politics:'Politics & geopolitics',ai_ml:'AI & ML',technology:'Technology & software',economy:'Business & economy'};
export type ReaderSource='un-geneva'|'arxiv-ai'|'ht-india'|'ht-world'|'ht-technology';
type Source=ReaderSource|'pib'|'arxiv-se'|'nist-it';
export const READER_SOURCE_LABELS:Record<ReaderSource,string>={'un-geneva':'UN Geneva','arxiv-ai':'arXiv AI','ht-india':'Hindustan Times – India','ht-world':'Hindustan Times – World','ht-technology':'Hindustan Times – Technology'};
export type SourceRefresh=Readonly<{source:ReaderSource;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}>;
const PUBLISHERS:Record<Source,string>={pib:'Press Information Bureau','un-geneva':'UN Geneva','arxiv-ai':'arXiv','arxiv-se':'arXiv','nist-it':'National Institute of Standards and Technology (NIST)','ht-india':'Hindustan Times','ht-world':'Hindustan Times','ht-technology':'Hindustan Times'};
export type Headline=Readonly<{id:string;source:Source;title:string;category:Category;date:string;dateKind:'published'|'first_submitted';publisher:string;url:string;kind:'official_release'|'research_preprint'|'publisher_headline';observedAt:string;acquisition:'recorded_public'|'feed'}>;
export type Festival=Readonly<{id:string;title:string;date:string;region:'Bengaluru, Karnataka';kind:'observance'|'public_holiday';sources:readonly string[];confirmed:false}>;
export type Projection<T>=Readonly<{freshness:Readonly<{status:'fresh'|'stale';observedAt:string}>;coverage:'partial';data:T}>|Readonly<{freshness:Readonly<{status:'unavailable';observedAt:null}>;coverage:'unknown';data:null}>;
export type AIUsage=Readonly<{model:string;requests:number;reservedTokens:number;confirmedTokens:number;uncertain:number;circuitUntil:string|null}>;
export type ResearchBrief=Readonly<{id:string;topics:readonly string[]}>;
const RESEARCH_TOPICS=new Set(['language-models','retrieval','reasoning','evaluation','vision','robotics','efficiency','security','learning','other']);
export type View=Readonly<{version:2;briefing:Projection<Readonly<{categories:Readonly<Record<Category,'partial'|'unknown'>>;items:readonly Headline[]}>>;calendar:Projection<readonly Festival[]>;sources?:readonly SourceRefresh[];aiUsage?:readonly AIUsage[];researchBrief?:readonly ResearchBrief[]}>;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,ks:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>=1&&v.length<=max&&v.trim()===v&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const civil=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&instant(v+'T00:00:00.000Z');
const category=(v:unknown):v is Category=>typeof v==='string'&&(CATEGORIES as readonly string[]).includes(v);
const source=(v:unknown):v is Source=>typeof v==='string'&&Object.hasOwn(PUBLISHERS,v);
function link(s:Source,url:string,id:string):boolean{
 if(s==='ht-india'||s==='ht-world'||s==='ht-technology'){
  const section=s==='ht-india'?'india-news':s==='ht-world'?'world-news':'technology';
  const m=/^https:\/\/www\.hindustantimes\.com\/(india-news|world-news|technology)\/(?:[a-z0-9-]{1,60}\/)?[a-z0-9][a-z0-9-]{0,240}-(\d{12,18})\.html$/.exec(url);
  return !!m&&m[1]===section&&id==='ht:'+m[2];
 }
 if(s==='nist-it'){const m=/^https:\/\/www\.nist\.gov(\/news-events\/news\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-z0-9][a-z0-9-]{0,179})$/.exec(url);return !!m&&id==='nist:'+m[1];}
 if(s==='pib'){const m=/^https:\/\/www\.pib\.gov\.in\/PressReleasePage\.aspx\?PRID=(\d{5,10})$/.exec(url);return !!m&&id==='pib:'+m[1];}
 if(s==='arxiv-ai'||s==='arxiv-se'){const m=/^https:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5})$/.exec(url);return !!m&&id==='arxiv:'+m[1];}
 const m=/^https:\/\/www\.ungeneva\.org(\/en\/news-media\/(?:press-release|press-briefing|presentation-of-credentials|meeting-summary)\/\d{4}\/\d{2}\/[a-z0-9-]{1,180})$/.exec(url);return !!m&&id==='un:'+m[1];
}
const FESTIVAL_LINKS=new Set(['https://www.gopuja.com/hindu-calendar-2027','https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027','https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf','https://www.stutimandir.com/hindu-calendar-2027']);
const MANUAL_UGADI_SOURCE='https://www.mypanchang.com/ugadi?locid=8388604&yr=2027';
const UGADI_CORROBORATION='https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027';
function decodeNews(v:unknown,now:number):Headline|null{
 if(!exact(v,['id','source','title','category','date','dateKind','publisher','url','kind','observedAt','acquisition'])||!source(v.source)||!plain(v.id,512)||!plain(v.title,300)||!category(v.category)||!civil(v.date)||!plain(v.url,512)||!link(v.source,v.url,v.id)||v.publisher!==PUBLISHERS[v.source]||!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.date>new Date(Date.parse(v.observedAt)+330*60000).toISOString().slice(0,10)||(v.acquisition!=='recorded_public'&&v.acquisition!=='feed'))return null;
 const research=v.source.startsWith('arxiv'),ht=v.source.startsWith('ht-'),kind=research?'research_preprint':ht?'publisher_headline':'official_release';if(v.kind!==kind||(ht&&v.acquisition!=='feed')||(v.source==='ht-india'&&v.category!=='national')||(v.source==='ht-world'&&v.category!=='international')||(v.source==='ht-technology'&&v.category!=='technology')||v.dateKind!==(research?'first_submitted':'published')||(v.source==='arxiv-ai'&&v.category!=='ai_ml')||(v.source==='arxiv-se'&&v.category!=='technology')||(v.source==='un-geneva'&&v.category!=='international')||(v.source==='nist-it'&&(v.category!==(/\b(?:artificial intelligence|machine learning|super intelligence|agentic ai|generative ai|ai)\b/i.test(v.title)?'ai_ml':'technology')||new URL(v.url).pathname.slice(18,25).replace('/','-')!==v.date.slice(0,7))))return null;
 return {id:v.id,source:v.source,title:v.title,category:v.category,date:v.date,dateKind:research?'first_submitted':'published',publisher:PUBLISHERS[v.source],url:v.url,kind,observedAt:v.observedAt,acquisition:v.acquisition};
}
function decodeFestival(v:unknown):Festival|null{
 if(!exact(v,['id','title','date','region','kind','sources','confirmed'])||!plain(v.id,80)||!/^[a-z0-9-]+$/.test(v.id)||!plain(v.title,100)||!civil(v.date)||!v.date.startsWith('2027-')||v.region!=='Bengaluru, Karnataka'||(v.kind!=='observance'&&v.kind!=='public_holiday')||v.confirmed!==false||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>3||!v.sources.every((s:unknown)=>typeof s==='string'&&(FESTIVAL_LINKS.has(s)||(s===MANUAL_UGADI_SOURCE&&v.id==='yugadi'&&v.title==='Yugadi (Kannada New Year)'&&v.date==='2027-04-07'&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===2&&v.sources.includes(UGADI_CORROBORATION))))||new Set(v.sources).size!==v.sources.length)return null;
 return {id:v.id,title:v.title,date:v.date,region:v.region,kind:v.kind,sources:[...v.sources],confirmed:false};
}
function project<T>(v:unknown,now:number,decode:(data:unknown)=>T|null):Projection<T>|null{
 if(!exact(v,['freshness','coverage','data'])||!exact(v.freshness,['status','observedAt']))return null;const f=v.freshness;
 if(f.status==='unavailable'&&f.observedAt===null&&v.coverage==='unknown'&&v.data===null)return {freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
 if((f.status!=='fresh'&&f.status!=='stale')||!instant(f.observedAt)||Date.parse(f.observedAt)>now||v.coverage!=='partial')return null;
 const data=decode(v.data);return data===null?null:{freshness:{status:f.status,observedAt:f.observedAt},coverage:'partial',data};
}
function decodeSourceRefresh(value:unknown,now:number):readonly SourceRefresh[]|null{
 if(!Array.isArray(value)||value.length!==Object.keys(READER_SOURCE_LABELS).length)return null;
 const rows:SourceRefresh[]=[];
 for(const v of value){
  if(!exact(v,['source','status','observedAt','nextAttemptAt'])||typeof v.source!=='string'||!Object.hasOwn(READER_SOURCE_LABELS,v.source)||(v.status!=='fresh'&&v.status!=='stale'&&v.status!=='unavailable')||rows.some(x=>x.source===v.source)||!(v.nextAttemptAt===null||instant(v.nextAttemptAt)))return null;
  if(v.status==='unavailable'?v.observedAt!==null:!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.nextAttemptAt===null)return null;
  rows.push({source:v.source as ReaderSource,status:v.status,observedAt:v.observedAt as string|null,nextAttemptAt:v.nextAttemptAt});
 }
 return rows;
}
function decodeAIUsage(v:unknown,now:number):readonly AIUsage[]|null{
 if(!Array.isArray(v)||v.length>3)return null;const rows:AIUsage[]=[];const num=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
 for(const x of v){if(!exact(x,['model','requests','reservedTokens','confirmedTokens','uncertain','circuitUntil'])||typeof x.model!=='string'||!['groq-oss20','cf-oss20'].includes(x.model)||rows.some(y=>y.model===x.model)||!num(x.requests,1,8)||!num(x.reservedTokens,4096,32768)||x.reservedTokens!==x.requests*4096||!num(x.confirmedTokens,0,x.reservedTokens)||!num(x.uncertain,0,x.requests)||!(x.circuitUntil===null||instant(x.circuitUntil)&&Date.parse(x.circuitUntil)<=now+21600000))return null;rows.push({model:x.model,requests:x.requests,reservedTokens:x.reservedTokens,confirmedTokens:x.confirmedTokens,uncertain:x.uncertain,circuitUntil:x.circuitUntil});}return rows;
}
export function decodePublicIntelligence(v:unknown,now:number=Date.now()):View|null{
 try{if(!Number.isSafeInteger(now)||now<0||!object(v)||!(exact(v,['version','briefing','calendar'])||exact(v,['version','briefing','calendar','sources'])||exact(v,['version','briefing','calendar','sources','aiUsage'])||exact(v,['version','briefing','calendar','sources','researchBrief'])||exact(v,['version','briefing','calendar','sources','researchBrief','aiUsage']))||v.version!==2)return null;
 const expanded=Object.hasOwn(v,'sources'),sources=expanded?decodeSourceRefresh(v.sources,now):null;if(expanded&&!sources)return null;
 const hasAI=Object.hasOwn(v,'aiUsage'),aiUsage=hasAI?decodeAIUsage(v.aiUsage,now):null;if(hasAI&&!aiUsage)return null;
 const briefing=project(v.briefing,now,(data)=>{if(!exact(data,['categories','items'])||!exact(data.categories,CATEGORIES)||!Array.isArray(data.items)||data.items.length<1||data.items.length>(expanded?18:6))return null;const items:Headline[]=[];for(const x of data.items){const h=decodeNews(x,now);if(!h||(!expanded&&h.source.startsWith('ht-'))||items.some(y=>y.id===h.id)||items.filter(y=>y.category===h.category).length>=(expanded?3:1))return null;items.push(h);}const categories=Object.fromEntries(CATEGORIES.map(c=>[c,items.some(h=>h.category===c)?'partial':'unknown'])) as Record<Category,'partial'|'unknown'>;const raw=data.categories;if(CATEGORIES.some(c=>raw[c]!==categories[c]))return null;return {categories,items};});
 const calendar=project(v.calendar,now,(data)=>{if(!Array.isArray(data)||data.length<1||data.length>64)return null;const rows:Festival[]=[];for(const x of data){const r=decodeFestival(x);if(!r||rows.some(y=>y.id===r.id))return null;rows.push(r);}return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));});
 const researchBrief:ResearchBrief[]=[];if(Object.hasOwn(v,'researchBrief')){if(!briefing?.data||!Array.isArray(v.researchBrief)||v.researchBrief.length<1||v.researchBrief.length>4)return null;for(const x of v.researchBrief){if(!exact(x,['id','topics'])||typeof x.id!=='string'||!briefing.data.items.some(h=>h.id===x.id&&h.source==='arxiv-ai')||researchBrief.some(y=>y.id===x.id)||!Array.isArray(x.topics)||x.topics.length<1||x.topics.length>4||new Set(x.topics).size!==x.topics.length||!x.topics.every(t=>typeof t==='string'&&RESEARCH_TOPICS.has(t)))return null;researchBrief.push({id:x.id,topics:[...x.topics]});}}
 return briefing&&calendar?{version:2,briefing,calendar,...(sources?{sources}:{}),...(aiUsage?{aiUsage}:{}),...(researchBrief.length?{researchBrief}:{})}:null;
 }catch{return null;}
}
export function filterNews(rows:readonly Headline[],cat:Category|'all',query:string):readonly Headline[]{const q=query.trim().toLowerCase().slice(0,120);return rows.filter(x=>(cat==='all'||x.category===cat)&&(!q||`${x.title} ${x.publisher}`.toLowerCase().includes(q)));}
export function filterCalendar(rows:readonly Festival[],month:string,kind:'all'|Festival['kind']):readonly Festival[]{return /^2027-(0[1-9]|1[0-2])$/.test(month)?rows.filter(x=>x.date.startsWith(month+'-')&&(kind==='all'||x.kind===kind)):[];}

// Local extractive overview of the already validated reader response. No
// additional fetch, user data, provider request, inferred facts or fuzzy merge.
// Exact normalized headline groups retain each publisher's original link.
export function buildDailyPublicBrief(view:View,now:number=Date.now()){
 if(!Number.isSafeInteger(now)||now<0)return null;
 const day=new Date(now+330*60000).toISOString().slice(0,10);
 const endDay=new Date(now+330*60000+30*86400000).toISOString().slice(0,10);
 const input=view.briefing.data?.items??[];
 const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
 const rows=input.filter(h=>Date.parse(h.observedAt)<=now&&Date.parse(h.observedAt)>now-86400000&&h.date<=day).slice().sort((a,b)=>compare(b.date,a.date)||compare(a.id,b.id));
 const categories=CATEGORIES.map(category=>{
  const groups=new Map<string,Headline[]>();
  for(const h of rows){
   if(h.category!==category)continue;
   const key=JSON.stringify([h.kind,h.date,h.title.normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim()]);
   const group=groups.get(key);
   if(group){if(!group.some(x=>x.id===h.id||x.url===h.url))group.push(h);}
   else groups.set(key,[h]);
  }
  const entries=Array.from(groups.values(),members=>({primary:members[0]!,alternatives:members.slice(1)}));
  return {category,entries,today:entries.filter(e=>e.primary.date===day).length};
 });
 const upcoming=(view.calendar.data??[]).filter(e=>e.date>=day&&e.date<=endDay).slice().sort((a,b)=>compare(a.date,b.date)||compare(a.id,b.id)).slice(0,3);
 return {day,categories,headlineCount:rows.length,distinctCount:categories.reduce((n,g)=>n+g.entries.length,0),upcoming};
}
