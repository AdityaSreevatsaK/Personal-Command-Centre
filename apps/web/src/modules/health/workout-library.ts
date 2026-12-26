// The general exercises everyone starts with. They are part of the app, not of anyone's records:
// editing one saves a record under the same id, and removing that record brings the original back.
import type {Effort,Exercise,LoadKind,Movement,PlanLine,Saved,Side,Target,Unit} from '../../../../api/src/modules/health/workouts';
// One rule gives every exercise its first target: a single set, and a range that depends only on
// what is counted. It is a place to start from, and each person sets their own.
const RANGES={reps:[8,12],repsEachSide:[6,10],seconds:[15,30],climbs:[1,1]} as const;
export function startingTarget(unit:Unit,side:Side):Target{const [low,high]=RANGES[unit==='reps'&&side?'repsEachSide':unit];return Object.freeze({sets:1,low,high,loadG:null});}
const built=(name:string,muscles:string,equipment:string,unit:Unit,side:Side,load:LoadKind,how:string,safety:string,progression:string,level:Effort='easy'):Exercise=>Object.freeze({name,muscles,equipment,unit,side,load,target:startingTarget(unit,side),level,how,safety,progression});
// In alphabetical order.
export const BUILT_IN:readonly Readonly<{id:string;data:Exercise}>[]=Object.freeze([
 built('Bird dogs','Core, back','Mat','reps','side','body','Start on all fours. Stretch one arm forwards and the other leg backwards, wait a moment, then return and swap.','Move only as far as you can without tipping to one side.','Pause for longer, then add reps.'),
 built('Calf raises','Calves','Wall for balance','reps','','body','Stand up onto the balls of your feet, then let your heels down gently.','Stay next to something steady that you can hold.','Take longer on the way down, then add reps.'),
 built('Chair squats','Thighs, glutes','Stable chair','reps','','body','Stand in front of the chair. Bend your hips and knees as if to sit, touch the seat lightly, and stand up again.','Put the chair against a wall so that it stays in place.','Add reps, then try a lower seat.'),
 built('Dead bugs','Core','Mat','reps','side','body','Lie face up with your arms raised and your knees bent above your hips. Stretch out one arm and the other leg, come back, then swap.','Shorten the movement if your back starts to arch.','Slow down, then add reps.'),
 built('Dumbbell biceps curls','Front of arms','Dumbbells','reps','','weight','Hold the dumbbells beside you with your palms facing forwards. Bend your arms to bring them up, then straighten your arms again.','Choose a weight that you can lift without leaning back.','Add reps, then use a slightly heavier dumbbell.'),
 built('Dumbbell floor chest press','Chest, back of arms','Dumbbells, mat','reps','','weight','Lie face up with your knees bent and a dumbbell in each hand. Push both up over your chest, then bring them down until your arms rest on the floor.','Start light, and keep the dumbbells away from your face.','Add reps, then a set.'),
 built('Gentle standing torso rotations','Middle of the back','None','reps','side','body','Stand with your feet apart and your arms folded. Turn your upper body to one side, return to the middle, then turn to the other.','Turn only as far as is comfortable.','This is a warm-up, so it can stay as it is.'),
 built('Glute bridges','Glutes, back of thighs','Mat','reps','','body','Lie face up with your knees bent and your feet on the floor. Push through your heels to raise your hips, then let them down.','Raise your hips only as high as is comfortable for your back.','Add reps, then pause at the top.'),
 built('Hip flexor stretches','Front of hips','Mat','seconds','side','body','Kneel on one knee with the other foot in front. Move your hips forwards until the front of the hip stretches lightly, and stay there.','Ease off if the stretch hurts. Put something soft under your knee.','Relax into it for a little longer.'),
 built('Single-arm dumbbell rows','Upper back, arms','Dumbbell, chair or bench','reps','arm','weight','Lean forwards with your free hand on the bench and let the dumbbell hang. Bring your elbow up beside your body, then straighten your arm.','Check that the bench is steady. Use a lighter dumbbell if you have to jerk it up.','Add reps before you add weight.'),
 built('Stair climbs','Legs, heart and lungs','Stairs with a handrail','climbs','','body','Walk up one flight at an easy pace. Each time up counts as one climb.','Keep a hand on the rail, up and down. Avoid wet or cluttered stairs.','Add a climb when the last one feels easy.','right'),
 built('Standing knee raises','Hips, core','Wall for balance','reps','side','body','Stand upright and bring one knee up in front of you, then put the foot down again.','Stay next to something steady that you can hold.','Slow down, then add reps.'),
 built('Wall push-ups','Chest, shoulders, arms','Wall','reps','','body','Stand at arm\'s length from a wall with your palms on it. Lean in by bending your arms, then push yourself away.','Wear shoes that grip, or stand on a floor that does.','Add reps, then move your feet back a little.')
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
