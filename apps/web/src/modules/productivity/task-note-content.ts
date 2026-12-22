import {exact,opaque,MAX_NOTE_BYTES} from '../../../../api/src/modules/productivity/note-envelope';
export type TaskNoteText=Readonly<{kind:'task-note';title:'Task notes';body:string;taskId:string}>;
// The task binding is inside the authenticated ciphertext as well as in the
// server-owned document scope. No ordinary task payload contains this body.
export function encodeTaskNoteText(value:unknown):Uint8Array|null{
 if(!exact(value,['kind','title','body','taskId'])||value.kind!=='task-note'||value.title!=='Task notes'||!opaque(value.taskId)||typeof value.body!=='string'||value.body.length>MAX_NOTE_BYTES||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value.body))return null;
 const raw=new TextEncoder().encode(JSON.stringify({kind:'task-note',title:'Task notes',body:value.body,taskId:value.taskId}));
 if(raw.length>MAX_NOTE_BYTES){raw.fill(0);return null;}return raw;
}
export function taskNoteText(taskId:string,body:string):TaskNoteText|null{
 const value:TaskNoteText={kind:'task-note',title:'Task notes',body,taskId};
 const raw=encodeTaskNoteText(value);if(!raw)return null;raw.fill(0);return value;
}
export function isTaskNoteFor(value:unknown,taskId:string):value is TaskNoteText{
 if(!exact(value,['kind','title','body','taskId'])||value.taskId!==taskId)return false;
 const raw=encodeTaskNoteText(value);if(!raw)return false;raw.fill(0);return true;
}
// A task-scoped server query must return a complete zero-or-one result. An
// incomplete page, duplicate or wrong-task record is an error, not absence.
export function selectTaskNote<T extends {text:unknown}>(taskId:string,page:{items:readonly T[];nextCursor:string|null}):T|null{
 if(!opaque(taskId)||page.nextCursor!==null||!Array.isArray(page.items)||page.items.length>1)throw Error('NOTE_UNAVAILABLE');
 const record=page.items[0];if(record===undefined)return null;
 if(!isTaskNoteFor(record.text,taskId))throw Error('NOTE_UNAVAILABLE');return record;
}
