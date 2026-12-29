// Success confirmations, and on request one action such as Undo. A failure or an unconfirmed write stays on
// its page, where it does not disappear by itself. Only when that page has been left is it a `problem` here.
export type ToastAction=Readonly<{label:string;run:()=>void}>;
export type Toast=Readonly<{id:number;message:string;action?:ToastAction;problem?:true}>;
let toasts:readonly Toast[]=[],last=0;
const listeners=new Set<()=>void>();
function publish(next:readonly Toast[]){toasts=next;for(const listener of listeners)listener();}
export const toastStore=Object.freeze({
 getSnapshot:():readonly Toast[]=>toasts,
 // Nothing is carried over to a later sign-in once the workspace has closed.
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);if(!listeners.size)toasts=[];};}
});
// A repeat replaces the one on screen, so a run of saves does not stack up.
function add(toast:Omit<Toast,'id'>):number{const id=++last;publish([...toasts.filter(({message})=>message!==toast.message),{...toast,id}]);return id;}
// Returns its id, for `dismissToast` once the action no longer applies.
export const showToast=(message:string,action?:ToastAction):number=>add({message,...(action?{action}:{})});
export const showProblem=(message:string,action:ToastAction):number=>add({message,action,problem:true});
export function dismissToast(id:number){if(toasts.some(toast=>toast.id===id))publish(toasts.filter(toast=>toast.id!==id));}
