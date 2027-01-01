// What would be lost by signing out. The browser asks by itself when the tab is closed.
export const unsavedWork=new Set<string>();
const watchers=new Set<()=>void>();
export function setUnsaved(what:string,waits:boolean):void{if(waits)unsavedWork.add(what);else unsavedWork.delete(what);for(const seen of watchers)seen();}
export const watchUnsaved=(seen:()=>void)=>{watchers.add(seen);return()=>{watchers.delete(seen);};};
// Changes that wait on this device to be sent, in words, by the page they belong to. They outlast the page, so only a
// sign-out loses them.
const waitingWords=new Map<string,string>();
export const setWaitingToSend=(words:string,page='outings'):void=>{waitingWords.set(page,words);};
// Whatever holds unsaved text already asks before the tab closes. The same question decides here, so a new form that
// guards the tab is covered too.
export const holdsUnsavedText=()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
// Whether a form holds anything other than what it opened with. Spaces around a text are not counted.
export const typedOver=(now:unknown,opened:unknown):boolean=>{const plain=(form:unknown)=>JSON.stringify(form,(_,value:unknown)=>typeof value==='string'?value.trim():value);return plain(now)!==plain(opened);};
// Until it is let go, the browser asks before the tab closes, and signing out asks too. A form lets go when it
// leaves the page, as all do when the session ends, so that is never held up.
export function holdTab():()=>void{const ask=(event:Event)=>event.preventDefault();window.addEventListener('beforeunload',ask);return()=>window.removeEventListener('beforeunload',ask);}
// One question for all of it. `text`: a form holds typed text that is not saved. Null: nothing would be lost.
export const signOutQuestion=(text:boolean):string|null=>{const lost=[...unsavedWork,...[...waitingWords.values()].filter(Boolean),...(text?['Some text is not saved yet.']:[])];return lost.length?lost.join(' ')+' Sign out and lose it?':null;};
