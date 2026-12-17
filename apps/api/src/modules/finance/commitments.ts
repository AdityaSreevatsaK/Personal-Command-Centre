import {decimalToMinor,readMinor,writeMinor} from './finance-rules.js';
export type Currency='INR'|'USD';
export type Frequency='once'|'monthly'|'yearly';
export type Draft=Readonly<{kind:'bill'|'subscription';label:string;currency:Currency;minor:string;due:string;frequency:Frequency;externalId:string|null}>;
export type Commitment=Draft&Readonly<{id:string;revision:number;anchor:string;cycle:number;settled:boolean}>;
export type Ledger=Readonly<{revision:number;nextId:number;items:readonly Commitment[]}>;
export const empty=():Ledger=>({revision:0,nextId:1,items:[]});
export function date(v:string){return /^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='1900-01-01'&&v<='9999-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;}
export function draft(input:Record<string,string>):Draft {
 const {kind,label,currency,amount,due,frequency,external_id}=input;
 if((kind!=='bill'&&kind!=='subscription')||(currency!=='INR'&&currency!=='USD')||(frequency!=='once'&&frequency!=='monthly'&&frequency!=='yearly')||!label||label!==label.trim()||label.length>100||/[\x00-\x1f\x7f]/.test(label)||!due||!date(due)||!amount)throw Error('Invalid commitment fields');
 const minor=decimalToMinor(amount,2);if(readMinor(minor)<=0n)throw Error('Amount must be positive');
 const externalId=external_id||null;if(externalId!==null&&!/^[A-Za-z0-9_-]{1,128}$/.test(externalId))throw Error('Invalid external ID');
 return {kind,label,currency,minor,due,frequency,externalId};
}
const identical=(a:Draft,b:Draft)=>a.kind===b.kind&&a.label===b.label&&a.currency===b.currency&&a.minor===b.minor&&a.due===b.due&&a.frequency===b.frequency;
function checked(s:Ledger,revision:number){if(s.revision!==revision||s.revision>=Number.MAX_SAFE_INTEGER)throw Error('Records changed; review again');}
function addRows(s:Ledger,rows:readonly Draft[]):Ledger{
 if(s.items.length+rows.length>500||s.nextId+rows.length>Number.MAX_SAFE_INTEGER)throw Error('Commitment limit reached');
 const ids=new Set(s.items.flatMap(x=>x.externalId?[x.externalId]:[]));
 for(const d of rows){if(d.externalId&&ids.has(d.externalId))throw Error('External ID already exists');if(d.externalId)ids.add(d.externalId);}
 return {...s,revision:s.revision+1,nextId:s.nextId+rows.length,items:[...s.items,...rows.map((d,i)=>({...d,id:'c'+(s.nextId+i),revision:1,anchor:d.due,cycle:0,settled:false}))]};
}
export function add(s:Ledger,d:Draft,revision:number){checked(s,revision);return addRows(s,[d]);}
export function nextDue(anchor:string,frequency:Frequency,cycle:number){
 if(!date(anchor)||!Number.isSafeInteger(cycle)||cycle<0||frequency==='once')throw Error('Invalid recurrence');
 const [y,m,d]=anchor.split('-').map(Number);const month=y!*12+m!-1+cycle*(frequency==='monthly'?1:12),year=Math.floor(month/12),mon=month%12;
 if(year>9999)throw Error('Date limit reached');const last=new Date(Date.UTC(year,mon+1,0)).getUTCDate();return new Date(Date.UTC(year,mon,Math.min(d!,last))).toISOString().slice(0,10);
}
export function change(s:Ledger,id:string,revision:number,action:{kind:'edit';draft:Draft}|{kind:'settle'}|{kind:'remove'}):Ledger{
 const old=s.items.find(x=>x.id===id);if(!old||old.revision!==revision||old.revision>=Number.MAX_SAFE_INTEGER)throw Error('Record changed; refresh');checked(s,s.revision);
 if(action.kind==='remove')return {...s,revision:s.revision+1,items:s.items.filter(x=>x.id!==id)};
 if(old.settled)throw Error('Already settled');let updated:Commitment;
 if(action.kind==='edit'){const d=action.draft;if(d.externalId!==old.externalId)throw Error('External ID is immutable');const reset=d.due!==old.due||d.frequency!==old.frequency;updated={...old,...d,anchor:reset?d.due:old.anchor,cycle:reset?0:old.cycle,revision:old.revision+1};}
 else updated=old.frequency==='once'?{...old,settled:true,revision:old.revision+1}:{...old,cycle:old.cycle+1,due:nextDue(old.anchor,old.frequency,old.cycle+1),revision:old.revision+1};
 return {...s,revision:s.revision+1,items:s.items.map(x=>x.id===id?updated:x)};
}
export function totals(s:Ledger,today:string){if(!date(today))throw Error('Invalid date');const end=new Date(Date.parse(today+'T00:00:00Z')+30*86400000).toISOString().slice(0,10);const sums={INR:{overdue:0n,upcoming:0n},USD:{overdue:0n,upcoming:0n}};let overdue=0,upcoming=0;for(const c of s.items){if(c.settled)continue;if(c.due<today){sums[c.currency].overdue+=readMinor(c.minor);overdue++;}else if(c.due<end){sums[c.currency].upcoming+=readMinor(c.minor);upcoming++;}}return {overdue,upcoming,end,INR:{overdue:writeMinor(sums.INR.overdue),upcoming:writeMinor(sums.INR.upcoming)},USD:{overdue:writeMinor(sums.USD.overdue),upcoming:writeMinor(sums.USD.upcoming)}};}
export function formatMinor(value:string,currency:Currency){const n=readMinor(value);const abs=n<0n?-n:n;return (n<0n?'-':'')+(currency==='INR'?'₹':'$')+(abs/100n).toLocaleString(currency==='INR'?'en-IN':'en-US')+'.'+(abs%100n).toString().padStart(2,'0');}
const header=['external_id','kind','label','currency','amount','due','frequency'];
// Bounded local CSV reader; no spreadsheet evaluation, macros, export or network.
function csv(text:string):string[][]{
 if(new TextEncoder().encode(text).length>65536)throw Error('CSV exceeds 64 KiB');const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 function field(){if(cell.length>256)throw Error('Cell too long');row.push(cell);cell='';closed=false;if(row.length>7)throw Error('Too many columns');}
 function line(){field();if(row.length!==7)throw Error('Expected seven columns');rows.push(row);row=[];if(rows.length>101)throw Error('Maximum 100 data rows');}
 for(let i=0;i<text.length;i++){const c=text[i]!;if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
 if(c===','){field();continue;}if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}if(closed)throw Error('Unexpected characters after quote');if(c==='"'){if(cell)throw Error('Unexpected quote');quoted=true;}else cell+=c;}
 if(quoted)throw Error('Unclosed quote');if(cell||row.length||closed)line();if(!rows.length||JSON.stringify(rows[0])!==JSON.stringify(header))throw Error('Unexpected CSV header');return rows.slice(1);
}
export type PreviewRow=Readonly<{draft:Draft;status:'new'|'duplicate'|'review'|'conflict'}>;
export type Preview=Readonly<{revision:number;rows:readonly PreviewRow[]}>;
export function preview(s:Ledger,text:string):Preview{
 const seen:Draft[]=[...s.items],rows:PreviewRow[]=[];
 for(const row of csv(text)){const d=draft(Object.fromEntries(header.map((h,i)=>[h,row[i]!])));if(/^[=+\-@]/.test(d.label))throw Error('Formula-like labels not accepted');const existing=d.externalId?seen.find(x=>x.externalId===d.externalId):undefined;
 const status=existing?(identical(existing,d)?'duplicate':'conflict'):seen.some(x=>identical(x,d))?'review':'new';rows.push({draft:d,status});if(status==='new'||status==='review')seen.push(d);}
 return {revision:s.revision,rows};
}
export function apply(s:Ledger,p:Preview,confirmReview:boolean):Ledger{
 checked(s,p.revision);if(p.rows.some(r=>r.status==='conflict'))throw Error('Resolve conflicting external IDs before import');if(p.rows.some(r=>r.status==='review')&&!confirmReview)throw Error('Confirm potential duplicates');const rows=p.rows.filter(r=>r.status==='new'||r.status==='review').map(r=>r.draft);return rows.length?addRows(s,rows):s;
}
