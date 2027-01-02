import type {Detail} from '../../../../api/src/modules/productivity/handler';
// Every confirmed save of this page, whichever form sent it, so that a due notice knows of it without asking the
// server. Nothing is kept here. `item`: null once it is deleted, undefined when the reply did not hold it.
export type PlannerSave=Readonly<{id:string;item:Detail|null|undefined}>;
const listeners=new Set<(save:PlannerSave)=>void>();
export const tellSaved=(save:PlannerSave)=>{for(const listener of [...listeners])listener(save);};
export function onPlannerSave(listener:(save:PlannerSave)=>void):()=>void{listeners.add(listener);return()=>{listeners.delete(listener);};}
