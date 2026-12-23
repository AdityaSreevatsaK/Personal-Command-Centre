// Exact v2 response decoder. No source acquisition, storage, or v1 type coercion.
import {newsImageKey} from '../../../../../packages/shared-core/news-image';
import {NEWS_DESKS,topNews} from '../../../../../packages/shared-core/news-importance';
// The recorded V2 view keeps its six categories; the live reader uses the desks.
const V2_CATEGORIES=['national','international','politics','ai_ml','technology','economy'] as const;
export const CATEGORIES=['karnataka','national','international','politics','economy','technology','ai_ml','sport'] as const;
export type Category=typeof CATEGORIES[number];
export const LABELS:Record<Category,string>={karnataka:'Karnataka',national:'India',international:'International',politics:'Politics',economy:'Business',technology:'Technology',ai_ml:'AI & ML',sport:'Sport'};
export type ReaderSource='ht-india'|'ht-world'|'ht-technology';
type Source=ReaderSource|'pib'|'un-geneva'|'arxiv-ai'|'arxiv-se'|'nist-it';
export const READER_SOURCE_LABELS:Record<ReaderSource,string>={'ht-india':'India and Karnataka – Hindustan Times, The Hindu','ht-world':'World – Hindustan Times','ht-technology':'Technology, Business and Sport – Hindustan Times, The Hindu'};
export type SourceRefresh=Readonly<{source:ReaderSource;status:'fresh'|'stale'|'unavailable';observedAt:string|null;nextAttemptAt:string|null}>;
const PUBLISHERS:Record<Source,string>={pib:'Press Information Bureau','un-geneva':'UN Geneva','arxiv-ai':'arXiv','arxiv-se':'arXiv','nist-it':'National Institute of Standards and Technology (NIST)','ht-india':'Hindustan Times','ht-world':'Hindustan Times','ht-technology':'Hindustan Times'};
export type Headline=Readonly<{id:string;source:Source;title:string;category:Category;date:string;dateKind:'published'|'first_submitted';publisher:string;url:string;kind:'official_release'|'research_preprint'|'publisher_headline';observedAt:string;acquisition:'recorded_public'|'feed';image?:string}>;
export type Festival=Readonly<{id:string;title:string;date:string;region:'Bengaluru, Karnataka';kind:'observance'|'public_holiday';sources:readonly string[];confirmed:false}>;
export type Projection<T>=Readonly<{freshness:Readonly<{status:'fresh'|'stale';observedAt:string}>;coverage:'partial';data:T}>|Readonly<{freshness:Readonly<{status:'unavailable';observedAt:null}>;coverage:'unknown';data:null}>;
export type View=Readonly<{version:2;briefing:Projection<Readonly<{categories:Readonly<Partial<Record<Category,'partial'|'unknown'>>>;items:readonly Headline[]}>>;calendar:Projection<readonly Festival[]>;sources?:readonly SourceRefresh[]}>;
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,ks:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>=1&&v.length<=max&&v.trim()===v&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const civil=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&instant(v+'T00:00:00.000Z');
const category=(v:unknown):v is Category=>typeof v==='string'&&(CATEGORIES as readonly string[]).includes(v);
const readerSource=(v:unknown):v is ReaderSource=>typeof v==='string'&&Object.hasOwn(READER_SOURCE_LABELS,v);
const source=(v:unknown):v is Source=>typeof v==='string'&&Object.hasOwn(PUBLISHERS,v);
// The Hindu sections each reader group accepts; the server keeps its own copy.
const HINDU_SECTIONS:Partial<Record<ReaderSource,string>>={'ht-india':'news/(?:national/karnataka|cities/(?:bangalore|Mangalore|mangalore|mysuru))','ht-technology':'(?:business|sport)'};
const publisher=(s:Source,id:string)=>readerSource(s)&&id.startsWith('th:')?'The Hindu':PUBLISHERS[s];
function link(s:Source,url:string,id:string):boolean{
 if(readerSource(s)&&id.startsWith('th:')){
  if(!HINDU_SECTIONS[s])return false;
  const m=new RegExp('^https://www\\.thehindu\\.com/'+HINDU_SECTIONS[s]+'/(?:[A-Za-z0-9-]{1,240}/){0,5}article(\\d{5,12})\\.ece$').exec(url);
  return !!m&&id==='th:'+m[1];
 }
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
const REVIEWED_KANNADA_SOURCE="https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027";
const REVIEWED_KANNADA_FACTS=[["rama-navami","Shri Rama Navami","2027-04-15"],["hanuman-jayanti","Hanuman Jayanti (Chaitra)","2027-04-20"],["guru-purnima","Guru Purnima","2027-07-18"],["nagara-panchami","Nagara Panchami","2027-08-06"],["varalakshmi-vrat","Varalakshmi Vrat","2027-08-13"],["raksha-bandhan","Raksha Bandhan","2027-08-17"],["krishna-janmashtami","Krishna Janmashtami","2027-08-25"]] as const;
const REVIEWED_ANNUAL_FACTS=[["vasant-panchami","Vasant Panchami","2027-02-11","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ratha-saptami","Ratha Saptami","2027-02-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["madhva-navami","Madhva Navami","2027-02-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kamana-habba","Kamana Habba (Holi Hunnime)","2027-03-21","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["holi-colours","Holi (colours)","2027-03-22","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bengaluru-karaga","Bengaluru Karaga","2027-04-20","https://cosmapath.com/kannada-calendar/"],["akshaya-tritiya","Akshaya Tritiya","2027-05-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["narasimha-jayanti","Narasimha Jayanti","2027-05-18","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["buddha-purnima","Buddha Purnima","2027-05-20","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kara-hunnime","Kara Hunnime","2027-06-18","https://cosmapath.com/kannada-calendar/2027/06/"],["devshayani-ekadashi","Ashadha / Devshayani Ekadashi","2027-07-14","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["gowri-habba","Gowri Habba","2027-09-03","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["onam","Onam","2027-09-12","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ananta-vrata","Ananta Padmanabha Vrata","2027-09-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["vishwakarma","Vishwakarma Puja","2027-09-17","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["navaratri","Navaratri begins","2027-09-30","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ayudha-observance","Maha Navami / Ayudha Puja","2027-10-08","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["dasara-observance","Vijayadashami / Dasara","2027-10-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["kaveri-sankramana","Kaveri Sankramana","2027-10-18","https://cosmapath.com/kannada-calendar/"],["deepavali-observance","Deepavali / Lakshmi Puja","2027-10-29","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bali-padyami","Bali Padyami","2027-10-30","https://www.stutimandir.com/kannada-calendar-2027"],["tulasi-habba","Tulasi Habba / Tulasi Vivah","2027-11-11","https://www.stutimandir.com/kannada-calendar-2027"],["karthika-hunnime","Karthika Hunnime","2027-11-14","https://www.stutimandir.com/kannada-calendar-2027"],["guru-nanak-jayanti","Guru Nanak Jayanti","2027-11-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kadalekai-parishe","Kadalekai Parishe","2027-11-22","https://cosmapath.com/kannada-calendar/"],["hanumad-vrata","Hanumad Vrata / Karnataka Hanuman Jayanti","2027-12-11","https://www.stutimandir.com/kannada-calendar-2027"],["datta-jayanti","Dattatreya Jayanti","2027-12-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["huttari","Huttari Habba","2027-12-13","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["independence-day","Independence Day","2027-08-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["shab-e-barat","Shab-e-Barat (notified date)","2027-01-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["monthi-fest","Monthi Fest / Nativity of Mary","2027-09-08","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["christmas-eve","Christmas Eve","2027-12-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"]] as const;
const MANUAL_UGADI_SOURCE='https://www.mypanchang.com/ugadi?locid=8388604&yr=2027';
const UGADI_CORROBORATION='https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027';
// Rows added on 23 December 2026. Dates outside 2027 are accepted only as an exact
// match here. The server and client keep separate copies, so change both together.
const REVIEWED_ADDITIONS:readonly (readonly [string,string,string,'observance'|'public_holiday',readonly string[]])[]=[
 ["champa-shashti-2026","Subrahmanya (Champa) Shashti","2026-12-15","observance",["https://www.prokerala.com/festivals/subrahmanya-sashti.html"]],
 ["dhanu-sankramana-2026","Dhanu Sankramana (Dhanurmasa begins)","2026-12-16","observance",["https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2026"]],
 ["vaikuntha-ekadashi-2026","Vaikuntha Ekadashi","2026-12-20","observance",["https://www.mypanchang.com/vaikunthaekadashi.php"]],
 ["hanumad-vrata-2026","Hanumad Vrata / Karnataka Hanuma Jayanti","2026-12-22","observance",["https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2026","https://www.stutimandir.com/festivals/hanumad-vrata"]],
 ["datta-jayanti-2026","Dattatreya Jayanti","2026-12-23","observance",["https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2026"]],
 ["christmas-eve-2026","Christmas Eve","2026-12-24","observance",["https://www.sakshipost.com/news/national/karnataka-2026-holiday-calendar-released-check-general-restricted-local-holidays"]],
 ["christmas-2026","Christmas","2026-12-25","public_holiday",["https://www.sakshipost.com/news/national/karnataka-2026-holiday-calendar-released-check-general-restricted-local-holidays"]],
 ["new-years-day","New Year's Day","2027-01-01","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["ellu-amavasya","Ellu Amavasya","2027-01-07","observance",["https://calendarkannada.com/"]],
 ["jumat-ul-vida","Jumat-ul-Vida","2027-03-05","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["easter-sunday","Easter Sunday","2027-03-28","observance",["https://calendarkannada.com/"]],
 ["ramanujacharya-jayanti","Ramanujacharya Jayanti","2027-05-10","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["shankaracharya-jayanti","Shankaracharya Jayanti","2027-05-11","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["bhimana-amavasya","Bhimana Amavasya","2027-08-02","observance",["https://dharmayana.in/festivals/bheemana-amavasya"]],
 ["rig-upakarma","Rig Upakarma","2027-08-16","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["yajur-upakarma","Yajur Upakarma","2027-08-17","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["kailpodh","Kailpodh / Kail Muhurtha (Kodagu)","2027-09-03","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["narayana-guru-jayanti","Narayana Guru Jayanti","2027-09-15","observance",["https://karnatakacalendar.in/karnataka-government-holidays-list-2027/"]],
 ["dhanteras","Dhanteras","2027-10-27","observance",["https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"]],
 ["champa-shashti","Subrahmanya (Champa) Shashti","2027-12-04","observance",["https://www.stutimandir.com/kannada-calendar-2027"]]
];
const MAX_CALENDAR_ROWS=96,CALENDAR_MONTH=/^(?:2026-12|2027-(?:0[1-9]|1[0-2]))$/;
const reviewedAddition=(r:Record<string,unknown>):boolean=>REVIEWED_ADDITIONS.some(([id,title,date,kind,sources])=>id===r.id&&title===r.title&&date===r.date&&kind===r.kind&&JSON.stringify(sources)===JSON.stringify(r.sources));
function decodeNews(v:unknown,now:number):Headline|null{
 if(!object(v))return null;const {image,...rest}=v;v=rest;
 if(!exact(v,['id','source','title','category','date','dateKind','publisher','url','kind','observedAt','acquisition'])||!source(v.source)||!plain(v.id,512)||!plain(v.title,300)||!category(v.category)||!civil(v.date)||!plain(v.url,512)||!link(v.source,v.url,v.id)||v.publisher!==publisher(v.source,v.id)||!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.date>new Date(Date.parse(v.observedAt)+330*60000).toISOString().slice(0,10)||(v.acquisition!=='recorded_public'&&v.acquisition!=='feed'))return null;
 if(image!==undefined&&(!readerSource(v.source)||image!==newsImageKey(v.id)))return null;
 const research=v.source.startsWith('arxiv'),ht=v.source.startsWith('ht-'),kind=research?'research_preprint':ht?'publisher_headline':'official_release';if(v.kind!==kind||(ht&&v.acquisition!=='feed')||(ht&&!(NEWS_DESKS as readonly string[]).includes(v.category))||v.dateKind!==(research?'first_submitted':'published')||(v.source==='arxiv-ai'&&v.category!=='ai_ml')||(v.source==='arxiv-se'&&v.category!=='technology')||(v.source==='un-geneva'&&v.category!=='international')||(v.source==='nist-it'&&(v.category!==(/\b(?:artificial intelligence|machine learning|super intelligence|agentic ai|generative ai|ai)\b/i.test(v.title)?'ai_ml':'technology')||new URL(v.url).pathname.slice(18,25).replace('/','-')!==v.date.slice(0,7))))return null;
 return {id:v.id,source:v.source,title:v.title,category:v.category,date:v.date,dateKind:research?'first_submitted':'published',publisher:publisher(v.source,v.id),url:v.url,kind,observedAt:v.observedAt,acquisition:v.acquisition,...(typeof image==='string'?{image}:{})};
}
function decodeFestival(v:unknown):Festival|null{
 if(!exact(v,['id','title','date','region','kind','sources','confirmed'])||!plain(v.id,80)||!/^[a-z0-9-]+$/.test(v.id)||!plain(v.title,100)||!civil(v.date)||v.region!=='Bengaluru, Karnataka'||(v.kind!=='observance'&&v.kind!=='public_holiday')||v.confirmed!==false||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>3||(!reviewedAddition(v)&&(!v.date.startsWith('2027-')||!v.sources.every((s:unknown)=>typeof s==='string'&&(FESTIVAL_LINKS.has(s)||(s===REVIEWED_KANNADA_SOURCE&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===1&&REVIEWED_KANNADA_FACTS.some(([id,title,date])=>id===v.id&&title===v.title&&date===v.date))||(REVIEWED_ANNUAL_FACTS.some(([id,title,date,url])=>id===v.id&&title===v.title&&date===v.date&&url===s)&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===1)||(s===MANUAL_UGADI_SOURCE&&v.id==='yugadi'&&v.title==='Yugadi (Kannada New Year)'&&v.date==='2027-04-07'&&v.kind==='observance'&&Array.isArray(v.sources)&&v.sources.length===2&&v.sources.includes(UGADI_CORROBORATION))))))||new Set(v.sources).size!==v.sources.length)return null;
 return {id:v.id,title:v.title,date:v.date,region:v.region,kind:v.kind,sources:[...v.sources],confirmed:false};
}
function project<T>(v:unknown,now:number,decode:(data:unknown)=>T|null):Projection<T>|null{
 if(!exact(v,['freshness','coverage','data'])||!exact(v.freshness,['status','observedAt']))return null;const f=v.freshness;
 if(f.status==='unavailable'&&f.observedAt===null&&v.coverage==='unknown'&&v.data===null)return {freshness:{status:'unavailable',observedAt:null},coverage:'unknown',data:null};
 if((f.status!=='fresh'&&f.status!=='stale')||!instant(f.observedAt)||Date.parse(f.observedAt)>now||v.coverage!=='partial')return null;
 const data=decode(v.data);return data===null?null:{freshness:{status:f.status,observedAt:f.observedAt},coverage:'partial',data};
}
function decodeSourceRefresh(value:unknown,now:number):readonly SourceRefresh[]|null{
 if(!Array.isArray(value)||value.length<1||value.length>Object.keys(READER_SOURCE_LABELS).length)return null;
 const rows:SourceRefresh[]=[];
 for(const v of value){
  if(!exact(v,['source','status','observedAt','nextAttemptAt'])||!readerSource(v.source)||(v.status!=='fresh'&&v.status!=='stale'&&v.status!=='unavailable')||rows.some(x=>x.source===v.source)||!(v.nextAttemptAt===null||instant(v.nextAttemptAt)))return null;
  if(v.status==='unavailable'?v.observedAt!==null:!instant(v.observedAt)||Date.parse(v.observedAt)>now||v.nextAttemptAt===null)return null;
  rows.push({source:v.source,status:v.status,observedAt:v.observedAt as string|null,nextAttemptAt:v.nextAttemptAt});
 }
 return rows;
}
export function decodePublicIntelligence(v:unknown,now:number=Date.now()):View|null{
 try{if(!Number.isSafeInteger(now)||now<0||!object(v)||!(exact(v,['version','briefing','calendar'])||exact(v,['version','briefing','calendar','sources']))||v.version!==2)return null;
 const expanded=Object.hasOwn(v,'sources'),sources=expanded?decodeSourceRefresh(v.sources,now):null;if(expanded&&!sources)return null;
 const desks:readonly Category[]=expanded?NEWS_DESKS:V2_CATEGORIES,perDesk=expanded?8:1;
 const briefing=project(v.briefing,now,(data)=>{if(!exact(data,['categories','items'])||!exact(data.categories,desks)||!Array.isArray(data.items)||data.items.length<1||data.items.length>desks.length*perDesk)return null;const items:Headline[]=[];for(const x of data.items){const h=decodeNews(x,now);if(!h||expanded!==readerSource(h.source)||!desks.includes(h.category)||items.some(y=>y.id===h.id)||items.filter(y=>y.category===h.category).length>=perDesk)return null;items.push(h);}const categories=Object.fromEntries(desks.map(c=>[c,items.some(h=>h.category===c)?'partial':'unknown'])) as Partial<Record<Category,'partial'|'unknown'>>;const raw=data.categories;if(desks.some(c=>raw[c]!==categories[c]))return null;return {categories,items};});
 const calendar=project(v.calendar,now,(data)=>{if(!Array.isArray(data)||data.length<1||data.length>MAX_CALENDAR_ROWS)return null;const rows:Festival[]=[];for(const x of data){const r=decodeFestival(x);if(!r||rows.some(y=>y.id===r.id))return null;rows.push(r);}return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));});
 return briefing&&calendar?{version:2,briefing,calendar,...(sources?{sources}:{})}:null;
 }catch{return null;}
}
export function filterNews(rows:readonly Headline[],cat:Category|'all',query:string):readonly Headline[]{const q=query.trim().toLowerCase().slice(0,120);return rows.filter(x=>(cat==='all'||x.category===cat)&&(!q||`${x.title} ${x.publisher}`.toLowerCase().includes(q)));}
export function filterCalendar(rows:readonly Festival[],month:string,kind:'all'|Festival['kind']):readonly Festival[]{return CALENDAR_MONTH.test(month)?rows.filter(x=>x.date.startsWith(month+'-')&&(kind==='all'||x.kind===kind)):[];}

// Homepage stories: at most five, only above the importance threshold, no
// near-duplicates, spread across desks. May be empty on a quiet day.
export function homeTopStories(view:View,now:number=Date.now()):readonly Headline[]{
 return topNews(view.briefing.data?.items??[],new Date(now+330*60000).toISOString().slice(0,10));
}

const DAY_NAME=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'long'});
// Civil dates as people say them. Both are YYYY-MM-DD in India's time zone.
export function newsDay(date:string,today:string):string{
 const at=Date.parse(date+'T00:00:00Z'),age=(Date.parse(today+'T00:00:00Z')-at)/86400000;
 return age===0?'Today':age===1?'Yesterday':DAY_NAME.format(at)+(date.slice(0,4)===today.slice(0,4)?'':' '+date.slice(0,4));
}

// Local extractive overview of the already validated reader response. No
// additional fetch, user data, provider request, inferred facts or fuzzy merge.
// Exact normalized headline groups retain each publisher's original link.
export function buildDailyPublicBrief(view:View,now:number=Date.now()){
 if(!Number.isSafeInteger(now)||now<0)return null;
 const day=new Date(now+330*60000).toISOString().slice(0,10);
 const endDay=new Date(now+330*60000+30*86400000).toISOString().slice(0,10);
 const input=view.briefing.data?.items??[];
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
