// The large card at the top of Wellness: a day with its workouts, and the days of the week to choose from. It starts with
// today, where the name of a workout leads to its exercises, or straight back into one that is open.
import React,{useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {mondayOf,plannedOn,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {monthOf,type WellnessDay} from '../../../../api/src/modules/health/wellness';
import {usualMinutes,usualMinutesOn} from '../../../../api/src/modules/health/workout-daily';
import {HomeIcon} from '../workspace/HomeIcon';
import {navigate,useRouteFocus} from '../workspace/route-focus';
import {ViewLink} from '../workspace/ViewLink';
import {plainWorkspaceClick,type WorkoutView} from '../workspace/workspace-navigation';
import {bodies} from './day-energy';
import {useReading,useSeenAgain} from './use-reading';
import {addDays} from './wellness-series';
import {bodyOn,kcalText,workoutKcal} from './workout-energy';
import {minutesOf,sessionChips,shortSets} from './workout-lines';
import {dueOn,insteadText,movedText} from './workout-missed';
import {completeSession,longDate,sessionStatus,startSession,STATUS,type Mark as MarkName} from './workout-model';
import {keepSpace,lineHeight} from './workout-card-space';
import {otherDay,tileParts,type OpenPart,type TilePart} from './workout-tile';
import {WorkoutCardParts,type OtherDay} from './WorkoutCardParts';
import {useStarting,useToday,WeekMarks,workoutsData,type WorkoutsData} from './WorkoutParts';
import {newestRead,type WorkoutsClient,type WorkoutsRead} from './workouts-client';
// `word` and `mark` say how far it is.
type Face=Readonly<{title:string;word:string;mark:MarkName;chips:readonly string[];action:string;main?:boolean;wait?:boolean;to:string;same?:boolean;act:()=>void|Promise<void>;instead?:Readonly<{label:string;act:()=>void|Promise<void>}>}>;
// What a press does. The workout for every day uses the same.
type Acts=Readonly<{starting:boolean;start:(template:Template)=>Promise<void>;resume:(part:OpenPart)=>void;see:(entry:Saved<Session>)=>void;kcalOf:(template:Template)=>number|null}>;
// `to` is where the name leads. With `same` that needs what the button does, such as opening the one workout.
// `days` and `heightMm` are what Wellness knows of the person, for the calories of a planned workout.
// `corner` is the top right of Wellness, where the way to an empty Workouts page stands instead of a card.
type Props={days:readonly WellnessDay[]|null;heightMm:number|null;workouts:WorkoutsClient;profileId:string;version:number;attempt:number;ready:boolean;space:ReactNode;corner:HTMLElement|null;href:(tab?:WorkoutView)=>string};
function nextPlanned(data:WorkoutsData):string{
 const {plan,today}=data;
 for(let days=1;days<8;days++){const date=addDays(today,days),planned=plannedOn(plan,date);if(planned?.kind!=='workout')continue;
  const {template,moved}=dueOn(data,date);return (moved&&template?template.name:planned.name)+' '+(days===1?'tomorrow':'on '+longDate(date).split(' ')[0])+(moved?', '+movedText(moved).replace('Moved','moved'):'');
 }
 return '';
}
// The workout that the week plans. Null without a plan, unless something was logged today: one small line is enough then.
function face(data:WorkoutsData,home:TilePart,{starting,start,resume,see,kcalOf}:Acts,{workouts,href}:Props):Face|null{
 const {plan,today,extras}=data;
 if(home.state==='open'){const {id,data:{name},data:session}=home.entry;return {title:name,word:STATUS.doing[0],mark:'part',chips:[shortSets(session)],action:'Continue',main:true,wait:workouts.deleting(id),to:href('log'),same:true,act:()=>resume(home)};}
 if(home.state==='begun')return {title:home.keeper.name,word:STATUS.doing[0],mark:'part',chips:[],action:'Continue',main:true,to:href('log'),same:true,act:()=>resume(home)};
 if(home.state==='todo'){const {template,moved}=home,kcal=kcalOf(template);return {title:template.name,word:'To do',mark:'plan',chips:[...(moved?[movedText(moved)]:[]),minutesOf(template,extras)+' min',...(kcal===null?[]:[kcalText(kcal)])],action:'Start',main:true,wait:starting,to:href(),act:()=>start(template),...(moved&&{instead:{label:insteadText(moved),act:()=>start(moved.light)}})};}
 if(home.state==='saved'){const {entry}=home,[word,mark]=STATUS[sessionStatus(entry.data)];return {title:entry.data.name,word,mark,chips:sessionChips(entry.data),action:'See it',to:href('history'),same:true,act:()=>see(entry)};}
 if(!plan?.templates.length)return null;
 const next=nextPlanned(data),rest=plannedOn(plan,today)?.kind==='rest';
 return {title:rest?'Recovery':'Nothing planned',word:rest?'Rest day':'Nothing planned',mark:'rest',chips:next?[next]:[],action:'Open Workouts',to:href(),act:()=>navigate(href())};
}
// Shows nothing when workouts are not set up or could not be read. Until it knows, `space` keeps
// its place, and the daily records below never wait for it.
export function WorkoutCard(props:Props){
 const {workouts,profileId,version,attempt,ready,space,corner,href,days,heightMm}=props,title=useId(),box=useRef<HTMLElement>(null),setUp=useRef<HTMLElement>(null),{today,still,notice,tell}=useToday(),seen=useSeenAgain(useRouteFocus().active),{starting,free}=useStarting(workouts,profileId,{still,tell}),[again,setAgain]=useState(0),[picked,setPicked]=useState<Readonly<{day:string;on:string}>|null>(null),from=monthOf(mondayOf(today)),to=monthOf(today);
 // A chosen day only holds while today is the day it was chosen on. After midnight the card starts with today again.
 const day=picked?.on===today?picked.day:today;
 useSyncExternalStore(workouts.subscribe,workouts.getSnapshot,workouts.getSnapshot);
 // Before anything is seen, so that no number changes in front of the person.
 useLayoutEffect(()=>{if(!days)return;const bodyFor=bodies(days);workouts.weigh(profileId,date=>bodyFor(date,heightMm));},[workouts,profileId,days,heightMm]);
 const {data:found,failure}=useReading<WorkoutsRead>(signal=>workouts.load(profileId,from,to,signal),profileId,version,seen*1e11+(attempt+again)*1e8+Number(to.replace('-',''))),read=newestRead(found,workouts.latest(profileId),from,to);
 // Only the height of today is kept, and without a notice, which comes and goes.
 useEffect(()=>{const {current}=box;if(read&&!current&&ready){if(!setUp.current)keepSpace(profileId,null);else if(setUp.current.offsetHeight)keepSpace(profileId,lineHeight(setUp.current));}else if(day===today&&current?.offsetHeight&&!current.querySelector('.wk-care'))keepSpace(profileId,Math.round(current.offsetHeight+parseFloat(getComputedStyle(current).marginBottom)));});
 if(!ready)return null;
 if(!read)return failure?null:space;
 if(read.state!=='ready')return null;
 const data=workoutsData(read,workouts,today),{months}=read,{home,extra}=tileParts(data,workouts.begun(profileId)),log=()=>navigate(href('log'));
 const acts:Acts={starting:starting!==null,kcalOf:template=>{const session=completeSession(template,today,data.library,usualMinutes(data.extras,template.id));return workoutKcal(session,bodyOn(days??[],heightMm,today),usualMinutesOn(data.extras,session));},
  start:async template=>{if(!await free(data,months,template.id))return;workouts.open(profileId,startSession(template,today,Date.now(),data.library),true);log();},
  resume:part=>{if(part.state==='begun')workouts.reopen(part.keeper);else if(workouts.deleting(part.entry.id))return;else workouts.open(profileId,part.entry,true);log();},
  see:({id})=>{workouts.show(id);navigate(href('history'));}},shown=face(data,home,acts,props);
 if(!shown)return corner&&createPortal(<nav ref={setUp} className="wellness-setup" aria-label="Workouts"><ViewLink href={href()} selected={false}>{data.library.length?'See your exercises':<><HomeIcon name="plus"/>Set up Workouts</>}</ViewLink></nav>,corner);
 const {title:name,word,mark,chips,action,main,wait,to:way,same,act,instead}=shown,other:OtherDay|null=day===today?null:{date:day,...otherDay(data,day,acts.kcalOf)},[weekday]=longDate(day).split(' ');
 const own=<a className="wk-card-name" href={way} onClick={event=>{if(same&&plainWorkspaceClick(event)){event.preventDefault();void act();}}}>{name}</a>,button=<button type="button" className={main?'wellness-primary':undefined} disabled={wait} onClick={()=>void act()}>{action}</button>,light=instead&&<button type="button" className="wk-instead" disabled={wait} onClick={()=>void instead.act()}>{instead.label}</button>;
 const heading=(other?weekday:'Today')+'’s workout'+((other?other.extra:extra)?'s':'');
 return <section ref={box} className="wellness-panel workouts wk-look wk-card" aria-labelledby={title}><div className="wk-card-today"><h3 id={title}>{heading}</h3><p>{longDate(day)}</p></div>
  <WeekMarks data={data} day={day} onPick={date=>setPicked({day:date,on:today})}/>
  <p className="wellness-hidden" role="status">{picked&&heading+'. '+(other?[other.home,...(other.extra?[other.extra]:[])].map(({title,facts})=>title+': '+facts[0]).join('. '):longDate(day))}</p>
  <WorkoutCardParts data={data} home={{name:own,kind:mark,facts:[word,...chips],children:button,below:light}} extra={extra} other={other} notice={notice} {...acts} starting={starting} href={href} profileId={profileId} workouts={workouts} months={months} still={still} retry={()=>setAgain(n=>n+1)}/></section>;
}
