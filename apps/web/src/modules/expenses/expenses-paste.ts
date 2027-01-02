import {ME,START_LISTS} from '../../../../../packages/shared-core/expenses';
import {combineClock} from '../../core/clock-time';
import {CELLS,COLUMN_NAMES,COLUMNS,entryNamed,isDate,isPlainQuantity,readAmount,TYPES,unknownText,withCell,type Cell,type Column,type Owned,type RowText} from './expenses-model';
// Rows copied from Excel or Google Sheets arrive as text: a tab between cells and a line for each row. A cell
// with a tab, a line break or a quotation mark in it is put in quotation marks. In "Milk or 12" pan the mark is
// ordinary text: only a closing one right before a tab, a line break or the end makes a quoted cell. A tab always
// ends the cell, or a note that starts with a mark would take in the rows up to the next note that ends in one.
function quotedEnd(source:string,from:number):number|null{
 const tab=source.indexOf('\t',from);
 for(let i=source.indexOf('"',from+1);i>0;i=source.indexOf('"',i+1)){
  if(source[i+1]==='"')i++;else return (tab<0||i<tab)&&(i+1===source.length||/[\t\n]/.test(source[i+1]!))?i:null;
 }
 return null;
}
export function readCells(text:string):readonly (readonly string[])[]{
 const rows:string[][]=[[]];let cell='',start=true;
 const end=()=>{rows.at(-1)!.push(cell.trim());cell='';start=true;};
 const source=text.replace(/\r\n?/g,'\n');
 for(let i=0;i<source.length;i++){
  const c=source[i]!;
  const close=c==='"'&&start?quotedEnd(source,i):null;
  if(close!==null){cell=source.slice(i+1,close).replaceAll('""','"');i=close;start=false;}
  else if(c==='\t')end();
  else if(c==='\n'){end();rows.push([]);}
  else{cell+=c;start=false;}
 }
 end();
 return rows.filter(row=>row.some(Boolean));
}
// One cell is ordinary text and is left to the browser.
export const isTable=(text:string)=>/[\t\n\r]/.test(text.replace(/[\r\n]+$/,''));
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],FULL=['january','february','march','april','may','june','july','august','september','october','november','december'];
const monthIn=(word:string)=>{const at=word.toLowerCase();return at==='sept'?9:(MONTHS.indexOf(at)+1)||(FULL.indexOf(at)+1)||null;};
const made=(year:string,month:number,day:string)=>{const date=(year.length===2?'20'+year:year)+'-'+String(month).padStart(2,'0')+'-'+day.padStart(2,'0');return isDate(date)?date:null;};
const NUMBERS=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
const withoutWeekday=(typed:string)=>typed.trim().replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i,'');
// Numbers are read with the day first, as in India. dayFirst is false for a list with a date that only works
// with the month first: then 03/04 could mean either, and no date made of numbers is taken.
export function readDate(typed:string,dayFirst=true):string|null{
 const text=withoutWeekday(typed);if(isDate(text))return text;
 const numbers=NUMBERS.exec(text);if(numbers)return dayFirst?made(numbers[3]!,Number(numbers[2]),numbers[1]!):null;
 const day=/^(\d{1,2})[\s-]+([a-z]+)\.?,?[\s-]+(\d{2}|\d{4})$/i.exec(text),word=/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(text);
 const month=monthIn(day?.[2]??word?.[1]??'');
 return month===null?null:day?made(day[3]!,month,day[1]!):made(word![3]!,month,word![2]!);
}
const monthFirst=(typed:string)=>{const m=NUMBERS.exec(withoutWeekday(typed));return m!==null&&Number(m[2])>12&&Number(m[1])<=12;};
// A time is read only when it says which half of the day it is in: with am or pm, or on the 24-hour clock, as 15:07 and
// 09:30 are. 9:30 alone could be either, unless another time in the list shows the 24-hour clock. 0.25 can be a time in
// Excel, so a full stop needs am or pm. Seconds are left out.
const CLOCK=/^(\d{1,2})(?:([:.])(\d{2})(?::\d{2})?)?\s*(?:([ap])\.?\s?m\.?)?$/i,WHOLE_DAY=/^(?:0\d?|1[3-9]|2[0-3]):\d{2}(?::\d{2})?$/;
export function readTime(typed:string,wholeDay=false):string|null{
 const text=typed.trim(),m=CLOCK.exec(text);if(!m)return null;
 const hour=m[1]!.padStart(2,'0'),minute=m[3]??'00';
 if(m[4])return combineClock(hour,minute,m[4].toLowerCase()==='a'?'AM':'PM');
 return m[2]===':'&&(wholeDay||WHOLE_DAY.test(text))&&Number(hour)<24&&Number(minute)<60?hour+':'+minute:null;
}
// No amount is written like this.
const likeTime=(typed='')=>{const m=CLOCK.exec(typed);return m!==null&&(m[2]===':'||m[4]!==undefined);};
// The date and the time of one cell, such as 17/01/2027 15:07.
function dateAndTime(typed:string):readonly [date:string,time:string]{
 const m=/^(.*\d)(?:,\s*|\s+|T)(\d{1,2}(?:[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?|\s*[ap]\.?\s?m\.?))$/i.exec(typed);
 return m?[m[1]!,m[2]!]:[typed,''];
}
const plain=(text:string)=>text.toLocaleLowerCase('en').replace(/\s+/g,' ').trim();
const called=(map:Readonly<Record<string,string>>,typed:string)=>Object.keys(map).find(key=>plain(map[key]!)===plain(typed))??null;
// Other ways to write a method that is there from the start. They hold as long as the owner has not renamed it.
const SPELLINGS:Readonly<Record<string,string>>={gpay:'upi','g pay':'upi','google pay':'upi',phonepe:'upi','phone pe':'upi',bhim:'upi','bhim upi':'upi',card:'card',credit:'card',cc:'card',creditcard:'card',sodexo:'pluxee','pluxee card':'pluxee',metro:'metro','metro smart card':'metro',metrocard:'metro',bank:'bank',netbanking:'bank','net banking':'bank',neft:'bank',imps:'bank',rtgs:'bank'};
function methodId({lists:{methods}}:Owned,typed:string):string|undefined{
 const named=entryNamed(methods,typed);if(named)return named.id;
 const id=SPELLINGS[plain(typed).replace(/\.$/,'')],is=(list:typeof methods)=>list.find(e=>e.id===id)?.name;
 return id!==undefined&&is(methods)===is(START_LISTS.methods)?id:undefined;
}
const payerId=({lists:{payers}}:Owned,typed:string)=>entryNamed(payers,typed)?.id??(['me','myself','self','i'].includes(plain(typed))?ME:undefined);
const HEADINGS:ReadonlyMap<string,Column>=new Map(Object.entries<Column>({...Object.fromEntries(COLUMNS.map(column=>[plain(COLUMN_NAMES[column]),column])),'amount (₹)':'amount','spend type':'type',place:'place',shop:'place','paid to':'place','date and time':'date','date & time':'date',method:'method',mode:'method','payment mode':'method','payment method':'method','mode of payment':'method',payer:'payer',item:'what',description:'what',particulars:'what',for:'what',qty:'quantity',notes:'note'}));
const isDay=(typed:string)=>NUMBERS.test(withoutWeekday(typed))||readDate(dateAndTime(typed)[0])!==null,isValue=(typed:string)=>isDay(typed)||likeTime(typed)||readAmount(typed)!==null;
// Whether the first row names the columns: each cell is a heading, or two are and none holds a date, a time or an amount,
// or one is and stands over something that belongs in its column, such as "Amount" over 60.
function isHeadings([first=[],...rows]:readonly (readonly string[])[],owned:Owned):boolean{
 const known=first.map(cell=>HEADINGS.get(plain(cell))),fits:Readonly<Partial<Record<Column,(typed:string)=>boolean>>>={date:isDay,time:likeTime,amount:typed=>readAmount(typed)!==null,quantity:isPlainQuantity,category:typed=>entryNamed(owned.categories,typed)!==undefined,type:typed=>called({...TYPES},typed)!==null,method:typed=>methodId(owned,typed)!==undefined,payer:typed=>payerId(owned,typed)!==undefined};
 return known.every(Boolean)||known.filter(Boolean).length>1&&!first.some(isValue)||known.some((column,i)=>column!==undefined&&rows.some(row=>fits[column]?.(row[i]??'')));
}
type Sheet=Readonly<{columns:readonly Column[];lines:readonly (readonly string[])[];noted:readonly string[]}>;
// The cells under their headings. Text under a heading that is not known, or under a second one for the same column, goes to
// the note when no column is one. Anything else that has no place is named, and then nothing is pasted.
// A column of units is joined to the quantity, unless the cell there has its own, as in "2 kg".
function underHeadings([first=[],...rows]:readonly (readonly string[])[]):Sheet|Readonly<{problem:string}>{
 const columns:Column[]=[],from:number[]=[],rest:number[]=[],units=first.some((cell,i)=>HEADINGS.get(plain(cell))==='quantity'&&rows.some(row=>row[i]))?first.findIndex(cell=>['unit','units'].includes(plain(cell))):-1,name=(i:number)=>first[i]?'“'+first[i]+'”':'column '+(i+1)+', which has no heading';
 for(let i=0;i<Math.max(first.length,...rows.map(row=>row.length));i++){
  if(i===units||!rows.some(row=>row[i]))continue;
  const column=HEADINGS.get(plain(first[i]??''));if(column&&!columns.includes(column)){columns.push(column);from.push(i);}else rest.push(i);
 }
 const lines=rows.map(row=>from.map((i,at)=>columns[at]==='quantity'&&/^[\d.,]*$/.test(row[i]??'')?[row[i],row[units]].filter(Boolean).join(' '):row[i]??''));if(!rest.length)return {columns,lines,noted:[]};
 const wrong=rest.find(i=>{const column=HEADINGS.get(plain(first[i]??''));return columns.includes('note')||column!==undefined&&column!=='what'&&column!=='place'||rows.every(row=>!row[i]||isValue(row[i]));});
 if(wrong!==undefined){const column=HEADINGS.get(plain(first[wrong]??''));return {problem:'Nothing was pasted: '+(column?name(wrong)+' is a second column for '+COLUMN_NAMES[column]:'there is no place for '+name(wrong))+'. Leave it out or change its heading. Known are '+COLUMNS.map(x=>COLUMN_NAMES[x]).join(', ')+'.'};}
 return {columns:[...columns,'note'],lines:lines.map((line,row)=>[...line,rest.map(i=>rows[row]![i]??'').filter(Boolean).join(', ')]),noted:rest.map(name)};
}
// unsaid: how many rows did not say how or by whom they were paid. noted: the headings of what went to the note.
export type Pasted=Readonly<{rows:readonly RowText[];unsaid:Readonly<{method:number;payer:number}>;noted:readonly string[]}>|Readonly<{problem:string}>;
// Without headings the cells go by the order of the table. Lists from before there was a quantity leave it out, so it takes
// part only when what stands in its place is one in every row, or when the paste starts there.
function inOrder(from:Cell,shown:readonly Cell[],cells:readonly (readonly string[])[]):readonly Column[]{
 const columns:readonly Column[]=from==='date'&&cells.some(row=>likeTime(row[1]))?COLUMNS.filter(column=>column==='time'||shown.includes(column)):shown.slice(shown.indexOf(from));
 const at=columns.indexOf('quantity'),there=cells.map(row=>row[at]).filter(Boolean);
 return at<1||there.length&&there.every(typed=>isPlainQuantity(typed!))?columns:columns.filter(column=>column!=='quantity');
}
// shown: the columns that the table shows. from: the cell it was pasted into. The cells go to the right from there, as in a spreadsheet, unless the first
// row names the columns. The time may have a column of its own after the date. empty: what each row holds before the cells are put into it.
export function readPaste(text:string,from:Cell,empty:RowText,owned:Owned,shown:readonly Cell[]=CELLS):Pasted{
 const {categories}=owned;
 const cells=readCells(text),sheet:Sheet|Readonly<{problem:string}>=isHeadings(cells,owned)?underHeadings(cells):{columns:inOrder(from,shown,cells),lines:cells,noted:[]};
 if('problem' in sheet)return sheet;
 const {columns,lines,noted}=sheet;
 if(!lines.length)return {problem:'There is nothing to paste.'};
 const width=Math.max(...lines.map(row=>row.reduce((last,cell,i)=>cell?i+1:last,0)));
 if(width>columns.length)return {problem:'Nothing was pasted: '+width+' columns don’t fit here. The order is '+shown.filter(column=>column!=='quantity').map(column=>COLUMN_NAMES[column]).join(', ')+'. A time can follow the date, and a quantity what it was. Paste into the Date cell to fill them all.'};
 const at=columns.indexOf('date'),timeAt=columns.indexOf('time'),when=lines.map(row=>dateAndTime(row[at]??'')),dayFirst=!when.some(([day])=>monthFirst(day));
 // Excel gives a day without a time as midnight. In the date cell that is no time, so it doesn't show the 24-hour clock either.
 const isNoTime=(clock:string)=>readTime(clock)==='00:00',wholeDay=lines.some((row,i)=>WHOLE_DAY.test(when[i]![1])&&!isNoTime(when[i]![1])||WHOLE_DAY.test(row[timeAt]??''));
 const read:Readonly<Record<Column,(typed:string)=>string>>={
  date:typed=>readDate(typed,dayFirst)??unknownText(typed),time:typed=>readTime(typed,wholeDay)??unknownText(typed),amount:typed=>typed,
  what:typed=>typed.replace(/\s+/g,' '),quantity:typed=>typed.replace(/\s+/g,' '),place:typed=>typed.replace(/\s+/g,' '),
  category:typed=>categories.find(({name})=>plain(name)===plain(typed))?.id??unknownText(typed),
  type:typed=>called({...TYPES},typed)??(plain(typed)==='savings'?'saving':unknownText(typed)),
  method:typed=>methodId(owned,typed)??unknownText(typed),payer:typed=>payerId(owned,typed)??unknownText(typed),
  note:typed=>typed.replace(/\s+/g,' ')
 };
 const unsaid=(column:Column)=>lines.filter(row=>!row[columns.indexOf(column)]).length;
 let date=empty.date;
 return {noted,unsaid:{method:unsaid('method'),payer:unsaid('payer')},rows:lines.map((row,line)=>{
  // A date that is left out is the one of the row above, as in a row that is typed.
  const [day,clock]=when[line]!,found=columns.reduce<RowText>((text,column,i)=>{const cell=i===at?day:row[i];return cell?withCell(text,column,read[column](cell),categories):text;},{...empty,date});
  const time=clock&&read.time(clock);date=found.date;if(!time||isNoTime(clock))return found;
  // Two different times for one expense: a person decides.
  return {...found,time:timeAt>=0&&row[timeAt]&&found.time!==time?unknownText(row[timeAt]):time};
 })};
}
