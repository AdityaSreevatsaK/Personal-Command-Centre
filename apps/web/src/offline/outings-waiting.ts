import {isLibraryId,isWriteKey} from '../../../../packages/shared-core/private-library';
import {outingItem,savedOuting,type AnyOuting,type OutingItem} from '../../../../packages/shared-core/outings';
// A change to an outing that waits on this device until the server has it, and what each event makes of it.
// There is one for each outing: a second change to the same outing replaces the first.
// key: names this very content to the server, so sending it twice enters it once. base: the saved revision it
// replaces, or null for a new outing. content: null deletes it. sentAtMs: when it was last sent, if ever.
// earlier: the one before, which was sent and may have arrived. Nothing else is sent until that is known.
// stop: why the server refused it, so that a person has to decide. prior: what a waiting delete took away.
export type Stop='changed'|'full'|'refused';
export type Waiting=Readonly<{v:1;id:string;profile:string;key:string;base:number|null;content:AnyOuting|null;atMs:number;sentAtMs:number|null;earlier:Readonly<{key:string;atMs:number}>|null;stop:Stop|null;prior:AnyOuting|null}>;
// over: the key of the waiting change that this one was typed over. lostAtMs: it was sent already, without an answer.
export type Change=Readonly<{id:string;key:string;base:number|null;content:AnyOuting|null;over:string|null;lostAtMs?:number}>;
// waiting: the key of the change that this outing shows, which the server does not have yet.
export type ShownOuting=OutingItem&Readonly<{waiting?:string}>;
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const whole=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const known=(x:unknown)=>x===null||savedOuting(x)!==null;
// Null for a damaged one and for one that a later release has saved. It is left where it is.
export function waitingOf(x:unknown):Waiting|null{
 const {earlier}=record(x)?x:{earlier:undefined};
 return record(x)&&x.v===1&&isLibraryId(x.id)&&typeof x.profile==='string'&&isWriteKey(x.key)&&(x.base===null||whole(x.base)&&x.base>0)&&known(x.content)&&known(x.prior)&&whole(x.atMs)&&(x.sentAtMs===null||whole(x.sentAtMs))
  &&(earlier===null||record(earlier)&&isWriteKey(earlier.key)&&whole(earlier.atMs))&&[null,'changed','full','refused'].includes(x.stop as Stop|null)?x as unknown as Waiting:null;
}
// Null: nothing is left to send, as when an outing that was never sent is deleted again.
const left=(w:Waiting):Waiting|null=>isTakenBack(w)&&!w.earlier?null:w;
// Undefined: it was typed over something else than what waits now, so it must not replace it.
export function held(was:Waiting|null,{id,key,base,content,over,lostAtMs}:Change,profile:string,now:number):Waiting|null|undefined{
 if((was?.key??null)!==over)return undefined;
 if(!was)return {v:1,id,profile,key,base,content,atMs:now,sentAtMs:lostAtMs??null,earlier:null,stop:null,prior:null};
 // What the server has refused cannot arrive any more.
 const earlier=was.sentAtMs!==null&&was.stop===null?{key:was.key,atMs:was.sentAtMs}:was.earlier;
 return left({...was,key,content,sentAtMs:null,earlier,stop:null,prior:content===null?was.content:null});
}
// The server has the change with this key. If a newer one waits, that one now goes on top of it.
export function arrived(w:Waiting,key:string,revision:number):Waiting|null|undefined{
 return w.key===key?null:w.earlier?.key===key?{...w,base:revision,earlier:null}:undefined;
}
// An outing that was added and deleted again here. Whether the add arrived decides what is left to do.
export const isTakenBack=({base,content}:Waiting)=>base===null&&content===null;
// The server knows no change with this key, and can't get it any more. It only knows the latest one of each outing, so
// when the outing is `there` after all, the add did arrive and it was changed elsewhere since.
export const neverCame=(w:Waiting,key:string,there:boolean):Waiting|null|undefined=>w.earlier?.key!==key?undefined:there&&isTakenBack(w)?{...w,earlier:null,stop:'changed'}:left({...w,earlier:null});
// It can be taken back as long as it has certainly not reached the server.
export const unsent=({sentAtMs,earlier,stop}:Waiting)=>stop!==null||sentAtMs===null&&!earlier;
// The person wants this version, although the outing was changed elsewhere (`saved`) or deleted there (null).
export function insisted(w:Waiting,saved:OutingItem|null,key:string,freshId:string):Waiting|null{
 const again={...w,key,sentAtMs:null,earlier:null,stop:null};
 return saved?{...again,base:saved.revision}:left({...again,id:freshId,base:null});
}
// The outings as they will be once all is sent. After a change elsewhere the saved one is shown until the person has decided.
export function withWaiting(items:readonly OutingItem[],waiting:readonly Waiting[]):readonly ShownOuting[]{
 const over=waiting.filter(w=>w.stop!=='changed'),ids=new Set(over.map(w=>w.id));
 return over.length?[...items.filter(item=>!ids.has(item.id)),...over.flatMap(w=>w.content?[{...outingItem(w.id,w.base??0,w.content),waiting:w.key}]:[])]:items;
}
