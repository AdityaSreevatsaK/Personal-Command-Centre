// What stands on the two cards of the workout tile on Wellness: the workout that the week plans, and the one for every day.
// Each card only ever looks at its own workouts, so neither stands for the other.
import {isExtra,type Daily} from '../../../../api/src/modules/health/workout-daily';
import {plannedOn,type PlanContent,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import type {Grow} from '../../../../api/src/modules/health/workout-step';
import {kcalText} from './workout-energy';
import {minutesOf,sessionChips} from './workout-lines';
import {dueToday,type Due,type Moved} from './workout-missed';
import {extraOn,plannedTemplate,sessionStatus,STATUS,type Mark} from './workout-model';
import type {SessionKeeper} from './workouts-client';
// `begun` was started here and left before its first set, so only this page knows of it. `none` is a day without one.
export type OpenPart=Readonly<{state:'open';entry:Saved<Session>}|{state:'begun';keeper:SessionKeeper}>;
export type FoundPart=OpenPart|Readonly<{state:'saved';entry:Saved<Session>}|{state:'todo';template:Template;moved?:Moved}>;
export type TilePart=FoundPart|Readonly<{state:'none'}>;
type Day=Readonly<{plan:PlanContent|null;sessions:readonly Saved<Session>[];today:string;extras:Daily;grows:readonly Grow[]}>;
type Parts=Readonly<{home:TilePart;extra:FoundPart|null}>;
// `extra` is null when today has no workout for every day, also when the week plans that very one.
export const tileParts=(data:Day,begun:readonly SessionKeeper[]):Parts=>partsOf(data,begun,dueToday(data));
function partsOf({plan,sessions,today,extras,grows}:Day,begun:readonly SessionKeeper[],{template,moved}:Due):Parts{
 const here=sessions.filter(({data})=>data.date===today),left=begun.filter(({date})=>date===today);
 const side=(every:boolean,template:Template|null,moved:Moved|null=null):TilePart=>{
  const mine=here.filter(({data})=>isExtra(extras,plan,data)===every),open=mine.filter(({data})=>data.status==='open').at(-1),saved=mine.at(-1);
  if(open)return {state:'open',entry:open};
  const keeper=left.find(({getSnapshot})=>{const {data}=getSnapshot();return data!==null&&isExtra(extras,plan,data)===every;});
  return keeper?{state:'begun',keeper}:saved?{state:'saved',entry:saved}:template?{state:'todo',template,...(moved&&{moved})}:{state:'none'};
 };
 const extra=side(true,extraOn(plan,extras,today,grows));
 return {home:side(false,template,moved),extra:extra.state==='none'?null:extra};
}
// The workout for every day in a few numbers, once it is saved.
export const extraFacts=({minutes,energy}:Session):readonly string[]=>[...(minutes===null?[]:[minutes+' min']),...(energy?[kcalText(energy.kcal)]:[])];
// A card of a day that is not today. It can be looked at and never logged from here, so it holds no template: only what to
// show, and the saved workout that can be opened.
export type OtherCard=Readonly<{title:string;kind:Mark;facts:readonly string[];entry?:Saved<Session>}>;
export function otherDay(data:Day,date:string,kcalOf:(template:Template)=>number|null):Readonly<{home:OtherCard;extra:OtherCard|null}>{
 const {plan,today,extras}=data,past=date<today,planned=plannedOn(plan,date),{home,extra}=partsOf({...data,today:date},[],{template:plannedTemplate(plan,date,data.grows),moved:null}),missed=(title:string):OtherCard=>({title,kind:'none',facts:[STATUS.none[0]]});
 const card=(part:TilePart|null,factsOf:(session:Session)=>readonly string[]):OtherCard|null=>{
  if(part?.state==='open'||part?.state==='saved'){const {entry}=part,[word,kind]=STATUS[sessionStatus(entry.data)];return {title:entry.data.name,kind,facts:[word,...factsOf(entry.data)],entry};}
  if(part?.state!=='todo')return null;
  const {template}=part,kcal=kcalOf(template);
  return past?missed(template.name):{title:template.name,kind:'plan',facts:[STATUS.planned[0],minutesOf(template,extras)+' min',...(kcal===null?[]:[kcalText(kcal)])]};
 };
 // Before it was marked as the workout for every day it was not missed.
 const marked=extra?.state!=='todo'||!past||extras.some(({templateId,from,to})=>templateId===extra.template.id&&from<=date&&(to===null||date<=to));
 return {extra:marked?card(extra,extraFacts):null,home:card(home,sessionChips)
  // A workout that is gone from the plan since still has the name that it had.
  ??(planned?.kind==='workout'?missed(planned.name):planned?.kind==='rest'?{title:'Recovery',kind:'rest',facts:['Rest day']}:past&&!planned?{title:'Nothing recorded',kind:'none',facts:[STATUS.unknown[0]]}:{title:'Nothing planned',kind:'none',facts:['No workout on this day']})};
}
