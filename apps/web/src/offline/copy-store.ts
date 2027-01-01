import {DEVICE_COPY} from '../../../../packages/shared-core/offline-app';
// The browser database behind the copies of the outings and the expenses: one record that says whose they are, one per
// outing, and since version 2 one per change that waits to be sent, of either page. The copy of the expenses is one
// record beside the one that says whose it is. So it needed no new version, and nothing that waits has to be moved.
const VERSION=2,STATE='state',EXPENSES='expenses',OUTINGS='outings',WAITING='waiting';
export type Raw=Readonly<{id:string}&Record<string,unknown>>;
type Place=typeof OUTINGS|typeof WAITING;
// What one change does. wipe: empties every store first, also one that a later release has added, but never the changes
// that wait: they exist nowhere else, so they go one by one, by name. outings and expenses: each replaces its copy.
export type Step<T>=Readonly<{result:T;wipe?:true;state?:unknown;expenses?:unknown;outings?:readonly Raw[];put?:readonly (readonly [Place,Raw])[];drop?:readonly (readonly [Place,string])[]}>;
export type Decide<T>=(state:unknown,waiting:readonly unknown[],expenses:unknown)=>Step<T>;
export interface CopyStore{
 // Reads what is known of the copy, decides and writes in one transaction, so two tabs cannot get in between.
 change<T>(decide:Decide<T>):Promise<T>;
 // As above, with every outing that is there after it.
 read<T>(decide:Decide<T>):Promise<Readonly<{result:T;outings:readonly unknown[]}>>;
 // As `change`, for what has to happen. When the browser is late, this ends without an error all the same, and the
 // change is made as soon as the database answers.
 must(decide:Decide<void>):Promise<void>;
 // Empties all but the changes that wait, and neither reads nor writes: for a database that is full or damaged.
 bare():Promise<void>;
 destroy():Promise<void>;
}
// Tells every open tab that the copy may be gone, or that other changes wait.
export const COPY_NEWS='taiyou-device-copy';
function tell(){try{const news=new BroadcastChannel(COPY_NEWS);news.postMessage('changed');news.close();}catch{/* they look by themselves each minute */}}
const openAt=(version?:number)=>new Promise<IDBDatabase>((done,fail)=>{
 const asked=indexedDB.open(DEVICE_COPY,version);
 // Adds what is missing and leaves what is there.
 asked.onupgradeneeded=()=>{const db=asked.result;for(const [name,options] of [[STATE,{}],[OUTINGS,{keyPath:'id'}],[WAITING,{keyPath:'id'}]] as const)if(!db.objectStoreNames.contains(name))db.createObjectStore(name,options);};
 asked.onsuccess=()=>{const db=asked.result;db.onversionchange=()=>db.close();done(db);};
 asked.onerror=()=>fail(asked.error);
});
// Without a version the browser opens the one that is there, so a release that was rolled back still can clear it.
const open=()=>openAt(VERSION).catch(error=>{if((error as {name?:unknown}|null)?.name==='VersionError')return openAt();throw error;});
type Opening=Readonly<{answer:Promise<IDBDatabase>}>&{users:number};
// A tab of an earlier release lets go of the database when it is asked. One that does not must not hold up this page,
// so every call ends: openMs for the browser to open the database, workMs for the work in it.
export function browserStore(openMs=5000,workMs=10000):CopyStore{
 // The browser answers one request after the other. Behind one that is blocked the next would wait without a word,
 // so everybody waits for the same one. The last to finish closes it, also when nobody waits any more.
 let opening:Opening|null=null;
 function ask():Opening{
  if(opening)return opening;
  const mine:Opening={answer:open(),users:0},over=()=>{if(opening===mine)opening=null;};mine.answer.then(over,over);return opening=mine;
 }
 type Begin<T>=(db:IDBDatabase,done:(result:T)=>void,fail:(error:unknown)=>void)=>IDBTransaction;
 // late: what to answer when the time is over but the work goes on. Without it the work is given up, so that a change
 // that was reported as not made is not made later.
 function use<T>(begin:Begin<T>,late?:()=>T):Promise<T>{
  const mine=ask();mine.users++;
  return new Promise<T>((done,fail)=>{
   let work:IDBTransaction|undefined,over=false,left=false;
   const timeUp=()=>{over=true;if(late)return done(late());try{work?.abort();}catch{/* it has just ended */}fail(Error('COPY_LATE'));};
   let timer=setTimeout(timeUp,openMs);
   const leave=(db:IDBDatabase)=>{clearTimeout(timer);if(left)return;left=true;if(!--mine.users)db.close();};
   mine.answer.then(db=>{
    if(over&&!late)return leave(db);
    if(!over){clearTimeout(timer);timer=setTimeout(timeUp,workMs);}
    const failed=(error:unknown)=>{leave(db);fail(error);};
    try{work=begin(db,result=>{leave(db);done(result);},failed);}catch(error){failed(error);}
   },error=>{clearTimeout(timer);fail(error);});
  });
 }
 type Found<T>=Readonly<{result:T;outings:readonly unknown[]}>;
 const deciding=<T>(decide:Decide<T>,all:boolean):Begin<Found<T>>=>(db,done,fail)=>{
  const names=Array.from(db.objectStoreNames),work=db.transaction(names,'readwrite'),asked=work.objectStore(STATE).get(STATE),spent=work.objectStore(STATE).get(EXPENSES),waits=work.objectStore(WAITING).getAll();
  let answer:Found<T>,news=false,wrong:unknown;
  work.oncomplete=()=>{if(news)tell();done(answer);};work.onabort=()=>fail(wrong??work.error??Error('COPY_STOPPED'));
  // Requests are answered in order, so the state is known by now.
  waits.onsuccess=()=>{
   try{
    const {result,wipe,state,expenses,outings,put=[],drop=[]}=decide(asked.result,waits.result,spent.result),kept=work.objectStore(OUTINGS);answer={result,outings:[]};
    news=wipe===true||[...put,...drop].some(([place])=>place===WAITING);
    if(wipe)for(const name of names)if(name!==WAITING)work.objectStore(name).clear();
    if(outings){kept.clear();for(const outing of outings)kept.put(outing);}
    for(const [place,id] of drop)work.objectStore(place).delete(id);
    for(const [place,one] of put)work.objectStore(place).put(one);
    if(state!==undefined)work.objectStore(STATE).put(state,STATE);
    if(expenses!==undefined)work.objectStore(STATE).put(expenses,EXPENSES);
    if(all){const listed=kept.getAll();listed.onsuccess=()=>{answer={result,outings:listed.result};};}
   }catch(error){wrong=error;work.abort();}
  };
  return work;
 };
 return Object.freeze({
  change:async<T>(decide:Decide<T>)=>(await use(deciding(decide,false))).result,
  read:<T>(decide:Decide<T>)=>use(deciding(decide,true)),
  must:async(decide:Decide<void>)=>{await use<Found<void>>(deciding(decide,false),()=>({result:undefined,outings:[]}));},
  bare:()=>use<void>((db,done,fail)=>{
   const names=Array.from(db.objectStoreNames).filter(name=>name!==WAITING),work=db.transaction(names,'readwrite');for(const name of names)work.objectStore(name).clear();
   work.oncomplete=()=>{tell();done();};work.onabort=()=>fail(work.error??Error('COPY_STOPPED'));return work;
  },()=>{}),
  destroy:()=>new Promise<void>((done,fail)=>{
   // What is asked for from here on must come after the delete, or it would be deleted as well.
   opening=null;
   // Blocked or late, it is deleted as soon as the last tab lets go, which every tab does when it is asked.
   const gone=indexedDB.deleteDatabase(DEVICE_COPY),ended=()=>{clearTimeout(timer);tell();done();},timer=setTimeout(ended,openMs);
   gone.onsuccess=gone.onblocked=ended;gone.onerror=()=>{clearTimeout(timer);fail(gone.error);};
  })
 });
}
