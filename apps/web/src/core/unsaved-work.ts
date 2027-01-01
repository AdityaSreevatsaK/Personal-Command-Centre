// What would be lost by signing out. The browser asks by itself when the tab is closed.
export const unsavedWork=new Set<string>();
const watchers=new Set<()=>void>();
export function setUnsaved(what:string,waits:boolean):void{if(waits)unsavedWork.add(what);else unsavedWork.delete(what);for(const seen of watchers)seen();}
export const watchUnsaved=(seen:()=>void)=>{watchers.add(seen);return()=>{watchers.delete(seen);};};
// Changes that wait on this device to be sent, in words. They outlast the page, so only a sign-out loses them.
let waitingWords='';
export const setWaitingToSend=(words:string):void=>{waitingWords=words;};
// One question for all of it. `text`: a form holds typed text that is not saved. Null: nothing would be lost.
export const signOutQuestion=(text:boolean):string|null=>{const lost=[...unsavedWork,...(waitingWords?[waitingWords]:[]),...(text?['Some text is not saved yet.']:[])];return lost.length?lost.join(' ')+' Sign out and lose it?':null;};
