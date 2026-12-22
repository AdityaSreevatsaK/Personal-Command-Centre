// Reconstructible public cache only. No owner identity, session or private table in this engine.
type Value=string|number|null;
type Statement={bind(...args:Value[]):Statement};
export type RefreshDatabase={prepare(sql:string):Statement;batch(statements:Statement[]):Promise<readonly {success:boolean;results?:unknown[];meta?:{changes?:number}}[]>};
export type RefreshGate=Readonly<{sql:string;args:readonly Value[]}>;
export type RefreshResult=Readonly<{attempted:number;published:number;deferred:number;failed:number}>;
export const PUBLIC_NEWS_REFRESH_INTERVAL_MS=21600000;
const DB_NOW="(CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))";
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const row=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const encoder=new TextEncoder();
// 07:00–10:00 IST. Shorter than the durable six-hour per-source reservation;
// repeat deliveries within one morning cannot acquire the same source twice.
export function getMorningRefreshWindow(now:number):{start:number;end:number}|null{
 if(!integer(now))return null;const day=Math.floor((now+19800000)/86400000)*86400000-19800000;
 const start=day+25200000,end=start+10800000;return now>=start&&now<end?{start,end}:null;
}
export function createPublicRefreshTimeGate(start:number,end:number):RefreshGate{
 if(!integer(start)||!integer(end)||end<=start)throw Error('invalid window');return {sql:DB_NOW+'>=? AND '+DB_NOW+'<?',args:[start,end]};
}
// Dedicated scheduler secret only. Native HMAC verification avoids string timing comparison.
export async function verifyMorningRefreshBearer(header:string|null,secret:unknown):Promise<boolean>{
 try{if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret)||secret==='0'.repeat(64)||typeof header!=='string'||!/^Bearer [a-f0-9]{64}$/.test(header))return false;
 const bytes=(hex:string)=>Uint8Array.from(hex.match(/../g)!,x=>parseInt(x,16));
 const expected=bytes(secret),supplied=bytes(header.slice(7));try{
 const a=await crypto.subtle.importKey('raw',expected,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const b=await crypto.subtle.importKey('raw',supplied,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const msg=encoder.encode('pcc-public-news-scheduler-v1');return await crypto.subtle.verify('HMAC',a,await crypto.subtle.sign('HMAC',b,msg),msg);
 }finally{expected.fill(0);supplied.fill(0);}}
 catch{return false;}
}
export async function refreshPublicNewsSources<S extends string>(options:{db:RefreshDatabase;sources:readonly S[];gate:RefreshGate;current:()=>Promise<boolean>;clock:()=>number;signal:AbortSignal;deadline:number;fetchSnapshot:(source:S,attempted:number,signal:AbortSignal)=>Promise<string|null>}):Promise<RefreshResult|null>{
 const {db,sources,gate,current,clock,signal,deadline,fetchSnapshot}=options;
 try{
 if(!sources.length||sources.length>6||new Set(sources).size!==sources.length||!integer(deadline)||!gate.sql||signal.aborted)return null;
 let last=clock();const now=()=>{const n=clock();if(signal.aborted||!integer(n)||n<last||n>=deadline)throw Error('unavailable');last=n;return n;};
 const live=async()=>{now();if(!await current())throw Error('unavailable');now();};
 const batch=async(statements:{sql:string;args:Value[]}[])=>{const out=await db.batch(statements.map(s=>db.prepare(s.sql).bind(...s.args)));now();if(out.length!==statements.length||out.some(x=>x?.success!==true||!Array.isArray(x.results)||x.results.length>1))throw Error('unavailable');return out.map(x=>x.results!);};
 await live();
 const claim="INSERT INTO pcc_public_news_cache(source,attempted_ms,next_ms,snapshot_json) SELECT ?,"+DB_NOW+","+DB_NOW+"+"+PUBLIC_NEWS_REFRESH_INTERVAL_MS+",NULL WHERE ("+gate.sql+") ON CONFLICT(source) DO UPDATE SET attempted_ms=excluded.attempted_ms,next_ms=excluded.next_ms WHERE pcc_public_news_cache.next_ms<="+DB_NOW+" RETURNING attempted_ms";
 // Distinguish a denied DB gate from an ordinary cooldown, in the same atomic batch.
 const gateProbe={sql:'SELECT 1 AS admitted WHERE ('+gate.sql+')',args:[...gate.args]};
 const results=await batch([gateProbe,...sources.map(s=>({sql:claim,args:[s,...gate.args]})),gateProbe]);
 const gateAccepted=(rows:readonly unknown[]|undefined)=>rows?.length===1&&row(rows[0])&&Object.keys(rows[0]).length===1&&rows[0].admitted===1;
 if(!gateAccepted(results[0])||!gateAccepted(results[results.length-1]))return null;
 const accepted=sources.flatMap((s,i)=>{const rows=results[i+1];if(!rows)throw Error('unavailable');const x=rows[0];if(x===undefined)return [];if(!row(x)||Object.keys(x).length!==1||!integer(x.attempted_ms)||x.attempted_ms>now())throw Error('unavailable');return [{s,attempted:x.attempted_ms}];});
 await live();
 if(!accepted.length)return {attempted:0,published:0,deferred:sources.length,failed:0};
 // A lost claim acknowledgement never reaches this point. Exactly one network attempt per accepted claim.
 const outcomes=await Promise.allSettled(accepted.map(async({s,attempted})=>{const timeout=Math.min(5000,deadline-now());if(timeout<1)return null;const bounded=AbortSignal.any([signal,AbortSignal.timeout(timeout)]);const bytes=await fetchSnapshot(s,attempted,bounded);if(bounded.aborted||typeof bytes!=='string'||encoder.encode(bytes).length>8192)return null;return {s,attempted,bytes};}));
 const publish=outcomes.flatMap(x=>x.status==='fulfilled'&&x.value!==null?[x.value]:[]);
 let published=0;
 if(publish.length){await live();const sql="UPDATE pcc_public_news_cache SET snapshot_json=? WHERE source=? AND attempted_ms=? AND next_ms>"+DB_NOW+" AND ("+gate.sql+") RETURNING attempted_ms";const result=await batch(publish.map(x=>({sql,args:[x.bytes,x.s,x.attempted,...gate.args]})));
 for(let i=0;i<result.length;i++){const a=result[i]?.[0],p=publish[i];if(a===undefined)continue;if(!p||!row(a)||Object.keys(a).length!==1||a.attempted_ms!==p.attempted)throw Error('unavailable');published++;}}
 await live();return {attempted:accepted.length,published,deferred:sources.length-accepted.length,failed:accepted.length-published};
 }catch{return null;}
}
