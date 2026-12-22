// Exact v2 response decoder. No source acquisition, storage, or v1 type coercion.
export const CATEGORIES=['national','international','politics','ai_ml','technology','economy'] as const;
export type Category=typeof CATEGORIES[number];
export const LABELS:Record<Category,string>={national:'India national',international:'International',politics:'Politics & geopolitics',ai_ml:'AI & ML',technology:'Technology & software',economy:'Business & economy'};
export type ReaderSource='nist-it'|'un-geneva'|'arxiv-ai'|'ht-india'|'ht-world'|'ht-technology'|'ht-business';
type Source=ReaderSource|'pib'|'arxiv-se'|'nist-it';
export const READER_SOURCE_LABELS:Record<ReaderSource,string>={'nist-it':'NIST · Science and technology','un-geneva':'UN Geneva','arxiv-ai':'arXiv AI','ht-india':'Hindustan Times – India','ht-world':'Hindustan Times – World','ht-technology':'Hindustan Times – Technology','ht-business':'Hindustan Times – Business'};
export type SourceRefresh=Readonly<{source:ReaderSource;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}>;
const PUBLISHERS:Record<Source,string>={pib:'Press Information Bureau','un-geneva':'UN Geneva','arxiv-ai':'arXiv','arxiv-se':'arXiv','nist-it':'National Institute of Standards and Technology (NIST)','ht-india':'Hindustan Times','ht-world':'Hindustan Times','ht-technology':'Hindustan Times','ht-business':'Hindustan Times'};
export type Headline=Readonly<{id:string;source:Source;title:string;category:Category;date:string;dateKind:'published'|'first_submitted';publisher:string;url:string;kind:'official_release'|'research_preprint'|'publisher_headline';observedAt:string;acquisition:'recorded_public'|'feed'}>;
export type Festival=Readonly<{id:string;title:string;date:string;region:'Bengaluru, Karnataka';kind:'observance'|'public_holiday';sources:readonly string[];confirmed:false}>;
export type Projection<T>=Readonly<{freshness:Readonly<{status:'fresh'|'stale';observedAt:string}>;coverage:'partial';data:T}>|Readonly<{freshness:Readonly<{status:'unavailable';observedAt:null}>;coverage:'unknown';data:null}>;
export type View=Readonly<{version:2;briefing:Projection<Readonly<{categories:Readonly<Record<Category,'partial'|'unknown'>>;items:readonly Headline[]}>>;calendar:Projection<readonly Festival[]>;sources?:readonly SourceRefresh[]}>;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,ks:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>=1&&v.length<=max&&v.trim()===v&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const civil=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&instant(v+'T00:00:00.000Z');
const category=(v:unknown):v is Category=>typeof v==='string'&&(CATEGORIES as readonly string[]).includes(v);
const source=(v:unknown):v is Source=>typeof v==='string'&&Object.hasOwn(PUBLISHERS,v);
function link(s:Source,url:string,id:string):boolean{
 if(s==='ht-india'||s==='ht-world'||s==='ht-technology'||s==='ht-business'){
  const section=s==='ht-india'?'india-news':s==='ht-world'?'world-news':s==='ht-technology'?'technology':'business';
  const m=/^https:\/\/www\.hindustantimes\.com\/(india-news|world-news|technology|business)\/(?:[a-z0-9-]{1,60}\/)?[a-z0-9][a-z0-9-]{0,240}-(\d{12,18})\.html$/.exec(url);
  return !!m&&m[1]===section&&id==='ht:'+m[2];
 }
 if(s==='nist-it'){const m=/^https:\/\/www\.nist\.gov(\/news-events\/news\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-z0-9][a-z0-9-]{0,179})$/.exec(url);return !!m&&id==='nist:'+m[1];}
 if(s==='pib'){const m=/^https:\/\/www\.pib\.gov\.in\/PressReleasePage\.aspx\?PRID=(\d{5,10})$/.exec(url);return !!m&&id==='pib:'+m[1];}
 if(s==='arxiv-ai'||s==='arxiv-se'){const m=/^https:\/\/arxiv\.org\/abs\/(\d{4}\.\d{4,5})$/.exec(url);return !!m&&id==='arxiv:'+m[1];}
 const m=/^https:\/\/www\.ungeneva\.org(\/en\/news-media\/(?:press-release|press-briefing|presentation-of-credentials|meeting-summary)\/\d{4}\/\d{2}\/[a-z0-9-]{1,180})$/.exec(url);return !!m&&id==='un:'+m[1];
}
const FESTIVAL_LINKS=new Set(['https://www.gopuja.com/hindu-calendar-2027','https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027','https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf','https://www.stutimandir.com/hindu-calendar-2027']);
const REVIEWED_KANNADA_SOURCE="https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027";
const REVIEWED_KANNADA_FACTS=[["rama-navami","Shri Rama Navami","2027-04-15"],["hanuman-jayanti","Hanuman Jayanti (Chaitra)","2027-04-20"],["guru-purnima","Guru Purnima","2027-07-18"],["nagara-panchami","Nagara Panchami","2027-08-06"],["varalakshmi-vrat","Varalakshmi Vrat","2027-08-13"],["raksha-bandhan","Raksha Bandhan","2027-08-17"],["krishna-janmashtami","Krishna Janmashtami","2027-08-25"]] as const;
const REVIEWED_ANNUAL_FACTS=[["vasant-panchami","Vasant Panchami","2027-02-11","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ratha-saptami","Ratha Saptami","2027-02-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["madhva-navami","Madhva Navami","2027-02-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kamana-habba","Kamana Habba (Holi Hunnime)","2027-03-21","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["holi-colours","Holi (colours)","2027-03-22","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bengaluru-karaga","Bengaluru Karaga","2027-04-20","https://cosmapath.com/kannada-calendar/"],["akshaya-tritiya","Akshaya Tritiya","2027-05-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["narasimha-jayanti","Narasimha Jayanti","2027-05-18","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["buddha-purnima","Buddha Purnima","2027-05-20","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kara-hunnime","Kara Hunnime","2027-06-18","https://cosmapath.com/kannada-calendar/2027/06/"],["devshayani-ekadashi","Ashadha / Devshayani Ekadashi","2027-07-14","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["gowri-habba","Gowri Habba","2027-09-03","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["onam","Onam","2027-09-12","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ananta-vrata","Ananta Padmanabha Vrata","2027-09-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["vishwakarma","Vishwakarma Puja","2027-09-17","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["navaratri","Navaratri begins","2027-09-30","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ayudha-observance","Maha Navami / Ayudha Puja","2027-10-08","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["dasara-observance","Vijayadashami / Dasara","2027-10-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["kaveri-sankramana","Kaveri Sankramana","2027-10-18","https://cosmapath.com/kannada-calendar/"],["deepavali-observance","Deepavali / Lakshmi Puja","2027-10-29","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bali-padyami","Bali Padyami","2027-10-30","https://www.stutimandir.com/kannada-calendar-2027"],["tulasi-habba","Tulasi Habba / Tulasi Vivah","2027-11-11","https://www.stutimandir.com/kannada-calendar-2027"],["karthika-hunnime","Karthika Hunnime","2027-11-14","https://www.stutimandir.com/kannada-calendar-2027"],["guru-nanak-jayanti","Guru Nanak Jayanti","2027-11-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kadalekai-parishe","Kadalekai Parishe","2027-11-22","https://cosmapath.com/kannada-calendar/"],["hanumad-vrata","Hanumad Vrata / Karnataka Hanuman Jayanti","2027-12-11","https://www.stutimandir.com/kannada-calendar-2027"],["datta-jayanti","Dattatreya Jayanti","2027-12-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["huttari","Huttari Habba","2027-12-13","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["independence-day","Independence Day","2027-08-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["shab-e-barat","Shab-e-Barat (notified date)","2027-01-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["monthi-fest","Monthi Fest / Nativity of Mary","2027-09-08","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["christmas-eve","Christmas Eve","2027-12-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"]] as const;
const MANUAL_UGADI_SOURCE='https://www.mypanchang.com/ugadi?locid=8388604&yr=2027';
const UGADI_CORROBORATION='https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027';
function decodeNews(v:unknown,now:number):Headline|null{
 if(!exact(v,['id','source','title','category','date','dateKind','publisher','url','kind','observedAt','acquisition'])||!source(v.source)||!plain(v.id,512)||!plain(v.title,300)||!category(v.category)||!civil(v.date)||!plain(v.url,512)||!link(v.source,v.url,v.id)||v.publisher!==PUBLISHERS[v.source]||!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.date>new Date(Date.parse(v.observedAt)+330*60000).toISOString().slice(0,10)||(v.acquisition!=='recorded_public'&&v.acquisition!=='feed'))return null;
 const research=v.source.startsWith('arxiv'),ht=v.source.startsWith('ht-'),kind=research?'research_preprint':ht?'publisher_headline':'official_release';if(v.kind!==kind||(ht&&v.acquisition!=='feed')||(v.source==='ht-india'&&!['national','politics','economy'].includes(v.category))||(v.source==='ht-world'&&!['international','politics','economy'].includes(v.category))||(v.source==='ht-technology'&&!['technology','ai_ml'].includes(v.category))||(v.source==='ht-business'&&!['economy','ai_ml'].includes(v.category))||v.dateKind!==(research?'first_submitted':'published')||(v.source==='arxiv-ai'&&v.category!=='ai_ml')||(v.source==='arxiv-se'&&v.category!=='technology')||(v.source==='un-geneva'&&v.category!=='international')||(v.source==='nist-it'&&(v.category!==(/\b(?:artificial intelligence|machine learning|super intelligence|agentic ai|generative ai|ai)\b/i.test(v.title)?'ai_ml':'technology')||new URL(v.url).pathname.slice(18,25).replace('/','-')!==v.date.slice(0,7))))return null;
 return {id:v.id,source:v.source,title:v.title,category:v.category,date:v.date,dateKind:research?'first_submitted':'published',publisher:PUBLISHERS[v.source],url:v.url,kind,observedAt:v.observedAt,acquisition:v.acquisition};
}
function decodeFestival(v:unknown):Festival|null{
 if(!exact(v,['id','title','date','region','kind','sources','confirmed'])||!plain(v.id,80)||!/^[a-z0-9-]+$/.test(v.id)||!plain(v.title,100)||!civil(v.date)||!v.date.startsWith('2027-')||v.region!=='Bengaluru, Karnataka'||(v.kind!=='observance'&&v.kind!=='public_holiday')||v.confirmed!==false||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>3||!v.sources.every((s:unknown)=>typeof s==='string'&&(FESTIVAL_LINKS.has(s)||(s===REVIEWED_KANNADA_SOURCE&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===1&&REVIEWED_KANNADA_FACTS.some(([id,title,date])=>id===v.id&&title===v.title&&date===v.date))||(REVIEWED_ANNUAL_FACTS.some(([id,title,date,url])=>id===v.id&&title===v.title&&date===v.date&&url===s)&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===1)||(s===MANUAL_UGADI_SOURCE&&v.id==='yugadi'&&v.title==='Yugadi (Kannada New Year)'&&v.date==='2027-04-07'&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===2&&v.sources.includes(UGADI_CORROBORATION))))||new Set(v.sources).size!==v.sources.length)return null;
 return {id:v.id,title:v.title,date:v.date,region:v.region,kind:v.kind,sources:[...v.sources],confirmed:false};
}
function project<T>(v:unknown,now:number,decode:(data:unknown)=>T|null):Projection<T>|null{
 if(!exact(v,['freshness','coverage','data'])||!exact(v.freshness,['status','observedAt']))return null;const f=v.freshness;
 if(f.status==='unavailable'&&f.observedAt===null&&v.coverage==='unknown'&&v.data===null)return {freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
 if((f.status!=='fresh'&&f.status!=='stale')||!instant(f.observedAt)||Date.parse(f.observedAt)>now||v.coverage!=='partial')return null;
 const data=decode(v.data);return data===null?null:{freshness:{status:f.status,observedAt:f.observedAt},coverage:'partial',data};
}
function decodeSourceRefresh(value:unknown,now:number):readonly SourceRefresh[]|null{
 if(!Array.isArray(value)||value.length!==5)return null;
 const rows:SourceRefresh[]=[];
 for(const v of value){
  if(!exact(v,['source','status','observedAt','nextAttemptAt'])||typeof v.source!=='string'||!Object.hasOwn(READER_SOURCE_LABELS,v.source)||(v.status!=='fresh'&&v.status!=='stale'&&v.status!=='unavailable')||rows.some(x=>x.source===v.source)||!(v.nextAttemptAt===null||instant(v.nextAttemptAt)))return null;
  if(v.status==='unavailable'?v.observedAt!==null:!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.nextAttemptAt===null)return null;
  rows.push({source:v.source as ReaderSource,status:v.status,observedAt:v.observedAt as string|null,nextAttemptAt:v.nextAttemptAt});
 }
 const expected=['ht-india','ht-world','ht-technology'];if(!expected.every(source=>rows.some(x=>x.source===source))||rows.filter(x=>x.source==='un-geneva'||x.source==='nist-it').length!==1||rows.filter(x=>x.source==='arxiv-ai'||x.source==='ht-business').length!==1)return null;
 return rows;
}
export function decodePublicIntelligence(v:unknown,now:number=Date.now()):View|null{
 try{if(!Number.isSafeInteger(now)||now<0||!object(v)||!(exact(v,['version','briefing','calendar'])||exact(v,['version','briefing','calendar','sources']))||v.version!==2)return null;
 const expanded=Object.hasOwn(v,'sources'),sources=expanded?decodeSourceRefresh(v.sources,now):null;if(expanded&&!sources)return null;
 const briefing=project(v.briefing,now,(data)=>{if(!exact(data,['categories','items'])||!exact(data.categories,CATEGORIES)||!Array.isArray(data.items)||data.items.length<1||data.items.length>(expanded?18:6))return null;const items:Headline[]=[];for(const x of data.items){const h=decodeNews(x,now);if(!h||(!expanded&&h.source.startsWith('ht-'))||(sources&&!sources.some(s=>s.source===h.source))||items.some(y=>y.id===h.id)||items.filter(y=>y.category===h.category).length>=(expanded?3:1))return null;items.push(h);}const categories=Object.fromEntries(CATEGORIES.map(c=>[c,items.some(h=>h.category===c)?'partial':'unknown'])) as Record<Category,'partial'|'unknown'>;const raw=data.categories;if(CATEGORIES.some(c=>raw[c]!==categories[c]))return null;return {categories,items};});
 const calendar=project(v.calendar,now,(data)=>{if(!Array.isArray(data)||data.length<1||data.length>64)return null;const rows:Festival[]=[];for(const x of data){const r=decodeFestival(x);if(!r||rows.some(y=>y.id===r.id))return null;rows.push(r);}return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));});
 return briefing&&calendar?{version:2,briefing,calendar,...(sources?{sources}:{})}:null;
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
 const input=(view.briefing.data?.items??[]).filter(item=>item.kind!=='research_preprint');
 const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
 const rows=input.filter(h=>Date.parse(h.observedAt)<=now&&Date.parse(h.observedAt)>now-86400000&&h.date<=day).slice();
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

// Highlights are selected, not rewritten. Original headlines retain attribution.
// At most one per desk before filling spare slots, no research or retail filler.
// The server supplies relevance-ranked cached headlines. The client does
// not invent facts, infer event equivalence, or request article pages.
export type EditorialStory=Readonly<{primary:Headline;alternatives:readonly Headline[]}>;
export function getEditorialStories(view:View,now:number=Date.now()):readonly EditorialStory[]{
 const brief=buildDailyPublicBrief(view,now);if(!brief)return [];
 const ids=new Set(brief.categories.flatMap(g=>g.entries.flatMap(e=>[e.primary.id,...e.alternatives.map(h=>h.id)])));
 const rows=(view.briefing.data?.items??[]).filter(h=>ids.has(h.id));
 const grouped=new Map<string,Headline[]>();
 for(const h of rows){
  const k=h.date+'|'+h.title.normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
  const previous=grouped.get(k);if(previous){if(!previous.some(x=>x.id===h.id||x.url===h.url))previous.push(h);}else grouped.set(k,[h]);
 }
 return Array.from(grouped.values(),members=>({primary:members[0]!,alternatives:members.slice(1)}));
}
export function selectTopStories(stories:readonly EditorialStory[],limit=4):readonly EditorialStory[]{
 const selected:EditorialStory[]=[],desks=new Set<Category>(),publishers=new Set<string>();
 // One ranked lead, then prefer new publishers and desks without inventing
 // diversity. Preserve the server order within each priority pass.
 const lead=stories[0];if(lead){selected.push(lead);desks.add(lead.primary.category);publishers.add(lead.primary.publisher);}
 for(const story of stories){if(selected.length>=limit)break;if(!selected.includes(story)&&!publishers.has(story.primary.publisher)){selected.push(story);desks.add(story.primary.category);publishers.add(story.primary.publisher);}}
 for(const story of stories){if(selected.length>=limit)break;if(!selected.includes(story)&&!desks.has(story.primary.category)){selected.push(story);desks.add(story.primary.category);}}
 for(const story of stories){if(selected.length>=limit)break;if(!selected.includes(story))selected.push(story);}
 return selected;
}
export function getDailyNewsHighlights(view:View,now:number=Date.now()):readonly Headline[]{return selectTopStories(getEditorialStories(view,now)).map(x=>x.primary);}
export function getEditionStatus(view:View|null):Readonly<{last:string|null;older:boolean;partial:boolean}>{
 const sources=view?.sources?.filter(x=>x.source!=='arxiv-ai')??[];
 const observations=sources.flatMap(x=>x.observedAt&&x.status!=='unavailable'?[x.observedAt]:[]).sort();
 return {last:observations.at(-1)??view?.briefing.freshness.observedAt??null,older:view?.briefing.freshness.status==='stale',partial:sources.some(x=>x.status==='unavailable')};
}
export function describeRefresh(claimed:number,published:number):string{
 if(claimed===0)return 'Already checked. Try again later.';
 if(published===0)return 'Update unavailable. Previous edition retained where available.';
 if(published<claimed)return 'Updated partly. Older stories may remain.';
 return 'News updated.';
}
export function getUpcomingFestivals(rows:readonly Festival[],now:number=Date.now()):readonly Festival[]{
 if(!Number.isSafeInteger(now)||now<0)return [];
 const day=new Date(now+330*60000).toISOString().slice(0,10);
 return rows.filter(e=>e.date>=day).slice().sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
export function formatFestivalDate(date:string):string{
 return civil(date)?new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z')):'';
}

// Narrow item-specific editorial facts reviewed against NIST's own releases.
// This is not a generic article scraper, remote image proxy or AI summary.
// Licensed publisher titles have no invented article summaries.
const NIST_RMF='https://www.nist.gov/news-events/news/2026/12/nist-drafts-updated-super-intelligence-risk-management-framework-seeks';
const NIST_DEEPFAKE='https://www.nist.gov/news-events/news/2026/12/nist-initiates-effort-help-distinguish-deepfakes-real-evidence';
export type ReviewedStoryContext=Readonly<{summary:string;image?:Readonly<{src:string;alt:string;credit:string;width:number;height:number}>}>;
export function reviewedStoryContext(h:Headline):ReviewedStoryContext|null{
 if(h.source!=='nist-it'||h.kind!=='official_release'||h.publisher!=='National Institute of Standards and Technology (NIST)')return null;
 if(h.url===NIST_RMF&&h.date==='2026-12-09'&&h.title==='NIST Drafts Updated Super Intelligence Risk Management Framework, Seeks Public Comment')return {summary:'NIST released a draft update to its voluntary AI risk-management guidelines. Public comments are invited until 8 February 2027.'};
 if(h.url===NIST_DEEPFAKE&&h.date==='2026-12-17'&&h.title==='NIST Initiates Effort to Help Distinguish Deepfakes From Real Evidence')return {summary:'NIST is gathering forensic examiners’ experience and developing a framework and training materials to evaluate deepfake detection methods.'};
 return null;
}
