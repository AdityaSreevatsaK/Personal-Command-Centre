import React,{useCallback,useMemo,useState} from 'react';
import {keepChoice,NO_CHOICE,taskDateText,typedTask,type DateChoice,type TypedTask} from './typed-task';
import './typed-date.css';
export const LAPSED='That time has just passed, so nothing was added. Check the date and add it again.';
type State=Readonly<{text:string;at:number;choice:DateChoice;lapsed:boolean}>;
export type Typed=State&Readonly<{task:TypedTask;type:(text:string)=>void;choose:(choice:DateChoice)=>void;readAgain:()=>void}>;
// The text, when it was typed and what was said about its date, so what is sent is what was shown.
export function useTypedTask():Typed{
 const [state,setState]=useState<State>(()=>({text:'',at:Date.now(),choice:NO_CHOICE,lapsed:false}));
 const type=useCallback((text:string)=>{const at=Date.now();setState(old=>({text,at,choice:keepChoice(old.choice,text,at),lapsed:false}));},[]);
 const choose=useCallback((choice:DateChoice)=>setState(old=>({...old,choice,lapsed:false})),[]);
 // For a time that went by before it was sent. The new reading is shown and needs another press.
 const readAgain=useCallback(()=>setState(old=>({...old,at:Date.now(),lapsed:true})),[]);
 const task=useMemo(()=>typedTask(state.text,state.choice,state.at),[state]);
 return {...state,task,type,choose,readAgain};
}
// The date read from a typed task. One press takes it off, or puts an unsure one on.
export function TypedDate({typed,locked,chosen}:{typed:Typed;locked:boolean;chosen:()=>void}){
 const {when,offer,phrase}=typed.task,shown=when??offer,text=shown?taskDateText(shown,typed.at):'';
 const choose=(choice:DateChoice)=>{typed.choose(choice);chosen();};
 return <>
  {when&&<button type="button" className="typed-date" aria-label={'Remove the date, '+text} disabled={locked} onClick={()=>choose({refused:phrase,accepted:null})}>{text}<span aria-hidden="true">×</span></button>}
  {offer&&<button type="button" className="typed-date" data-offer="true" disabled={locked} onClick={()=>choose({refused:null,accepted:phrase})}>Use {text}?</button>}
  <span className="home-hidden" role="status">{when?'Date read: '+text:offer?'Possible date, not used: '+text:''}</span>
 </>;
}
