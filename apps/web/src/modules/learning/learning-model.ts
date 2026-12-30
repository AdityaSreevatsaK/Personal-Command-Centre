import {contentSize,learningContent,LEARNING_LIMITS as LIMITS,sourceSite,type Learning,type LearningItem,type LearningSource} from '../../../../../packages/shared-core/learning';
export type SavedQuestion=LearningItem&Readonly<{content:Learning}>;
export const isReadable=(item:LearningItem):item is SavedQuestion=>item.content!==null;
export const questions=(n:number)=>n.toLocaleString('en-IN')+(n===1?' question':' questions');
// What is typed. Each source keeps its key while it is on screen.
export type SourceField=Readonly<{key:number;name:string;url:string}>;
export type LearningForm=Readonly<{question:string;topic:string;short:string;more:string;sources:readonly SourceField[]}>;
export type FormErrors=ReadonlyMap<string,string>;
// Typed or pasted text without what cannot be stored: control characters and halves of characters.
const cleanText=(text:string)=>text.replace(/\r\n?/g,'\n').replace(/[^\P{Cc}\n\t]|\p{Cs}/gu,'').trim();
export const cleanLine=(text:string)=>cleanText(text).replace(/\s+/g,' ');
const blankSource:SourceField=Object.freeze({key:0,name:'',url:''});
export const newForm=(topic=''):LearningForm=>({question:'',topic,short:'',more:'',sources:[blankSource]});
export const formOf=({question,topic,short,more,sources}:Learning):LearningForm=>({question,topic,short,more,sources:sources.length?sources.map((source,key)=>({key,...source})):[blankSource]});
// One spelling for each topic: a known one is used however it was typed.
export const knownTopic=(typed:string,topics:readonly string[])=>topics.find(topic=>topic.toLowerCase()===typed.toLowerCase())??typed;
// The parts of a question, checked with a reason for each part that is wrong. The keys are the ids of the fields.
export type Parts=Readonly<{topic:string;question:string;short:string;more:string;sources:readonly LearningSource[];checked:string|null;added:number}>;
const tooLong=(what:string,text:string,most:number)=>text.length>most?what+' is too long: '+text.length.toLocaleString('en-IN')+' characters, and '+most.toLocaleString('en-IN')+' fit.':null;
export function checkParts(typed:Parts,topics:readonly string[],sourceId:(at:number)=>string=at=>'lc-url-'+at):Readonly<{content:Learning|null;errors:FormErrors}>{
 const errors=new Map<string,string>(),fail=(id:string,...reasons:(string|null|false)[])=>{const reason=reasons.find(Boolean);if(reason)errors.set(id,reason);};
 const question=cleanLine(typed.question),topic=knownTopic(cleanLine(typed.topic),topics),short=cleanText(typed.short),more=cleanText(typed.more);
 const sources=typed.sources.map(({name,url})=>({name:cleanLine(name),url:cleanLine(url)}));
 fail('lc-question',!question&&'Write the question first.',tooLong('The question',question,LIMITS.question));
 fail('lc-topic',!topic&&'Choose a topic or type a new one.',tooLong('The topic',topic,LIMITS.topic));
 fail('lc-short',!short&&more!==''&&'Add a short answer as well.',tooLong('The short answer',short,LIMITS.short));
 fail('lc-more',tooLong('The detail',more,LIMITS.more));
 sources.forEach(({name,url},at)=>fail(sourceId(at),(url.length>LIMITS.sourceUrl||sourceSite(url)===null)&&'Each source needs an address that starts with https:// or http://.',tooLong('The name of the source',name,LIMITS.sourceName)));
 if(sources.length>LIMITS.sources)fail('lc-source-add','There is room for '+LIMITS.sources+' sources.');
 if(errors.size)return {content:null,errors};
 // A day on which nothing was checked means nothing.
 const made:Learning={v:1,topic,question,short,more,sources,checked:sources.length?typed.checked:null,added:typed.added};
 if(contentSize(made)>LIMITS.contentBytes)fail('lc-more','This question is too large to save: '+Math.ceil(contentSize(made)/1024)+' KB, and '+Math.floor(LIMITS.contentBytes/1024)+' KB fit. Shorten the detail.');
 const content=errors.size?null:learningContent(made);
 if(!content&&!errors.size)fail('lc-question','This question can’t be saved as it is.');
 return {content,errors};
}
export function readForm({sources,...typed}:LearningForm,kept:Pick<Learning,'checked'|'added'>,topics:readonly string[]){
 const filled=sources.filter(({name,url})=>name.trim()||url.trim());
 return checkParts({...typed,...kept,sources:filled},topics,at=>'lc-url-'+filled[at]!.key);
}
export const topicsOf=(items:readonly SavedQuestion[]):readonly string[]=>[...new Set(items.map(({content})=>content.topic))].sort((a,b)=>a.localeCompare(b));
export const newestFirst=(items:readonly LearningItem[]):readonly SavedQuestion[]=>items.filter(isReadable).sort((a,b)=>b.content.added-a.content.added||(a.id<b.id?-1:1));
export type Found=Readonly<{item:SavedQuestion;inAnswer:boolean}>;
// Every word must be found somewhere. inAnswer: some of them only in the answer, which is said without showing it.
export function findQuestions(items:readonly SavedQuestion[],query:string,topic:string|null):readonly Found[]{
 const words=query.toLowerCase().split(/\s+/).filter(Boolean);
 return items.flatMap((item):Found[]=>{
  const {content:q}=item;if(topic!==null&&q.topic!==topic)return [];
  const front=(q.question+'\n'+q.topic).toLowerCase(),hidden=words.filter(word=>!front.includes(word));
  if(!hidden.length)return [{item,inAnswer:false}];
  const answer=[q.short,q.more,...q.sources.map(({name})=>name)].join('\n').toLowerCase();
  return hidden.every(word=>answer.includes(word))?[{item,inAnswer:true}]:[];
 });
}
// The same question typed again: capitals, spaces and the marks around it make no difference.
export const sameQuestion=(question:string)=>question.normalize('NFKC').toLowerCase().replace(/[`*_"'“”‘’]/g,'').replace(/\s+/g,' ').replace(/[\s?.!:]+$/,'').trim();
const shownDay=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
export const dayText=(day:string)=>shownDay.format(new Date(day));
// Why these can't be added to what is saved, or null when they fit.
export function noRoom(items:readonly LearningItem[],added:readonly Learning[],replaces?:string):string|null{
 const others=items.filter(({id})=>id!==replaces),count=others.length+added.length;
 if(count>LIMITS.records)return 'There is room for '+questions(LIMITS.records)+', and this would make '+count.toLocaleString('en-IN')+'. Delete some first.';
 const size=(list:readonly Learning[])=>list.reduce((sum,content)=>sum+contentSize(content),0),before=size(items.filter(isReadable).map(({content})=>content)),after=size(others.filter(isReadable).map(({content})=>content))+size(added);
 // A change that makes it smaller is always welcome.
 return after>LIMITS.totalBytes&&after>before?'All questions together can hold '+LIMITS.totalBytes/1024/1024+' MB of text, so that the nightly backup still fits, and that is used up. Shorten or delete some first.':null;
}
