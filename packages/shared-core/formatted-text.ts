// Reads the common part of Markdown into a typed tree. It never makes HTML: whatever is not
// recognised, typed <tags> included, stays ordinary text. Stored text is never changed.
// Time grows with the length of the text, and nesting is limited, so no text can stall the page.
export type Inline=
 |Readonly<{type:'text';text:string}>
 |Readonly<{type:'code';text:string}>
 |Readonly<{type:'strong'|'em'|'del';children:readonly Inline[]}>
 // site: where the link leads, when its own words do not already say so.
 |Readonly<{type:'link';href:string;site:string|null;children:readonly Inline[]}>;
export type ListItem=Readonly<{number:number;children:readonly Block[]}>;
export type Block=
 |Readonly<{type:'paragraph';children:readonly Inline[]}>
 |Readonly<{type:'heading';level:number;children:readonly Inline[]}>
 // info: the words on the opening line, such as the language.
 |Readonly<{type:'code';info:string;text:string}>
 |Readonly<{type:'list';ordered:boolean;items:readonly ListItem[]}>
 |Readonly<{type:'quote';children:readonly Block[]}>
 |Readonly<{type:'table';head:readonly (readonly Inline[])[];rows:readonly (readonly (readonly Inline[])[])[]}>
 |Readonly<{type:'rule'}>;
const DEPTH=8,COLUMNS=20,ADDRESS=2048,BRACKETS=32;

type Address=Readonly<{href:string;site:string}>;
// Only plain web and mail addresses. One that carries a user name or password can pass for another site.
// A mail link opens one plain address. Whatever follows a ? is left out, because it can add
// receivers that nobody sees, and so can a comma, a semicolon or a percent sign, which are refused.
export function safeAddress(value:string):Address|null{
 if(value.length>ADDRESS||/[\s\\{}<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))return null;
 const mail=/^mailto:([^@?#,;%/:]+)@([^@?#,;%/:]+)(?:[?#].*)?$/i.exec(value),authority=/^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
 if(!mail&&(!authority||authority.includes('@')))return null;
 try{
  const url=new URL(mail?'https://'+mail[2]!:value),site=mail?mail[1]!+'@'+url.host:url.host;
  return url.username||url.password?null:{href:mail?new URL('mailto:'+site).href:url.href,site};
 }catch{return null;}
}
// Nothing when the words already say where the link leads. Letters of other scripts can pass for
// Latin ones, so a site typed with them is shown beside the words, spelled as the browser reads it.
// Only the site part of the words counts, because anything can be typed after it.
const siteBeside=(words:string,{site}:Address)=>/^(?:https?:\/\/|mailto:)?([^/?#]*)/i.exec(words)![1]!.toLowerCase()===site.toLowerCase()?null:site;

const WORD=/[\p{L}\p{M}\p{N}]/u,OPENS_AFTER=/[\s([{"'“‘«<>\-–—:;,|*_~]/,CLOSES_BEFORE=/[\s)\]}"'”’»<>.,;:!?…\-–—|*_~]/;
const TOKEN=/\\[\\*_~`[\]#]|`+|\*+|_+|~+|!?\[|\]|<|https?:\/\/|www\.|mailto:/gi;
const BARE=/(?:[^\s<>"`\]]|\](?!\())+/y,ANGLED=/<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy;
const TITLE=/[ \t]+(?:"[^"\n]{0,300}"|'[^'\n]{0,300}')/y;
const matchAt=(pattern:RegExp,text:string,at:number)=>{pattern.lastIndex=at;return pattern.exec(text);};

// Stricter than Markdown, so that ordinary text keeps its look: a mark opens only before a
// word and closes only after one. Hence snake_case, 2*3*4, src/**/*.ts and __init__ stay as typed.
function flanks(text:string,at:number,end:number):Readonly<{opens:boolean;closes:boolean}>{
 const mark=text[at]!,size=end-at,before=text[at-1]??' ',after=text[end]??' ',next=text[end+1]??' ';
 const opens=!/\s/.test(after)&&OPENS_AFTER.test(before)&&!/[,;:!?)\]}–—]/.test(after)&&!(mark==='*'&&size===1&&/[./]/.test(after));
 const closes=!/[\s/\\([{“‘«]/.test(before)&&CLOSES_BEFORE.test(after)&&!(WORD.test(next)&&(after==='.'||mark==='_'&&!/\s/.test(after)));
 // Marks quoted on their own, as in "*", are both, and then neither.
 return {opens:opens&&!closes,closes:closes&&!opens};
}
// The address in [words](address), with an optional title. Brackets inside it must pair up. No real
// address nests them deeply or holds a <, so a text full of unfinished links is given up on early.
function destination(text:string,at:number):Readonly<{address:string;title:string;end:number}>|null{
 let end=at,depth=0;const angled=text[at]==='<',last=Math.min(text.length,at+ADDRESS);
 // Any character up to a space ends it. safeAddress refuses the rarer kinds of space.
 if(angled)end++;
 for(;end<last&&text.charCodeAt(end)>32;end++){const c=text[end];if(angled){if(c==='>')break;if(c==='<')return null;}else if(c==='('){if(++depth>BRACKETS)return null;}else if(c===')'&&depth--===0)break;}
 if(angled&&text[end]!=='>')return null;
 const address=text.slice(angled?at+1:at,end);if(angled)end++;
 const title=matchAt(TITLE,text,end)?.[0]??'';end+=title.length;
 return address&&text[end]===')'?{address,title,end:end+1}:null;
}
// A sentence's own punctuation is not part of the address in it.
function bareEnd(address:string):number{
 let end=address.length,round=0,square=0;
 for(const c of address){if(c==='(')round++;else if(c===')')round--;else if(c==='[')square++;else if(c===']')square--;}
 for(;end>0;end--){
  const c=address[end-1]!;
  if(c===')'&&round<0)round++;else if(c===']'&&square<0)square++;else if(!/[.,;:!?'’”*_~]/.test(c))break;
 }
 return end;
}
const joined=(nodes:readonly Inline[]):string=>nodes.map(node=>'text' in node?node.text:joined(node.children)).join('');
// A link cannot hold another link.
export const unlinked=(nodes:readonly Inline[]):Inline[]=>nodes.flatMap((node):Inline[]=>node.type==='link'?unlinked(node.children):'text' in node?[node]:[{...node,children:unlinked(node.children)}]);
function merged(nodes:readonly Inline[]):Inline[]{
 const out:Inline[]=[];
 for(const node of nodes){const last=out.at(-1);if(node.type==='text'&&last?.type==='text')out[out.length-1]={type:'text',text:last.text+node.text};else if(node.type!=='text'||node.text)out.push(node);}
 return out;
}
type Mark='strong'|'em'|'del';
const MARKS:Readonly<Record<string,readonly Mark[]>>={'*':['em'],'_':['em'],'**':['strong'],'__':['strong'],'***':['em','strong'],'___':['em','strong'],'~~':['del']};
function inline(text:string,strike=true):Inline[]{
 const out:{node:Inline;depth:number}[]=[],push=(node:Inline,depth=0)=>{out.push({node,depth});},say=(value:string)=>push({type:'text',text:value});
 // Marks and brackets still open, by kind, as places in `out`. Closing one drops all that opened inside it.
 const open=new Map<string,number[]>(),latest=(kind:string)=>open.get(kind)?.at(-1)??-1;
 const remember=(kind:string,value:string)=>{const places=open.get(kind);if(places)places.push(out.length);else open.set(kind,[out.length]);say(value);};
 const wrap=(place:number,make:(children:readonly Inline[])=>Inline)=>{
  const depth=1+Math.max(0,...levels(place));
  if(depth>DEPTH){open.clear();return false;}
  const children=out.splice(place).slice(1).map(({node})=>node);
  for(const places of open.values())while(places.length&&places.at(-1)!>=place)places.pop();
  push(make(merged(children)),depth);return true;
 };
 const levels=(place:number)=>[...new Set(out.slice(place+1).map(({depth})=>depth))];
 // Runs of back quotes by length, so that each is matched in one pass. An escaped quote shortens
 // its run, so a length met below may not be listed.
 const quotes=new Map<number,number[]>();for(const run of text.matchAll(/`+/g)){const size=run[0].length,places=quotes.get(size);if(places)places.push(run.index);else quotes.set(size,[run.index]);}
 for(const places of quotes.values())places.reverse();
 const escaped=new Set<string>();let at=0,lineEnd=-1;
 while(at<text.length){
  const found=matchAt(TOKEN,text,at);if(!found){say(text.slice(at));break;}
  const token=found[0],start=found.index,end=start+token.length,before=text[start-1]??' ',first=token[0]!;
  if(start>at)say(text.slice(at,start));
  at=end;
  if(first==='\\'){
   // Hidden only where it escapes a mark, as in \*this\*, and not in a path such as C:\*.txt.
   // An escaped bracket stays whole, because it is more often a pattern or a formula.
   const mark=token[1]!,hidden=/[*_~`#]/.test(mark)&&(/[\s([{"'“‘]/.test(before)||escaped.has(mark)&&CLOSES_BEFORE.test(text[end]??' '));
   if(hidden)escaped.add(mark);say(hidden?mark:token);continue;
  }
  if(first==='`'){
   const places=quotes.get(token.length)??[];while(places.length&&places.at(-1)!<=start)places.pop();
   if(lineEnd<start){lineEnd=text.indexOf('\n',start);if(lineEnd<0)lineEnd=text.length;}
   const close=places.at(-1);
   if(close===undefined||close>lineEnd){say(token);continue;}
   const inside=text.slice(end,close);push({type:'code',text:inside.startsWith(' ')&&inside.endsWith(' ')&&inside.trim()?inside.slice(1,-1):inside});at=close+token.length;continue;
  }
  if(first==='*'||first==='_'||first==='~'){
   const marks=MARKS[token],{opens,closes}=flanks(text,start,end);
   if(!marks||first==='~'&&!strike||!opens&&!closes){say(token);continue;}
   if(opens){
    // Python names such as __main__ are far more common here than bold typed with underscores.
    const name=token==='__'?matchAt(/[a-z\d]+(?:_[a-z\d]+)*__/y,text,end):null;
    if(name){say(token+name[0]);at=end+name[0].length;}else remember(token,token);
    continue;
   }
   const close=(kind:string)=>{const place=latest(kind);return place>=0&&wrap(place,children=>MARKS[kind]!.reduceRight<readonly Inline[]>((inner,type)=>[{type,children:inner}],children)[0]!);};
   // **bold *and italic*** closes two marks at once, the inner one first.
   const pair=token.length===3&&latest(token)<0?[first,first+first].sort((a,b)=>latest(b)-latest(a)):null;
   if(pair?latest(pair[0]!)<0||latest(pair[1]!)<0||!close(pair[0]!)||!close(pair[1]!):!close(token))say(token);
   continue;
  }
  if(first==='['||first==='!'){remember('[',token);continue;}
  if(first===']'){
   const place=latest('['),target=place>=0&&text[end]==='('?destination(text,end+1):null,address=target&&safeAddress(target.address);
   if(!target||!address){open.get('[')?.pop();say(token);continue;}
   const picture=joined([out[place]!.node])==='![';
   if(wrap(place,children=>{
    const words=unlinked(children),label=joined(words).trim(),named:readonly Inline[]=picture?[{type:'text',text:label?'Image: '+label:'Image'}]:label?words:[{type:'text',text:target.address}];
    return {type:'link',href:address.href,site:picture||label&&safeAddress(label)?.href!==address.href?address.site:siteBeside(label||target.address,address),children:named};
   // A quoted title is shown after the link, as typed.
   })){at=target.end;say(target.title);if(!picture)open.delete('[');}else say(token);
   continue;
  }
  if(first==='<'){
   const angled=matchAt(ANGLED,text,start),address=angled&&safeAddress(angled[1]!);
   if(angled&&address){push({type:'link',href:address.href,site:siteBeside(angled[1]!,address),children:[{type:'text',text:angled[1]!}]});at=start+angled[0].length;}else say(token);
   continue;
  }
  const typed=matchAt(BARE,text,start)?.[0]??token,shown=typed.slice(0,bareEnd(typed)),www=/^www\./i.test(token);
  const address=WORD.test(before)||www&&!/^www\.[^./?#]+\.[^./?#]/i.test(shown)?null:safeAddress(www?'https://'+shown:shown);
  if(address){push({type:'link',href:address.href,site:siteBeside(shown,address),children:[{type:'text',text:shown}]});at=start+shown.length;}
  else{const kept=shown.length>token.length?shown:token;say(kept);at=start+kept.length;}
 }
 return merged(out.map(({node})=>node));
}

const FENCE=/^ {0,3}(`{3,}|~{3,})([^`~]*)$/,HEADING=/^ {0,3}(#{1,6})[ \t]+(?=\S)/,QUOTE=/^ {0,3}>(?=[ \t>]|$)/,ITEM=/^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(?=\S)/;
const blank=(line:string)=>line.trim()==='',isRule=(line:string)=>/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]+/g,''));
// Tabs count to the next fourth column.
function width(text:string):number{let columns=0;for(const c of text)columns+=c==='\t'?4-columns%4:1;return columns;}
const indent=(line:string)=>width(/^[ \t]*/.exec(line)![0]);
function outdent(line:string,columns:number):string{
 let at=0,passed=0;while(passed<columns&&(line[at]===' '||line[at]==='\t')){passed+=line[at]==='\t'?4-passed%4:1;at++;}
 return ' '.repeat(Math.max(0,passed-columns))+line.slice(at);
}
const split=(line:string)=>line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'').split(/(?<!\\)\|/);
const cell=(typed:string)=>typed.trim().replaceAll('\\|','|'),cells=(line:string)=>split(line).map(cell);
// Browsers are slow to lay out a row of thousands of cells, so whatever follows COLUMNS of them is one more, as typed.
function tableRow(line:string):Inline[][]{
 const typed=split(line),rest=typed.splice(COLUMNS).join('|').trim(),row=typed.map(text=>inline(cell(text)));
 return rest?[...row,[{type:'text',text:rest}]]:row;
}
function tableHead(line:string,below:string|undefined):readonly string[]|null{
 if(!line.includes('|')||!below?.includes('|'))return null;
 const head=cells(line),marks=cells(below);
 return head.length<=COLUMNS&&head.length===marks.length&&marks.every(mark=>/^:?-+:?$/.test(mark))?head:null;
}
function blocks(lines:readonly string[],depth:number):Block[]{
 const out:Block[]=[];let words:string[]=[],at=0;
 const flush=()=>{if(words.length)out.push({type:'paragraph',children:inline(words.join('\n'))});words=[];};
 const add=(block:Block)=>{flush();out.push(block);};
 while(at<lines.length){
  const line=lines[at]!;
  if(blank(line)){flush();at++;continue;}
  const opening=FENCE.exec(line),fence=opening?.[1];
  if(fence){
   const from=++at,inset=indent(line),ends=(text:string)=>{const mark=text.trim();return mark.length>=fence.length&&indent(text)<4&&mark===fence[0]!.repeat(mark.length);};
   while(at<lines.length&&!ends(lines[at]!))at++;
   add({type:'code',info:opening![2]!.trim(),text:lines.slice(from,at).map(text=>outdent(text,inset)).join('\n')});at++;continue;
  }
  const heading=HEADING.exec(line);
  if(heading){add({type:'heading',level:heading[1]!.length,children:inline(line.slice(heading[0].length).trimEnd().replace(/(?<=[ \t])#+$/,'').trimEnd())});at++;continue;}
  if(isRule(line)){add({type:'rule'});at++;continue;}
  const head=tableHead(line,lines[at+1]);
  if(head){
   const rows:Inline[][][]=[];at+=2;
   while(at<lines.length&&lines[at]!.includes('|'))rows.push(tableRow(lines[at++]!));
   add({type:'table',head:head.map(text=>inline(text)),rows});continue;
  }
  if(depth<DEPTH&&QUOTE.test(line)){
   const inside:string[]=[];while(at<lines.length&&QUOTE.test(lines[at]!))inside.push(lines[at++]!.replace(/^ {0,3}> ?/,''));
   add({type:'quote',children:blocks(inside,depth+1)});continue;
  }
  const item=depth<DEPTH?ITEM.exec(line):null;
  // A sentence that wraps onto a number, such as a year, is not a list.
  if(item&&(!words.length||!/\d/.test(item[2]!)||parseInt(item[2]!,10)===1)){flush();at=list(lines,at,depth,out);continue;}
  words.push(line);at++;
 }
 flush();return out;
}
// Lines set in by two or more columns belong to the item above them.
function list(lines:readonly string[],from:number,depth:number,out:Block[]):number{
 const items:ListItem[]=[],start=ITEM.exec(lines[from]!)!,base=width(start[1]!),ordered=/\d/.test(start[2]!);
 let at=from,typed=NaN,number=0;
 for(;;){
  const line=lines[at],item=line===undefined||isRule(line)?null:ITEM.exec(line);
  if(!item||/\d/.test(item[2]!)!==ordered||width(item[1]!)>=base+2)break;
  const inside=[line!.slice(item[0].length)],own=Math.min(width(item[0]),width(item[1]!)+item[2]!.length+4);
  let next=++at;
  for(;next<lines.length;next++){
   if(blank(lines[next]!))continue;
   if(indent(lines[next]!)<base+2)break;
   while(at<=next)inside.push(outdent(lines[at++]!,own));
  }
  // Numbers stay as typed. Only a repeated one, the usual shorthand, counts on.
  const now=parseInt(item[2]!,10);number=now===typed?number+1:now;typed=now;
  items.push({number:ordered?number:0,children:blocks(inside,depth+1)});
  if(next<lines.length&&ITEM.test(lines[next]!))at=next;else break;
 }
 out.push({type:'list',ordered,items});return at;
}
export const parseText=(text:string):readonly Block[]=>blocks(text.split(/\r\n?|\n/),0);
// Task, goal and milestone titles: one line, without struck-out text, which would look like a finished task.
export const parseTitle=(text:string):readonly Inline[]=>inline(text,false);

function lines(content:readonly Block[]):string[]{
 return content.flatMap((block):string[]=>{
  if(block.type==='rule')return [];
  if(block.type==='code')return [...(block.info?[block.info]:[]),...block.text.split('\n')];
  if(block.type==='quote')return lines(block.children);
  if(block.type==='table')return [block.head,...block.rows].map(row=>row.map(joined).join(' | '));
  if(block.type==='list')return block.items.flatMap(({number,children})=>lines(children).map((line,index)=>index?'  '+line:(block.ordered?number+'. ':'- ')+line));
  return joined(block.children).split('\n');
 });
}
// A fault in the reader must not blank a page, so everything that shows text falls back to it as typed.
export function orTyped<T>(read:()=>T,typed:T):T{try{return read();}catch{return typed;}}
// The same words without the marks, for places too small for formatting. For showing only:
// never use them where text is saved or sent.
export const plainText=(text:string):string=>orTyped(()=>lines(parseText(text)).join('\n'),text);
export const plainTitle=(text:string):string=>orTyped(()=>joined(parseTitle(text)).trim()||text,text);
