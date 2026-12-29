// The right side of the workout tile when there is a workout for every day: the workout of the week and that one, each
// with its own state and its own buttons. The left side of the tile goes on with the workout of the week.
import React,{useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Saved,Session,Template} from '../../../../api/src/modules/health/workouts';
import {navigate} from '../workspace/route-focus';
import type {WorkoutView} from '../workspace/workspace-navigation';
import {kcalText} from './workout-energy';
import {minutesOf,shortSets} from './workout-lines';
import {sessionStatus,STATUS,templateSets,type Mark as MarkName} from './workout-model';
import {createPress} from './workout-press';
import type {FoundPart,OpenPart} from './workout-tile';
import {markLabel,useMarking,type Marking} from './WorkoutMarking';
import {DoButton,Shape,type WorkoutsData} from './WorkoutParts';
type Shown=Readonly<{kind:MarkName;facts:readonly string[];buttons:ReactNode;news?:string}>;
// Each fact stays in one piece, so that a line breaks between two of them.
const line=(facts:readonly string[])=>facts.map(fact=>fact.replaceAll(' ','\u00a0')).join(' · ');
function Part({at,name,kind,facts,news,onClickCapture,children}:{at?:React.Ref<HTMLDivElement>;name:string;kind:MarkName;facts:readonly string[];news?:string|undefined;onClickCapture?:React.MouseEventHandler;children:ReactNode}){
 const title=useId();
 // As a named group its buttons carry no snow either.
 return <div ref={at} tabIndex={-1} className="wk-card-part" role="group" aria-labelledby={title} onClickCapture={onClickCapture}><div className="wk-card-words"><h4 id={title}>{name}</h4><p data-kind={kind}><Shape name={kind} size={18}/><span><span role="status">{news}</span>{!news&&line(facts)}</span></p></div><div className="wk-dos">{children}</div></div>;
}
// `home` are the state and the button of the planned workout. `kcalOf` is what the calories of a workout to do would be.
type Props=Marking&Readonly<{data:WorkoutsData;home:Readonly<{mark:MarkName;word:string;button:ReactNode}>;extra:FoundPart;start:(template:Template)=>void;resume:(part:OpenPart)=>void;see:(entry:Saved<Session>)=>void;kcalOf:(template:Template)=>number|null;href:(tab?:WorkoutView)=>string}>;
export function WorkoutCardParts({data,home,extra,start,resume,see,kcalOf,href,...marking}:Props){
 const mark=useMarking(data,marking),{adding,stuck}=mark,{workouts,starting}=marking,busy=adding!==null||starting!==null,[press]=useState(()=>createPress()),{once}=press;
 const name=extra.state==='todo'?extra.template.name:extra.state==='begun'?extra.keeper.name:extra.entry.data.name;
 // What waits for a connection, or for an answer, is looked after on the Workouts page.
 const waits:Shown={kind:'part',facts:[],news:'Not saved yet',buttons:<button type="button" aria-label={'Open Workouts: '+name+' is not saved yet'} onClick={()=>navigate(href())}>Open</button>};
 function shown():Shown{
  if(extra.state==='todo'){
   const {template}=extra,saving=adding===template.id,kcal=kcalOf(template);if(saving&&stuck)return waits;
   return {kind:'plan',facts:['To do',minutesOf(template,data.extras)+' min',...(kcal===null?[]:[kcalText(kcal)])],...(saving?{news:'Saving…'}:{}),
    buttons:<><DoButton to="play" label={(starting===template.id?'Starting ':'Start ')+name} disabled={busy} onClick={once(()=>start(template))}/>{templateSets(template)>0&&<DoButton to="tick" label={saving?'Saving '+name:markLabel(template)} waiting={saving} disabled={busy} onClick={once(()=>void mark.complete(template))}/>}</>};
  }
  if(extra.state!=='saved'){
   const session=extra.state==='open'?extra.entry.data:extra.keeper.getSnapshot().data;
   return {kind:'part',facts:[STATUS.doing[0],...(session?[shortSets(session)]:[])],buttons:<DoButton to="play" label={'Continue '+name} disabled={extra.state==='open'&&workouts.deleting(extra.entry.id)} onClick={once(()=>resume(extra))}/>};
  }
  const {entry}=extra,{id,data:{minutes,energy}}=entry,[word,kind]=STATUS[sessionStatus(entry.data)],back=mark.takeBack(entry),removing=mark.removing(id);if(removing&&stuck)return waits;
  return {kind,facts:[word,...(minutes===null?[]:[minutes+' min']),...(energy?[kcalText(energy.kcal)]:[])],...(removing?{news:'Removing…'}:{}),
   buttons:!removing&&<><button type="button" aria-label={'See '+name+' of today'} onClick={()=>see(entry)}>See it</button>{back&&<button type="button" className="wellness-quiet" aria-label={back.label} disabled={workouts.deleting(id)} onClick={once(back.act)}>Undo</button>}</>};
 }
 const {kind,facts,news,buttons}=shown(),now=extra.state+' '+news,drawn=useRef(now);
 // Other buttons come to the same spot, so the second tap of a thumb must not act on them.
 useLayoutEffect(()=>{if(drawn.current!==now){drawn.current=now;press.drawn();}});
 return <div className="wk-card-side"><div className="wk-card-parts"><Part name="Home workout" kind={home.mark} facts={[home.word]}>{home.button}</Part>
   <Part at={mark.card as React.Ref<HTMLDivElement>} name={name} kind={kind} facts={facts} news={news} onClickCapture={event=>{if(press.early(event)){event.preventDefault();event.stopPropagation();}}}>{buttons}</Part></div>
  <p className="wellness-hidden" role="status">{mark.said}</p>{mark.notice&&<p className="wk-care" role="alert">{mark.notice}</p>}</div>;
}
