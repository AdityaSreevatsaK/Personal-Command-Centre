// The festivals the owner keeps off the homepage: one stored document and its wire
// contract, shared by the Worker and the browser. Public festival ids only.
export const HIDDEN_FESTIVALS_PATH='/api/v1/library/festivals';
export const HIDDEN_FESTIVALS_LIMITS=Object.freeze({festivals:500,requestBytes:48*1024});
export type HiddenFestivalsReply=Readonly<{available:false}|{available:true;revision:number|null;hidden:readonly string[]}>;
// The calendar tells two dates of one festival apart by a year at the end of the id, such as
// christmas-2026. Without it the id names the festival itself, in every year and language.
export const festivalKey=(id:string):string=>id.replace(/-20\d{2}$/,'');
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const isKey=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)&&v.length<=80&&festivalKey(v)===v;
// Sorted, so equal lists have equal text.
export function hiddenFestivals(v:unknown):readonly string[]|null{
 return Array.isArray(v)&&v.length<=HIDDEN_FESTIVALS_LIMITS.festivals&&v.every(isKey)&&new Set(v).size===v.length?Object.freeze([...v].sort()):null;
}
export function decodeHiddenFestivals(v:unknown):HiddenFestivalsReply|null{
 if(exact(v,['available'])&&v.available===false)return {available:false};
 if(!exact(v,['available','revision','hidden'])||v.available!==true||v.revision!==null&&!(typeof v.revision==='number'&&Number.isSafeInteger(v.revision)&&v.revision>=1))return null;
 const hidden=hiddenFestivals(v.hidden);
 return hidden&&(v.revision!==null||hidden.length===0)?{available:true,revision:v.revision as number|null,hidden}:null;
}
