// A plan that was left for this person and is still waiting. One for a profile without a plan is
// stored while the page loads, so this shows only what needs a word: there is a plan already, the
// file is wrong, or it could not be stored just now.
import React,{useState} from 'react';
import type {FileFault,WaitingPlan} from '../../../../api/src/modules/health/workouts';
import {problemText} from './exercise-import';
import {blocked,ConfirmDelete} from './WellnessForms';
import {replaced} from './WorkoutImportPanel';
import type {PlanProps} from './WorkoutsPlan';
// Spare exercises are stored while the page loads, so this too shows only what went wrong.
export function SparesWaiting({person,wrong,retry}:{person:string;wrong:FileFault|null;retry:()=>void}){
 if(!wrong)return <div className="wellness-notice"><p>New exercises are waiting for {person}, but they could not be stored just now.</p><button type="button" onClick={retry}>Try again</button></div>;
 const whole=wrong.place==='file'&&!wrong.field;
 return <div className="wellness-notice"><p>New exercises are waiting for {person}, but they cannot be used yet. {whole?'File: It must hold "spares" and "grows", and nothing else beside them.':problemText(wrong)}</p></div>;
}
export function WorkoutWaiting({waiting:{id,wrong},profileId,person,data:{plan,planRevision},client,write,fresh,retry}:PlanProps&{waiting:WaitingPlan;retry:()=>void}){
 const [asked,setAsked]=useState<number|null>(null),busy=blocked(write)||!fresh;
 if(wrong)return <div className="wellness-notice"><p>A plan is waiting for {person}, but it cannot be used yet. {problemText(wrong)}</p></div>;
 if(!plan)return <div className="wellness-notice"><p>A plan is waiting for {person}, but it could not be stored just now.</p><button type="button" disabled={busy} onClick={retry}>Try again</button></div>;
 // The question counts for the plan it named. When that one changes, it has to be asked again.
 if(asked===planRevision)return <ConfirmDelete label="Replace my plan" question={<>This replaces the plan of {person}: {replaced(plan)}. Workouts you have logged stay as they are, and so does one you have already started.</>} busy={busy} onCancel={()=>setAsked(null)} onDelete={()=>void client.write({command:'import-waiting-plan',profileId,id,expected:planRevision})}/>;
 return <div className="wellness-notice"><p>Another plan is waiting for {person}. Use it instead of the one you have? If you keep yours, the other one is removed.</p><button type="button" disabled={busy} onClick={()=>setAsked(planRevision)}>Use the other plan</button><button type="button" disabled={busy} onClick={()=>void client.write({command:'delete-waiting-plan',profileId,id})}>Keep my plan</button></div>;
}
