// Reads a Pacer export inside the browser. No network, storage or logging.
// Pacer's real column layout has not been confirmed, so nothing is assumed from
// the headings: the owner chooses each column, the date order and the weight unit.
import {date,validValue} from '../../../../api/src/modules/health/domain';
import {MAX_IMPORT_MONTHS,monthOf,type ImportRow,type WellnessMetric} from '../../../../api/src/modules/health/wellness';
export type DateFormat='ISO'|'DMY'|'MDY';
export type WeightUnit='kg'|'lb'|'g';
export type PacerMapping=Readonly<{dateColumn:number;stepsColumn:number|null;weightColumn:number|null;dateFormat:DateFormat;weightUnit:WeightUnit;today:string}>;
export type PacerIssue=Readonly<{row:number;code:'INVALID_DATE'|'FUTURE_DATE'|'INVALID_STEPS'|'INVALID_WEIGHT'|'EMPTY'|'REPEATED'|'CONFLICT'}>;
export type CsvTable=readonly (readonly string[])[];
export const MAX_CSV_BYTES=1024*1024,MAX_CSV_ROWS=5000,MAX_CSV_COLUMNS=32,MAX_CELL=512;
const invalid=()=>Error('INVALID_CSV');
// Strict UTF-8, commas and standard quotes; the separator is never guessed.
export function parseCsv(bytes:Uint8Array):CsvTable{
 if(bytes.length===0||bytes.length>MAX_CSV_BYTES)throw invalid();
 let s:string;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw invalid();}
 if(s.includes('\0'))throw invalid();
 const rows:string[][]=[];let row:string[]=[],field='',state:'start'|'plain'|'quoted'|'closed'='start';
 const pushField=()=>{if(row.length>=MAX_CSV_COLUMNS)throw invalid();row.push(field);field='';state='start';};
 const pushRow=()=>{pushField();if(rows.length>MAX_CSV_ROWS)throw invalid();rows.push(row);row=[];};
 for(let i=0;i<s.length;i++){
  const c=s[i]!;
  if(state==='quoted'){if(c!=='"')field+=c;else if(s[i+1]==='"'){field+='"';i++;}else state='closed';}
  else if(c===',')pushField();
  else if(c==='\r'||c==='\n'){if(c==='\r'){if(s[i+1]!=='\n')throw invalid();i++;}pushRow();}
  else if(state==='closed'||c==='"'&&state!=='start')throw invalid();
  else if(c==='"')state='quoted';
  else{field+=c;state='plain';}
  if(field.length>MAX_CELL)throw invalid();
 }
 if((state as string)==='quoted')throw invalid();if(row.length||(state as string)!=='start')pushRow();
 // Blank lines at the end are not data. One inside the file still refuses it.
 while(rows.length&&rows.at(-1)!.length===1&&rows.at(-1)![0]==='')rows.pop();
 const header=rows[0];
 if(!header||header.length<2||rows.length<2||header.some(x=>!x.trim()||/[\u0000-\u001f\u007f]/.test(x))||new Set(header.map(x=>x.trim().toLowerCase())).size!==header.length||rows.some(r=>r.length!==header.length))throw invalid();
 return Object.freeze(rows.map(r=>Object.freeze(r)));
}
// A time after the date is allowed and ignored. Several values on one day must then agree.
function readDate(raw:string,format:DateFormat):string|null{
 const day=raw.replace(/[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?: ?[AaPp][Mm]|Z)?$/,'');
 if(format==='ISO')return date(day)?day:null;
 const m=/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/.exec(day);if(!m)return null;
 const a=m[1]!.padStart(2,'0'),b=m[3]!.padStart(2,'0'),result=m[4]+'-'+(format==='DMY'?b+'-'+a:a+'-'+b);return date(result)?result:null;
}
function readValue(raw:string,metric:WellnessMetric,unit:WeightUnit):number|null{
 if(!(metric==='steps'?/^\d{1,7}$/:/^\d{1,7}(?:\.\d{1,6})?$/).test(raw))return null;
 const value=metric==='steps'?Number(raw):Math.round(Number(raw)*(unit==='kg'?1000:unit==='lb'?453.59237:1));
 return validValue(metric,value)?value as number:null;
}
export function normalisePacer(table:CsvTable,o:PacerMapping):Readonly<{rows:readonly ImportRow[];issues:readonly PacerIssue[]}>{
 const header=table[0],columns=[o.dateColumn,o.stepsColumn,o.weightColumn].filter((x):x is number=>x!==null);
 if(!header||table.length>MAX_CSV_ROWS+1||!date(o.today)||columns.length<2||new Set(columns).size!==columns.length||columns.some(c=>!Number.isInteger(c)||c<0||c>=header.length))throw invalid();
 const found=new Map<string,{entry:ImportRow;row:number}>(),clashes=new Set<string>(),issues:PacerIssue[]=[];
 for(let i=1;i<table.length;i++){
  const cells=table[i]!,row=i+1,day=readDate(cells[o.dateColumn]!.trim(),o.dateFormat),issue=(code:PacerIssue['code'],at=row)=>{issues.push(Object.freeze({row:at,code}));};
  if(!day){issue('INVALID_DATE');continue;}if(day>o.today){issue('FUTURE_DATE');continue;}
  let empty=true;
  for(const [column,metric] of [[o.stepsColumn,'steps'],[o.weightColumn,'weightG']] as const){
   const raw=column===null?'':cells[column]!.trim();if(!raw)continue;empty=false;
   const value=readValue(raw,metric,o.weightUnit),key=day+metric;if(value===null){issue(metric==='steps'?'INVALID_STEPS':'INVALID_WEIGHT');continue;}
   const first=found.get(key);
   if(clashes.has(key))issue('CONFLICT');
   else if(!first)found.set(key,{entry:Object.freeze({date:day,metric,value}),row});
   else if(first.entry.value===value)issue('REPEATED');
   // Which of two different values is right is not ours to guess, so neither is used.
   else{found.delete(key);clashes.add(key);issue('CONFLICT',first.row);issue('CONFLICT');}
  }
  if(empty)issue('EMPTY');
 }
 const rows=[...found.values()].map(x=>x.entry).sort((a,b)=>a.date+a.metric<b.date+b.metric?-1:1);
 return Object.freeze({rows:Object.freeze(rows),issues:Object.freeze(issues)});
}
// Whole months per request, so a month is changed once and the server work stays small.
export function importBatches(rows:readonly ImportRow[]):readonly (readonly ImportRow[])[]{
 const months=new Map<string,ImportRow[]>();for(const row of rows){const month=monthOf(row.date);months.set(month,[...(months.get(month)??[]),row]);}
 const groups=[...months.values()],batches:ImportRow[][]=[];
 for(let i=0;i<groups.length;i+=MAX_IMPORT_MONTHS)batches.push(groups.slice(i,i+MAX_IMPORT_MONTHS).flat());
 return batches;
}
