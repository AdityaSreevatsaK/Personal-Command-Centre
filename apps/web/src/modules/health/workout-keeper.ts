// Keeps one record saved in the background while it is being changed. Rules:
// - One request at a time. Changes made meanwhile go together in the next one.
// - A request without a clear answer is never sent again. Its own key is checked first, and nothing
//   else is sent until that answer is known.
// - When the record was changed elsewhere, sending stops and the person chooses a version.
// What is on the screen is never replaced by itself. It lives in memory only.
export type Version<T>=Readonly<{revision:number;data:T|null}>;
// `needless`: refused, because what it says is stored already as another record.
export type Answer='saved'|'unsent'|'unknown'|'needless'|Readonly<{refused:number}>;
export type KeeperPort<T>=Readonly<{
 // Null data means that the record is to be removed.
 put(data:T|null,expected:number,key:string):Promise<Answer>;
 // Whether the request with this key was saved, or null without a clear answer. Once answered, that request can never apply later.
 check(key:string):Promise<boolean|null>;
 newest():Promise<Version<T>>;
 // False once the session has ended, so that nothing is tried again.
 active():boolean;
}>;
export type KeeperPhase='idle'|'saving'|'waiting'|'refused'|'changed';
export type KeeperState<T>=Readonly<{data:T|null;stored:Version<T>;phase:KeeperPhase;refusal:number;theirs:Version<T>|null}>;
export type Keeper<T>=Readonly<{
 getSnapshot():KeeperState<T>;
 change(data:T|null,pause?:number):void;
 // Sends what is held back by `auto: false`.
 save():void;
 // Tries again now, for example when the connection is back.
 retry():void;
 choose(version:'mine'|'theirs'):void;
 unsaved():boolean;
}>;
export const RETRY_AFTER=[2000,5000,15000,30000,60000] as const;
type Options<T>=Readonly<{
 stored:Version<T>;data:T|null;
 // With auto, changes are sent as they come. Otherwise only after `save`.
 auto:boolean;
 // A new record is not stored until there is something to keep.
 ready?:(data:T)=>boolean;
 // What to send instead of data that was refused, or null when nothing can be put right.
 mend?:(data:T,status:number)=>T|null;
 onChange?:()=>void;newKey?:()=>string;delays?:readonly number[];
}>;
export function createKeeper<T>(port:KeeperPort<T>,{stored,data,auto,ready=()=>true,mend=()=>null,onChange=()=>{},newKey=()=>crypto.randomUUID(),delays=RETRY_AFTER}:Options<T>):Keeper<T>{
 let state:KeeperState<T>={data,stored,phase:'idle',refusal:0,theirs:null},busy=false,asked=auto,failures=0,timer:ReturnType<typeof setTimeout>|undefined;
 let unclear:Readonly<{data:T|null;key:string}>|null=null;
 const set=(change:Partial<KeeperState<T>>)=>{state={...state,...change};onChange();};
 const different=()=>state.data!==state.stored.data;
 const worthKeeping=()=>different()&&(state.stored.revision>0||state.data!==null&&ready(state.data));
 // Only a save starts the pauses again. A check that is answered while saves go on failing does not.
 const saved=(sent:T|null)=>{failures=0;set({stored:{revision:sent===null?0:state.stored.revision+1,data:sent}});};
 const later=()=>{set({phase:'waiting'});if(port.active())plan(delays[Math.min(failures++,delays.length-1)]!);};
 function plan(ms:number){clearTimeout(timer);timer=setTimeout(()=>void run(),ms);}
 // True when nobody has to choose: only the revision moved on, as for another day of the same month, or
 // what is to be removed is gone already.
 async function onlyRevision():Promise<boolean>{
  set({phase:'changed',theirs:null});
  let theirs:Version<T>;try{theirs=await port.newest();}catch{return false;/* the person can ask again */}
  const {revision,data:was}=state.stored,same=theirs.revision!==revision&&JSON.stringify(theirs.data)===JSON.stringify(was),gone=state.data===null&&theirs.data===null;
  set(gone?{phase:'saving',stored:theirs}:same?{phase:'saving',stored:{revision:theirs.revision,data:was}}:{theirs});
  return gone||same;
 }
 async function run():Promise<void>{
  clearTimeout(timer);if(busy)return;busy=true;
  try{
   if(state.phase==='changed'&&(state.theirs||!await onlyRevision()))return;
   if(unclear){
    set({phase:'saving'});const answer=await port.check(unclear.key);
    if(answer===null){later();return;}
    const {data:sent}=unclear;unclear=null;if(answer)saved(sent);
   }
   while(asked&&worthKeeping()){
    const sent={data:state.data,key:newKey()};
    set({phase:'saving'});const answer=await port.put(sent.data,state.stored.revision,sent.key);
    if(answer==='saved'){saved(sent.data);continue;}
    if(answer==='unsent'){later();return;}
    if(answer==='unknown'){unclear=sent;later();return;}
    // Dropped, unless the person has changed it meanwhile: then it is a record of its own.
    if(answer==='needless'){if(state.data!==sent.data)continue;asked=auto;set({data:null,stored:{revision:0,data:null},phase:'idle',refusal:412});return;}
    // Certainly not saved. A later change is tried again under a new key.
    if(answer.refused===412||answer.refused===404){if(await onlyRevision())continue;return;}
    const mended=state.data===null?null:mend(state.data,answer.refused);if(mended){set({data:mended});continue;}
    asked=auto;set({phase:'refused',refusal:answer.refused});return;
   }
   asked=auto;set({phase:'idle',refusal:0});
  }finally{busy=false;}
 }
 return Object.freeze({
  getSnapshot:()=>state,
  change(next:T|null,pause=0){
   set({data:next,...(state.phase==='refused'?{phase:'idle' as const,refusal:0}:{})});
   // A check that is due keeps its own time, and a running request picks the change up when it ends.
   if(!busy&&!unclear&&asked&&state.phase!=='changed')plan(pause);
  },
  save(){asked=true;if(!unclear&&state.phase!=='changed')void run();},
  retry(){if(state.phase==='refused')asked=true;if(state.phase!=='idle')void run();},
  choose(version:'mine'|'theirs'){
   const {theirs}=state;if(state.phase!=='changed'||!theirs||busy)return;
   set({phase:'idle',theirs:null,stored:theirs,...(version==='theirs'?{data:theirs.data}:{})});
   if(version==='mine')asked=true;void run();
  },
  unsaved:()=>state.phase==='saving'||unclear!==null||worthKeeping()
 });
}
