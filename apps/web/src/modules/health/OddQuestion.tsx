// The one question the Wellness forms ask before saving values that look like a typing slip.
import React,{useEffect,useId,useRef,useState,type MouseEvent} from 'react';
// `field` names the input the question is about.
export type Odd=Readonly<{field:string;text:string}>;
// `asks` shows the question and says whether there is one. An answer covers only the values it
// names, so a form calls `withdraw` when any of them, or the day, changes.
export function useOddQuestion(){
 const [odd,setOdd]=useState<readonly Odd[]>([]),withdraw=()=>setOdd(now=>now.length?[]:now);
 return {odd,withdraw,asks:(found:readonly Odd[])=>{if(found.length)setOdd(found);else withdraw();return found.length>0;}};
}
// Taking the focus can scroll "Save anyway" under a finger that taps Save twice, so an answer
// counts only after the question has been up for longer than a double tap takes.
const DOUBLE_TAP_MS=600;
export function useDeliberate(answer:()=>void){
 const [shown]=useState(()=>performance.now());
 return ({timeStamp}:MouseEvent)=>{if(timeStamp-shown>DOUBLE_TAP_MS)answer();};
}
// It stands inside its form, where each input names its value in data-field. It takes the focus
// each time it is asked, and "Change it" goes to the first value it names.
export function OddQuestion({odd,busy,onSave,onChange}:{odd:readonly Odd[];busy:boolean;onSave:()=>void;onChange:()=>void}){
 const change=useRef<HTMLButtonElement>(null),id=useId(),save=useDeliberate(onSave);
 useEffect(()=>{change.current?.focus();},[odd]);
 const back=({currentTarget:{form}}:MouseEvent<HTMLButtonElement>)=>{onChange();form?.querySelector<HTMLInputElement>('[data-field='+odd[0]?.field+']')?.focus();};
 return <div className="wellness-confirm" role="group" aria-label="Check before saving"><div id={id}>{odd.map(({text},i)=><p key={i}>{text}</p>)}<p>Nothing has been saved yet.</p></div><div className="wellness-actions"><button type="button" className="wellness-primary" disabled={busy} onClick={save}>Save anyway</button><button ref={change} type="button" aria-describedby={id} onClick={back}>Change it</button></div></div>;
}
