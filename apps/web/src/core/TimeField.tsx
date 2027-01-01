// The one way to choose a time of day. The value is HH:MM, or '' for no time.
import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {readClock,showClock,splitClock,withClock,withHour,type ClockBox} from './clock-time';
import {useDismiss} from './use-dismiss';
import './time-field.css';
const HOURS=[1,2,3,4,5,6,7,8,9,10,11,12],MINUTES=['00','15','30','45'];
// As wide as the open choices in time-field.css.
const WIDTH=340;
// In a table that scrolls: the choices float over it, Esc also puts back the time they opened with, and there is no room
// for an explanation, so say gets the one about what was typed when the field is left.
export type TimeCell=Readonly<{id:string;error:string|undefined;say:(text:string)=>void}>;
export function TimeField({label,value,onChange,optional=false,disabled=false,cell}:{label:string;value:string;onChange:(value:string)=>void;optional?:boolean;disabled?:boolean;cell?:TimeCell}){
 const id=useId(),field=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),hourBox=useRef<HTMLInputElement>(null);
 const [opened,setOpened]=useState(false),[atEnd,setAtEnd]=useState(false),[draft,setDraft]=useState<Readonly<{box:ClockBox;text:string}>|null>(null),[problem,setProblem]=useState('');
 // Typing is read against the time the box opened with, so "1" on the way to "12" leaves no trace.
 const before=useRef(value),start=useRef(value),open=opened&&!disabled,floats=cell!==undefined,clock=splitClock(value);
 const send=(next:string|null)=>{if(next!==null&&next!==value)onChange(next);};
 const choose=(next:string|null)=>{setDraft(null);setProblem('');if(next!==null)before.current=next;send(next);};
 const close=(refocus:boolean)=>{setOpened(false);setDraft(null);if(refocus)trigger.current?.focus();};
 useDismiss(()=>open,()=>[field.current],reason=>{if(cell&&reason==='escape')send(start.current);close(reason==='escape');});
 // A table cuts off what stands out of it, so here the choices are placed on the screen, below the field or above it.
 useLayoutEffect(()=>{
  const box=panel.current;if(!box||!floats)return;
  const place=()=>{const at=trigger.current!.getBoundingClientRect(),below=at.bottom+5;box.style.left=Math.max(8,Math.min(at.left,document.documentElement.clientWidth-box.offsetWidth-8))+'px';box.style.top=(below+box.offsetHeight>innerHeight-8?Math.max(8,at.top-5-box.offsetHeight):below)+'px';};
  place();addEventListener('scroll',place,true);addEventListener('resize',place);return()=>{removeEventListener('scroll',place,true);removeEventListener('resize',place);};
 });
 useEffect(()=>{
  if(!open)return;
  // On a phone the choices come first, and the keyboard only when a box is tapped.
  if(!matchMedia('(pointer:coarse)').matches)hourBox.current?.focus({preventScroll:true});
  if(panel.current&&getComputedStyle(panel.current).position!=='fixed')panel.current.scrollIntoView({block:'nearest'});
 },[open]);
 function toggle(){
  if(open){close(false);return;}
  start.current=value;setAtEnd(trigger.current!.getBoundingClientRect().left+WIDTH>document.documentElement.clientWidth);setProblem('');setOpened(true);
 }
 const refused=({box,text}:{box:ClockBox;text:string})=>text.trim()!==''&&readClock(text,box,before.current)===null;
 const explain=({box,text}:{box:ClockBox;text:string})=>'“'+text.trim()+'” was not used. '+(box==='hour'?'Type an hour, or a whole time such as 3:07 pm.':'Type minutes from 0 to 59.');
 function typed(box:ClockBox,text:string){setDraft({box,text});setProblem('');send(readClock(text,box,before.current)??before.current);}
 function entered(event:React.KeyboardEvent){
  if(event.key!=='Enter')return;
  // Enter finishes the time, not the form around it.
  event.preventDefault();
  if(draft&&refused(draft)){setProblem(explain(draft));return;}
  close(true);
 }
 const box=(of:ClockBox,name:string,shown:string)=><label>{name}<input ref={of==='hour'?hourBox:undefined} inputMode="numeric" autoComplete="off" maxLength={10} placeholder="--" disabled={of==='minute'&&!clock} aria-invalid={problem!==''&&draft?.box===of||undefined} aria-describedby={problem?id+'problem':undefined} value={draft?.box===of?draft.text:shown}
  onFocus={event=>{before.current=value;event.target.select();}} onBlur={event=>{if(draft&&refused(draft)){setProblem(explain(draft));if(!field.current?.contains(event.relatedTarget))cell?.say(explain(draft));}setDraft(null);}} onChange={event=>typed(of,event.target.value)} onKeyDown={entered}/></label>;
 const why=problem&&<p id={id+'problem'} role="alert" className="time-problem">{problem}</p>;
 // A row of a table ends when the focus leaves it, so here a press takes the focus nowhere else. Safari would.
 const press=(event:React.MouseEvent)=>{const at=event.target as HTMLElement;if(!cell||at.closest('.time-typed label'))return;event.preventDefault();if(!panel.current?.contains(at))trigger.current!.focus();};
 return <div className="time-field" ref={field} data-open={open||undefined} onMouseDown={press}><label htmlFor={cell?.id??id+'time'} id={id+'label'}>{label}</label>
  <button ref={trigger} id={cell?.id??id+'time'} aria-describedby={cell?.error} type="button" className="time-trigger" aria-labelledby={id+'label '+id+'value'} aria-expanded={open} aria-controls={open?id+'choices':undefined} disabled={disabled} onClick={toggle}><span id={id+'value'}>{showClock(value)||(cell?'+ time':'Choose time')}</span></button>
  {open&&<div ref={panel} id={id+'choices'} className="time-choices" role="group" aria-label={label} data-floats={floats||undefined} data-end={!floats&&atEnd||undefined}>
   <div className="time-typed">{box('hour','Hour',clock?String(Number(clock.hour)):'')}<span aria-hidden="true">:</span>{box('minute','Minutes',clock?.minute??'')}
    <div className="time-period" role="group" aria-label="AM or PM">{(['AM','PM'] as const).map(period=><button key={period} type="button" disabled={!clock} aria-pressed={clock?.period===period} onClick={()=>choose(withClock(value,{period}))}>{period}</button>)}</div></div>
   <div className="time-hours" role="group" aria-label="Hour">{HOURS.map(hour=><button key={hour} type="button" aria-pressed={Number(clock?.hour)===hour} onClick={()=>choose(withHour(value,hour))}>{hour}</button>)}</div>
   <div className="time-minutes" role="group" aria-label="Minutes">{MINUTES.map(minute=><button key={minute} type="button" disabled={!clock} aria-pressed={clock?.minute===minute} onClick={()=>choose(withClock(value,{minute}))}>:{minute}</button>)}</div>
   <div className="time-end">{optional&&<button type="button" disabled={!value} onClick={()=>{choose('');close(true);}}>Clear time</button>}<button type="button" className="time-done" onClick={()=>close(true)}>Done</button></div>{cell&&why}
  </div>}
  {!cell&&why}
 </div>;
}
