// The exercises of one profile. They are its own records: none is part of the app.
import type {Exercise,Movement,PlanLine,Saved} from '../../../../api/src/modules/health/workouts';
export type LibraryEntry=Saved<Exercise>;
const byName=(a:LibraryEntry,b:LibraryEntry)=>a.data.name.localeCompare(b.data.name,'en-GB');
export const libraryOf=(saved:readonly Saved<Exercise>[]):readonly LibraryEntry[]=>[...saved].sort(byName);
export const movementOf=({id,data:{name,unit,side,load}}:Saved<Exercise>):Movement=>({exerciseId:id,name,unit,side,load});
// A new line for an exercise, with the pace and rest it has now.
export const lineOf=(entry:Saved<Exercise>):PlanLine=>({...movementOf(entry),target:entry.data.target,section:'main',pace:entry.data.pace,restS:entry.data.restS,note:'',circuit:null});
// A plan line keeps its own copy, but follows the exercise while both count the same thing.
export function currentLine(line:PlanLine,library:readonly LibraryEntry[]):PlanLine{
 const known=library.find(({id})=>id===line.exerciseId);
 return known&&known.data.unit===line.unit?{...line,...movementOf(known)}:line;
}
