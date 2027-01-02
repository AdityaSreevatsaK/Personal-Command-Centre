// Reads a file for Workouts: JSON with a list called "exercises", and with a whole "plan" beside it
// or without one. Either all of it can be read, or the problems are named and nothing is offered.
// A problem says where the file is wrong and never what stands there.
import {MAX_COMMAND_BYTES} from '../../../../api/src/modules/health/wellness';
import {decodeExercise,MAX_PLAN_FILE_BYTES,readPlanFile,WORKOUT_LIMITS,type Exercise,type FileFault,type PlanFile} from '../../../../api/src/modules/health/workouts';
export type WorkoutFile=Readonly<{exercises:readonly Exercise[];plan:PlanFile['plan']|null;problems:readonly string[]}>;
// Room for the command around the list, which goes to the server in one request.
const MAX_LIST_BYTES=MAX_COMMAND_BYTES-512;
const VALID:Exercise={name:'x',muscles:'',equipment:'',unit:'reps',side:'',load:'body',target:{sets:1,low:1,high:1,loadG:null},pace:null,restS:null,video:'',level:'',how:'',safety:'',progression:''};
export const refusedFile=(...problems:string[]):WorkoutFile=>({exercises:[],plan:null,problems});
export const TOO_LARGE='The file is larger than '+MAX_PLAN_FILE_BYTES/1024+' KB.';
const WHOLE:Readonly<Record<string,string>>={file:'It must hold "exercises", and a "plan" if there is one, and nothing else beside them',plan:'It must hold "templates", "week" and "buildUp"',daily:'It must hold "workout" and "minutes"','build-up':'It must be null, or hold "from" and "stages"'};
const COUNTED='It must be a word of the format. When your list already has an exercise of this name, the two must agree, or the line in the plan gives its own';
const FIELDS:Readonly<Record<string,string>>={
 unit:COUNTED,side:COUNTED,load:COUNTED,
 exercise:'It must be the name of one exercise in the file or in your list',
 circuit:'It must be null or the name of a circuit in the same workout. The exercises of a circuit stand next to each other, count in seconds, and have its work time and rounds as their target',
 minutes:'It must be null or a whole number from 1 to '+WORKOUT_LIMITS.minutes,workout:'There is no room for another workout in the plan',
 changes:'It must be a list of 1 to '+WORKOUT_LIMITS.changes+' changes, and your list of exercises must have room for the new ones',
 from:'It must be a Monday, such as 2027-01-04',weeks:'Every stage has its weeks, except the last one, which has null',video:'It must be empty or one https address of a YouTube video'
};
// In a file with new names for workouts these two words mean something else.
const NAMES:Readonly<Record<string,string>>={from:'It must be the name that one workout in the plan has now, and stand there once in the file',to:'It must be a name of 1 to '+WORKOUT_LIMITS.name+' characters that the file does not change again'};
// The same for a file with changes to exercises.
const ONCE=' No name may stand in the file twice',CHANGES:Readonly<Record<string,string>>={rename:'It must be the name of one exercise in your list.'+ONCE,replace:'It must be the name of one exercise in your list.'+ONCE,to:'It must be a name of 1 to '+WORKOUT_LIMITS.name+' characters that no other exercise in your list has.'+ONCE,name:'It must be a name of 1 to '+WORKOUT_LIMITS.name+' characters that your list does not have twice.'+ONCE,
 add:'It must be the name of one exercise in your list, once in the file, and each workout of the week may have at most '+WORKOUT_LIMITS.lines+' exercises',unless:'It must be the name of one other exercise in your list that the file does not add, rename or replace',remove:'It must be the name of one exercise in your list, once in the file',setsOf:'It must be the name of one exercise in your list, once in the file for each part'};
export function problemText({place,field}:FileFault):string{
 const why=field?(place.startsWith('name ')?NAMES:place.startsWith('change ')?{...FIELDS,...CHANGES}:FIELDS)[field]:WHOLE[place]??(place.startsWith('week')?'It must be the name of a workout in the file, "rest" or null':/circuit \d+$/.test(place)?'It needs all of its fields and 1 to '+WORKOUT_LIMITS.circuitLines+' exercises':'A field is missing, or does not belong there');
 return place[0]!.toUpperCase()+place.slice(1)+': '+(field?'check "'+field+'".'+(why?' '+why+'.':''):why+'.');
}
// Each part is tried in an exercise that is otherwise right, so the message can name what is wrong.
function problem(raw:unknown,at:number):string{
 const known=Object.keys(VALID),row=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{},wrong=known.filter(key=>!decodeExercise({...VALID,[key]:row[key]}));
 return 'Exercise '+(at+1)+': '+(wrong.length?'check '+wrong.map(key=>'"'+key+'"').join(', ')+'.':'it has a field that does not belong there.');
}
export function readWorkoutFile(bytes:Uint8Array):WorkoutFile{
 if(bytes.length>MAX_PLAN_FILE_BYTES)return refusedFile(TOO_LARGE);
 let file:unknown;
 try{file=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return refusedFile('This is not JSON, so nothing in it could be read.');}
 if(file&&typeof file==='object'&&Object.hasOwn(file,'plan')){const read=readPlanFile(file);return 'wrong' in read?refusedFile(problemText(read.wrong)):{...read,problems:[]};}
 const list=file&&typeof file==='object'?(file as Record<string,unknown>).exercises:null;
 if(!Array.isArray(list)||Object.keys(file as object).length!==1)return refusedFile(problemText({place:'file',field:''}));
 if(bytes.length>MAX_LIST_BYTES)return refusedFile('The file is larger than 63 KB, the most for exercises without a plan. Split it into smaller files.');
 if(!list.length)return refusedFile('The file holds no exercises.');
 if(list.length>WORKOUT_LIMITS.exercises)return refusedFile('The file holds more than '+WORKOUT_LIMITS.exercises+' exercises.');
 const rows=list.map(decodeExercise),problems=rows.flatMap((row,at)=>row?[]:[problem(list[at],at)]);
 return problems.length?refusedFile(...problems):{exercises:rows as Exercise[],plan:null,problems};
}
