// Local, bounded CSV parser and canonical daily import planner. No network or storage.
export type ImportMetric='steps'|'weightG';
export type ImportRow=Readonly<{date:string;metric:ImportMetric;value:number}>;
export type DateFormat='ISO'|'DMY'|'MDY';
export type WeightUnit='kg'|'lb'|'g';
export type ImportOptions=Readonly<{dateColumn:number;stepsColumn:number|null;weightColumn:number|null;dateFormat:DateFormat;weightUnit:WeightUnit;zone:string;from:string;to:string;today:string;dailyTotals:true}>;
export type ImportIssue=Readonly<{row:number;code:'INVALID_DATE'|'OUTSIDE_RANGE'|'INVALID_STEPS'|'INVALID_WEIGHT'|'EMPTY'|'DUPLICATE'|'CONFLICT'}>;
export const MAX_CSV_BYTES=1024*1024,MAX_ROWS=5000,MAX_COLUMNS=32,MAX_BATCH=8;
const invalid=()=>Error('INVALID_CSV');
const validDate=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='1900-01-01'&&v<='9999-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export const validImportRow=(v:unknown):v is ImportRow=>{if(!v||typeof v!=='object'||Array.isArray(v))return false;const x=v as Record<string,unknown>;return Object.keys(x).length===3&&validDate(x.date)&&(x.metric==='steps'||x.metric==='weightG')&&typeof x.value==='number'&&Number.isSafeInteger(x.value)&&x.value>=(x.metric==='steps'?0:1)&&x.value<=1000000;};
const key=(r:ImportRow)=>r.date+'_'+r.metric;
const ordered=(a:ImportRow,b:ImportRow)=>a.date<b.date?-1:a.date>b.date?1:a.metric<b.metric?-1:a.metric>b.metric?1:0;
// Strict UTF-8, comma-delimited RFC-style quotes, CRLF/LF; no delimiter guessing.
export function parseCsv(bytes:Uint8Array):readonly (readonly string[])[]{
 if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>MAX_CSV_BYTES)throw invalid();
 let s:string;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw invalid();}
 if(s.includes('\0'))throw invalid();
 const rows:string[][]=[];let row:string[]=[],field='',state:'start'|'plain'|'quoted'|'closed'='start';
 function pushField(){if(field.length>512||row.length>=MAX_COLUMNS)throw invalid();row.push(field);field='';state='start';}
 function pushRow(){pushField();if(rows.length>=MAX_ROWS+1)throw invalid();rows.push(row);row=[];}
 for(let i=0;i<s.length;i++){
  const c=s[i]!;
  if(state==='quoted'){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else state='closed';}else field+=c;}
  else if(c===',')pushField();
  else if(c==='\r'||c==='\n'){if(c==='\r'){if(s[i+1]!=='\n')throw invalid();i++;}pushRow();}
  else if(state==='closed')throw invalid();
  else if(c==='"'){if(state!=='start')throw invalid();state='quoted';}
  else{field+=c;state='plain';}
  if(field.length>512)throw invalid();
 }
 if(state==='quoted')throw invalid();if(row.length||state!=='start'||s.endsWith(','))pushRow();
 const header=rows[0];if(!header||header.length<2||rows.length<2||header.some(x=>!x.trim()||/[\r\n\u0000-\u001f\u007f]/.test(x)))throw invalid();
 if(new Set(header.map(x=>x.trim().toLowerCase())).size!==header.length||rows.some(r=>r.length!==header.length))throw invalid();
 return Object.freeze(rows.map(r=>Object.freeze(r)));
}
function normalDate(s:string,format:DateFormat):string|null{
 if(format==='ISO')return validDate(s)?s:null;
 const m=/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);if(!m||s.includes('/')&&s.includes('-'))return null;
 const a=m[1]!.padStart(2,'0'),b=m[2]!.padStart(2,'0'),d=m[3]+'-'+(format==='DMY'?b:a)+'-'+(format==='DMY'?a:b);return validDate(d)?d:null;
}
function value(s:string,m:ImportMetric,unit:WeightUnit):number|null{
 if(m==='steps'){if(!/^\d{1,7}$/.test(s))return null;const v=Number(s);return v<=1000000?v:null;}
 if(!/^\d{1,7}(?:\.\d{1,6})?$/.test(s))return null;
 const n=Number(s),v=Math.round(n*(unit==='kg'?1000:unit==='lb'?453.59237:1));return Number.isSafeInteger(v)&&v>=1&&v<=1000000?v:null;
}
export function previewPacer(rows:readonly (readonly string[])[],o:ImportOptions){
 const header=rows[0];if(!header||rows.length>MAX_ROWS+1||!['ISO','DMY','MDY'].includes(o.dateFormat)||!['kg','lb','g'].includes(o.weightUnit)||!validDate(o.from)||!validDate(o.to)||!validDate(o.today)||o.from>o.to||o.to>o.today||o.dailyTotals!==true||!o.zone||o.zone.length>80)throw invalid();
 try{new Intl.DateTimeFormat('en-GB',{timeZone:o.zone}).format(0);}catch{throw invalid();}
 const cols=[o.dateColumn,o.stepsColumn,o.weightColumn].filter((x):x is number=>x!==null);if(cols.length<2||new Set(cols).size!==cols.length||cols.some(c=>!Number.isInteger(c)||c<0||c>=header.length))throw invalid();
 const found=new Map<string,{r:ImportRow;line:number}>(),conflict=new Set<string>(),issues:ImportIssue[]=[];
 const issue=(row:number,code:ImportIssue['code'])=>issues.push(Object.freeze({row,code}));
 for(let i=1;i<rows.length;i++){
  const row=rows[i]!;if(row.length!==header.length)throw invalid();const line=i+1,d=normalDate(row[o.dateColumn]!.trim(),o.dateFormat);
  if(!d){issue(line,'INVALID_DATE');continue;}if(d<o.from||d>o.to){issue(line,'OUTSIDE_RANGE');continue;}
  const entries:ImportRow[]=[];let bad=false;
  for(const [col,metric] of [[o.stepsColumn,'steps'],[o.weightColumn,'weightG']] as const){if(col===null)continue;const raw=row[col]!.trim();if(!raw)continue;const n=value(raw,metric,o.weightUnit);if(n===null){issue(line,metric==='steps'?'INVALID_STEPS':'INVALID_WEIGHT');bad=true;}else entries.push(Object.freeze({date:d,metric,value:n}));}
  if(bad)continue;if(!entries.length){issue(line,'EMPTY');continue;}
  for(const r of entries){const k=key(r),old=found.get(k);if(conflict.has(k)){issue(line,'CONFLICT');continue;}if(!old){found.set(k,{r,line});continue;}if(old.r.value===r.value){issue(line,'DUPLICATE');continue;}found.delete(k);conflict.add(k);issue(old.line,'CONFLICT');issue(line,'CONFLICT');}
 }
 return Object.freeze({rows:Object.freeze([...found.values()].map(x=>x.r).sort(ordered)),issues:Object.freeze(issues),source:'pacer' as const,zone:o.zone,from:o.from,to:o.to});
}
export type ExistingRow=Readonly<ImportRow&{revision:number;source:'manual'|'native'|'pacer'}>;
// Compare with exact server-authorised rows. Existing daily values are never added or replaced.
export function planPacerBatch(rows:readonly ImportRow[],existing:readonly ExistingRow[]){
 if(rows.length<1||rows.length>MAX_BATCH||existing.length>rows.length||rows.some(r=>!validImportRow(r)))throw invalid();
 const keys=new Set(rows.map(key));if(keys.size!==rows.length)throw invalid();
 const byKey=new Map<string,ExistingRow>();for(const r of existing){if(!validImportRow({date:r.date,metric:r.metric,value:r.value})||!keys.has(key(r))||byKey.has(key(r))||!Number.isSafeInteger(r.revision)||r.revision<1||!['manual','native','pacer'].includes(r.source)||r.source==='native'&&r.metric!=='steps')throw invalid();byKey.set(key(r),r);}
 const insert:ImportRow[]=[],duplicate:ImportRow[]=[],conflicts:ImportRow[]=[];
 for(const r of [...rows].sort(ordered)){const old=byKey.get(key(r));(old?old.value===r.value?duplicate:conflicts:insert).push(Object.freeze({...r}));}
 return Object.freeze({insert:Object.freeze(insert),duplicate:Object.freeze(duplicate),conflicts:Object.freeze(conflicts)});
}
