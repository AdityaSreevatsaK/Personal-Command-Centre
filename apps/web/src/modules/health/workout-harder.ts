// When the app may ask "Ready for a bit more?", and what it then proposes. Pure functions. The person decides:
// nothing here changes a plan. The numbers are what is usual, not a proven dose.
import {plannedOn,resolveTemplate,SECTION_KEYS,sessionResult,stageOn,WORKOUT_LIMITS,type Discomfort,type PlanContent,type PlanInput,type PlanLine,type Saved,type Section,type Session,type SessionItem,type Target,type Template} from '../../../../api/src/modules/health/workouts';
import {dailyMark,isExtra,type Daily} from '../../../../api/src/modules/health/workout-daily';
import {grownTemplate,type BodyPart,type Grow,type ReadStep,type Spare,type SpareGroup} from '../../../../api/src/modules/health/workout-step';
import {lineOf,type LibraryEntry} from './workout-library';
import {plannedMinutes} from './workout-lines';
import {isWorrying,listed,replacement} from './workout-model';
import {addDays} from './wellness-series';
export const HARDER={
 // Before the app asks: days and finished workouts of the same content, how many of the last ones were complete, and the share of planned days that was kept.
 days:14,workouts:6,complete:2,kept:.8,
 // A gap of so many days is a break, and the count begins again after it. Pain, "Hard" or an early stop keeps the app quiet for so long, and
 // pain that is still there for as long as it is.
 breakDays:10,recentDays:14,
 // At most this much more in a week, counted in sets of the main part.
 weekly:.3,
 // One more set for so many exercises of a workout, never above so many sets.
 linesWithSets:2,sets:5,newSets:2,
 // The most reps, and the longest hold in seconds, that "More reps" leads to.
 reps:15,seconds:60,
 // From then on a new exercise makes sense, above so many minutes more sets do not, and below so many sets in a week a part of the body gets little work.
 sameDays:42,minutes:45,fewSets:4
} as const;
export type Kind='reps'|'sets'|'new';
export type Setup=Readonly<{plan:PlanContent;library:readonly LibraryEntry[];step:ReadStep|null;today:string;extras:Daily}>;
type Known=Setup&Readonly<{sessions:readonly Saved<Session>[]}>;
const DAY_MS=86400000,daysBetween=(from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/DAY_MS);

// A finished build-up says how many sets every line has, so its numbers go into the plan and it is taken off. Going
// back puts it there again, because the whole earlier plan returns.
export const foldedPlan=(plan:PlanContent,today:string):PlanInput=>({templates:plan.templates.map(template=>resolveTemplate(plan,template,today)),week:plan.week,buildUp:null});
// The same without the workout for every day, which stays as it is and never counts as work of the week. Whatever is
// proposed starts from here.
function askedPlan({plan,today,extras}:Pick<Setup,'plan'|'today'|'extras'>):PlanInput{
 const folded=foldedPlan(plan,today),own=dailyMark(extras)?.templateId;return own===undefined?folded:{...folded,templates:folded.templates.filter(({id})=>id!==own)};
}
// The workouts that say something about the planned ones.
const others=({plan,sessions,extras}:Pick<Known,'plan'|'sessions'|'extras'>)=>{const own=dailyMark(extras)?.templateId;return sessions.filter(({data})=>data.templateId!==own&&!isExtra(extras,plan,data));};
export function buildUpAhead({buildUp}:Pick<PlanContent,'buildUp'>,today:string):boolean{const here=stageOn(buildUp,today);return !!buildUp&&!!here&&(today<buildUp.from||here.at<buildUp.stages.length-1);}
// Left out: neck, warm-up, stretching, circuits and stairs. Extras are no hard work either.
const isWork=({section,circuit,unit}:Pick<PlanLine,'section'|'circuit'|'unit'>)=>section==='main'&&circuit===null&&unit!=='climbs';
type Used=Readonly<{template:Template;days:number}>;
// The workouts of the week with the number of their days. Without a week, each counts once.
function usedIn({templates,week}:PlanInput):readonly Used[]{
 const used=templates.map(template=>({template,days:week.filter(day=>day===template.id).length})),planned=used.filter(({days})=>days>0);
 return planned.length?planned:used.map(({template})=>({template,days:1}));
}
// One that the person keeps out of every build-up stays as it is, unless all of them are like that.
const growing=(plan:PlanInput)=>{const used=usedIn(plan),own=used.filter(({template})=>!template.steady);return own.length?own:used;};
export const weeklySets=(plan:PlanInput)=>usedIn(plan).reduce((sum,{template,days})=>sum+days*template.lines.filter(isWork).reduce((sets,{target})=>sets+target.sets,0),0);

// When to ask.
const CALM:readonly Section[]=['neck','warm-up','stretch'];
const content=(lines:readonly (PlanLine|SessionItem)[])=>JSON.stringify(lines.filter(({section})=>!CALM.includes(section)).map(({exerciseId,target:{sets,low,high,loadG}})=>[exerciseId,sets,low,high,loadG]));
// The latest finished workouts that asked for just what the plan asks for now, without a break between them. Oldest first.
function sameRun(known:Known):readonly Session[]{
 const {today}=known,now=new Map(askedPlan(known).templates.map(template=>[template.id,content(template.lines)])),run:Session[]=[];let next=today;
 for(const {data} of [...others(known)].reverse()){
  if(data.templateId===null||data.status!=='finished'||sessionResult(data)==='none')continue;
  if(now.get(data.templateId)!==content(data.items.filter(({added})=>!added))||daysBetween(data.date,next)>=HARDER.breakDays)break;
  run.unshift(data);next=data.date;
 }
 return run;
}
const hurt=({discomfort}:SessionItem)=>discomfort.some(entry=>entry.kind==='joint'||isWorrying(entry));
const tooMuch=(session:Session)=>session.effort==='hard'||session.items.some((item,at)=>item.effort==='hard'||hurt(item)||item.ended==='stopped'&&!replacement(session,at));
// Pain that was still there, by its place in a finished workout. It is over once it is marked as gone there, or once a
// workout of a later day says so about the same place. "Other" names no place, so it only ends by itself.
export type OpenPain=Readonly<{entry:Saved<Session>;at:number;nth:number;pain:Discomfort}>;
const placeOf=({place}:Discomfort)=>{const name=place.trim().toLowerCase();return /\bother\b/.test(name)?null:name;};
const samePlace=(a:Discomfort,b:Discomfort)=>placeOf(a)!==null&&placeOf(a)===placeOf(b);
export function openPain(sessions:readonly Saved<Session>[]):readonly OpenPain[]{
 const all=sessions.filter(({data})=>data.status==='finished').flatMap(entry=>entry.data.items.flatMap(({discomfort},at)=>discomfort.map((pain,nth)=>({entry,at,nth,pain}))));
 return all.filter(({entry,pain})=>pain.resolved==='no'&&!all.some(later=>later.pain.resolved==='yes'&&later.entry.data.date>entry.data.date&&samePlace(later.pain,pain)));
}
// The newest one that is older than what keeps the card quiet anyway. The Plan tab names it, so that a forgotten one never
// silences the card without a word.
export const forgottenPain=({sessions,today}:Pick<Known,'sessions'|'today'>):OpenPain|null=>openPain(sessions).filter(({entry})=>entry.data.date<=addDays(today,-HARDER.recentDays)).at(-1)??null;
// The workout with that pain marked as gone, also where another exercise of it names the same place.
export const painGone=(session:Session,{at,nth,pain}:OpenPain):Session=>({...session,items:session.items.map((item,i)=>({...item,discomfort:item.discomfort.map((x,j):Discomfort=>x.resolved==='no'&&(i===at&&j===nth||samePlace(x,pain))?{...x,resolved:'yes'}:x)}))});
export type Asking=Readonly<{days:number;weeks:number}>;
// How long the workouts have been the same, or null when the app has to stay silent. `hurtOn` is the day on which the
// person said that something hurts, also when that could not be stored.
export function askNow(known:Known,begun:boolean,hurtOn:string|null=null):Asking|null{
 const {plan,sessions,step,today,extras}=known,own=others(known),recent=(data:Session)=>data.date>addDays(today,-HARDER.recentDays);
 if(hurtOn!==null&&today<addDays(hurtOn,HARDER.recentDays))return null;
 if(begun||sessions.some(({data})=>data.status==='open')||step?.quietUntil&&today<step.quietUntil||buildUpAhead(plan,today))return null;
 // How hard the workout for every day was says nothing about the plan. Pain counts wherever it was noted.
 if(own.some(({data})=>recent(data)&&tooMuch(data))||sessions.some(({data})=>recent(data)&&data.items.some(hurt))||openPain(sessions).length)return null;
 const run=sameRun(known),[first]=run;if(!first||run.length<HARDER.workouts||run.slice(-HARDER.complete).some(session=>sessionResult(session)!=='full'))return null;
 const days=daysBetween(first.date,today);if(days<HARDER.days)return null;
 // Today is not over, so it is not counted as missed.
 const planned=Array.from({length:days},(_,i)=>addDays(first.date,i)).filter(day=>{const planned=plannedOn(plan,day);return planned?.kind==='workout'&&planned.templateId!==dailyMark(extras)?.templateId;}),done=new Set(own.filter(({data})=>sessionResult(data)!=='none').map(({data})=>data.date));
 if(planned.filter(day=>done.has(day)).length<planned.length*HARDER.kept)return null;
 return suggested(known,days).kinds.length?{days,weeks:Math.floor(days/7)}:null;
}

// What can be more. A change names its line by the place in the workout.
export type Change=Readonly<{key:string;templateId:string;at:number;kind:'reps'|'sets';line:PlanLine;to:Target}>;
export function moreReps({unit,target}:PlanLine):Target|null{
 const {low,high}=target,room=(unit==='seconds'?HARDER.seconds:HARDER.reps)-high,more=Math.min(room,unit==='seconds'?high<30?5:10:high<10?1:2);
 return more>=(unit==='seconds'?5:1)?{...target,low:low+more,high:high+more}:null;
}
const moreSets=({target}:PlanLine):Target|null=>target.sets<HARDER.sets?{...target,sets:target.sets+1}:null;
const changeOf=(templateId:string,at:number,kind:Change['kind'],line:PlanLine,to:Target):Change=>({key:[templateId,at,kind].join(' '),templateId,at,kind,line,to});
const costOf=(changes:readonly Change[],used:readonly Used[])=>changes.reduce((sum,{kind,templateId})=>sum+(kind==='sets'?used.find(({template})=>template.id===templateId)!.days:0),0);
// The changes of these kinds. A line gets more reps or one more set, never both at once, and all of it together stays
// within what a week may grow by. With new exercises beside them, sets take half of that at most.
export function changesFor(setup:Setup,kinds:readonly Kind[]):readonly Change[]{
 const folded=askedPlan(setup),all=Math.floor(weeklySets(folded)*HARDER.weekly);let left=kinds.includes('new')?Math.floor(all/2):all;
 return growing(folded).flatMap(({template:{id,lines},days})=>{
  const work=lines.flatMap((line,at)=>isWork(line)?[{line,at}]:[]),sets=new Set<number>();
  if(kinds.includes('sets')){
   // First those whose reps are at the top already, then those with the fewest sets.
   const order=[...work].sort((a,b)=>Number(moreReps(a.line)!==null)-Number(moreReps(b.line)!==null)||a.line.target.sets-b.line.target.sets||a.at-b.at);
   for(const {line,at} of order)if(sets.size<HARDER.linesWithSets&&days<=left&&moreSets(line)){sets.add(at);left-=days;}
  }
  return work.flatMap(({line,at})=>{
   const kind=sets.has(at)?'sets' as const:kinds.includes('reps')?'reps' as const:null,to=kind==='sets'?moreSets(line):kind&&moreReps(line);
   return kind&&to?[changeOf(id,at,kind,line,to)]:[];
  });
 });
}

// All exercises that are not to be offered: those stored by now, also by another device, and those refused here.
export const refusedWith=(step:ReadStep|null,here:readonly string[]):readonly string[]=>[...new Set([...(step?.refused??[]),...here])];

// Spare exercises. An extra is a few calm minutes and does not count as harder work.
const EXTRA:readonly SpareGroup[]=['balance','mobility'];
export type Choice=Readonly<{spare:Spare;entry:LibraryEntry}>;
function sparesLeft({plan,library,step}:Setup,refused:readonly string[]):readonly Choice[]{
 const held=new Set(plan.templates.flatMap(({lines})=>lines.map(({exerciseId})=>exerciseId))),known=new Map(library.map(entry=>[entry.id,entry]));
 return (step?.spares??[]).flatMap(spare=>{const entry=known.get(spare.exerciseId);return entry&&!held.has(entry.id)&&!refused.includes(entry.id)?[{spare,entry}]:[];});
}
// One place for a new exercise: in a workout, as harder work or as an extra.
export type Slot=Readonly<{key:string;templateId:string;extra:boolean;sets:number}>;
export type Picks=Readonly<Record<string,string|null>>;
const slotKey=(templateId:string,extra:boolean)=>templateId+(extra?' extra':' new');
const roomIn=({lines}:Template)=>lines.length<WORKOUT_LIMITS.lines;
export function slotsFor(setup:Setup,changes:readonly Change[]):readonly Slot[]{
 const folded=askedPlan(setup),used=growing(folded),tagged=new Map(setup.step?.spares.map(spare=>[spare.exerciseId,spare.group]));
 let left=Math.floor(weeklySets(folded)*HARDER.weekly)-costOf(changes,used);
 const work=new Map<string,number>();
 // The shortest workouts first, because they have the most time left.
 for(const {template,days} of [...used].sort((a,b)=>plannedMinutes(a.template)-plannedMinutes(b.template))){
  const sets=Math.min(HARDER.newSets,Math.floor(left/days));if(sets<1||!roomIn(template))continue;
  work.set(template.id,sets);left-=sets*days;
 }
 return used.flatMap(({template})=>{
  const {id,lines}=template,sets=work.get(id),full=lines.length+(sets?1:0)>=WORKOUT_LIMITS.lines,has=lines.some(({exerciseId})=>EXTRA.includes(tagged.get(exerciseId)??'strength'));
  return [...(sets?[{key:slotKey(id,false),templateId:id,extra:false,sets}]:[]),...(full||has?[]:[{key:slotKey(id,true),templateId:id,extra:true,sets:HARDER.newSets}])];
 });
}
// The other version of an exercise with jumps, or of the quiet one.
const twinOf=(all:readonly Choice[],{spare}:Choice)=>all.find(({spare:other})=>other.quieterOf===spare.exerciseId||spare.quieterOf===other.exerciseId)??null;
// A quiet version is offered through the one it stands in for, as long as that one is there.
const offered=(all:readonly Choice[],extra:boolean,taken:ReadonlySet<string>)=>all.filter(({spare:{group,exerciseId,quieterOf}})=>EXTRA.includes(group)===extra&&!taken.has(exerciseId)&&!(quieterOf!==null&&all.some(x=>x.spare.exerciseId===quieterOf)));
const LEVELS=['easy','','right','hard'];
const sorted=(all:readonly Choice[],rank:(choice:Choice)=>readonly number[])=>all.map(choice=>({choice,by:rank(choice)})).sort((a,b)=>a.by.map((x,i)=>x-b.by[i]!).find(x=>x!==0)??0).map(({choice})=>choice);
const heldBy=(all:readonly Choice[],picks:Picks,not?:string)=>new Set(Object.entries(picks).flatMap(([key,id])=>{const own=key===not?undefined:all.find(({entry})=>entry.id===id);return own?[own.entry.id,...(twinOf(all,own)?[twinOf(all,own)!.entry.id]:[])]:[];}));
// One spare exercise for every place, each only once: first for a part of the body that gets little work, then for one
// that this workout does not have yet, and easy ones before hard ones.
export function firstPicks(setup:Setup):Picks{
 const all=sparesLeft(setup,setup.step?.refused??[]),little=littleWork(setup),used=growing(askedPlan(setup)),picks:Record<string,string|null>={};
 for(const extra of [false,true])for(const {template} of used){
  const parts=new Set(template.lines.filter(isWork).flatMap(line=>partsOf(line.exerciseId,setup)));
  const [best]=sorted(offered(all,extra,heldBy(all,picks)),({spare:{part},entry})=>[little.includes(part)?0:1,parts.has(part)?1:0,LEVELS.indexOf(entry.data.level)]);
  if(best)picks[slotKey(template.id,extra)]=best.entry.id;
 }
 return picks;
}
// Another one for the place of one that was refused: for the same part of the body and of the same group, then of the
// same group, then any other. Null when none is left.
export function nextPick(setup:Setup,refused:readonly string[],picks:Picks,slot:Pick<Slot,'key'|'extra'>):string|null{
 const old=setup.step?.spares.find(({exerciseId})=>exerciseId===picks[slot.key]),all=sparesLeft(setup,refused);
 const [best]=sorted(offered(all,slot.extra,heldBy(all,picks,slot.key)),({spare:{group,part},entry})=>[group!==old?.group?2:part===old.part?0:1,LEVELS.indexOf(entry.data.level)]);
 return best?.entry.id??null;
}
export type Offer=Slot&Readonly<{choice:Choice;twin:Choice|null;line:PlanLine}>;
export function offerFor(setup:Setup,refused:readonly string[],picks:Picks,slot:Slot):Offer|null{
 const all=sparesLeft(setup,refused),choice=all.find(({entry})=>entry.id===picks[slot.key]);if(!choice)return null;
 const line=lineOf(choice.entry),sets=slot.extra?Math.min(slot.sets,line.target.sets):slot.sets;
 return {...slot,choice,twin:twinOf(all,choice),line:{...line,section:slot.extra?'extra':'main',target:{...line.target,sets}}};
}
// Behind the last line of its own part or of an earlier one, and never inside a circuit.
function placed(lines:readonly PlanLine[],line:PlanLine):readonly PlanLine[]{
 const order=(section:Section)=>SECTION_KEYS.indexOf(section);let at=lines.length;
 while(at>0&&order(lines[at-1]!.section)>order(line.section))at--;
 while(at>0&&at<lines.length&&lines[at-1]!.circuit!==null&&lines[at-1]!.circuit===lines[at]!.circuit)at++;
 return [...lines.slice(0,at),line,...lines.slice(at)];
}
// The plan with what the person kept. Every line that is not named stays exactly as it is.
export function harderPlan({plan,today}:Pick<Setup,'plan'|'today'>,changes:readonly Change[],offers:readonly Offer[]):PlanInput{
 const folded=foldedPlan(plan,today);
 return {...folded,templates:folded.templates.map(template=>{
  const lines=template.lines.map((line,at)=>{const to=changes.find(x=>x.templateId===template.id&&x.at===at)?.to;return to?{...line,target:to}:line;}),added=offers.filter(({templateId})=>templateId===template.id);
  return added.length||changes.some(({templateId})=>templateId===template.id)?{...template,lines:added.reduce<readonly PlanLine[]>((all,{line})=>placed(all,line),lines)}:template;
 })};
}
export const minutesOn=(template:Template,grows:readonly Grow[],today:string)=>plannedMinutes(grownTemplate(template,grows,today));

// What makes sense now. Which part of the body an exercise is for is known for a spare one, and otherwise read from
// the words that the person wrote as its muscles, or from its name.
const PART_WORDS:readonly (readonly [BodyPart,RegExp])[]=[['legs',/quad|hamstring|cal(?:f|ves)|thigh|\blegs?\b|shin/i],['hips',/glute|\bhips?\b|abductor|adductor/i],['chest',/chest|\bpecs?\b|pectoral/i],['back',/\bback\b|\blats?\b|rhomboid|trapez/i],['shoulders',/shoulder|delt/i],['arms',/\barms?\b|bicep|tricep|forearm|\bgrip\b/i],['core',/\bcore\b|abdom|\babs\b|oblique|trunk/i]];
export const PART_NAMES:Readonly<Record<BodyPart,string>>={legs:'legs',hips:'hips',chest:'chest',back:'back',shoulders:'shoulders',arms:'arms',core:'core',whole:'whole body'};
export const GROUP_NAMES:Readonly<Record<SpareGroup,string>>={strength:'Strength',hold:'Hold',cardio:'Cardio',balance:'Balance',mobility:'Mobility'};
function partsOf(exerciseId:string,{library,step}:Pick<Setup,'library'|'step'>):readonly BodyPart[]{
 const tag=step?.spares.find(spare=>spare.exerciseId===exerciseId);if(tag)return [tag.part];
 const known=library.find(({id})=>id===exerciseId)?.data,words=known?(known.muscles||known.name):'';
 return PART_WORDS.filter(([,test])=>test.test(words)).map(([part])=>part);
}
// Parts with few sets in a week, as far as there is a spare exercise for them. Nothing is said when the parts of
// most exercises are not known.
function littleWork(setup:Setup):readonly BodyPart[]{
 const lines=usedIn(askedPlan(setup)).flatMap(({template,days})=>template.lines.filter(isWork).map(line=>({parts:partsOf(line.exerciseId,setup),sets:line.target.sets*days})));
 if(lines.filter(({parts})=>parts.length).length*2<=lines.length)return [];
 const spare=new Set(sparesLeft(setup,setup.step?.refused??[]).filter(({spare:{group}})=>!EXTRA.includes(group)).map(({spare:{part}})=>part));
 return PART_WORDS.map(([part])=>part).filter(part=>spare.has(part)&&lines.reduce((sum,{parts,sets})=>parts.includes(part)?sum+sets:sum,0)<HARDER.fewSets);
}
// The kinds that fit now, and why. In no fixed order: a new exercise when a part of the body gets little work, the
// plan was the same for long or the reps are high already; more reps while there is room; more sets when there is none
// and time is left. `days` is how long the workouts were the same.
export function suggested(setup:Setup,days:number):Readonly<{kinds:readonly Kind[];why:string}>{
 const folded=askedPlan(setup),lines=growing(folded).flatMap(({template})=>template.lines.filter(isWork)),reps=changesFor(setup,['reps']),sets=changesFor(setup,['sets']);
 const picks=firstPicks(setup),fresh=slotsFor(setup,[]).some(({key,extra})=>!extra&&picks[key]),little=fresh?littleWork(setup):[],high=reps.length*2<lines.length;
 const kinds:Kind[]=[...(!high&&reps.length?['reps' as const]:[]),...(high&&sets.length&&growing(folded).every(({template})=>plannedMinutes(template)<HARDER.minutes)?['sets' as const]:[]),...(fresh&&(little.length>0||days>=HARDER.sameDays||high)?['new' as const]:[])];
 const why=[...(little.length?['your '+listed(little.slice(0,2).map(part=>PART_NAMES[part]))+' '+(little.slice(0,2).length>1||/s$/.test(PART_NAMES[little[0]!])?'get':'gets')+' little work']:[]),...(high&&lines.length?['your reps are high already']:[]),...(days>=HARDER.sameDays?['your workouts have been the same for '+Math.floor(days/7)+' weeks']:[])];
 if(!kinds.length){const [other]:readonly Kind[]=[...(reps.length?['reps' as const]:[]),...(sets.length?['sets' as const]:[]),...(fresh?['new' as const]:[])];return {kinds:other?[other]:[],why:''};}
 return {kinds,why:why[0]??''};
}
export const sameDays=(known:Known)=>{const [first]=sameRun(known);return first?daysBetween(first.date,known.today):0;};

// The way back. It is there as long as nobody changed the plan since the step.
type Back=Readonly<{step:ReadStep|null;planRevision:number}>;
export const wayBack=({step,planRevision}:Back)=>step?.back?.planRevision===planRevision?step.back:null;
// "Undo" stands on Today until the next workout has started. One of the same day counts
// when the step changed that workout and it asks for what the plan asks now.
export function canUndo(known:Known&Back,begun:boolean):boolean{
 const back=wayBack(known);if(!back||begun)return false;
 const now=new Set(foldedPlan(known.plan,known.today).templates.map(({id,lines})=>id+content(lines)));
 return !others(known).some(({data})=>data.date>back.changedOn||data.date===back.changedOn&&(data.status==='open'||back.workouts.includes(data.templateId??'')&&now.has(data.templateId+content(data.items.filter(({added})=>!added)))));
}
// How much longer a line that grows by itself is than it was the last time. Null when it is not, or nobody knows.
export function longerBy({exerciseId,section,unit,added,target}:SessionItem,date:string,sessions:readonly Saved<Session>[],grows:readonly Grow[]):number|null{
 if(section!=='warm-up'||unit!=='seconds'||added||!grows.some(grow=>grow.exerciseId===exerciseId))return null;
 const before=sessions.filter(({data})=>data.date<date).flatMap(({data})=>data.items.filter(item=>item.exerciseId===exerciseId&&item.section===section&&item.unit===unit&&!item.added)).at(-1);
 return before&&target.low>before.target.low?target.low-before.target.low:null;
}
