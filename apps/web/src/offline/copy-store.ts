import {DEVICE_COPY} from '../../../../packages/shared-core/offline-app';
// The browser database behind the copy of the outings: one record that says whose it is, one per outing, and since
// version 2 one per change that waits to be sent.
const VERSION=2,STATE='state',OUTINGS='outings',WAITING='waiting';
export type Raw=Readonly<{id:string}&Record<string,unknown>>;
type Place=typeof OUTINGS|typeof WAITING;
// What one change does. wipe: empties every store first, also one that a later release has added, but never the changes
// that wait: they exist nowhere else, so they go one by one, by name. outings: replaces all of them.
export type Step<T>=Readonly<{result:T;wipe?:true;state?:unknown;outings?:readonly Raw[];put?:readonly (readonly [Place,Raw])[];drop?:readonly (readonly [Place,string])[]}>;
export type Decide<T>=(state:unknown,waiting:readonly unknown[])=>Step<T>;
export interface CopyStore{
 // Reads what is known of the copy, decides and writes in one transaction, so two tabs cannot get in between.
 change<T>(decide:Decide<T>):Promise<T>;
 // As above, with every outing that is there after it.
 read<T>(decide:Decide<T>):Promise<Readonly<{result:T;outings:readonly unknown[]}>>;
 destroy():Promise<void>;
}
// Tells every open tab that the copy may be gone, or that other changes wait.
export const COPY_NEWS='taiyou-device-copy';
function tell(){try{const news=new BroadcastChannel(COPY_NEWS);news.postMessage('changed');news.close();}catch{/* they look by themselves each minute */}}
// A tab of an earlier release lets go of the database when it is asked. One that does not must not hold up this page.
const BLOCKED_MS=5000;
const openAt=(version?:number)=>new Promise<IDBDatabase>((done,fail)=>{
 const asked=indexedDB.open(DEVICE_COPY,version);let late=false;
 // Adds what is missing and leaves what is there.
 asked.onupgradeneeded=()=>{const db=asked.result;for(const [name,options] of [[STATE,{}],[OUTINGS,{keyPath:'id'}],[WAITING,{keyPath:'id'}]] as const)if(!db.objectStoreNames.contains(name))db.createObjectStore(name,options);};
 asked.onblocked=()=>{setTimeout(()=>{late=true;fail(Error('COPY_BLOCKED'));},BLOCKED_MS);};
 asked.onsuccess=()=>{const db=asked.result;if(late)return db.close();db.onversionchange=()=>db.close();done(db);};
 asked.onerror=()=>fail(asked.error);
});
// Without a version the browser opens the one that is there, so a release that was rolled back still can clear it.
const open=()=>openAt(VERSION).catch(error=>{if((error as {name?:unknown}|null)?.name==='VersionError')return openAt();throw error;});
export function browserStore():CopyStore{
 async function run<T>(decide:Decide<T>,all:boolean){
  const db=await open();
  try{
   let news=false;
   const found=await new Promise<{result:T;outings:readonly unknown[]}>((done,fail)=>{
    const names=Array.from(db.objectStoreNames),work=db.transaction(names,'readwrite'),asked=work.objectStore(STATE).get(STATE),waits=work.objectStore(WAITING).getAll();
    let answer:{result:T;outings:readonly unknown[]};
    work.oncomplete=()=>done(answer);work.onabort=()=>fail(work.error??Error('COPY_STOPPED'));
    // Requests are answered in order, so the state is known by now.
    waits.onsuccess=()=>{
     try{
      const {result,wipe,state,outings,put=[],drop=[]}=decide(asked.result,waits.result),kept=work.objectStore(OUTINGS);answer={result,outings:[]};
      news=wipe===true||[...put,...drop].some(([place])=>place===WAITING);
      if(wipe)for(const name of names)if(name!==WAITING)work.objectStore(name).clear();
      if(outings){kept.clear();for(const outing of outings)kept.put(outing);}
      for(const [place,id] of drop)work.objectStore(place).delete(id);
      for(const [place,one] of put)work.objectStore(place).put(one);
      if(state!==undefined)work.objectStore(STATE).put(state,STATE);
      if(all){const listed=kept.getAll();listed.onsuccess=()=>{answer={result,outings:listed.result};};}
     }catch(error){fail(error);work.abort();}
    };
   });
   if(news)tell();return found;
  }finally{db.close();}
 }
 return Object.freeze({
  change:async<T>(decide:Decide<T>)=>(await run(decide,false)).result,
  read:<T>(decide:Decide<T>)=>run(decide,true),
  destroy:()=>new Promise<void>((done,fail)=>{
   // Blocked, it is deleted as soon as the last tab lets go, which every tab does when it is asked.
   const gone=indexedDB.deleteDatabase(DEVICE_COPY);gone.onsuccess=gone.onblocked=()=>{tell();done();};gone.onerror=()=>fail(gone.error);
  })
 });
}
