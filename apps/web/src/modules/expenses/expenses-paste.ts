import type {ExpenseCategory} from '../../../../../packages/shared-core/expenses';
import {combineClock} from '../../core/clock-time';
import {CELLS,COLUMN_NAMES,COLUMNS,isDate,METHODS,TYPES,unknownText,withCell,type Cell,type Column,type RowText} from './expenses-model';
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
const HEADINGS:ReadonlyMap<string,Column>=new Map(Object.entries<Column>({...Object.fromEntries(COLUMNS.map(column=>[plain(COLUMN_NAMES[column]),column])),'amount (₹)':'amount','spend type':'type',place:'place',shop:'place','paid to':'place','date and time':'date','date & time':'date',method:'method',notes:'note'}));
export type Pasted=Readonly<{rows:readonly RowText[]}>|Readonly<{problem:string}>;
// from: the cell it was pasted into. The cells go to the right from there, as in a spreadsheet, unless the first
// row names the columns. The time may have a column of its own after the date. empty: what each row holds before the cells are put into it.
export function readPaste(text:string,from:Cell,empty:RowText,categories:readonly ExpenseCategory[]):Pasted{
 const cells=readCells(text),headings=cells[0]?.map(cell=>HEADINGS.get(plain(cell))),titled=headings!==undefined&&headings.every(Boolean)&&new Set(headings).size===headings.length;
 const columns=titled?headings as readonly Column[]:from==='date'&&cells.some(row=>likeTime(row[1]))?COLUMNS:CELLS.slice(CELLS.indexOf(from)),lines=titled?cells.slice(1):cells;
 if(!lines.length)return {problem:'There is nothing to paste.'};
 const width=Math.max(...lines.map(row=>row.reduce((last,cell,i)=>cell?i+1:last,0)));
 if(width>columns.length)return {problem:'Nothing was pasted: '+width+' columns don’t fit here. The order is '+CELLS.map(column=>COLUMN_NAMES[column]).join(', ')+', and a time can follow the date. Paste into the Date cell to fill them all.'};
 const at=columns.indexOf('date'),timeAt=columns.indexOf('time'),when=lines.map(row=>dateAndTime(row[at]??'')),dayFirst=!when.some(([day])=>monthFirst(day));
 // Excel gives a day without a time as midnight. In the date cell that is no time, so it doesn't show the 24-hour clock either.
 const isNoTime=(clock:string)=>readTime(clock)==='00:00',wholeDay=lines.some((row,i)=>WHOLE_DAY.test(when[i]![1])&&!isNoTime(when[i]![1])||WHOLE_DAY.test(row[timeAt]??''));
 const read:Readonly<Record<Column,(typed:string)=>string>>={
  date:typed=>readDate(typed,dayFirst)??unknownText(typed),time:typed=>readTime(typed,wholeDay)??unknownText(typed),amount:typed=>typed,
  place:typed=>typed.replace(/\s+/g,' '),
  category:typed=>categories.find(({name})=>plain(name)===plain(typed))?.id??unknownText(typed),
  type:typed=>called({...TYPES},typed)??(plain(typed)==='savings'?'saving':unknownText(typed)),
  method:typed=>called({...METHODS},typed)??(plain(typed)==='bank'?'bank':unknownText(typed)),
  note:typed=>typed.replace(/\s+/g,' ')
 };
 let date=empty.date;
 return {rows:lines.map((row,line)=>{
  // A date that is left out is the one of the row above, as in a row that is typed.
  const [day,clock]=when[line]!,found=columns.reduce<RowText>((text,column,i)=>{const cell=i===at?day:row[i];return cell?withCell(text,column,read[column](cell),categories):text;},{...empty,date});
  const time=clock&&read.time(clock);date=found.date;if(!time||isNoTime(clock))return found;
  // Two different times for one expense: a person decides.
  return {...found,time:timeAt>=0&&row[timeAt]&&found.time!==time?unknownText(row[timeAt]):time};
 })};
}
