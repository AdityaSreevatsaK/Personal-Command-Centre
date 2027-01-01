import {safeAddress} from './formatted-text';
import {isLibraryId} from './private-library';
// Learning corner: what one saved question holds, its limits and the wire contract, shared by the
// Worker and the browser.
export const LEARNING_PATH='/api/v1/library/learning';
export const learningPath=(target:string)=>LEARNING_PATH+'/'+target;
// records and page count questions, and bytes is the sealed text one page may hold, as for Outings.
// contentBytes is one question as JSON in UTF-8: a request without the 56 bytes around it.
// totalBytes is all of them together. The nightly backup holds 7 MB of everything, and sealed text is a
// third longer, so the page stops adding before this page alone could make the backup fail.
export const LEARNING_LIMITS=Object.freeze({topic:40,question:300,short:2000,more:12000,sources:10,sourceName:200,sourceUrl:2000,records:1000,page:200,bytes:256*1024,requestBytes:32*1024,contentBytes:32*1024-64,totalBytes:1536*1024});
export type LearningSource=Readonly<{name:string;url:string}>;
// v: the shape of this content. A later shape takes the next number. A release that does not know a number
// shows the question as unreadable and leaves it alone. Marks from practising would be a small record of
// their own, so that a mark never changes a question.
// short: empty while there is no answer yet, and then `more` is empty too. checked: the day the sources were
// looked at, YYYY-MM-DD, or null. added: when it was first saved, which orders the list, newest first.
export type Learning=Readonly<{v:1;topic:string;question:string;short:string;more:string;sources:readonly LearningSource[];checked:string|null;added:number}>;
// Null content: the record exists, but this release or the current key does not open it.
export type LearningItem=Readonly<{id:string;revision:number;content:Learning|null}>;
export type LearningPage=Readonly<{available:false}>|Readonly<{available:true;items:readonly LearningItem[];nextCursor:string|null;marks:readonly string[]}>;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// No control characters and no half of a character, which would take six bytes to store.
const line=(v:unknown,min:number,max:number):v is string=>typeof v==='string'&&v.length>=min&&v.length<=max&&v===v.trim()&&!/[\p{Cc}\p{Cs}]/u.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&v===v.trim()&&!/[\p{Cc}\p{Cs}]/u.test(v.replace(/[\n\t]/g,''));
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
export const isDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
// The site a source leads to, or null for anything but a plain http or https address.
export const sourceSite=(url:string):string|null=>/^https?:/i.test(url)?safeAddress(url)?.site??null:null;
export const contentSize=(content:Learning)=>new TextEncoder().encode(JSON.stringify(content)).length;
// Always rebuilt in one key order, so equal questions have equal text.
export function learningContent(v:unknown):Learning|null{
 if(!exact(v,['v','topic','question','short','more','sources','checked','added'])||v.v!==1)return null;
 const {topic,question,short,more,checked,added}=v,L=LEARNING_LIMITS;
 if(!line(topic,1,L.topic)||!line(question,1,L.question)||!text(short,L.short)||!text(more,L.more)||!short&&more)return null;
 if(checked!==null&&!isDay(checked)||typeof added!=='number'||!Number.isSafeInteger(added)||added<0||!Array.isArray(v.sources)||v.sources.length>L.sources)return null;
 const sources=(v.sources as unknown[]).map(s=>exact(s,['name','url'])&&line(s.name,0,L.sourceName)&&line(s.url,1,L.sourceUrl)&&sourceSite(s.url)!==null?{name:s.name,url:s.url}:null);
 if(!sources.every((s):s is LearningSource=>s!==null))return null;
 const content:Learning={v:1,topic,question,short,more,sources,checked,added};
 return contentSize(content)<=L.contentBytes?content:null;
}
export function decodeLearningStamp(v:unknown):Readonly<{id:string;revision:number}>|null{
 return exact(v,['id','revision'])&&isLibraryId(v.id)&&revision(v.revision)?{id:v.id,revision:v.revision}:null;
}
const rising=(ids:readonly string[],after:string)=>ids.every((id,i)=>id>(i===0?after:ids[i-1]!));
// Refuses a page with anything repeated, out of order or outside the part that was asked for.
export function decodeLearningPage(v:unknown,after:string|null,until:string|null):LearningPage|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','items','nextCursor','marks'])||v.available!==true||!Array.isArray(v.items)||v.items.length>LEARNING_LIMITS.page||!Array.isArray(v.marks)||v.marks.length>LEARNING_LIMITS.records/LEARNING_LIMITS.page)return null;
 const items:LearningItem[]=[],marks=v.marks as unknown[];
 for(const x of v.items as unknown[]){
  if(!exact(x,['id','revision','content'])||!isLibraryId(x.id)||!revision(x.revision))return null;
  const content=x.content===null?null:learningContent(x.content);if(x.content!==null&&!content)return null;
  items.push({id:x.id,revision:x.revision,content});
 }
 const last=items.at(-1)?.id;
 if(!rising(items.map(x=>x.id),after??'')||until!==null&&last!==undefined&&last>until||!marks.every(isLibraryId)||!rising(marks,''))return null;
 return v.nextCursor===null||last!==undefined&&v.nextCursor===last?{available:true,items,nextCursor:v.nextCursor as string|null,marks}:null;
}
