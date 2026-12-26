// The general exercises everyone starts with. They are part of the app, not of anyone's records:
// editing one saves a record under the same id, and removing that record brings the original back.
import type {Effort,Exercise,LoadKind,Movement,PlanLine,Saved,Side,Unit} from '../../../../api/src/modules/health/workouts';
const built=(name:string,muscles:string,equipment:string,unit:Unit,side:Side,load:LoadKind,[sets,low,high]:readonly [number,number,number],how:string,safety:string,progression:string,level:Effort='easy'):Exercise=>Object.freeze({name,muscles,equipment,unit,side,load,target:{sets,low,high,loadG:null},level,how,safety,progression});
export const BUILT_IN:readonly Readonly<{id:string;data:Exercise}>[]=Object.freeze([
 built('Chair squats','Thighs, glutes','Stable chair','reps','','body',[2,10,12],'Feet about shoulder width. Lower under control until you touch the chair, then stand up. Keep your knees in line with your toes.','Use a chair that cannot slide. Do not drop onto it or use momentum.','More reps first, then one more set.'),
 built('Single-arm dumbbell rows','Upper back, arms','Dumbbell, chair or bench','reps','arm','weight',[2,8,12],'Support yourself with one hand and keep your back still. Pull the dumbbell towards your hip, then lower it slowly.','Do not twist or shrug. Keep the shoulder away from the ear.','More reps first. Change the weight only when every rep is steady.'),
 built('Glute bridges','Glutes, back of thighs','Mat','reps','','body',[2,10,12],'Lie on your back with feet flat and hip width apart. Brace gently, squeeze the glutes and lift until torso and thighs line up. Hold briefly, then lower slowly.','Do not arch the lower back.','More reps first, then a longer hold.'),
 built('Dumbbell floor chest press','Chest, back of arms','Dumbbells, mat','reps','','weight',[2,8,10],'Lie on the floor with knees bent. Press the dumbbells up, then lower until your upper arms touch the floor.','Keep your wrists straight. Put the dumbbells down one at a time.','More reps first, then one more set.'),
 built('Dumbbell biceps curls','Front of arms','Dumbbells','reps','','weight',[2,10,12],'Keep your elbows close to your sides. Lift slowly and lower slowly.','Do not swing. Stop when your technique slips.','More reps first, then a little more weight.'),
 built('Calf raises','Calves','Wall for balance','reps','','body',[2,12,12],'Rise onto your toes, pause, then lower slowly.','Keep a hand near a wall.','A slower lowering first, then more reps.'),
 built('Wall push-ups','Chest, shoulders, arms','Wall','reps','','body',[2,10,10],'Hands on the wall at chest height. Bend your elbows to bring your chest closer, then push back.','Keep your body in one line. Stand on a floor that does not slip.','More reps first, then stand slightly further back.'),
 built('Dead bugs','Core','Mat','reps','side','body',[2,8,8],'Lie on your back with arms and knees up. Lower the opposite arm and leg slowly, then change sides.','Keep the lower back gently pressed down. Make the movement smaller if it lifts.','Move more slowly first, then add reps.'),
 built('Stair climbs','Legs, heart and lungs','Stairs with a handrail','climbs','','body',[1,2,3],'One climb is one time up. Put your whole foot on each step and do not rush. You can spread climbs over the day.','Use the handrail, come down carefully, and use clean, dry stairs.','Add one climb at a time, up to five.','right'),
 built('Bird dogs','Core, back','Mat','reps','side','body',[2,8,8],'On hands and knees, reach the opposite arm and leg out, pause, then change sides.','Keep your hips level and your back still.','A longer pause first, then more reps.'),
 built('Standing knee raises','Hips, core','Wall for balance','reps','side','body',[2,10,10],'Stand tall and lift one knee to hip height, then lower it.','Keep a hand near a wall. Do not lean back.','Move more slowly first, then add reps.'),
 built('Hip flexor stretches','Front of hips','Mat','seconds','side','body',[2,20,20],'Half kneel and shift forward gently until you feel a light stretch.','Do not push into pain or bounce.','Hold a little longer, up to 30 seconds.'),
 built('Gentle standing torso rotations','Middle of the back','None','reps','side','body',[1,10,10],'Stand tall with arms crossed and turn slowly from side to side.','Keep it small and slow.','No need to add more.')
].map((data,i)=>Object.freeze({id:'b'+String(i+1).padStart(2,'0'),data})));
// Revision zero means that nothing is saved for this exercise, so it is a built-in one as it came.
export type LibraryEntry=Saved<Exercise>&Readonly<{builtIn:boolean}>;
export function libraryOf(saved:readonly Saved<Exercise>[]):readonly LibraryEntry[]{
 const own=new Map(saved.map(entry=>[entry.id,entry])),original=new Set(BUILT_IN.map(({id})=>id));
 return [...BUILT_IN.map(({id,data}):LibraryEntry=>({...(own.get(id)??{id,revision:0,data}),builtIn:true})),...saved.filter(({id})=>!original.has(id)).map(entry=>({...entry,builtIn:false}))].sort((a,b)=>a.data.name.localeCompare(b.data.name,'en-GB'));
}
export const movementOf=({id,data:{name,unit,side,load}}:Saved<Exercise>):Movement=>({exerciseId:id,name,unit,side,load});
// A plan line keeps its own copy, but follows the exercise while both count the same thing.
export function currentLine(line:PlanLine,library:readonly LibraryEntry[]):PlanLine{
 const known=library.find(({id})=>id===line.exerciseId);
 return known&&known.data.unit===line.unit?{...movementOf(known),target:line.target}:line;
}
