import {DEVICE_COPY} from '../../../../packages/shared-core/offline-app';
// The browser database behind the copy of the outings: one record that says whose it is, and one per outing.
// Changes that wait to be sent can later get a store of their own, in version 2 of the database.
const STATE='state',OUTINGS='outings';
export type Raw=Readonly<{id:string}&Record<string,unknown>>;
// What one change does. wipe: empties every store first, also one that a later release has added.
export type Step<T>=Readonly<{result:T;wipe?:true;state?:unknown;outings?:readonly Raw[]}>;
export interface CopyStore{
 // Reads what is known of the copy, decides and writes in one transaction, so two tabs cannot get in between.
 change<T>(decide:(state:unknown)=>Step<T>):Promise<T>;
 // As above, with every outing that is there after it.
 read<T>(decide:(state:unknown)=>Step<T>):Promise<Readonly<{result:T;outings:readonly unknown[]}>>;
 destroy():Promise<void>;
}
// Tells every open tab that the copy may be gone.
export const COPY_NEWS='taiyou-device-copy';
function tell(){try{const news=new BroadcastChannel(COPY_NEWS);news.postMessage('cleared');news.close();}catch{/* they look by themselves each minute */}}
// Without a version the browser opens the one that is there, so a release that was rolled back still can clear it.
const open=()=>new Promise<IDBDatabase>((done,fail)=>{
 const asked=indexedDB.open(DEVICE_COPY);
 asked.onupgradeneeded=()=>{asked.result.createObjectStore(STATE);asked.result.createObjectStore(OUTINGS,{keyPath:'id'});};
 asked.onsuccess=()=>{asked.result.onversionchange=()=>asked.result.close();done(asked.result);};
 asked.onerror=()=>fail(asked.error);
});
export function browserStore():CopyStore{
 async function run<T>(decide:(state:unknown)=>Step<T>,all:boolean){
  const db=await open();
  try{
   let wiped=false;
   const found=await new Promise<{result:T;outings:readonly unknown[]}>((done,fail)=>{
    const names=Array.from(db.objectStoreNames),work=db.transaction(names,'readwrite'),asked=work.objectStore(STATE).get(STATE);
    let answer:{result:T;outings:readonly unknown[]};
    work.oncomplete=()=>done(answer);work.onabort=()=>fail(work.error??Error('COPY_STOPPED'));
    asked.onsuccess=()=>{
     try{
      const {result,wipe,state,outings}=decide(asked.result),kept=work.objectStore(OUTINGS);answer={result,outings:[]};
      if(wipe){wiped=true;for(const name of names)work.objectStore(name).clear();}
      if(outings){kept.clear();for(const outing of outings)kept.put(outing);}
      if(state!==undefined)work.objectStore(STATE).put(state,STATE);
      if(all){const listed=kept.getAll();listed.onsuccess=()=>{answer={result,outings:listed.result};};}
     }catch(error){fail(error);work.abort();}
    };
   });
   if(wiped)tell();return found;
  }finally{db.close();}
 }
 return Object.freeze({
  change:async<T>(decide:(state:unknown)=>Step<T>)=>(await run(decide,false)).result,
  read:<T>(decide:(state:unknown)=>Step<T>)=>run(decide,true),
  destroy:()=>new Promise<void>((done,fail)=>{
   // Blocked, it is deleted as soon as the last tab lets go, which every tab does when it is asked.
   const gone=indexedDB.deleteDatabase(DEVICE_COPY);gone.onsuccess=gone.onblocked=()=>{tell();done();};gone.onerror=()=>fail(gone.error);
  })
 });
}
