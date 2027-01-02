// Finds workout values that look like a typing slip, such as 100 for 10. It only decides what to
// ask about: every value can still be saved, and nothing here is training advice. Pure functions.
import type {Movement,SessionItem,Target,Unit} from '../../../../api/src/modules/health/workouts';
import {doneSets} from '../../../../api/src/modules/health/workouts';
import type {Odd} from './OddQuestion';
import {amountText,kilos,plural} from './workout-model';
// Above these a value is asked about, unless something close to it was logged before.
const MOST:Readonly<Record<Unit,number>>={reps:100,seconds:600,climbs:30},MOST_STEPS=100,MOST_LOAD=100000,MOST_SETS=10,MOST_MINUTES=240;
// Three times what is usual, and clearly more than it, as an extra digit would be.
const jumped=(value:number,usual:number,step:number)=>usual>0&&value>usual*3&&value-usual>=step;
const close=(value:number,before:readonly number[])=>before.some(past=>value<=past*1.5);
const amountIsOdd=(value:number,unit:Unit,usual:number,before:readonly number[])=>!close(value,before)&&(value>MOST[unit]||jumped(value,Math.max(usual,...before),10));
const loadIsOdd=(grams:number,usual:number|null,before:readonly number[])=>!close(grams,before)&&(grams>MOST_LOAD||jumped(grams,Math.max(usual??0,...before),5000));
// One set, beside its target, the sets already confirmed in this workout and those of the last time.
export function oddSet(item:SessionItem,last:SessionItem|null,value:number,loadG:number|null,fields:Readonly<{value:string;load:string;steps:string}>,steps?:number):readonly Odd[]{
 const before=[...doneSets(item),...(last?doneSets(last):[])],{target,unit}=item,odd:Odd[]=[];
 if(amountIsOdd(value,unit,target.high,before.map(set=>set.value)))odd.push({field:fields.value,text:amountText(value,null,item)+' in one set? The target is '+(target.low===target.high?'':target.low+' to ')+target.high+'.'});
 const climbs=before.flatMap(set=>set.steps===undefined?[]:[set.steps]);
 if(steps!==undefined&&!close(steps,climbs)&&(steps>MOST_STEPS||jumped(steps,Math.max(target.steps??0,...climbs),10)))odd.push({field:fields.steps,text:plural(steps,'step')+' in one climb?'+(target.steps===undefined?'':' The plan says '+target.steps+'.')});
 const loads=before.flatMap(set=>set.loadG===null?[]:[set.loadG]);
 if(loadG!==null&&loadIsOdd(loadG,target.loadG,loads)){const usual=target.loadG??loads[0];odd.push({field:fields.load,text:kilos(loadG)+'? '+(usual===undefined?'That is a lot of weight.':'The usual weight is '+kilos(usual)+'.')});}
 return odd;
}
// A target in the plan or the exercise list. A value that is already saved is not asked about.
export function oddTarget(name:string,movement:Pick<Movement,'unit'|'side'>,target:Target,saved:Target|null,field:(key:'sets'|'high'|'load'|'steps')=>string):readonly Odd[]{
 const odd:Odd[]=[],about=name+': ';
 if(target.sets>MOST_SETS&&target.sets!==saved?.sets)odd.push({field:field('sets'),text:about+plural(target.sets,'set')+'? Most plans have fewer than '+MOST_SETS+'.'});
 if(target.high>MOST[movement.unit]&&target.high!==saved?.high)odd.push({field:field('high'),text:about+amountText(target.high,null,movement)+' in one set?'});
 if(target.steps!==undefined&&target.steps>MOST_STEPS&&target.steps!==saved?.steps)odd.push({field:field('steps'),text:about+plural(target.steps,'step')+' in one climb?'});
 if(target.loadG!==null&&target.loadG>MOST_LOAD&&target.loadG!==saved?.loadG)odd.push({field:field('load'),text:about+kilos(target.loadG)+'?'});
 return odd;
}
// Only for minutes that a person typed: those from the sets are never asked about.
export const oddMinutes=(minutes:number|null,saved:number|null,field:string):readonly Odd[]=>minutes!==null&&minutes>MOST_MINUTES&&minutes!==saved?[{field,text:'A workout of '+minutes+' active minutes? Breaks do not count.'}]:[];
