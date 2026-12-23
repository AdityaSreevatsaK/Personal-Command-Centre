import {decodeLibraryStamp,decodeTaskNote,taskNoteContent,taskNotePath,type TaskNoteContent} from '../../../../../packages/shared-core/private-library';
import {ReadError} from '../../core/scoped-read';
import {featureTransport,readData,type FeatureSession} from '../workspace/feature-read';
export type OpenTaskNote=Readonly<{state:'unavailable'|'unreadable'}|{state:'ready';revision:number|null;body:string}>;
// unconfirmed: it was sent and no answer came back. Every save names the
// revision it replaces, so reading the note again is enough to recover.
export type TaskNoteSave=Readonly<{state:'saved';revision:number}|{state:'invalid'|'changed'|'refused'|'unconfirmed'}>;
export type TaskNotes=Readonly<{load:(taskId:string,signal:AbortSignal)=>Promise<OpenTaskNote>;save:(taskId:string,revision:number|null,body:string)=>Promise<TaskNoteSave>}>;
const WRITE_TIMEOUT=20000;
// Task notes belong to the Notes feature, not to the planner: nothing here can
// hold back a task change.
export function createTaskNotes(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):TaskNotes{
 const read=featureTransport(session,instanceKey,'notes',p=>p.startsWith(taskNotePath()+'/'),transport);
 return Object.freeze({
  async load(taskId:string,signal:AbortSignal):Promise<OpenTaskNote>{
   const reply=decodeTaskNote(await readData(read,taskNotePath(taskId),signal),taskId);
   if(!reply)throw new ReadError('failed');
   if(!reply.available)return {state:'unavailable'};
   const {note}=reply;
   if(!note)return {state:'ready',revision:null,body:''};
   return note.content?{state:'ready',revision:note.revision,body:note.content.body}:{state:'unreadable'};
  },
  async save(taskId:string,revision:number|null,body:string):Promise<TaskNoteSave>{
   const content:TaskNoteContent|null=taskNoteContent({body:body.replace(/\r\n?/g,'\n')});
   if(!content)return {state:'invalid'};
   let sent=false;
   try{
    const signal=AbortSignal.timeout(WRITE_TIMEOUT);
    if(!await session.verifyFeature(instanceKey,'notes',signal)||signal.aborted)return {state:'refused'};
    const csrf=session.csrfFor(instanceKey);if(!csrf)return {state:'refused'};
    sent=true;
    const r=await transport(revision===null?taskNotePath():taskNotePath(taskId),{method:revision===null?'POST':'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':crypto.randomUUID(),...(revision===null?{}:{'If-Match':'"'+revision+'"'})},body:JSON.stringify(revision===null?{id:taskId,content}:{content}),credentials:'same-origin',cache:'no-store',redirect:'error',signal});
    if(r.status===401||r.status===403)session.invalidate(instanceKey);
    if(r.status===412)return {state:'changed'};
    if(r.status>=400&&r.status<500)return {state:'refused'};
    const reply:unknown=await r.json(),stamp=r.ok?decodeLibraryStamp((reply as {data?:unknown}|null)?.data):null;
    return stamp?.id===taskId&&stamp.revision===(revision??0)+1?{state:'saved',revision:stamp.revision}:{state:'unconfirmed'};
   }catch{return {state:sent?'unconfirmed':'refused'};}
  }
 });
}
