import {CATEGORIES,type Category} from './fixture-adapter.ts';
import {deskPlaces} from '../../../../../../packages/shared-core/news-groups.ts';
import {lowImportance,newsDesk,rankNews,NEWS_DESKS,type NewsDesk} from '../../../../../../packages/shared-core/news-importance.ts';
export const FEEDS = Object.freeze({
 pib:{url:'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=1',publisher:'Press Information Bureau',terms:'https://www.pib.gov.in/ContentPage.aspx?lang=2&menuid=754&reg=48',kind:'official_release',format:'rss'},
 'un-geneva':{url:'https://www.ungeneva.org/news-media/press-releases-list/rss.xml',publisher:'UN Geneva',terms:'https://www.ungeneva.org/en/news-media/rss',kind:'official_release',format:'rss'},
 'arxiv-ai':{url:'https://export.arxiv.org/api/query?search_query=cat%3Acs.AI&sortBy=submittedDate&sortOrder=descending&max_results=4',publisher:'arXiv',terms:'https://info.arxiv.org/help/api/tou.html',kind:'research_preprint',format:'atom'},
 'arxiv-se':{url:'https://export.arxiv.org/api/query?search_query=cat%3Acs.SE&sortBy=submittedDate&sortOrder=descending&max_results=4',publisher:'arXiv',terms:'https://info.arxiv.org/help/api/tou.html',kind:'research_preprint',format:'atom'},
 'nist-it':{url:'https://www.nist.gov/news-events/information%20technology/rss.xml',publisher:'National Institute of Standards and Technology (NIST)',terms:'https://www.nist.gov/copyrights-disclaimers',kind:'official_release',format:'rss'},
 'ht-india':{url:'https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml',publisher:'Hindustan Times',terms:'https://www.hindustantimes.com/rss',kind:'publisher_headline',format:'rss'},
 'ht-world':{url:'https://www.hindustantimes.com/feeds/rss/world-news/rssfeed.xml',publisher:'Hindustan Times',terms:'https://www.hindustantimes.com/rss',kind:'publisher_headline',format:'rss'},
 'ht-technology':{url:'https://www.hindustantimes.com/feeds/rss/technology/rssfeed.xml',publisher:'Hindustan Times',terms:'https://www.hindustantimes.com/rss',kind:'publisher_headline',format:'rss'},
} as const);
export type Source=keyof typeof FEEDS;
// The cache table allows only the existing source keys, so each ht-* key is a
// reader group that may merge further publishers' feeds into its one saved row.
const HINDU='https://www.thehindu.com/',HINDU_FEED='/feeder/default.rss';
const EXTRA_FEEDS:Partial<Record<Source,readonly string[]>>=Object.freeze({
 'ht-india':[HINDU+'news/national/karnataka'+HINDU_FEED],
 'ht-technology':[HINDU+'business'+HINDU_FEED,HINDU+'sport'+HINDU_FEED],
});
export const readerFeedUrls=(s:Source):readonly string[]=>[FEEDS[s].url,...EXTRA_FEEDS[s]??[]];
// Article sections of thehindu.com that each group accepts.
const HINDU_SECTIONS:Partial<Record<Source,RegExp>>={'ht-india':/^\/news\/(?:national\/karnataka|cities\/(?:bangalore|Mangalore|mangalore|mysuru))\//,'ht-technology':/^\/(?:business|sport)\//};
// Checking and ranking entries is most of the CPU time, which the free Workers
// tier limits tightly, so only the newest entries of a further feed are read.
const EXTRA_FEED_ENTRIES=20;
export type PublicHeadline=Readonly<{id:string;source:Source;title:string;category:Category;date:string;dateKind:'published'|'first_submitted';publisher:string;url:string;kind:'official_release'|'research_preprint'|'publisher_headline';observedAt:string;image?:string}>;
// The private reader files each story under a desk; the V2 category is unchanged.
export type ReaderHeadline=Omit<PublicHeadline,'category'>&Readonly<{category:NewsDesk}>;
export type SourcePolicy=Readonly<{source:Source;revision:number;validUntil:string;display:true;store:true;firstPartyMetadataOnly:true;allowFetch:boolean;allowAI:false}>;
export type SourceBatch=Readonly<{policy:SourcePolicy;observedAt:string;items:readonly PublicHeadline[]}>;
export const MAX_FEED_BYTES=128*1024, MAX_ITEMS=32;
// NIST live RSS returned 40 entries; retain original caps for every other source.
const MAX_NIST_ITEMS=48;
// Measured HT India/world feeds contain 100 entries and The Hindu's 60; byte/node/output caps remain unchanged.
const MAX_HT_NEWS_ITEMS=100;
const enc=new TextEncoder();
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const plain=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const civil=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&instant(v+'T00:00:00.000Z');
const localDay=(t:string)=>new Date(Date.parse(t)+330*60000).toISOString().slice(0,10);
const source=(v:unknown):v is Source=>typeof v==='string'&&Object.hasOwn(FEEDS,v);
function policy(v:unknown,s:Source,now:string,fetch=false):v is SourcePolicy{return exact(v,['source','revision','validUntil','display','store','firstPartyMetadataOnly','allowFetch','allowAI'])&&v.source===s&&Number.isSafeInteger(v.revision)&&Number(v.revision)>0&&instant(v.validUntil)&&instant(now)&&v.validUntil>now&&v.display===true&&v.store===true&&v.firstPartyMetadataOnly===true&&typeof v.allowFetch==='boolean'&&(!fetch||v.allowFetch===true)&&v.allowAI===false;}
function hinduLink(s:Source,raw:string):{id:string;url:string}|null{
 const u=new URL(raw);
 if(u.origin!=='https://www.thehindu.com'||u.username||u.password||u.search||u.hash||u.port||!HINDU_SECTIONS[s]?.test(u.pathname))return null;
 const m=/^\/(?:[A-Za-z0-9-]{1,60}\/){1,5}[A-Za-z0-9-]{1,240}\/article(\d{5,12})\.ece$/.exec(u.pathname);
 return m?{id:'th:'+m[1],url:u.origin+u.pathname}:null;
}
// Publisher-supplied RSS headline links only, private individual newsreader use.
export function readerHeadlineLink(s:Source,raw:string):{id:string;url:string}|null{
 try{
  if(raw.startsWith(HINDU))return hinduLink(s,raw);
  const u=new URL(raw),section=s==='ht-india'?'india-news':s==='ht-world'?'world-news':s==='ht-technology'?'technology':null;
  if(!section||u.origin!=='https://www.hindustantimes.com'||u.username||u.password||u.hash||u.port)return null;
  const parts=u.pathname.split('/'),last=parts.at(-1);
  if(!(parts[1]===section)||parts.length<3||parts.length>4||parts.slice(2,-1).some(x=>!/^[a-z0-9-]{1,60}$/.test(x)))return null;
  const match=/^[a-z0-9][a-z0-9-]{0,240}-(\d{12,18})\.html$/.exec(last??'');if(!match)return null;
  const seen=new Set<string>();let valid=true;u.searchParams.forEach((v,k)=>{if(!['utm_source','utm_medium','utm_campaign'].includes(k)||seen.has(k)||!/^[A-Za-z0-9_.-]{1,80}$/.test(v))valid=false;seen.add(k);});if(!valid)return null;
  return {id:'ht:'+match[1],url:u.origin+u.pathname};
 }catch{return null;}
}
// The feed's own picture, as the smaller copy the publisher serves on its pages:
// the feed links a larger original (up to two megabytes). Exact hosts, no query.
export function readerImage(s:Source,raw:unknown):string|null{
 if(typeof raw!=='string'||raw.length>400)return null;
 try{
  const u=new URL(raw);if(u.username||u.password||u.port||u.search||u.hash)return null;
  if(s.startsWith('ht-')&&u.origin==='https://www.hindustantimes.com'){
   const m=/^\/ht-img\/img\/(\d{4}\/\d{2}\/\d{2})\/\d{2,4}x\d{2,4}\/(?:logo\/)?([A-Za-z0-9_-]{1,240}\.(?:jpe?g|jfif|png|webp))$/i.exec(u.pathname);
   return m?u.origin+'/ht-img/img/'+m[1]+'/550x309/'+m[2]:null;
  }
  if(s.startsWith('ht-')&&u.origin==='https://th-i.thgim.com'){
   const m=/^(\/public\/(?:[A-Za-z0-9_-]{1,80}\/){1,6}article\d{5,12}\.ece\/alternates\/)LANDSCAPE_\d{3,4}(\/(?:[A-Za-z0-9_.()'-]|%[0-9A-Fa-f]{2}){1,240}\.(?:jpe?g|png|webp))$/i.exec(u.pathname);
   return m?u.origin+m[1]+'LANDSCAPE_615'+m[2]:null;
  }
  return null;
 }catch{return null;}
}
function canonical(s:Source,raw:string):{id:string;url:string}|null{
 if(s.startsWith('ht-'))return readerHeadlineLink(s,raw);
 try{const u=new URL(raw);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||u.hash)return null;
 if(s==='arxiv-ai'||s==='arxiv-se'){if(u.hostname!=='arxiv.org'||u.search)return null;const m=/^\/abs\/(\d{4}\.\d{4,5})(?:v\d+)?$/.exec(u.pathname);return m?{id:'arxiv:'+m[1],url:'https://arxiv.org/abs/'+m[1]}:null;}
 if(u.protocol!=='https:')return null;
 if(s==='nist-it'){if(u.hostname!=='www.nist.gov'||u.search||!/^\/news-events\/news\/\d{4}\/(?:0[1-9]|1[0-2])\/[a-z0-9][a-z0-9-]{0,179}$/.test(u.pathname)||u.href!==raw)return null;return {id:'nist:'+u.pathname,url:u.href};}
 if(s==='pib'){if(!['www.pib.gov.in','pib.gov.in'].includes(u.hostname)||!/^\/(?:PressReleasePage|PressReleseDetailm?|PressReleaseDetail)\.aspx$/i.test(u.pathname))return null;let bad=false;u.searchParams.forEach((_v,k)=>{if(!['PRID','lang','reg'].includes(k))bad=true});const id=u.searchParams.get('PRID');if(bad||u.searchParams.getAll('PRID').length!==1||!id||!/^\d{5,10}$/.test(id))return null;return {id:'pib:'+id,url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID='+id};}
 if(u.hostname!=='www.ungeneva.org'||u.search||!/^\/en\/news-media\/(?:press-release|press-briefing|presentation-of-credentials|meeting-summary)\/\d{4}\/\d{2}\/[a-z0-9-]{1,180}$/.test(u.pathname))return null;return {id:'un:'+u.pathname,url:u.href};
 }catch{return null;}
}
// Editorial category is a deterministic heuristic, not political viewpoint classification.
function classify(s:Source,title:string):Category {if(s==='ht-india')return 'national';if(s==='ht-world')return 'international';if(s==='ht-technology')return 'technology';if(s==='arxiv-ai')return 'ai_ml';if(s==='arxiv-se')return 'technology';if(s==='un-geneva')return 'international';if(s==='nist-it')return /\b(?:artificial intelligence|machine learning|super intelligence|agentic ai|generative ai|ai)\b/i.test(title)?'ai_ml':'technology';const t=title.toLowerCase();if(/\b(?:trade|economy|economic|exports?|inflation|banking|investment|gdp)\b/.test(t))return 'economy';if(/\b(?:delimitation|parliament|election|diplomacy|bilateral|geopolitics|foreign affairs)\b/.test(t))return 'politics';if(/\b(?:artificial intelligence|machine learning)\b/.test(t))return 'ai_ml';if(/\b(?:software|digital|technology|cyber|telecom)\b/.test(t))return 'technology';return 'national';}
// Compact reader snapshot. Everything else is derived again from these fields,
// so a stored row can never carry an unreviewed publisher, link or category.
export const READER_SNAPSHOT_BYTES=8192;
const MAX_READER_ITEMS=24,READER_DESK_ITEMS=8,READER_LOW_ITEMS=2,READER_FURTHER_ITEMS=2,READER_DAYS=3;
type ReaderRow=readonly [title:string,url:string,date:string,image?:string];
const readerRow=(h:PublicHeadline):ReaderRow=>h.image===undefined?[h.title,h.url,h.date]:[h.title,h.url,h.date,h.image];
export function readerSnapshot(b:SourceBatch):string{
 return JSON.stringify({version:2,revision:b.policy.revision,validUntil:b.policy.validUntil,observedAt:b.observedAt,rows:b.items.map(readerRow)});
}
// Both the compact form and the earlier four-item form are accepted, so headlines
// saved by the previous release stay readable until their next refresh is due.
export function importReaderSnapshot(s:Source,json:string,p:SourcePolicy,now:string):SourceBatch|null{
 try{
  const raw:unknown=JSON.parse(json);let rows:readonly unknown[],observedAt:unknown,held:unknown=p,earlier=false;
  if(exact(raw,['version','revision','validUntil','observedAt','rows'])){
   if(raw.version!==2||!Array.isArray(raw.rows))return null;
   // A renewed policy has another revision and date. What was saved before stays valid until its own date.
   held={...p,revision:raw.revision,validUntil:raw.validUntil};rows=raw.rows;observedAt=raw.observedAt;
  }else if(exact(raw,['policy','observedAt','items'])){
   if(JSON.stringify(raw.policy)!==JSON.stringify(p)||!Array.isArray(raw.items)||raw.items.length>4)return null;
   earlier=true;rows=raw.items.map((x:unknown)=>object(x)?[x.title,x.url,x.date]:null);observedAt=raw.observedAt;
  }else return null;
  if(!source(s)||!policy(p,s,now)||!policy(held,s,now)||!instant(observedAt)||observedAt>now||rows.length<1||rows.length>MAX_READER_ITEMS)return null;
  const items:PublicHeadline[]=[];
  for(const row of rows){
   if(!Array.isArray(row)||row.length!==3&&(row.length!==4||typeof row[3]!=='string'||readerImage(s,row[3])!==row[3]))return null;
   const h=normalize(s,row[0],row[1],row[2],observedAt);if(!h||items.some(x=>x.id===h.id))return null;items.push(row.length===4?{...h,image:row[3]}:h);
  }
  const batch:SourceBatch={policy:{...held},observedAt,items};
  return (earlier?JSON.stringify(batch):readerSnapshot(batch))===json?batch:null;
 }catch{return null;}
}
// Most important stories first, spread across desks, within the byte limit. A few further
// reports of the same events are kept, for the reader to fold into one card. Buying
// advice fills in only when a feed offers little else.
// A group sharing one row between desks takes each desk's best in turn, so one
// desk cannot use up the byte limit.
function takeTurns(ranked:readonly PublicHeadline[]):PublicHeadline[]{
 const count=new Map<NewsDesk|null,number>();
 return ranked.map(h=>{const desk=newsDesk(h.source,h.title,h.url),turn=count.get(desk)??0;count.set(desk,turn+1);return {h,turn};}).sort((a,b)=>a.turn-b.turn).map(x=>x.h);
}
function selectReaderBatch(items:readonly PublicHeadline[],p:SourcePolicy,observedAt:string,spread=false):PublicHeadline[]{
 const today=localDay(observedAt),oldest=localDay(new Date(Date.parse(observedAt)-READER_DAYS*86400000).toISOString());
 const recent=items.filter(h=>h.date>=oldest),chosen:PublicHeadline[]=[],desks=new Map<NewsDesk|null,number>(),place=deskPlaces(READER_FURTHER_ITEMS);
 let bytes=enc.encode(readerSnapshot({policy:p,observedAt,items:[]})).length,low=0;
 const ranked=rankNews(recent.length?recent:items,today);
 for(const h of spread?takeTurns(ranked):ranked){
  if(chosen.length===MAX_READER_ITEMS)break;
  const desk=newsDesk(h.source,h.title,h.url),used=desks.get(desk)??0,poor=lowImportance(h.title);
  if(used>=READER_DESK_ITEMS||poor&&low>=READER_LOW_ITEMS)continue;
  const size=enc.encode(JSON.stringify(readerRow(h))).length+1;
  if(bytes+size>READER_SNAPSHOT_BYTES||!place(h,desk))continue;
  chosen.push(h);desks.set(desk,used+1);bytes+=size;if(poor)low++;
 }
 return chosen;
}
function normalize(s:Source,title:unknown,url:unknown,date:unknown,observedAt:string):PublicHeadline|null{
 if(!plain(title,300)||!plain(url,512)||!civil(date)||date>localDay(observedAt))return null;
 const c=canonical(s,url);if(!c||(s==='nist-it'&&new URL(c.url).pathname.slice(18,25).replace('/','-')!==date.slice(0,7)))return null;return {...c,source:s,title,category:classify(s,title),date,dateKind:s.startsWith('arxiv')?'first_submitted':'published',publisher:c.id.startsWith('th:')?'The Hindu':FEEDS[s].publisher,kind:FEEDS[s].kind,observedAt};
}
// Bounded XML subset: reject DTD/entities/PIs except initial XML declaration, require
// balanced tags, unique attributes, no unknown entities, bounded depth/nodes. No DOM or external parser.
type X={name:string;attrs:Record<string,string>;children:X[];text:string};
function entities(s:string):string{if(!s.includes('&'))return s;const out=s.replace(/&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g,m=>{const x=m.slice(1,-1);if(x==='amp')return '\u0001';if(x==='lt')return '<';if(x==='gt')return '>';if(x==='quot')return '"';if(x==='apos')return "'";const n=x.startsWith('#x')?parseInt(x.slice(2),16):Number(x.slice(1));if(!Number.isInteger(n)||n<32||n>0x10ffff||(n>=0xd800&&n<=0xdfff)||n===0x7f)throw Error('entity');return String.fromCodePoint(n);});if(out.includes('&'))throw Error('entity');return out.replace(/\u0001/g,'&');}
// Sticky, so each tag is matched in place instead of copying the rest of the feed.
const TAG=/<(\/)?([A-Za-z_][A-Za-z0-9_.:-]*)([^<>]*?)>/y;
function xml(raw:string):X{
 if(typeof raw!=='string'||raw.length>MAX_FEED_BYTES||enc.encode(raw).length>MAX_FEED_BYTES||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\p{Cs}]/u.test(raw)||/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('xml bounds');
 let input=raw.replace(/^\uFEFF?<\?xml\s+[^?]*\?>/,'').replace(/^\uFEFF/,'');const top:X={name:'#root',attrs:{},children:[],text:''};const stack=[top];let n=0,pos=0;
 while(pos<input.length){const cur=stack.at(-1)!;if(input[pos]!=='<'){const end=input.indexOf('<',pos),text=input.slice(pos,end<0?input.length:end);cur.text+=entities(text);pos=end<0?input.length:end;continue;}
 if(input.startsWith('<!--',pos)){const end=input.indexOf('-->',pos+4);if(end<0||input.slice(pos+4,end).includes('--'))throw Error('comment');pos=end+3;continue;}
 if(input.startsWith('<![CDATA[',pos)){const end=input.indexOf(']]>',pos+9);if(end<0)throw Error('cdata');cur.text+=input.slice(pos+9,end);pos=end+3;continue;}
 TAG.lastIndex=pos;const m=TAG.exec(input);if(!m)throw Error('tag');pos+=m[0].length;const name=m[2]!,tail=m[3]!;if(m[1]){if(tail.trim()||stack.length===1||stack.pop()!.name!==name)throw Error('close');continue;}
 const self=tail.endsWith('/'),attrs:Record<string,string>=Object.create(null);let rest=self?tail.slice(0,-1):tail;while(rest.trim()){const a=/^\s+([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(rest);if(!a||Object.hasOwn(attrs,a[1]!)||Object.keys(attrs).length>=24)throw Error('attr');attrs[a[1]!]=entities(a[2]??a[3]!);rest=rest.slice(a[0].length);}
 if(++n>4096||stack.length>20)throw Error('structure');const node:X={name,attrs,children:[],text:''};cur.children.push(node);if(!self)stack.push(node);
 }
 if(stack.length!==1||top.children.length!==1||top.text.trim())throw Error('root');return top.children[0]!;
}
const local=(x:X)=>x.name.split(':').at(-1);
function one(x:X,k:string):X{const a=x.children.filter(y=>local(y)===k);if(a.length!==1)throw Error('field');return a[0]!;}
function leaf(x:X,k:string):string {const a=one(x,k);if(a.children.length)throw Error('markup');return a.text.replace(/\s+/g,' ').trim();}
// First image the publisher attached to the entry itself.
function feedImage(e:X):string|undefined{
 return e.children.find(x=>x.name==='media:content'&&(x.attrs.medium==='image'||x.attrs.type?.startsWith('image/'))||x.name==='media:thumbnail'||x.name==='enclosure'&&x.attrs.type?.startsWith('image/'))?.attrs.url;
}
function dateFrom(s:string,atom:boolean):string|null{if(atom){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s)||!civil(s.slice(0,10))||!Number.isFinite(Date.parse(s)))return null;return s.slice(0,10);}if(!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} (?:GMT|UTC|[+-]\d{4})$/.test(s)||!Number.isFinite(Date.parse(s)))return null;const parts=s.split(' ');const month=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(parts[2]!)+1;const d=`${parts[3]}-${String(month).padStart(2,'0')}-${parts[1]!.padStart(2,'0')}`;return civil(d)&&new Date(d+'T00:00:00Z').toUTCString().startsWith(parts[0]!)?d:null;}
// Optional bounded diagnostics report only fixed outcomes and aggregate counts, never XML, URLs or exception text.
export type FeedDiagnostic=Readonly<{stage:'transport';outcome:'policy_or_abort'|'unexpected_response'|'rate_limited'|'declared_cap'|'stream_cap'|'body_complete'|'transport_failure'|'stream_failure'|'utf8_failure';decodedBytes:number}>|Readonly<{stage:'parse';outcome:'policy_denied'|'xml_structure'|'root_format'|'channel_fields'|'entry_cap'|'item_fields'|'provenance_failure'|'duplicate_conflict'|'no_eligible_items'|'accepted';entries:number;invalidMetadata:number;provenanceDenied:number;eligible:number}>;
type FeedObserver=(event:FeedDiagnostic)=>void;
function observeFeed(observer:FeedObserver|undefined,event:FeedDiagnostic){try{observer?.(Object.freeze(event));}catch{/* diagnostics cannot change acceptance */}}
export function importFeed(s:Source,raw:string,p:SourcePolicy,observedAt:string,now:string,verifiedFirstParty:(url:string)=>boolean,observer?:FeedObserver,read=MAX_HT_NEWS_ITEMS):SourceBatch|null{
 let entries=0,invalidMetadata=0,provenanceDenied=0,eligible=0;
 type Outcome=Extract<FeedDiagnostic,{stage:'parse'}>['outcome'];
 let phase:Outcome='xml_structure';
 const finish=(outcome:Outcome,batch:SourceBatch|null=null)=>{observeFeed(observer,{stage:'parse',outcome,entries,invalidMetadata,provenanceDenied,eligible});return batch;};
 if(!source(s)||!policy(p,s,now)||!instant(observedAt)||observedAt>now)return finish('policy_denied');
 try{const root=xml(raw),atom=FEEDS[s].format==='atom';if(atom?(root.name!=='feed'||root.attrs.xmlns!=='http://www.w3.org/2005/Atom'):(root.name!=='rss'||root.attrs.version!=='2.0'))return finish('root_format');phase='channel_fields';const records=(atom?root:one(root,'channel')).children.filter(x=>local(x)===(atom?'entry':'item'));entries=records.length;if(entries>(s==='nist-it'?MAX_NIST_ITEMS:s.startsWith('ht-')?MAX_HT_NEWS_ITEMS:MAX_ITEMS))return finish('entry_cap');const items:PublicHeadline[]=[];
 for(const e of records.slice(0,read)){phase='item_fields';const title=leaf(e,'title'),url=leaf(e,atom?'id':'link'),date=dateFrom(leaf(e,atom?'published':'pubDate'),atom);const item=normalize(s,title,url,date,observedAt);if(!item){invalidMetadata++;continue;}phase='provenance_failure';if(!verifiedFirstParty(item.url)){provenanceDenied++;continue;}if(atom){const required=s==='arxiv-ai'?'cs.AI':'cs.SE';if(!e.children.some(x=>local(x)==='category'&&x.attrs.term===required)){invalidMetadata++;continue;}}const prior=items.find(x=>x.id===item.id);if(prior&&(prior.title!==item.title||prior.url!==item.url||prior.date!==item.date))return finish('duplicate_conflict');if(!prior){const image=readerImage(s,feedImage(e));items.push(image===null?item:{...item,image});eligible=items.length;}}
 if(!items.length)return finish('no_eligible_items');return finish('accepted',{policy:{...p},observedAt,items:s.startsWith('ht-')?selectReaderBatch(items,p,observedAt):items.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,4)});
 }catch{return finish(phase);}
}
// One bounded request; caller is the authorised scheduler, not user supplied URL.
export async function fetchFeed(s:Source,p:SourcePolicy,now:string,signal:AbortSignal,fetcher:typeof fetch,firstParty:(url:string)=>boolean,observer?:FeedObserver,feed=0):Promise<SourceBatch|null>{
 let n=0,phase:'transport_failure'|'stream_failure'|'utf8_failure'='transport_failure';
 const report=(outcome:Extract<FeedDiagnostic,{stage:'transport'}>['outcome'])=>observeFeed(observer,{stage:'transport',outcome,decodedBytes:Math.min(n,MAX_FEED_BYTES)});
 if(!source(s)||!policy(p,s,now,true)||signal.aborted){report('policy_or_abort');return null;}const url=readerFeedUrls(s)[feed];
 if(url===undefined){report('policy_or_abort');return null;}
 try{const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/atom+xml, application/rss+xml, application/xml, text/xml'},signal});
 if(!response.ok||response.redirected||response.url!==url||!response.body||!/^\s*(?:application\/(?:atom\+xml|rss\+xml|xml)|text\/xml)(?:\s*;|\s*$)/i.test(response.headers.get('Content-Type')??'')){report(response.status===429?'rate_limited':'unexpected_response');return null;}
 const length=response.headers.get('Content-Length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_FEED_BYTES)){report('declared_cap');return null;}
 phase='stream_failure';const reader=response.body.getReader();try{const decoder=new TextDecoder('utf-8',{fatal:true});let raw='';for(;;){if(signal.aborted){report('policy_or_abort');return null;}phase='stream_failure';const chunk=await reader.read();if(chunk.done)break;n+=chunk.value.length;if(n>MAX_FEED_BYTES){report('stream_cap');return null;}phase='utf8_failure';raw+=decoder.decode(chunk.value,{stream:true});}phase='utf8_failure';raw+=decoder.decode();if(signal.aborted){report('policy_or_abort');return null;}report('body_complete');return importFeed(s,raw,p,now,now,firstParty,observer,feed?EXTRA_FEED_ENTRIES:undefined);}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}catch{report(signal.aborted?'policy_or_abort':phase);return null;}
}
// Every feed of one reader group, merged. A failed further feed is left out. A
// failed primary feed fails the group, so that the saved row, and with it the
// primary publisher's stories, is kept and shown as stale.
export async function fetchReaderGroup(s:Source,p:SourcePolicy,now:string,signal:AbortSignal,fetcher:typeof fetch,firstParty:(url:string)=>boolean):Promise<SourceBatch|null>{
 const [first,...further]=await Promise.all(readerFeedUrls(s).map((_url,feed)=>fetchFeed(s,p,now,signal,fetcher,firstParty,undefined,feed)));
 if(!first)return null;
 const batches=[first,...further.filter(b=>b!==null)];if(batches.length===1)return first;
 // A story listed in two feeds is kept once: a saved row may not repeat an id.
 const items=new Map(batches.flatMap(b=>b.items).map(h=>[h.id,h]));
 return {...first,items:selectReaderBatch([...items.values()],p,now,true)};
}
// Manual verification of actual public pages; no representation that they were fetched by the feed parser.
export function importRecordedPublic(s:Source,rows:unknown,p:SourcePolicy,observedAt:string,now:string):SourceBatch|null{
 if(!source(s)||!policy(p,s,now)||!instant(observedAt)||observedAt>now||!Array.isArray(rows)||rows.length<1||rows.length>4)return null;const items:PublicHeadline[]=[];for(const r of rows){if(!exact(r,['title','url','date']))return null;const x=normalize(s,r.title,r.url,r.date,observedAt);if(!x||items.some(y=>y.id===x.id))return null;items.push(x);}return {policy:{...p},observedAt,items};
}
// Exact original independent V2 cardinality: four sources, one item per category.
export function projectPublic(batches:readonly SourceBatch[],current:readonly SourcePolicy[],now:string,runFailed=false){
 const categories=Object.fromEntries(CATEGORIES.map(x=>[x,'unknown'])) as Record<Category,'partial'|'unknown'>;const items:PublicHeadline[]=[];let stale=false;let observedAt:string|null=null;
 if(!instant(now)||batches.length>4||current.length>4)return {items,categories,freshness:'unavailable' as const,observedAt};
 for(const b of batches){const s=b.policy.source,ps=current.filter(p=>p.source===s);if(!source(s)||ps.length!==1||batches.filter(x=>x.policy.source===s).length!==1||!policy(ps[0],s,now)||JSON.stringify(ps[0])!==JSON.stringify(b.policy)||!instant(b.observedAt)||b.observedAt>now||b.items.length>4)continue;const valid=b.items.map(x=>normalize(s,x.title,x.url,x.date,b.observedAt));if(valid.some((x,i)=>!x||JSON.stringify(x)!==JSON.stringify(b.items[i])))continue;for(const x of valid){if(!x||items.some(y=>y.id===x.id))continue;items.push(x);categories[x.category]='partial';if(x.date<localDay(new Date(Date.parse(now)-48*3600000).toISOString()))stale=true;}
 if(b.observedAt< (observedAt??'9999'))observedAt=b.observedAt;if(localDay(b.observedAt)!==localDay(now))stale=true;}
 // Preserve category coverage by selecting the newest item per category first.
 const sorted=items.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)),selected=CATEGORIES.flatMap(c=>sorted.filter(i=>i.category===c).slice(0,1));
 return {items:selected,categories,freshness:selected.length?(stale||runFailed?'stale' as const:'fresh' as const):'unavailable' as const,observedAt:selected.length?observedAt:null};
}
// Private reader: desks from batches already revalidated by importReaderSnapshot.
export const readerBatchStale=(b:SourceBatch,now:string)=>localDay(b.observedAt)!==localDay(now);
export function projectReader(batches:readonly SourceBatch[],now:string,runFailed=false){
 const seen=new Set<string>(),filed:ReaderHeadline[]=[];
 for(const h of batches.flatMap(b=>b.items)){const category=newsDesk(h.source,h.title,h.url);if(category&&!seen.has(h.id)){seen.add(h.id);filed.push({...h,category});}}
 const place=deskPlaces(READER_FURTHER_ITEMS),ranked=rankNews(filed,localDay(now)).filter(h=>place(h,h.category));
 const items=NEWS_DESKS.flatMap(desk=>{let low=0;return ranked.filter(h=>h.category===desk&&(!lowImportance(h.title)||++low<=READER_LOW_ITEMS)).slice(0,READER_DESK_ITEMS);});
 const categories=Object.fromEntries(NEWS_DESKS.map(desk=>[desk,items.some(h=>h.category===desk)?'partial':'unknown'])) as Record<NewsDesk,'partial'|'unknown'>;
 const observedAt=batches.map(b=>b.observedAt).sort()[0]??null;
 return {items,categories,freshness:!items.length?'unavailable' as const:runFailed||batches.some(b=>readerBatchStale(b,now))?'stale' as const:'fresh' as const,observedAt:items.length?observedAt:null};
}
export type FestivalRow=Readonly<{id:string;title:string;date:string;region:'Bengaluru, Karnataka';kind:'observance'|'public_holiday';sources:readonly string[];confirmed:boolean}>;
const CALENDAR_SOURCES=new Set(['https://www.gopuja.com/hindu-calendar-2027','https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027','https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf','https://www.stutimandir.com/hindu-calendar-2027']);
const REVIEWED_KANNADA_SOURCE="https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027";
const REVIEWED_KANNADA_FACTS=[["rama-navami","Shri Rama Navami","2027-04-15"],["hanuman-jayanti","Hanuman Jayanti (Chaitra)","2027-04-20"],["guru-purnima","Guru Purnima","2027-07-18"],["nagara-panchami","Nagara Panchami","2027-08-06"],["varalakshmi-vrat","Varalakshmi Vrat","2027-08-13"],["raksha-bandhan","Raksha Bandhan","2027-08-17"],["krishna-janmashtami","Krishna Janmashtami","2027-08-25"]] as const;
const REVIEWED_ANNUAL_FACTS=[["vasant-panchami","Vasant Panchami","2027-02-11","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ratha-saptami","Ratha Saptami","2027-02-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["madhva-navami","Madhva Navami","2027-02-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kamana-habba","Kamana Habba (Holi Hunnime)","2027-03-21","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["holi-colours","Holi (colours)","2027-03-22","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bengaluru-karaga","Bengaluru Karaga","2027-04-20","https://cosmapath.com/kannada-calendar/"],["akshaya-tritiya","Akshaya Tritiya","2027-05-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["narasimha-jayanti","Narasimha Jayanti","2027-05-18","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["buddha-purnima","Buddha Purnima","2027-05-20","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kara-hunnime","Kara Hunnime","2027-06-18","https://cosmapath.com/kannada-calendar/2027/06/"],["devshayani-ekadashi","Ashadha / Devshayani Ekadashi","2027-07-14","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["gowri-habba","Gowri Habba","2027-09-03","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["onam","Onam","2027-09-12","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ananta-vrata","Ananta Padmanabha Vrata","2027-09-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["vishwakarma","Vishwakarma Puja","2027-09-17","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["navaratri","Navaratri begins","2027-09-30","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ayudha-observance","Maha Navami / Ayudha Puja","2027-10-08","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["dasara-observance","Vijayadashami / Dasara","2027-10-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["kaveri-sankramana","Kaveri Sankramana","2027-10-18","https://cosmapath.com/kannada-calendar/"],["deepavali-observance","Deepavali / Lakshmi Puja","2027-10-29","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bali-padyami","Bali Padyami","2027-10-30","https://www.stutimandir.com/kannada-calendar-2027"],["tulasi-habba","Tulasi Habba / Tulasi Vivah","2027-11-11","https://www.stutimandir.com/kannada-calendar-2027"],["karthika-hunnime","Karthika Hunnime","2027-11-14","https://www.stutimandir.com/kannada-calendar-2027"],["guru-nanak-jayanti","Guru Nanak Jayanti","2027-11-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kadalekai-parishe","Kadalekai Parishe","2027-11-22","https://cosmapath.com/kannada-calendar/"],["hanumad-vrata","Hanumad Vrata / Karnataka Hanuman Jayanti","2027-12-11","https://www.stutimandir.com/kannada-calendar-2027"],["datta-jayanti","Dattatreya Jayanti","2027-12-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["huttari","Huttari Habba","2027-12-13","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["independence-day","Independence Day","2027-08-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["shab-e-barat","Shab-e-Barat (notified date)","2027-01-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["monthi-fest","Monthi Fest / Nativity of Mary","2027-09-08","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["christmas-eve","Christmas Eve","2027-12-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"]] as const;
const MANUAL_UGADI_SOURCE='https://www.mypanchang.com/ugadi?locid=8388604&yr=2027';
const UGADI_CORROBORATION='https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027';
// Rows added on 23 December 2026. Dates outside 2027 are accepted only as an exact
// match here. The server and client keep separate copies, so change both together.
export const REVIEWED_ADDITIONS:readonly (readonly [string,string,string,'observance'|'public_holiday',readonly string[]])[]=[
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
export function importFestivalCalendar(rows:unknown):readonly FestivalRow[]|null{if(!Array.isArray(rows)||rows.length<1||rows.length>MAX_CALENDAR_ROWS)return null;const out:FestivalRow[]=[];for(const r of rows){if(!exact(r,['id','title','date','kind','sources'])||!plain(r.id,80)||!/^[a-z0-9-]+$/.test(r.id)||!plain(r.title,100)||!civil(r.date)||(r.kind!=='observance'&&r.kind!=='public_holiday')||!Array.isArray(r.sources)||r.sources.length<1||r.sources.length>3||(!reviewedAddition(r)&&(!r.date.startsWith('2027-')||!r.sources.every((s:unknown)=>typeof s==='string'&&(CALENDAR_SOURCES.has(s)||(s===REVIEWED_KANNADA_SOURCE&&r.kind==='observance'&&Array.isArray(r.sources)&&r.sources.length===1&&REVIEWED_KANNADA_FACTS.some(([id,title,date])=>id===r.id&&title===r.title&&date===r.date))||(REVIEWED_ANNUAL_FACTS.some(([id,title,date,url])=>id===r.id&&title===r.title&&date===r.date&&url===s)&&r.kind==='observance'&&Array.isArray(r.sources)&&r.sources.length===1)||(s===MANUAL_UGADI_SOURCE&&r.id==='yugadi'&&r.title==='Yugadi (Kannada New Year)'&&r.date==='2027-04-07'&&r.kind==='observance'&&Array.isArray(r.sources)&&r.sources.length===2&&r.sources.includes(UGADI_CORROBORATION))))))||new Set(r.sources).size!==r.sources.length||out.some(x=>x.id===r.id))return null;out.push({id:r.id,title:r.title,date:r.date,region:'Bengaluru, Karnataka',kind:r.kind,sources:[...r.sources],confirmed:false});}return out.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));}
export const filterFestivalMonth=(rows:readonly FestivalRow[],month:string)=>CALENDAR_MONTH.test(month)?rows.filter(x=>x.date.startsWith(month+'-')):[];
// Keyless fallback uses the actual selected metadata and category coverage; no generated claims.
export function keylessBriefing(view:ReturnType<typeof projectPublic>):string[]{return view.items.map(x=>`${x.publisher} (${x.dateKind==='first_submitted'?'preprint submitted':'published'} ${x.date}): ${x.title}`);}
// Optional future port: deliberately no provider call, credential or model use at this boundary.
export interface OptionalPublicSummariser {summarise(input:readonly Readonly<{source:Source;id:string;title:string;url:string;date:string}>[],signal:AbortSignal):Promise<readonly Readonly<{sourceId:string;text:string}>[]>;}

// One scheduler unit produces a candidate, not a committed/admitted cache row.
// Existing shared guard must atomically verify current scope/policy/epochs, fence,
// lease, deadline, independent admitted prior digest, retention and durable history.
export type RefreshCandidate=Readonly<{source:Source;policyRevision:number;expectedPriorDigest:string|null;snapshotJson:string;candidateDigest:string;observedAt:string}>;
export async function preparePublicRefresh(s:Source,p:SourcePolicy,expectedPriorDigest:string|null,clock:()=>number,signal:AbortSignal,fetcher:typeof fetch,firstParty:(url:string)=>boolean,observer?:FeedObserver):Promise<RefreshCandidate|null>{
 if(expectedPriorDigest!==null&&!/^[a-f0-9]{64}$/.test(expectedPriorDigest))return null;
 try{const start=clock(),now=new Date(start).toISOString();if(!Number.isSafeInteger(start)||start<0||signal.aborted)return null;const batch=await fetchFeed(s,p,now,signal,fetcher,firstParty,observer);const end=clock();if(!batch||signal.aborted||!Number.isSafeInteger(end)||end<start||!policy(p,s,new Date(end).toISOString(),true)||localDay(now)!==localDay(new Date(end).toISOString()))return null;
 const snapshotJson=JSON.stringify(batch),bytes=enc.encode(snapshotJson);if(bytes.length>8192)return null;const candidateDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');const final=clock();if(signal.aborted||!Number.isSafeInteger(final)||final<end||!policy(p,s,new Date(final).toISOString(),true)||localDay(now)!==localDay(new Date(final).toISOString()))return null;return Object.freeze({source:s,policyRevision:p.revision,expectedPriorDigest,snapshotJson,candidateDigest,observedAt:batch.observedAt});
 }catch{return null;}
}

// Source-specific acquisition for the existing held V2 refresh. The host must
// supply this capture from independent, current review; neither feed data nor
// the primary cache can create it. This is not an authority issuer or receipt.
export type ReviewedNistCapture=Readonly<{policy:SourcePolicy;reviewedAt:string;validUntil:string;rows:readonly Readonly<{title:string;url:string;date:string}>[]}>;
export async function prepareReviewedNistRefresh(p:SourcePolicy,expectedPriorDigest:string|null,clock:()=>number,signal:AbortSignal,fetcher:typeof fetch,firstParty:(url:string)=>boolean,review:unknown,observer?:FeedObserver):Promise<RefreshCandidate|null>{try{
 const capture=structuredClone(review),pinned=structuredClone(p);
 if(!exact(capture,['policy','reviewedAt','validUntil','rows'])||!instant(capture.reviewedAt)||!instant(capture.validUntil)||capture.reviewedAt>=capture.validUntil)return null;
 const reviewedAt=capture.reviewedAt,validUntil=capture.validUntil;
 let last=-1;const current=()=>{const n=clock();if(signal.aborted||!Number.isSafeInteger(n)||n<0||n<last||n>=Date.parse(validUntil))throw Error('UNAVAILABLE');last=n;return n;};
 const start=current(),now=new Date(start).toISOString();
 const reviewedPolicy=capture.policy;
 if(!policy(pinned,'nist-it',now,true)||!policy(reviewedPolicy,'nist-it',now,true)||Object.keys(pinned).some(k=>reviewedPolicy[k as keyof SourcePolicy]!==pinned[k as keyof SourcePolicy])||reviewedAt>now||validUntil>pinned.validUntil)return null;
 const approved=importRecordedPublic('nist-it',capture.rows,pinned,reviewedAt,now);if(!approved)return null;
 const byUrl=new Map(approved.items.map(x=>[x.url,x]));
 const candidate=await preparePublicRefresh('nist-it',pinned,expectedPriorDigest,current,signal,fetcher,url=>byUrl.has(url)&&firstParty(url),observer);
 if(!candidate)return null;
 const batch=JSON.parse(candidate.snapshotJson) as SourceBatch;
 if(batch.items.some(x=>{const approved=byUrl.get(x.url);return !approved||approved.id!==x.id||approved.title!==x.title||approved.date!==x.date||!firstParty(x.url);}))return null;
 current();return candidate;
 }catch{return null;}}
