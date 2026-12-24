// Reads a Pacer export inside the browser. No network, storage or logging.
// Pacer's real column layout has not been confirmed, so the file's shape is read
// tolerantly and nothing is assumed about meaning: the owner chooses each column,
// the date order, the weight unit and how several step rows for a day combine.
// Error messages give a line number and never repeat anything from the file.
import {date,validValue} from '../../../../api/src/modules/health/domain';
import {MAX_IMPORT_MONTHS,MAX_IMPORT_ROWS,monthOf,validPressure,validReading,type ImportRow,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
export type DateFormat='ISO'|'DMY'|'MDY';
export type WeightUnit='kg'|'lb'|'g';
export type StepsRule='SUM'|'MAX';
export type PacerMapping=Readonly<{dateColumn:number;stepsColumn:number|null;weightColumn:number|null;fbsColumn?:number|null;ppColumn?:number|null;rbsColumn?:number|null;systolicColumn?:number|null;diastolicColumn?:number|null;dateFormat:DateFormat;weightUnit:WeightUnit;today:string;stepsRule?:StepsRule|null}>;
export type PacerIssue=Readonly<{line:number;code:'INVALID_DATE'|'FUTURE_DATE'|'INVALID_STEPS'|'INVALID_WEIGHT'|'INVALID_FBS'|'INVALID_PP'|'INVALID_RBS'|'INVALID_PRESSURE'|'EMPTY'|'REPEATED'|'CONFLICT'|'UNEVEN'|'DAY_LEFT_OUT'|'TOTAL_TOO_HIGH'}>;
export type CsvRecord=Readonly<{line:number;cells:readonly string[]}>;
// Heading is the position in records of the row that looks like the column names.
export type CsvFile=Readonly<{records:readonly CsvRecord[];heading:number}>;
export type CsvTable=Readonly<{header:readonly string[];rows:readonly (CsvRecord&Readonly<{uneven:boolean}>)[]}>;
export const MAX_CSV_BYTES=5*1024*1024,MAX_CSV_ROWS=50000,MAX_CSV_COLUMNS=64,MAX_CELL=4096;
export class CsvError extends Error{}
const at=(line:number,what:string)=>new CsvError('Line '+line+': '+what);
const filled=(cell:string)=>cell.trim()!=='';
function decode(bytes:Uint8Array):string{
 if(bytes.length===0)throw new CsvError('The file is empty.');
 if(bytes.length>MAX_CSV_BYTES)throw new CsvError('The file is larger than 5 MB.');
 if(bytes[0]===0xff&&bytes[1]===0xfe||bytes[0]===0xfe&&bytes[1]===0xff)throw new CsvError('The file is saved as UTF-16. Save it as UTF-8 CSV and choose it again.');
 const utf8=new TextDecoder('utf-8',{fatal:true});let s:string;
 try{s=utf8.decode(bytes);}catch{
  // A line break is never part of a longer UTF-8 character, so lines can be tried one by one.
  for(let start=0,line=1;start<bytes.length;line++){
   const end=bytes.indexOf(10,start),next=end<0?bytes.length:end+1;
   try{utf8.decode(bytes.subarray(start,next));}catch{throw at(line,'the text is not UTF-8. Save the file as UTF-8 CSV and choose it again.');}
   start=next;
  }
  throw new CsvError('The file is not UTF-8 text.');
 }
 const nul=s.indexOf('\0');if(nul>=0)throw at(s.slice(0,nul).split('\n').length,'the file is not plain text.');
 return s;
}
// The separator that splits the most lines into the same number of columns.
// Commas are tried last because they also appear inside values.
function delimiterOf(s:string):string{
 const lines=s.split(/\r\n?|\n/,200).map(line=>line.replace(/"[^"]*"/g,''));let best=',',bestLines=0,bestWidth=0;
 for(const delimiter of ['\t',';',',']){
  const tally=new Map<number,number>();
  for(const line of lines){const parts=line.split(delimiter);while(parts.length&&!filled(parts.at(-1)!))parts.pop();if(parts.length>1)tally.set(parts.length,(tally.get(parts.length)??0)+1);}
  for(const [width,n] of tally)if(n>bestLines||n===bestLines&&width>bestWidth){best=delimiter;bestLines=n;bestWidth=width;}
 }
 return best;
}
// Standard quoting. Blank lines are skipped, and a quote inside an unquoted value is ordinary text.
function readRecords(s:string,delimiter:string):CsvRecord[]{
 const records:CsvRecord[]=[];let row:string[]=[],field='',state:'start'|'plain'|'quoted'|'closed'='start',line=1,first=1,quoteLine=1;
 const pushField=()=>{if(row.length>=MAX_CSV_COLUMNS)throw at(first,'more than '+MAX_CSV_COLUMNS+' columns.');row.push(field);field='';state='start';};
 const pushRow=()=>{pushField();if(row.some(filled)){if(records.length>MAX_CSV_ROWS)throw at(first,'the file has more than '+MAX_CSV_ROWS.toLocaleString('en-GB')+' rows.');records.push(Object.freeze({line:first,cells:Object.freeze(row)}));}row=[];};
 for(let i=0;i<s.length;i++){
  const c=s[i]!,newline=c==='\n'||c==='\r'&&s[i+1]!=='\n';
  if(state==='quoted'){if(c!=='"'){field+=c;if(newline)line++;}else if(s[i+1]==='"'){field+='"';i++;}else state='closed';}
  else if(c===delimiter)pushField();
  else if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;pushRow();first=++line;}
  else if(state==='closed'){if(c!==' ')throw at(line,'there is text straight after a closing quote.');}
  else if(c==='"'&&!filled(field)){field='';state='quoted';quoteLine=line;}
  else{field+=c;state='plain';}
  if(field.length>MAX_CELL)throw at(state==='quoted'?quoteLine:line,'a value is longer than '+MAX_CELL+' characters. Check for a quote that is never closed.');
 }
 if((state as string)==='quoted')throw at(quoteLine,'a quote is opened and never closed.');
 if(row.length||(state as string)!=='start')pushRow();
 return records;
}
// Exports may put title or summary lines first. The heading is the last row without
// a date that sits above the first full-width row with one.
function headingOf(records:readonly CsvRecord[]):number{
 const width=(r:CsvRecord)=>r.cells.reduce((n,cell,i)=>filled(cell)?i+1:n,0),wide=(r:CsvRecord)=>r.cells.filter(filled).length>1;
 // Title lines are few, so only the start of the file is searched for dated rows.
 const head=records.slice(0,HEADING_SCAN);
 const dated=head.map(r=>r.cells.some(cell=>(['ISO','DMY','MDY'] as const).some(f=>readDate(cell.trim(),f)!==null)));
 const tally=new Map<number,number>();head.forEach((r,i)=>{if(dated[i])tally.set(width(r),(tally.get(width(r))??0)+1);});
 const usual=[...tally].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0]?.[0]??0;
 let candidate=-1;
 for(const [i,r] of head.entries()){
  if(!dated[i]){if(wide(r))candidate=i;}
  else if(candidate>=0&&width(r)>=usual)return candidate;
 }
 return records.findIndex(wide);
}
export function readCsv(bytes:Uint8Array):CsvFile{
 const s=decode(bytes),records=readRecords(s,delimiterOf(s)),heading=headingOf(records);
 if(heading<0)throw new CsvError('No heading row was found. The file needs at least two columns separated by commas, semicolons or tabs.');
 return Object.freeze({records:Object.freeze(records),heading});
}
export function csvTable(file:CsvFile,heading=file.heading):CsvTable{
 const head=file.records[heading];if(!head)throw new CsvError('That heading row is not in the file.');
 const names=head.cells.map(cell=>cell.replace(/[\u0000-\u001f\u007f]+/g,' ').trim()),lastNamed=names.reduce((n,name,i)=>name?i:n,-1);
 // A long row with data past the last heading has probably shifted, for example an
 // unquoted 1,000, so it is marked and never read.
 const data=file.records.slice(heading+1).map(r=>({line:r.line,cells:names.map((_,i)=>r.cells[i]??''),uneven:r.cells.length>names.length&&r.cells.some((cell,i)=>i>lastNamed&&filled(cell))}));
 if(!data.length)throw at(head.line,'there are no rows below this heading row.');
 const kept=names.map((_,i)=>i).filter(i=>names[i]||data.some(r=>!r.uneven&&filled(r.cells[i]!)));
 if(kept.length<2)throw at(head.line,'fewer than two columns have anything in them.');
 const repeated=(name:string)=>names.filter(x=>x.toLowerCase()===name.toLowerCase()).length>1;
 const header=kept.map(i=>{const name=names[i]!;return !name?'Column '+(i+1)+' (no heading)':repeated(name)?name+' (column '+(i+1)+')':name;});
 return Object.freeze({header:Object.freeze(header),rows:Object.freeze(data.map(r=>Object.freeze({line:r.line,cells:Object.freeze(kept.map(i=>r.cells[i]!)),uneven:r.uneven})))});
}
const MAX_DATE=64,HEADING_SCAN=1000;
const MONTH_NAMES=['january','february','march','april','may','june','july','august','september','october','november','december'];
const monthNumber=(name:string)=>{const lower=name.toLowerCase(),i=MONTH_NAMES.findIndex(m=>m.startsWith(lower==='sept'?'sep':lower));return i<0?'':String(i+1);};
const WEEKDAY=/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? +/i;
const TIME=/(?:,? +|T)\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?: ?[AaPp]\.?[Mm]\.?)?(?: ?(?:Z|(?:GMT|UTC)?[+-]\d{1,2}:?\d{2}|GMT|UTC|IST))?$/;
// The day is taken as written, with no time zone conversion. A month written as a
// word cannot be mistaken, so it is accepted whichever order was chosen.
function readDate(raw:string,format:DateFormat):string|null{
 // No date is this long, and the time pattern slows badly on long runs of spaces.
 if(raw.length>MAX_DATE)return null;
 const text=raw.replace(WEEKDAY,'').replace(TIME,'');let y='',m='',d='',x:RegExpExecArray|null;
 if(x=/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4}|\d{2})$/.exec(text))[,d='',m='',y='']=x,m=monthNumber(m);
 else if(x=/^([A-Za-z]{3,9})\.?[ -](\d{1,2}),?[ -](\d{4})$/.exec(text))[,m='',d='',y='']=x,m=monthNumber(m);
 else if(format==='ISO'){if(x=/^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})$/.exec(text))[,y='',,m='',d='']=x;else if(x=/^(\d{4})(\d{2})(\d{2})$/.exec(text))[,y='',m='',d='']=x;}
 else if(x=/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(text)){const [,a='',,b='',year='']=x;y=year;[d,m]=format==='DMY'?[a,b]:[b,a];}
 const result=(y.length===2?'20'+y:y)+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
 return date(result)?result:null;
}
function readValue(raw:string,metric:WellnessMetric,unit:WeightUnit):number|null{
 // Sugar and pressure are whole numbers, which a spreadsheet may write as 92.0.
 if(metric!=='weightG'&&metric!=='steps'){const whole=/^(\d{1,4})(?:\.0+)?$/.exec(raw);return whole&&validReading(metric,Number(whole[1]))?Number(whole[1]):null;}
 // A comma before one or two digits can only be a decimal comma.
 const text=metric==='steps'?raw:raw.replace(/^(\d+),(\d{1,2})$/,'$1.$2');
 if(!(metric==='steps'?/^\d{1,7}$/:/^\d{1,7}(?:\.\d{1,6})?$/).test(text))return null;
 const value=metric==='steps'?Number(text):Math.round(Number(text)*(unit==='kg'?1000:unit==='lb'?453.59237:1));
 return validValue(metric,value)?value as number:null;
}
// Days with steps on more than one differing row, where the owner must say how to combine them.
export function repeatedStepDays(table:CsvTable,o:Pick<PacerMapping,'dateColumn'|'stepsColumn'|'dateFormat'>):number{
 const days=new Map<string,Set<string>>();
 for(const {cells,uneven} of table.rows){
  const day=readDate(cells[o.dateColumn]?.trim()??'',o.dateFormat);
  if(uneven||!day||o.stepsColumn===null||!filled(cells[o.stepsColumn]??''))continue;
  days.set(day,(days.get(day)??new Set()).add(JSON.stringify(cells)));
 }
 return [...days.values()].filter(rows=>rows.size>1).length;
}
export function normalisePacer(table:CsvTable,o:PacerMapping):Readonly<{rows:readonly ImportRow[];issues:readonly PacerIssue[];combinedDays:number}>{
 const fbs=o.fbsColumn??null,pp=o.ppColumn??null,rbs=o.rbsColumn??null,systolic=o.systolicColumn??null,diastolic=o.diastolicColumn??null;
 const columns=[o.dateColumn,o.stepsColumn,o.weightColumn,fbs,pp,rbs,systolic,diastolic].filter((x):x is number=>x!==null);
 if((systolic===null)!==(diastolic===null))throw new CsvError('Choose both blood pressure columns, or neither.');
 if(!date(o.today)||columns.length<2||new Set(columns).size!==columns.length||columns.some(c=>!Number.isInteger(c)||c<0||c>=table.header.length))throw new CsvError('Choose a day column and a different column for each value.');
 const rule=o.stepsColumn===null?null:o.stepsRule??null;
 // An entry is what must be kept or dropped together: blood pressure is two rows.
 const found=new Map<string,{entries:readonly ImportRow[];line:number}>(),clashes=new Set<string>(),issues:PacerIssue[]=[],issue=(code:PacerIssue['code'],line:number)=>{issues.push(Object.freeze({line,code}));};
 const steps=new Map<string,{value:number;rows:number;line:number}>(),incomplete=new Set<string>(),seen=new Set<string>();
 const keep=(key:string,entries:readonly ImportRow[],line:number)=>{
  const first=found.get(key);
  if(clashes.has(key))issue('CONFLICT',line);
  else if(!first)found.set(key,{entries,line});
  else if(first.entries.every((entry,i)=>entry.value===entries[i]!.value))issue('REPEATED',line);
  // Which of two different values is right is not ours to guess, so neither is used.
  else{found.delete(key);clashes.add(key);issue('CONFLICT',first.line);issue('CONFLICT',line);}
 };
 for(const {line,cells,uneven} of table.rows){
  const day=readDate(cells[o.dateColumn]!.trim(),o.dateFormat);
  // A day with an unreadable row would get a total that is too low.
  if(uneven){issue('UNEVEN',line);if(day&&rule)incomplete.add(day);continue;}
  if(!day){issue('INVALID_DATE',line);continue;}if(day>o.today){issue('FUTURE_DATE',line);continue;}
  // An identical row is taken to be the same record exported twice, never a second walk.
  if(rule){const same=JSON.stringify(cells);if(seen.has(same)){issue('REPEATED',line);continue;}seen.add(same);}
  let empty=true;
  const cell=(column:number|null)=>column===null?'':cells[column]!.trim();
  for(const [column,metric,invalid] of [[o.stepsColumn,'steps','INVALID_STEPS'],[o.weightColumn,'weightG','INVALID_WEIGHT'],[fbs,'fbs','INVALID_FBS'],[pp,'pp','INVALID_PP'],[rbs,'rbs','INVALID_RBS']] as const){
   const raw=cell(column);if(!raw)continue;empty=false;
   const value=readValue(raw,metric,o.weightUnit);
   if(value===null){issue(invalid,line);if(metric==='steps'&&rule)incomplete.add(day);continue;}
   if(metric==='steps'&&rule){const total=steps.get(day);if(!total)steps.set(day,{value,rows:1,line});else{total.value=rule==='SUM'?total.value+value:Math.max(total.value,value);total.rows++;}continue;}
   keep(day+metric,[Object.freeze({date:day,metric,value})],line);
  }
  const upper=cell(systolic),lower=cell(diastolic);
  if(upper||lower){
   empty=false;
   const high=readValue(upper,'systolic',o.weightUnit),low=readValue(lower,'diastolic',o.weightUnit);
   if(high===null||low===null||!validPressure(high,low))issue('INVALID_PRESSURE',line);
   else keep(day+'pressure',[Object.freeze({date:day,metric:'diastolic',value:low}),Object.freeze({date:day,metric:'systolic',value:high})],line);
  }
  if(empty)issue('EMPTY',line);
 }
 let combinedDays=0;
 for(const [day,total] of steps){
  if(incomplete.has(day))issue('DAY_LEFT_OUT',total.line);
  else if(!validValue('steps',total.value))issue('TOTAL_TOO_HIGH',total.line);
  else{found.set(day+'steps',{entries:[Object.freeze({date:day,metric:'steps',value:total.value})],line:total.line});if(total.rows>1)combinedDays++;}
 }
 const rows=[...found.values()].flatMap(x=>x.entries).sort((a,b)=>a.date+a.metric<b.date+b.metric?-1:1);
 return Object.freeze({rows:Object.freeze(rows),issues:Object.freeze(issues.sort((a,b)=>a.line-b.line)),combinedDays});
}
// Whole months per request, so a month is changed once and the server work stays small.
export function importBatches(rows:readonly ImportRow[]):readonly (readonly ImportRow[])[]{
 const months=new Map<string,ImportRow[]>();for(const row of rows){const month=monthOf(row.date);months.set(month,[...(months.get(month)??[]),row]);}
 // The row limit also keeps a request within its size limit when a day has many values.
 const batches:{rows:ImportRow[];months:number}[]=[];
 for(const group of months.values()){
  const last=batches.at(-1);
  if(last&&last.months<MAX_IMPORT_MONTHS&&last.rows.length+group.length<=MAX_IMPORT_ROWS){last.rows.push(...group);last.months++;}
  else batches.push({rows:[...group],months:1});
 }
 return batches.map(batch=>batch.rows);
}
