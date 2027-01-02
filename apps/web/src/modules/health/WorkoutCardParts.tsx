// The cards of the workout tile: the workout of the week and the one for every day, each with its own state and its own
// buttons. For another day than today they show what that day holds, and nothing on them saves anything.
import React,{useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Saved,Session,Template} from '../../../../api/src/modules/health/workouts';
import {navigate} from '../workspace/route-focus';
import type {WorkoutView} from '../workspace/workspace-navigation';
import {kcalText} from './workout-energy';
import {minutesOf,shortSets} from './workout-lines';
import {longDate,sessionStatus,STATUS,templateSets,type Mark as MarkName} from './workout-model';
import {createPress} from './workout-press';
import {extraFacts,type FoundPart,type OpenPart,type OtherCard} from './workout-tile';
import {markLabel,useMarking,type Marking} from './WorkoutMarking';
import {DoButton,Shape,type WorkoutsData} from './WorkoutParts';
type Shown=Readonly<{kind:MarkName;facts:readonly string[];buttons:ReactNode;news?:string}>;
// Each fact stays in one piece, so that a line breaks between two of them. Only one too long for a phone, such as the next
// workout with its name, may break, or it would run under the button.
const line=(facts:readonly string[])=>facts.map(fact=>fact.length>20?fact:fact.replaceAll(' ','\u00a0')).join(' · ');
// A name and a sign of its own for each of the two, so that they are told apart without their colours.
const KINDS={home:'Home workout',daily:'Every day'} as const;
const SIGNS={home:'M4 11.2 12 4.5l8 6.7M6.2 9.6V19h11.6V9.6M10 19v-5h4v5',daily:'M5 11.5a7 7 0 0 1 12.2-4.2L19 9M19 5v4h-4M19 12.5a7 7 0 0 1-12.2 4.2L5 15M5 19v-4h4'} as const;
const Sign=({of}:{of:keyof typeof SIGNS})=><span className="wk-card-sign" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={SIGNS[of]}/></svg></span>;
type PartProps=Readonly<{at?:React.Ref<HTMLDivElement>;of:keyof typeof SIGNS;name:ReactNode;kind:MarkName;facts:readonly string[];news?:string|undefined;onClickCapture?:React.MouseEventHandler;children?:ReactNode;below?:ReactNode}>;
function Part({at,of,name,kind,facts,news,onClickCapture,children,below}:PartProps){
 const title=useId();
 // As a named group its buttons carry no snow either.
 return <div ref={at} tabIndex={-1} className="wk-card-part" data-of={of} role="group" aria-labelledby={title} onClickCapture={onClickCapture}><div className="wk-card-words"><p className="wk-card-kind"><Sign of={of}/>{KINDS[of]}</p><h4 id={title}>{name}</h4><p data-kind={kind}><Shape name={kind} size={18}/><span><span role="status">{news}</span>{!news&&line(facts)}</span></p></div>{children&&<div className="wk-dos">{children}</div>}{below}</div>;
}
export type OtherDay=Readonly<{date:string;home:OtherCard;extra:OtherCard|null}>;
// Only what was saved can be opened. Everything else about another day is on the Week tab.
export function OtherParts({date,home,extra,see,week}:OtherDay&Readonly<{see:(entry:Saved<Session>)=>void;week:()=>void}>){
 const open=({title,entry}:OtherCard)=>entry&&<button type="button" aria-label={'See it: '+title+', '+longDate(date)} onClick={()=>see(entry)}>See it</button>;
 return <div className="wk-card-parts"><Part of="home" name={home.title} kind={home.kind} facts={home.facts}>{open(home)??<button type="button" aria-label={'See it in the week: '+longDate(date)} onClick={week}>See it</button>}</Part>{extra&&<Part of="daily" name={extra.title} kind={extra.kind} facts={extra.facts}>{open(extra)}</Part>}</div>;
}
// `home` are the state and the button of the planned workout, and `extra` is null without a workout for every day. `kcalOf` is
// what the calories of a workout to do would be. `other` is the day that is shown in place of today. `notice` is the card's own.
type Props=Marking&Readonly<{data:WorkoutsData;home:Omit<PartProps,'of'>;extra:FoundPart|null;other:OtherDay|null;notice:string;start:(template:Template)=>void;resume:(part:OpenPart)=>void;see:(entry:Saved<Session>)=>void;kcalOf:(template:Template)=>number|null;href:(tab?:WorkoutView)=>string}>;
export function WorkoutCardParts({data,home,extra,other,notice,start,resume,see,kcalOf,href,...marking}:Props){
 const mark=useMarking(data,marking),{adding,stuck}=mark,{workouts,starting}=marking,busy=adding!==null||starting!==null,[press]=useState(()=>createPress()),{once}=press;
 const name=!extra?'':extra.state==='todo'?extra.template.name:extra.state==='begun'?extra.keeper.name:extra.entry.data.name;
 // What waits for a connection, or for an answer, is looked after on the Workouts page.
 const waits:Shown={kind:'part',facts:[],news:'Not saved yet',buttons:<button type="button" aria-label={'Open Workouts: '+name+' is not saved yet'} onClick={()=>navigate(href())}>Open</button>};
 function shown(extra:FoundPart):Shown{
  if(extra.state==='todo'){
   const {template}=extra,saving=adding===template.id,kcal=kcalOf(template);if(saving&&stuck)return waits;
   return {kind:'plan',facts:['To do',minutesOf(template,data.extras)+' min',...(kcal===null?[]:[kcalText(kcal)])],...(saving?{news:'Saving…'}:{}),
    buttons:<><DoButton to="play" label={(starting===template.id?'Starting ':'Start ')+name} disabled={busy} onClick={once(()=>start(template))}/>{templateSets(template)>0&&<DoButton to="tick" label={saving?'Saving '+name:markLabel(template)} waiting={saving} disabled={busy} onClick={once(()=>void mark.complete(template))}/>}</>};
  }
  if(extra.state!=='saved'){
   const session=extra.state==='open'?extra.entry.data:extra.keeper.getSnapshot().data;
   return {kind:'part',facts:[STATUS.doing[0],...(session?[shortSets(session)]:[])],buttons:<DoButton to="play" label={'Continue '+name} disabled={extra.state==='open'&&workouts.deleting(extra.entry.id)} onClick={once(()=>resume(extra))}/>};
  }
  const {entry}=extra,{id}=entry,[word,kind]=STATUS[sessionStatus(entry.data)],back=mark.takeBack(entry),removing=mark.removing(id);if(removing&&stuck)return waits;
  return {kind,facts:[word,...extraFacts(entry.data)],...(removing?{news:'Removing…'}:{}),
   buttons:!removing&&<><button type="button" aria-label={'See '+name+' of today'} onClick={()=>see(entry)}>See it</button>{back&&<button type="button" className="wellness-quiet" aria-label={back.label} disabled={workouts.deleting(id)} onClick={once(back.act)}>Undo</button>}</>};
 }
 const every=extra&&shown(extra),now=extra?.state+' '+every?.news,drawn=useRef(now);
 // Other buttons come to the same spot, so the second tap of a thumb must not act on them.
 useLayoutEffect(()=>{if(drawn.current!==now){drawn.current=now;press.drawn();}});
 return <div className="wk-card-side">{other?<OtherParts {...other} see={see} week={()=>navigate(href('week'))}/>:<div className="wk-card-parts"><Part of="home" {...home}/>
   {every&&<Part at={mark.card as React.Ref<HTMLDivElement>} of="daily" name={name} kind={every.kind} facts={every.facts} news={every.news} onClickCapture={event=>{if(press.early(event)){event.preventDefault();event.stopPropagation();}}}>{every.buttons}</Part>}</div>}
  <p className="wellness-hidden" role="status">{mark.said}</p>{(notice||mark.notice)&&<p className="wk-care" role="alert">{notice||mark.notice}</p>}</div>;
}
