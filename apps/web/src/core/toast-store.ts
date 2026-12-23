// Success confirmations only. A failure or an unconfirmed write stays on its page,
// where it does not disappear by itself.
export type Toast=Readonly<{id:number;message:string}>;
let toasts:readonly Toast[]=[],last=0;
const listeners=new Set<()=>void>();
function publish(next:readonly Toast[]){toasts=next;for(const listener of listeners)listener();}
export const toastStore=Object.freeze({
 getSnapshot:():readonly Toast[]=>toasts,
 // Nothing is carried over to a later sign-in once the workspace has closed.
 subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);if(!listeners.size)toasts=[];};}
});
// A repeat replaces the one on screen, so a run of saves does not stack up.
export function showToast(message:string){publish([...toasts.filter(toast=>toast.message!==message),{id:++last,message}]);}
export function dismissToast(id:number){publish(toasts.filter(toast=>toast.id!==id));}
