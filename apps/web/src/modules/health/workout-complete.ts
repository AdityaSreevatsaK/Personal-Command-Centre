// Records a workout of today with one press, the planned one or the one for every day: every planned set done with the numbers of the day.
// It is stored like any logged workout: one request under its own key, and a lost reply is checked.
import {libraryOf} from './workout-library';
import {samePlace,usualMinutes} from '../../../../api/src/modules/health/workout-daily';
import {dueToday} from './workout-missed';
import {completeSession,extraOn,markedWhole,openSets,startSession} from './workout-model';
import type {MonthsRead,SessionKeeper,WorkoutsClient} from './workouts-client';
import type {Saved,Session} from '../../../../api/src/modules/health/workouts';
// Why nothing was recorded. `there`: today has this workout already, or another one in the place of the planned one. `saving`: one of today is still being stored
// or removed. `changed`: the plan is not the one that was shown. `unread`: nothing could be read.
export type NotCompleted='there'|'saving'|'changed'|'unread'|'late';
type Day=Readonly<{workouts:WorkoutsClient;profileId:string;today:string;months:Pick<MonthsRead,'from'|'to'>;
 // What the screen said would be saved.
 shown:Session;
 // Done once the weight for the calories was read, or could not be. Without it the workout is saved without them.
 weighed?:()=>Promise<unknown>;
 // Whether it is still the day that is on the screen.
 still:()=>boolean}>;
// The workout on its way. Another device may still have been faster, which `isNeedless` tells once it is settled.
export async function completeToday({workouts,profileId,today,months:{from,to},shown,still,weighed}:Day):Promise<SessionKeeper|NotCompleted>{
 const saving=()=>workouts.unsaved(profileId).some(({date})=>date===today);
 if(saving())return 'saving';
 // The list on the screen may be hours old, so it is read again before anything is added to the day.
 // Without an answer nothing is kept for later either: by then another device may have saved it.
 // The weight comes first: a workspace that closes while it is awaited then fails the read, and nothing is left in it.
 await weighed?.();
 const read=await workouts.load(profileId,from,to,AbortSignal.timeout(20000)).catch(()=>null);
 if(read?.state!=='ready')return 'unread';
 // From here to the end nothing waits, so a second press always finds what the first one began.
 if(!still())return 'late';
 if(saving())return 'saving';
 const plan=read.plan?.data??null,extras=read.daily?.spans??[],library=libraryOf(read.exercises),{sessions}=workouts.current(read.months),grows=read.step?.grows??[];
 if(sessions.some(({data})=>data.date===today&&samePlace(extras,plan,shown,data)))return 'there';
 const extra=extraOn(plan,extras,today,grows),template=extra?.id===shown.templateId?extra:dueToday({plan,sessions,today,extras,grows}).template,session=template&&completeSession(template,today,library,usualMinutes(extras,template.id));
 if(!template||!session||JSON.stringify(session)!==JSON.stringify(shown))return 'changed';
 const keeper=workouts.complete(profileId,session);beforeEnd.set(keeper,startSession(template,today,null,library));return keeper;
}
// Takes it back. Only for a workout that holds nothing but the plan, so nothing the person wrote is lost.
export function undoComplete(workouts:WorkoutsClient,profileId:string,entry:Saved<Session>,usual:number|null=null):void{
 if(!markedWhole(entry.data,usual))return;
 const keeper=workouts.open(profileId,entry,true);keeper.change(null);workouts.close();
}
// Whether today has a workout that `shown` does not name, in the place of the one to be started: another device began it
// after the list was read. Without an answer in time it says no, because a gym often has no connection and a workout can always be started.
export async function startedElsewhere({workouts,profileId,today,months:{from,to},shown,templateId=null}:Pick<Day,'workouts'|'profileId'|'today'|'months'>&Readonly<{shown:readonly string[];templateId?:string|null}>,wait=3000):Promise<boolean>{
 const read=await workouts.load(profileId,from,to,AbortSignal.timeout(wait)).catch(()=>null);
 return read?.state==='ready'&&workouts.current(read.months).sessions.some(({id,data})=>data.date===today&&!shown.includes(id)&&samePlace(read.daily?.spans??[],read.plan?.data??null,{templateId,date:today},data));
}
// Workouts as they were before their end, for as long as each is held here. In memory only.
const beforeEnd=new WeakMap<SessionKeeper,Session>();
// The time of the finish belongs to the press that ends an open workout, so a correction never moves it. Without a start, or with
// a clock that was set back since, there is none.
const stamped=(before:Session,finished:Session,now:number):Session=>before.status==='open'&&before.startedAtMs!==null&&now>=before.startedAtMs?{...finished,finishedAtMs:now}:finished;
// Ends a workout and saves it. Kept outside of the page, so that leaving it does not lose the way back.
export function endWorkout(keeper:SessionKeeper,before:Session,ended:Session,now=Date.now()):void{
 const finished=stamped(before,ended,now);
 beforeEnd.set(keeper,before);if(openSets(finished)<openSets(before))marked={keeper,before,finished};
 keeper.change(finished);keeper.save();
}
// While the end is not stored yet: the workout goes on as it was, without the sets and the minutes that the end added.
export function keepGoing(keeper:SessionKeeper):void{const {data}=keeper.getSnapshot();if(!data)return;const {finishedAtMs:_,...bare}=data;keeper.change(beforeEnd.get(keeper)??{...bare,status:'open'});}
// The last workout whose open sets were marked as done, as it was before that. In memory only.
let marked:Readonly<{keeper:SessionKeeper;before:Session;finished:Session}>|null=null;
// Its calories are worked out after the marking, and are none of the person's own work.
const work=(session:Session|null)=>JSON.stringify({...session,energy:undefined});
// Only while the stored workout is still the very one that the marking made, so nothing done since is lost.
function beforeMarking({id,revision}:Saved<Session>):Session|null{
 const stored=marked?.keeper.getSnapshot().stored;
 return marked&&marked.keeper.id===id&&stored?.revision===revision&&work(stored.data)===work(marked.finished)?marked.before:null;
}
export const canReopen=(entry:Saved<Session>)=>beforeMarking(entry)!==null;
// Takes the marking back: the workout is open again, with what was logged before.
export function reopenMarked(workouts:WorkoutsClient,profileId:string,entry:Saved<Session>):void{
 const before=beforeMarking(entry);if(!before)return;
 marked=null;const keeper=workouts.open(profileId,entry,true);keeper.change(before);workouts.close();
}
