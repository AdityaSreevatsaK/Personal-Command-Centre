// "Done" and "Undo" of a workout of today, for Today on the Workouts page and for the tile on Wellness.
import {useEffect,useRef,useState} from 'react';
import type {Saved,Session,Template} from '../../../../api/src/modules/health/workouts';
import {isExtra,usualMinutes} from '../../../../api/src/modules/health/workout-daily';
import {canReopen,completeToday,reopenMarked,undoComplete,type NotCompleted} from './workout-complete';
import {completeSession,markedWhole} from './workout-model';
import type {WorkoutsData} from './WorkoutParts';
import {isNeedless,type MonthsRead,type SessionKeeper,type WorkoutsClient} from './workouts-client';
// `starting` is the workout that is about to be started. `weighed` is done once the weight for the calories was read, or could
// not be; it is left out where that is known already. `retry` reads the list again.
export type Marking=Readonly<{profileId:string;starting:string|null;workouts:WorkoutsClient;months:Pick<MonthsRead,'from'|'to'>;still:()=>boolean;weighed?:()=>Promise<unknown>;retry:()=>void}>;
// What happened when nothing was recorded.
const NOT_MARKED:Readonly<Record<Exclude<NotCompleted,'late'>,string>>={there:'Today already has this workout, or another one in its place, from another device or tab, so nothing was added.',saving:'A workout of today is still being saved or removed, so nothing was added. Try again in a moment.',changed:'Your plan was changed elsewhere, so nothing was recorded. Check today\'s workout and press again.',unread:'Nothing was recorded, because your workouts could not be checked. See if you are online, then press again.'};
export const markLabel=({name}:Template)=>'Done: save '+name+' with its planned numbers';
// Marks a workout of today as complete, and takes that back. `adding` is the one that is on its way. `card` is the place of
// the workout for every day, and `box` that of the planned one.
export function useMarking(data:WorkoutsData,{profileId,workouts,months,still,starting,weighed,retry}:Marking){
 const {today,library,plan,extras}=data,[asking,setAsking]=useState<string|null>(null),[notice,setNotice]=useState(''),[said,setSaid]=useState(''),box=useRef<HTMLElement>(null),card=useRef<HTMLElement>(null),next=useRef<Readonly<{said:string;of:Session|Template;keeper?:SessionKeeper}>|null>(null);
 const waiting=workouts.unsaved(profileId).filter(({date})=>date===today),made=waiting.map(keeper=>keeper.getSnapshot()).find(({data:made,stored})=>stored.revision===0&&made?.status==='finished')?.data,adding=asking??(made?made.templateId??'':null);
 // Said once it is stored, and not before. The pressed button is gone then, so the focus moves to what took its place.
 useEffect(()=>{
  if(!next.current||adding!==null||waiting.length)return;const {said,of,keeper}=next.current,extra=isExtra(extras,plan,{templateId:'templateId' in of?of.templateId:of.id,date:today});next.current=null;
  if(keeper&&isNeedless(keeper))setNotice(NOT_MARKED.there);else setSaid(said);
  const {activeElement}=document;if(!activeElement||activeElement===document.body)(extra?card.current??box.current:box.current)?.focus({preventScroll:true});
 });
 async function complete(template:Template){
  if(adding!==null||starting!==null||!still())return;
  setAsking(template.id);setNotice('');
  const outcome=await completeToday({workouts,profileId,today,months,shown:completeSession(template,today,library,usualMinutes(extras,template.id)),still,...(weighed&&{weighed})});
  setAsking(null);if(typeof outcome==='object'){next.current={said:template.name+' is marked as complete.',of:template,keeper:outcome};return;}
  if(outcome!=='late')setNotice(NOT_MARKED[outcome]);
  // The list on the screen is out of date.
  if(outcome==='there'||outcome==='changed')retry();
 }
 const undo=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is not marked as complete any more.',of:entry.data};setNotice('');undoComplete(workouts,profileId,entry,usualMinutes(extras,entry.data.templateId));};
 const reopen=(entry:Saved<Session>)=>{next.current={said:entry.data.name+' is open again.',of:entry.data};setNotice('');reopenMarked(workouts,profileId,entry);};
 // How a saved workout is marked as not done again, or null when it holds something of the person's own.
 const takeBack=(entry:Saved<Session>):Readonly<{label:string;act:()=>void}>|null=>{
  const {data:session}=entry,{name}=session;
  return markedWhole(session,usualMinutes(extras,session.templateId))?{label:'Undo: '+name+' was not done today',act:()=>undo(entry)}:canReopen(entry)?{label:'Undo mark as done: open '+name+' again as it was',act:()=>reopen(entry)}:null;
 };
 return {box,card,adding,notice,said,complete,takeBack,removing:(id:string)=>waiting.some(keeper=>keeper.id===id&&keeper.getSnapshot().data===null),
  // Whether something of today could not be stored so far. Today on the Workouts page offers what can be done about it.
  stuck:waiting.some(keeper=>['waiting','changed','refused'].includes(keeper.getSnapshot().phase))};
}
