// How far the background saving is, and the question when a record was changed elsewhere.
import React,{useEffect,useRef,useState} from 'react';
import type {Keeper} from './workout-keeper';
import {Icon,Sheet} from './WorkoutSheet';
const refusal=(status:number)=>status===409?'Not saved. There is no room for more in this record.':'Not saved. Check the values you entered, and the date and time of this device.';
export function SaveLine<T>({keeper}:{keeper:Keeper<T>}){
 const {phase,refusal:status}=keeper.getSnapshot(),trouble=phase==='waiting'?'Not saved yet':phase==='refused'?refusal(status):'';
 // Only trouble is announced: "Saved" after every set would talk over the person.
 return <span className="wk-saving"><span role="status">{trouble}</span>{!trouble&&(phase==='saving'?'Saving':keeper.unsaved()||phase==='changed'?'Not saved yet':'Saved')}{trouble&&<button type="button" className="wellness-quiet" onClick={()=>keeper.retry()}>Try now</button>}</span>;
}
function showQuestion(box:HTMLElement|null){box?.scrollIntoView({block:'nearest'});box?.focus({preventScroll:true});}
const MOST_LINES=5;
// `onOther` hears that the screen now shows the other version. `differs` names what is not the same. The question may lie far above the screen, so it comes into view and takes the focus: with
// both versions, or when the other one cannot be read. Often only the revision moved on, and then nobody is asked.
export function SaveChoice<T>({keeper,what,describe,differs,onOther}:{keeper:Keeper<T>;what:string;describe:(data:T|null)=>string;differs?:(theirs:T|null,mine:T|null)=>readonly string[];onOther?:(data:T|null)=>void}){
 const {phase,theirs,data}=keeper.getSnapshot(),box=useRef<HTMLDivElement>(null),asked=phase==='changed',known=theirs!==null;
 useEffect(()=>{if(!asked)return;const timer=setTimeout(()=>showQuestion(box.current),known?0:1500);return()=>clearTimeout(timer);},[asked,known]);
 if(phase!=='changed')return null;
 if(!theirs)return <div ref={box} tabIndex={-1} className="wellness-confirm" role="alert"><p>{what} changed on another device, so saving has stopped. Nothing on this screen is lost.</p><div className="wellness-actions"><button type="button" onClick={()=>keeper.retry()}>Compare the two versions</button></div></div>;
 const lines=differs?.(theirs.data,data)??[],more=lines.length-MOST_LINES;
 return <div ref={box} tabIndex={-1} className="wellness-confirm" role="alert"><p>{what} changed on another device, so saving has stopped. Which version do you want to keep?</p><p>Saved there: {describe(theirs.data)}. On this screen: {describe(data)}.</p>{lines.length>0&&<ul>{lines.slice(0,MOST_LINES).map((line,i)=><li key={i}>{line}</li>)}{more>0&&<li>And {more} more</li>}</ul>}<div className="wellness-actions"><button type="button" onClick={()=>keeper.choose('mine')}>Keep this screen</button><button type="button" onClick={()=>{keeper.choose('theirs');onOther?.(theirs.data);}}>Use the other version</button></div></div>;
}
const LATE='Not saved yet';
// The same on the page of a running workout, where only trouble is shown: a small sign that tells more when it is
// pressed. The question which version to keep comes up by itself, and by the sign again.
export function SaveSign<T>({keeper,...question}:{keeper:Keeper<T>}&Pick<Parameters<typeof SaveChoice<T>>[0],'what'|'describe'|'differs'|'onOther'>){
 const {phase,refusal:status,theirs}=keeper.getSnapshot(),[open,setOpen]=useState(false),asked=phase==='changed',known=theirs!==null,last=useRef('');
 // While it is tried again the sign stays, instead of coming and going.
 const word=last.current=asked?'Choose a version':phase==='waiting'||phase==='saving'&&last.current===LATE?LATE:phase==='refused'?'Not saved':'';
 // Often only the revision moved on, and then nobody is asked.
 useEffect(()=>{if(!asked)return;const timer=setTimeout(()=>setOpen(true),known?0:1500);return()=>clearTimeout(timer);},[asked,known]);
 useEffect(()=>{if(!word)setOpen(false);},[word]);
 return <><span className="wellness-hidden" role="status">{word}</span>{word&&<button type="button" className="wk-chip wk-unsaved" onClick={()=>setOpen(true)}><Icon name="unsaved" size={18}/>{word}</button>}
  {open&&word&&<Sheet title={asked?'Two versions':word} onClose={()=>setOpen(false)}>{asked?<SaveChoice keeper={keeper} {...question}/>
   :<><p>{phase==='refused'?refusal(status).replace(/^Not saved\. /,''):'It is tried again by itself. Leave Taiyou Home open until then, or this is lost.'}</p><button type="button" className="wk-do" onClick={()=>keeper.retry()}>Try now</button></>}</Sheet>}</>;
}
