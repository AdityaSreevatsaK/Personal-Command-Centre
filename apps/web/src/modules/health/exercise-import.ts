// Reads a file of exercises: JSON with one list called "exercises", each as the server stores it.
// Either every exercise can be read, or the problems are named and nothing is offered.
import {MAX_COMMAND_BYTES} from '../../../../api/src/modules/health/wellness';
import {decodeExercise,WORKOUT_LIMITS,type Exercise} from '../../../../api/src/modules/health/workouts';
export type ExerciseFile=Readonly<{rows:readonly Exercise[];problems:readonly string[]}>;
// Room for the command around the list, which goes to the server in one request.
export const MAX_FILE_BYTES=MAX_COMMAND_BYTES-512;
const VALID:Exercise={name:'x',muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:1,low:1,high:1,loadG:null},level:'',how:'',safety:'',progression:''};
const refused=(...problems:string[]):ExerciseFile=>({rows:[],problems});
// Each part is tried in an exercise that is otherwise right, so the message can name what is wrong.
function problem(raw:unknown,at:number):string{
 const known=Object.keys(VALID),row=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{},name=typeof row.name==='string'?row.name.trim().slice(0,WORKOUT_LIMITS.name):'';
 const wrong=[...known.filter(key=>!decodeExercise({...VALID,[key]:row[key]})),...Object.keys(row).filter(key=>!known.includes(key))].map(key=>'"'+key.slice(0,40)+'"');
 return 'Exercise '+(at+1)+(name&&' ('+name+')')+': check '+wrong.join(', ')+'.';
}
export function readExerciseFile(bytes:Uint8Array):ExerciseFile{
 if(bytes.length>MAX_FILE_BYTES)return refused('The file is larger than 63 KB. Split it into smaller files.');
 let file:unknown;
 try{file=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return refused('This is not a JSON file.');}
 const list=file&&typeof file==='object'?(file as Record<string,unknown>).exercises:null;
 if(!Array.isArray(list)||Object.keys(file as object).length!==1)return refused('The file must hold one list called "exercises", and nothing else beside it.');
 if(!list.length)return refused('The file holds no exercises.');
 if(list.length>WORKOUT_LIMITS.exercises)return refused('The file holds more than '+WORKOUT_LIMITS.exercises+' exercises.');
 const rows=list.map(decodeExercise),problems=rows.flatMap((row,at)=>row?[]:[problem(list[at],at)]);
 return {rows:problems.length?[]:rows as Exercise[],problems};
}
