import {opaque} from '../../../../api/src/modules/productivity/note-envelope';
import {createNotesClient,type ClientScope,type NoteKeys,type NotePort,type OpenNote} from './notes-client';
import {selectTaskNote,taskNoteText} from './task-note-content';
// This is the existing document port, scoped server-side to one retained task.
// A regular library port must never be adapted by filtering a partial page.
export interface TaskNotePort extends NotePort{readonly taskId:string}
export type TaskNoteBinding=Readonly<{scope:ClientScope;keys:NoteKeys;port:TaskNotePort;current:()=>boolean}>;
export type TaskNoteView=Readonly<{item:OpenNote|null;writable:boolean}>;
const fail=():never=>{throw Error('NOTE_UNAVAILABLE');};
export function createTaskNotesClient(taskId:string,binding:TaskNoteBinding){
 if(!opaque(taskId)||binding.port.taskId!==taskId)return fail();
 const client=createNotesClient(binding.scope,binding.keys,binding.port);
 let retired=false,busy=false,view:TaskNoteView|null=null;
 const current=()=>!retired&&binding.current();
 function requireCurrent(){if(!current())return fail();}
 async function exclusive<T>(action:()=>Promise<T>):Promise<T>{
  if(busy||!current())return fail();busy=true;
  try{const value=await action();requireCurrent();return value;}
  catch(e){view=null;throw e;}finally{busy=false;}
 }
 async function read(){view=null;requireCurrent();const writable=await client.syncAdmission();requireCurrent();
  const page=await client.list();requireCurrent();const item=selectTaskNote(taskId,page);
  view=Object.freeze({item,writable:writable&&!client.blocked()});return view;
 }
 return Object.freeze({
  read:()=>exclusive(read),
  save:(body:string)=>exclusive(async()=>{
   if(!view?.writable||client.blocked())return fail();const text=taskNoteText(taskId,body);if(!text)return fail();
   const before=view.item;if(before?.text.body===body)return view;view=null;
   const receipt=before?await client.replace(before.id,before.revision,text):await client.create(text);
   requireCurrent();const result=await read();
   if(result.item?.id!==receipt.id||result.item.revision!==receipt.revision||result.item.text.body!==body)return fail();return result;
  }),
  remove:()=>exclusive(async()=>{
   if(!view?.writable||!view.item||client.blocked())return fail();const before=view.item;view=null;
   await client.remove(before.id,before.revision);requireCurrent();const result=await read();if(result.item!==null)return fail();return result;
  }),
  reconcile:()=>exclusive(async()=>{view=null;await client.reconcile();requireCurrent();return read();}),
  current,retire(){retired=true;view=null;client.retire();}
 });
}
export type TaskNotesClient=ReturnType<typeof createTaskNotesClient>;
