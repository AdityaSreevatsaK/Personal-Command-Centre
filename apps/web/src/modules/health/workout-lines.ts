// How the lines of a workout are laid out and put into words: headings, circuits, pace, rest and the
// stage of the build-up. Pure functions.
import {setCounts,stageOn,type BuildUp,type Circuit,type Pace,type PlanLine,type Section,type Session,type SessionItem,type Template} from '../../../../api/src/modules/health/workouts';
import {usualMinutes,type Daily} from '../../../../api/src/modules/health/workout-daily';
import {climbSeconds,kcalText} from './workout-energy';
import {kilos,plannedSteps,plural,rangeText,shortDate} from './workout-model';
export const SECTIONS:Readonly<Record<Section,string>>={neck:'Neck and shoulders','warm-up':'Warm-up',main:'Main',stairs:'Stairs',extra:'Extra',stretch:'Stretch'};
const ADDED='Added';
type Line=PlanLine|SessionItem;
export type Entry<T>=Readonly<{at:number;line:T}>;
export type Block<T>=Readonly<{circuit:Circuit|null;entries:readonly Entry<T>[]}>;
export type Group<T>=Readonly<{title:string;blocks:readonly Block<T>[]}>;
// Lines keep their order and their place in the list. A heading that says nothing is left out.
export function groupLines<T extends Line>(lines:readonly T[],circuits:readonly Circuit[]):readonly Group<T>[]{
 const groups:{title:string;blocks:{circuit:Circuit|null;entries:Entry<T>[]}[]}[]=[];
 for(const [at,line] of lines.entries()){
  // An exercise that took the place of an added one belongs to the added ones too.
  const last=groups.at(-1),added='added' in line&&line.added&&(line.swappedFrom===null||last?.title===ADDED),title=added?ADDED:SECTIONS[line.section],circuit=circuits.find(({id})=>id===line.circuit)??null;
  const group=last?.title===title?last:{title,blocks:[]};if(group!==last)groups.push(group);
  const held=group.blocks.at(-1);if(held&&held.circuit===circuit)held.entries.push({at,line});else group.blocks.push({circuit,entries:[{at,line}]});
 }
 return groups.length===1&&[SECTIONS.main,ADDED].includes(groups[0]!.title)?[{...groups[0]!,title:''}]:groups;
}
// One heading of the page: a part of the workout, or one circuit with its rounds.
export type Part<T>=Readonly<{title:string;note:string;entries:readonly Entry<T>[]}>;
const TIMED:readonly string[]=[SECTIONS.neck,SECTIONS['warm-up'],SECTIONS.stretch];
export const partsOf=<T extends Line>(lines:readonly T[],circuits:readonly Circuit[]):readonly Part<T>[]=>groupLines(lines,circuits).flatMap(({title,blocks})=>blocks.map(({circuit,entries})=>circuit
 ?{title:circuit.name,note:plural(circuit.rounds,'round'),entries}
 :{title,note:TIMED.includes(title)?Math.max(1,Math.round(secondsOf(entries.map(({line})=>line),[])/60))+' min':'',entries}));
// What a set asks for, as short as a picture leaves room for: "2 × 12 · 6 kg", "40 s", "5 each side".
export const shortTarget=({target,unit,side,circuit}:Line)=>(target.sets>1&&circuit===null?target.sets+' × ':'')+rangeText(target)+(unit==='seconds'?' s':unit==='climbs'?target.high===1?' climb':' climbs':'')+(side?' each '+side:'')+plannedSteps(target,target.sets)+(target.loadG===null?'':' · '+kilos(target.loadG));
export const shortSets=(session:Session)=>{const {done,planned,extra}=setCounts(session);return planned>done?done+' of '+plural(planned,'set')+(extra?' + '+extra:''):plural(done+extra,'set');};
// A workout that was logged, in a few numbers: "45 min", "12 of 14 sets", "84 kcal".
export const sessionChips=(session:Session)=>[...(session.minutes===null?[]:[session.minutes+' min']),shortSets(session),...(session.energy?[kcalText(session.energy.kcal)]:[])];
// A length of time in hours and minutes: "1 h 35 min". It has no upper limit.
export function spanText(ms:number):string{
 const minutes=Math.floor(ms/60000),hours=Math.floor(minutes/60),rest=minutes%60;
 return minutes<1?'under 1 min':[...(hours?[hours+' h']:[]),...(rest?[rest+' min']:[])].join(' ').replaceAll(' ','\u00a0');
}
// From Start to Finish with every break, or null when one of the two is not known. Only to be shown.
export const startToFinish=({startedAtMs,finishedAtMs}:Session):string|null=>startedAtMs===null||finishedAtMs===undefined?null:spanText(finishedAtMs-startedAtMs);
// The same as one line of small print. A number never stands apart from its unit.
export const sessionLine=(session:Session)=>sessionChips(session).map(chip=>chip.replaceAll(' ','\u00a0')).join(' · ');
// How long a workout takes, for someone who has to find the time: with both sides, and a usual rest where the plan leaves it open.
const REP_S=4,REST_S=60,SHORT_REST_S=15;
function secondsOf(lines:readonly Line[],circuits:readonly Circuit[]):number{
 const sets=lines.reduce((sum,{unit,side,pace,restS,section,circuit,target:{sets,low,high,steps}})=>{
  const round=circuits.find(({id})=>id===circuit),each=(low+high)/2*(unit==='reps'?pace?pace.lowerS+pace.holdS+(pace.resetS||1):REP_S:unit==='climbs'?climbSeconds(steps):1);
  return sum+sets*(each*(side&&!round?2:1)+(round?round.restS:restS??(section==='main'||section==='stairs'?REST_S:SHORT_REST_S)));
 },0);
 return circuits.reduce((sum,{rounds,roundRestS})=>sum+(rounds-1)*roundRestS,sets);
}
export const plannedMinutes=({lines,circuits}:Template)=>Math.max(5,Math.round(secondsOf(lines,circuits)/300)*5);
// What the person said it takes counts before what is worked out from its sets.
export const minutesOf=(template:Template,extras:Daily)=>usualMinutes(extras,template.id)??plannedMinutes(template);
// The note of the plan. In a workout, `note` is the person's own and never shown as this one.
export const planNote=(line:Line)=>'lineNote' in line?line.lineNote:line.note;
// "Lower for 3 seconds, hold for 2, wait 1 before the next".
export function paceText({lowerS,holdS,resetS}:NonNullable<Pace>):string{
 const parts=([['lower for',lowerS,''],['hold for',holdS,''],['wait',resetS,' before the next']] as const).filter(([,seconds])=>seconds>0);
 const text=parts.map(([word,seconds,after],i)=>word+' '+(i?seconds:plural(seconds,'second'))+after).join(', ');
 return text.charAt(0).toUpperCase()+text.slice(1);
}
// "3 rounds, 30 s work, 15 s rest, 60 s between rounds".
export const circuitText=({rounds,workS,restS,roundRestS}:Circuit)=>[plural(rounds,'round'),workS+' s work',...(restS?[restS+' s rest']:[]),...(rounds>1&&roundRestS?[roundRestS+' s between rounds']:[])].join(', ');
// Seconds to rest after a set. Null is the person's usual length. A circuit has its own rest.
export const restAfter=({circuits}:Session,{circuit,restS}:SessionItem):number|null=>circuits.find(({id})=>id===circuit)?.restS??restS;
const WEEK_MS=7*86400000;
// Which stage of the build-up counts on a day: "Stage 1 of 3 · week 2 of 4".
export function stageText(buildUp:BuildUp,day:string):string|null{
 const here=stageOn(buildUp,day);if(!buildUp||!here)return null;
 const {at,stage:{weeks}}=here,{from,stages}=buildUp;if(day<from)return 'Build-up from '+shortDate(from);
 const week=Math.floor((Date.parse(day)-Date.parse(from))/WEEK_MS)-stages.slice(0,at).reduce((sum,stage)=>sum+(stage.weeks??0),0)+1;
 return 'Stage '+(at+1)+' of '+stages.length+(weeks===null?'':' · week '+week+' of '+weeks);
}
// A steady workout only follows the climbs, so without any the stage says nothing about it.
export const followsBuildUp=({steady,lines}:Template)=>!steady||lines.some(({unit})=>unit==='climbs');
