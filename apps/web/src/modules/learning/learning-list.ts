// "Add many": a list of questions as plain text. The format is documented in docs/modules/learning.md.
import {isDay,LEARNING_LIMITS,type Learning} from '../../../../../packages/shared-core/learning';
import {checkParts,cleanLine,sameQuestion} from './learning-model';
export const MOST_AT_ONCE=200;
const LABELS=['Topic','Question','Answer','Detail','Source','Checked'] as const;
type Label=typeof LABELS[number];
// Shown on the page, and copied for whoever prepares a list, a person or an assistant.
export const LIST_EXAMPLE=`Topic: Python
Question: What is the difference between a list and a tuple?
Answer: A list can be changed after it is made. A tuple cannot.
Detail:
A tuple can be a dictionary key, as long as everything inside it is hashable.

\`\`\`
start = (3, 4)
names = {start: "home"}
\`\`\`
Source: Python documentation | https://docs.python.org/3/library/stdtypes.html
Checked: 2026-12-30
===
Question: What makes a function a generator?`;
export const LIST_RULES:readonly string[]=[
 'Put a line with only === between two questions.',
 'Start each part on a new line with its name and a colon, in this order: Topic, Question, Answer, Detail, Source, Checked. Only the question is always needed.',
 'Without a topic, a question takes the topic of the one above it.',
 'Answer is one to three sentences. Detail is optional, can have several paragraphs, and needs an answer before it.',
 'Answer and Detail can use **bold**, *italic*, `code`, lists starting with -, and code between two lines of ```. HTML is shown as plain text.',
 'Source is a name, a | and an address that starts with https:// or http://. Use one line for each source, up to '+LEARNING_LIMITS.sources+'.',
 'Checked is the day the sources were looked at, as YYYY-MM-DD.',
 'Up to '+MOST_AT_ONCE+' questions at once. Give the list as plain text, without anything before or after it.'
];
export const LIST_INSTRUCTIONS='Write a list of questions and answers in exactly this format.\n\n'+LIST_RULES.map(rule=>'- '+rule).join('\n')+'\n\nExample:\n\n'+LIST_EXAMPLE+'\n';
// line: where the entry starts. raw: its own text, with its topic, to be corrected and pasted again.
// twin: why it looks like one that is there already. content is null exactly when there are problems.
export type ListEntry=Readonly<{line:number;title:string;raw:string;content:Learning|null;problems:readonly string[];twin:string|null}>;
type Line=Readonly<{number:number;text:string;fenced:boolean}>;
// Inside a code block nothing is a label or a separator, so any code can be pasted.
// open: the line where a code block starts that is never closed, which would swallow all that follows.
function linesOf(text:string):Readonly<{lines:readonly Line[];open:number|null}>{
 let fence='',start=0;
 const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/).map((text,i)=>{
  const mark=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text),inside=fence!=='';
  if(!inside&&mark&&!(mark[1]![0]==='`'&&mark[2]!.includes('`'))){fence=mark[1]!;start=i+1;}
  else if(inside&&mark&&mark[1]!.startsWith(fence)&&!mark[2]!.trim())fence='';
  return {number:i+1,text,fenced:inside||fence!==''};
 });
 return {lines,open:fence?start:null};
}
function split(lines:readonly Line[]):readonly (readonly Line[])[]{
 const entries:Line[][]=[[]];
 for(const line of lines)if(!line.fenced&&/^={3,}\s*$/.test(line.text))entries.push([]);else entries.at(-1)!.push(line);
 return entries.filter(entry=>entry.some(({text})=>text.trim()));
}
function readEntry(lines:readonly Line[],above:string,topics:readonly string[],added:number,open:number|null):Omit<ListEntry,'twin'>&Readonly<{topic:string}>{
 const parts=new Map<Label,string[]>(),problems:string[]=[],sources:string[]=[];let now:Label|null=null,latest=0;
 for(const {number,text,fenced} of lines){
  const found=fenced?null:/^\s*([A-Za-z]+)[ \t]*:(.*)$/.exec(text),label=found&&LABELS.find(label=>label.toLowerCase()===found[1]!.toLowerCase());
  if(label){
   const place=LABELS.indexOf(label);
   if(label!=='Source'&&parts.has(label))problems.push('Line '+number+': “'+label+':” is here a second time. Is a === line missing above it?');
   else if(place<latest)problems.push('Line '+number+': “'+label+':” has to come before “'+LABELS[latest]+':”.');
   else latest=place;
   now=label;
   if(label==='Source')sources.push(found![2]!);else if(!parts.has(label))parts.set(label,[found![2]!]);else parts.get(label)!.push(text);
  }else if(now==='Source'){if(text.trim())problems.push('Line '+number+': start each source with “Source:”.');}
  else if(now)parts.get(now)!.push(text);
  else if(text.trim())problems.push('Line '+number+': this belongs to no part. Start with “Topic:” or “Question:”.');
 }
 if(open!==null)problems.push('Line '+open+': the code block that starts here is not closed. Add a line with ``` after the code.');
 const part=(label:Label)=>(parts.get(label)??[]).join('\n'),own=cleanLine(part('Topic')),topic=own||above,checked=cleanLine(part('Checked')),question=cleanLine(part('Question'));
 if(checked&&!isDay(checked))problems.push('“Checked:” needs a day such as 2026-12-30.');
 // The name may be left out. The address holds no space, so the last | divides them.
 const {content,errors}=checkParts({topic,question:part('Question'),short:part('Answer'),more:part('Detail'),checked:checked||null,added,sources:sources.map(typed=>{const at=typed.lastIndexOf('|');return {name:typed.slice(0,Math.max(at,0)),url:typed.slice(at+1)};})},topics);
 problems.push(...new Set(errors.values()));
 const raw=lines.map(({text})=>text).join('\n').trim();
 return {line:lines.find(({text})=>text.trim())!.number,title:question.slice(0,LEARNING_LIMITS.question),topic,raw:!own&&topic?'Topic: '+topic+'\n'+raw:raw,content:problems.length?null:content,problems};
}
// now orders the entries: the first of the list becomes the newest, so the page shows them in the order of the list.
export function readList(text:string,saved:readonly Learning[],topics:readonly string[],now:number):readonly ListEntry[]{
 const known=[...topics],seen=new Map(saved.map(({question,topic})=>[sameQuestion(question),'Already saved, under “'+topic+'”.']));let above='';
 const {lines:all,open}=linesOf(text);
 return split(all).map((lines,at,entries)=>{
  const {topic,...entry}=readEntry(lines,above,known,now-at,at===entries.length-1?open:null);above=topic;
  if(entry.content&&!known.includes(entry.content.topic))known.push(entry.content.topic);
  const key=sameQuestion(entry.title),twin=key?seen.get(key)??null:null;
  if(key&&!twin)seen.set(key,'The same question as entry '+(at+1)+' of this list.');
  return {...entry,twin};
 });
}
