// Editing the plan: what is typed, how lines and circuits move, and how both become a workout again.
// Pure functions. Whatever is pressed, the lines of a circuit stay together, no circuit is empty and
// no limit is passed, so what `readDraft` and `readBuildUp` give is a plan that the server accepts.
import {date} from '../../../../api/src/modules/health/domain';
import {mondayOf,stageOn,WORKOUT_LIMITS,type BuildUp,type Circuit,type Pace,type PlanInput,type PlanLine,type Section,type Stage,type Target,type Template} from '../../../../api/src/modules/health/workouts';
import {lineOf,type LibraryEntry} from './workout-library';
import {listed,loadInput,plainText,plural,typedLoad,wholeNumber} from './workout-model';
import {addDays} from './wellness-series';
// What is wrong names its box, so the form can go there.
export type Wrong<K extends string=string>=Readonly<{wrong:K;text:string}>;
export type TargetText=Readonly<{sets:string;low:string;high:string;load:string}>;
export type PaceText=Readonly<{lower:string;hold:string;reset:string}>;
export const targetInputs=({sets,low,high,loadG}:Target):TargetText=>({sets:String(sets),low:String(low),high:String(high),load:loadInput(loadG)});
export const paceInputs=(pace:Pace):PaceText=>pace?{lower:String(pace.lowerS),hold:String(pace.holdS),reset:String(pace.resetS)}:{lower:'',hold:'',reset:''};
export const restInput=(restS:number|null)=>restS===null?'':String(restS);
const readLoad=(typed:string,name:string):number|null|Wrong<'load'>=>{const loadG=typedLoad(typed,WORKOUT_LIMITS.loadG);return loadG===undefined?{wrong:'load',text:name+': enter the weight in kg, for example 7.5 or 12, or leave it empty.'}:loadG;};
const isWrong=<T>(x:T):x is Extract<T,Wrong>=>typeof x==='object'&&x!==null&&'wrong' in x;
export function readTarget(typed:TargetText,name:string):Target|Wrong<keyof TargetText>{
 const sets=wholeNumber(typed.sets,1,WORKOUT_LIMITS.targetSets),low=wholeNumber(typed.low,1,WORKOUT_LIMITS.amount),high=typed.high.trim()?wholeNumber(typed.high,1,WORKOUT_LIMITS.amount):low,loadG=readLoad(typed.load,name);
 if(sets===null)return {wrong:'sets',text:name+': enter the sets as a whole number from 1 to '+WORKOUT_LIMITS.targetSets+'.'};
 if(low===null)return {wrong:'low',text:name+': enter a whole number of 1 or more.'};
 if(high===null||high<low)return {wrong:'high',text:name+': the second number must be '+low+' or more.'};
 return isWrong(loadG)?loadG:{sets,low,high,loadG};
}
// Empty boxes, or only zeros, mean no pace.
export function readPace(typed:PaceText,name:string):Pace|Wrong<keyof PaceText>{
 const read=(key:keyof PaceText)=>typed[key].trim()?wholeNumber(typed[key],0,WORKOUT_LIMITS.paceS):0,lowerS=read('lower'),holdS=read('hold'),resetS=read('reset');
 if(lowerS===null||holdS===null||resetS===null)return {wrong:lowerS===null?'lower':holdS===null?'hold':'reset',text:name+': enter the pace in whole seconds from 0 to '+WORKOUT_LIMITS.paceS+', or leave it empty.'};
 return lowerS+holdS+resetS?{lowerS,holdS,resetS}:null;
}
export function readRest(typed:string,name:string):number|null|Wrong<'rest'>{
 const restS=typed.trim()?wholeNumber(typed,0,WORKOUT_LIMITS.restS):null;
 return restS===null&&typed.trim()?{wrong:'rest',text:name+': enter the rest in whole seconds from 0 to '+WORKOUT_LIMITS.restS+', or leave it empty for your usual rest.'}:restS;
}
export const secondsText=(seconds:number)=>{const minutes=Math.floor(seconds/60),left=seconds%60;return [minutes&&minutes+' min',(left||!minutes)&&left+' s'].filter(Boolean).join(' ');};

// While a line is in a circuit, `from` and `typed` keep what it counts outside of it.
// `seconds` is its own time in a circuit, and empty while it follows the circuit. `steps` are those of one climb.
export type DraftLine=Readonly<{key:number;from:PlanLine;typed:TargetText;seconds:string;steps:string;pace:PaceText;rest:string;note:string;section:Section;circuit:string|null}>;
export type DraftCircuit=Readonly<{id:string;name:string;work:string;rest:string;roundRest:string;rounds:string}>;
export type Draft=Readonly<{name:string;steady:boolean;lines:readonly DraftLine[];circuits:readonly DraftCircuit[];next:number}>;
const lineDraft=(key:number,from:PlanLine):DraftLine=>({key,from,typed:targetInputs(from.target),seconds:'',steps:written(from.target.steps),pace:paceInputs(from.pace),rest:restInput(from.restS),note:from.note,section:from.section,circuit:from.circuit});
export function draftOf(template:Template|null,library:readonly LibraryEntry[]):Draft{
 const lines=(template?.lines??[]).map((line,key)=>{
  // An exercise that is otherwise counted in reps counts in them again once it leaves its circuit.
  const known=line.circuit===null?undefined:library.find(x=>x.id===line.exerciseId)?.data,round=template!.circuits.find(({id})=>id===line.circuit);
  return {...lineDraft(key,known&&known.unit!=='seconds'?{...line,unit:known.unit,target:{...known.target,loadG:line.target.loadG}}:line),seconds:round&&round.workS!==line.target.low?String(line.target.low):''};
 });
 return {name:template?.name??'',steady:template?.steady??false,lines,circuits:(template?.circuits??[]).map(({id,name,workS,restS,roundRestS,rounds})=>({id,name,work:String(workS),rest:String(restS),roundRest:String(roundRestS),rounds:String(rounds)})),next:lines.length};
}
// The lines in the order they are done: one by itself, or all of one circuit.
export type Block=readonly [DraftLine,...DraftLine[]];
export function blocksOf(lines:readonly DraftLine[]):readonly Block[]{
 const blocks:[DraftLine,...DraftLine[]][]=[];
 for(const line of lines){const last=blocks.at(-1);if(last&&line.circuit!==null&&last[0].circuit===line.circuit)last.push(line);else blocks.push([line]);}
 return blocks;
}
const withLines=(draft:Draft,lines:readonly DraftLine[]):Draft=>({...draft,lines,circuits:draft.circuits.filter(({id})=>lines.some(line=>line.circuit===id))});
const swapped=<T>(items:readonly T[],at:number,by:-1|1):readonly T[]|null=>{const to=at+by;if(at<0||to<0||to>=items.length)return null;const next=[...items];[next[at],next[to]]=[next[to]!,next[at]!];return next;};
const inside=({lines}:Draft,circuit:string)=>lines.filter(line=>line.circuit===circuit);
export const circuitIsFull=(draft:Draft,circuit:string)=>inside(draft,circuit).length>=WORKOUT_LIMITS.circuitLines;
export const changeLine=(draft:Draft,key:number,change:Partial<Pick<DraftLine,'typed'|'seconds'|'steps'|'pace'|'rest'|'note'>>):Draft=>({...draft,lines:draft.lines.map(line=>line.key===key?{...line,...change}:line)});
export const changeCircuit=(draft:Draft,id:string,change:Partial<Omit<DraftCircuit,'id'>>):Draft=>({...draft,circuits:draft.circuits.map(circuit=>circuit.id===id?{...circuit,...change}:circuit)});
// A new line stands last, in the section of the one before it. Without room the same draft comes back.
export function addLine(draft:Draft,entry:LibraryEntry,circuit:string|null=null):Draft{
 if(draft.lines.length>=WORKOUT_LIMITS.lines||circuit!==null&&circuitIsFull(draft,circuit))return draft;
 const from=lineOf(entry),before=circuit===null?draft.lines.at(-1):inside(draft,circuit).at(-1),line={...lineDraft(draft.next,from),section:before?.section??from.section,circuit},at=before?draft.lines.indexOf(before)+1:0;
 return {...draft,lines:[...draft.lines.slice(0,at),line,...draft.lines.slice(at)],next:draft.next+1};
}
export const pickExercise=(draft:Draft,key:number,entry:LibraryEntry):Draft=>({...draft,lines:draft.lines.map(line=>line.key===key?{...lineDraft(key,lineOf(entry)),section:line.section,note:line.note,circuit:line.circuit}:line)});
export const removeLine=(draft:Draft,key:number):Draft=>withLines(draft,draft.lines.filter(line=>line.key!==key));
// A line in a circuit moves inside it. Any other passes a whole circuit in one step. At either end
// the same draft comes back.
export function moveLine(draft:Draft,key:number,by:-1|1):Draft{
 const blocks=blocksOf(draft.lines),at=blocks.findIndex(block=>block.some(line=>line.key===key)),block=blocks[at];if(!block)return draft;
 if(block[0].circuit===null){const next=swapped(blocks,at,by);return next?{...draft,lines:next.flat()}:draft;}
 const next=swapped(block,block.findIndex(line=>line.key===key),by);return next?{...draft,lines:blocks.flatMap((x,i)=>i===at?next:x)}:draft;
}
export function moveCircuit(draft:Draft,id:string,by:-1|1):Draft{
 const blocks=blocksOf(draft.lines),next=swapped(blocks,blocks.findIndex(([first])=>first.circuit===id),by);return next?{...draft,lines:next.flat()}:draft;
}
// The lines of a circuit are one part of the workout, so they share a section. Neck and shoulders come before
// everything else, so what is put there also moves there.
export function setSection(draft:Draft,key:number,section:Section):Draft{
 const blocks=blocksOf(draft.lines).map(block=>block.some(line=>line.key===key)?{own:true,lines:block[0].circuit===null?block.map(line=>line.key===key?{...line,section}:line):block.map(line=>({...line,section}))}:{own:false,lines:block});
 if(section!=='neck')return {...draft,lines:blocks.flatMap(({lines})=>lines)};
 const first=blocks.findIndex(({own,lines})=>own||lines[0]!.section!=='neck');
 return {...draft,lines:[...blocks.slice(0,first),...blocks.slice(first).filter(({own})=>own),...blocks.slice(first).filter(({own})=>!own)].flatMap(({lines})=>lines)};
}
// Into a circuit at its end, out of one to just behind it, or into a new one where the line stands.
export function setCircuit(draft:Draft,key:number,to:string|'new'|null,newId:()=>string):Draft{
 const line=draft.lines.find(x=>x.key===key);if(!line||line.circuit===to||to!==null&&to!=='new'&&(circuitIsFull(draft,to)||!inside(draft,to).length)||to==='new'&&draft.circuits.length>=WORKOUT_LIMITS.circuits)return draft;
 const others=draft.lines.filter(x=>x!==line),after=to!==null&&to!=='new'?to:line.circuit,last=after===null?-1:others.map(x=>x.circuit).lastIndexOf(after),at=last<0?draft.lines.indexOf(line):last+1;
 const circuit=to==='new'?newId():to,moved={...line,circuit,section:to!==null&&to!=='new'?others[last]!.section:line.section};
 const names=draft.circuits.map(({name})=>name),free=[1,2,3,4,5].find(n=>!names.includes('Circuit '+n));
 return withLines({...draft,circuits:to==='new'?[...draft.circuits,{id:circuit!,name:'Circuit '+free,work:'30',rest:'15',roundRest:'60',rounds:'3'}]:draft.circuits},[...others.slice(0,at),moved,...others.slice(at)]);
}
// The workout, or the first box that has to be put right.
export function readDraft({name:typedName,steady,lines:written,circuits:rounds}:Draft,id:string):Template|Wrong{
 const name=plainText(typedName);if(!name)return {wrong:'name',text:'Give the workout a name.'};
 if(!written.length)return {wrong:'add',text:'Add at least one exercise.'};
 const circuits:Circuit[]=[],lines:PlanLine[]=[];
 for(const circuit of rounds){
  const called=plainText(circuit.name),box=(key:string)=>key+'-'+circuit.id,wrong=(key:string,text:string):Wrong=>({wrong:box(key),text:(called||'Circuit')+': '+text});
  if(!called)return wrong('circuit-name','give it a name.');
  const {workS:least,restS:most,targetSets}=WORKOUT_LIMITS,workS=wholeNumber(circuit.work,least,most),restS=wholeNumber(circuit.rest,0,most),roundRestS=wholeNumber(circuit.roundRest,0,most),count=wholeNumber(circuit.rounds,1,targetSets);
  if(workS===null)return wrong('work','enter the work time in whole seconds from '+least+' to '+most+'.');
  if(restS===null)return wrong('circuit-rest','enter the rest in whole seconds from 0 to '+most+'.');
  if(roundRestS===null)return wrong('round-rest','enter the rest after a round in whole seconds from 0 to '+most+'.');
  if(count===null)return wrong('rounds','enter the rounds as a whole number from 1 to '+targetSets+'.');
  circuits.push({id:circuit.id,name:called,workS,restS,roundRestS,rounds:count});
 }
 for(const {key,from,typed,seconds,steps,pace:typedPace,rest,note,section,circuit:held} of written){
  const circuit=circuits.find(x=>x.id===held),load=readLoad(typed.load,from.name),own=seconds.trim()?wholeNumber(seconds,WORKOUT_LIMITS.workS,WORKOUT_LIMITS.restS):circuit?.workS??null,climb=from.unit==='climbs'&&steps.trim()?wholeNumber(steps,1,WORKOUT_LIMITS.steps):undefined;
  if(circuit&&own===null)return {wrong:'seconds-'+key,text:from.name+': enter its own time in whole seconds from '+WORKOUT_LIMITS.workS+' to '+WORKOUT_LIMITS.restS+', or leave it empty for that of the circuit.'};
  const target=!circuit?readTarget(typed,from.name):isWrong(load)?load:{sets:circuit.rounds,low:own!,high:own!,loadG:load};
  // The rests of a circuit are its own, so the box of the line is not shown and not read.
  const pace=readPace(typedPace,from.name),restS=circuit?from.restS:readRest(rest,from.name);
  if(isWrong(target)||isWrong(pace)||isWrong(restS)){const {wrong,text}=[target,pace,restS].find(isWrong)!;return {wrong:wrong+'-'+key,text};}
  if(!circuit&&climb===null)return {wrong:'steps-'+key,text:from.name+': enter the steps in one climb as a whole number from 1 to '+WORKOUT_LIMITS.steps+', or leave them empty.'};
  lines.push({...from,...(circuit?{unit:'seconds' as const}:{}),target:!circuit&&climb?{...target,steps:climb}:target,pace,restS,note:plainText(note),section,circuit:held});
 }
 return {id,name,lines,circuits,steady};
}
// The plan with this workout in it. Everything else stays as it was last read.
export function withTemplate(plan:PlanInput|null,template:Template):PlanInput{
 const templates=plan?.templates??[],known=templates.some(x=>x.id===template.id);
 return {templates:known?templates.map(x=>x.id===template.id?template:x):[...templates,template],week:plan?.week??Array<null>(7).fill(null),buildUp:plan?.buildUp??null};
}

export type StageText=Readonly<{key:number;weeks:string;sets:string;rounds:string;low:string;high:string;note:string}>;
export type BuildUpDraft=Readonly<{from:string;stages:readonly [StageText,...StageText[]];next:number}>;
const written=(value:number|null|undefined)=>value===null||value===undefined?'':String(value);
const stageDraft=(key:number,stage:Stage|null):StageText=>({key,weeks:written(stage?.weeks),sets:written(stage?.mainSets),rounds:written(stage?.rounds),low:written(stage?.climbs?.low),high:written(stage?.climbs?.high),note:stage?.note??''});
export function buildUpDraft(buildUp:BuildUp,today:string):BuildUpDraft{
 const [first=null,...others]=buildUp?.stages??[];
 return {from:buildUp?.from??mondayOf(today),stages:[stageDraft(0,first),...others.map((stage,i)=>stageDraft(i+1,stage))],next:others.length+1};
}
export function changeStage(draft:BuildUpDraft,key:number,change:Partial<Omit<StageText,'key'>>):BuildUpDraft{
 const [first,...others]=draft.stages.map(stage=>stage.key===key?{...stage,...change}:stage);return {...draft,stages:[first!,...others]};
}
// The new stage is the last one, which goes on. The one before it now needs its weeks.
export function addStage(draft:BuildUpDraft):BuildUpDraft{
 if(draft.stages.length>=WORKOUT_LIMITS.stages)return draft;
 const last=draft.stages.at(-1)!,[first,...others]=draft.stages.map(stage=>stage===last&&!stage.weeks.trim()?{...stage,weeks:'4'}:stage);
 return {...draft,stages:[first!,...others,stageDraft(draft.next,null)],next:draft.next+1};
}
export function removeStage(draft:BuildUpDraft,key:number):BuildUpDraft{
 const [first,...others]=draft.stages.filter(stage=>stage.key!==key);return first?{...draft,stages:[first,...others]}:draft;
}
// Any day of the first week will do: the build-up begins on its Monday.
export const startOf=(from:string):string|null=>date(from)?mondayOf(from):null;
export function readBuildUp({from:typedFrom,stages:typed}:BuildUpDraft):NonNullable<BuildUp>|Wrong{
 const from=startOf(typedFrom);if(from===null)return {wrong:'from',text:'Choose the week in which the build-up begins.'};
 const stages:Stage[]=[];
 for(const [at,{key,weeks:week,sets,rounds:round,low,high,note}] of typed.entries()){
  const here='Stage '+(at+1)+': ',last=at===typed.length-1,weeks=last?null:wholeNumber(week,1,WORKOUT_LIMITS.weeks),wrong=(box:string,text:string):Wrong=>({wrong:box+'-'+key,text:here+text});
  if(!last&&weeks===null)return wrong('weeks','enter the weeks as a whole number from 1 to '+WORKOUT_LIMITS.weeks+'.');
  const count=(text:string)=>text.trim()?wholeNumber(text,1,WORKOUT_LIMITS.targetSets):null,mainSets=count(sets),rounds=count(round);
  if(mainSets===null&&sets.trim())return wrong('sets','enter the sets as a whole number from 1 to '+WORKOUT_LIMITS.targetSets+', or leave them empty.');
  if(rounds===null&&round.trim())return wrong('rounds','enter the rounds as a whole number from 1 to '+WORKOUT_LIMITS.targetSets+', or leave them empty.');
  const from=wholeNumber(low,1,WORKOUT_LIMITS.climbs),to=high.trim()?wholeNumber(high,1,WORKOUT_LIMITS.climbs):from;
  if(low.trim()||high.trim()){
   if(from===null)return wrong('low','enter the climbs as a whole number from 1 to '+WORKOUT_LIMITS.climbs+', or leave both empty.');
   if(to===null||to<from)return wrong('high','the second number must be from '+from+' to '+WORKOUT_LIMITS.climbs+'.');
  }
  stages.push({weeks,mainSets,rounds,climbs:from===null||to===null?null:{low:from,high:to},note:plainText(note)});
 }
 return {from,stages};
}
// What a stage sets, or nothing when it leaves every workout as it is.
export const buildUpWords=({mainSets,rounds,climbs}:Stage)=>listed([...(mainSets?[plural(mainSets,'set')+' of each main exercise']:[]),...(rounds?[plural(rounds,'round')+' of each circuit']:[]),...(climbs?[climbs.low===climbs.high?plural(climbs.low,'climb'):climbs.low+'–'+climbs.high+' climbs']:[])]);
export type StageRow=Readonly<{title:string;starts:string;text:string;note:string;now:boolean}>;
export function stageRows(buildUp:NonNullable<BuildUp>,today:string):readonly StageRow[]{
 const now=stageOn(buildUp,today)!.at;let week=1;
 return buildUp.stages.map((stage,at)=>{
  const first=week,starts=addDays(buildUp.from,(first-1)*7);week+=stage.weeks??0;
  return {title:stage.weeks===null?at?'From week '+first:'Every week':stage.weeks===1?'Week '+first:'Weeks '+first+' to '+(week-1),starts,text:buildUpWords(stage)||'As each workout says',note:stage.note,now:at===now&&today>=buildUp.from};
 });
}
