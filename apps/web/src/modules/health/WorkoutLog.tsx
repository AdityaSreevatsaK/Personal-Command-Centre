// The page of a running workout, and of correcting a saved one: one exercise fills the screen, and everything that
// is needed less often is in one menu. A planned number only fills the box: a set is done when the person presses
// its button, or says at the end that the rest was done as planned. Only a circuit logs by itself, what ran to its end.
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {setCounts,WORKOUT_LIMITS,type Circuit,type Exercise,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import type {Grow} from '../../../../api/src/modules/health/workout-step';
import {goBack} from '../workspace/PageBar';
import {useRouteFocus} from '../workspace/route-focus';
import {plainWorkspaceClick} from '../workspace/workspace-navigation';
import {ExercisePicture,PictureAhead} from './ExercisePicture';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {ConfirmDelete} from './WellnessForms';
import {addExercise,addSet,amountText,clearSet,confirmSet,differences,discomfortText,doneText,dropSet,editItem,endItem,FELT,finishSession,itemStatus,lastTime,loadInput,nextItem,openSet,openSets,plural,repeatedDiscomfort,replacement,resumeItem,setsText,shortDate,STATUS,swapExercise,typedLoad,UNIT_NAMES,usualAmount,usualLoad,usualSteps,wholeNumber} from './workout-model';
import {briefTarget,unitText} from './workout-brief';
import {oddMinutes,oddSet} from './workout-outliers';
import {activeMinutes,activeSeconds,type Usual} from './workout-energy';
import {createPress} from './workout-press';
import {circuitCourse,logFinished,paceCourse,placeOf} from './workout-course';
import {groupLines,paceText,restAfter} from './workout-lines';
import {endWorkout} from './workout-complete';
import {longerBy} from './workout-harder';
import {CircuitScreen} from './WorkoutCircuit';
import {Moves} from './WorkoutMoves';
import {Choices,Shape,SinceStart} from './WorkoutParts';
import {DiscomfortPanel,FinishPanel,PickPanel,type Choice} from './WorkoutPanels';
import {SaveLine,SaveSign} from './WorkoutSaving';
import {Icon,Sheet,type IconName} from './WorkoutSheet';
import {lastWater,waterDue,waterFits,type TimedSet} from './workout-timer';
import {Ring,SetRing,TimerChip,TimerScreen,TimerSheet,useWorkoutTimer} from './WorkoutTimer';
import {WaterScreen} from './WorkoutWater';
import {isNeedless,isOver,worthStoring,type SessionKeeper,type WorkoutsClient} from './workouts-client';
import './workout-mode.css';
type Panel=Readonly<{kind:'menu'|'list'|'swap'|'add'|'note'|'timer'|'finish'|'drop'}>|Readonly<{kind:'hurt'|'how';at:number}>|null;
type Box=Readonly<{id:string;value:string;load:string;weighted:boolean;steps:string}>;
type Typed=Partial<Box>&Pick<Box,'id'>;
// Where the last workout was left, so that going back to it opens the same exercise. In memory only.
let left:Readonly<{opening:string;at:number}>|null=null;
// At how many active seconds a few sips of water were last ticked off, so that going back to the workout does not ask again. In memory only.
let sips:Readonly<{opening:string;at:number}>|null=null;
const firstOpen=(session:Session|null)=>Math.max(0,session?.items.findIndex(item=>openSet(item)>=0)??0);
// The exercise whose set the stopwatch is for, or -1 once that set is no longer there to be timed.
function timedAt({items}:Session,{item,exerciseId,set}:TimedSet):number{
 const at=items[item]?.exerciseId===exerciseId?item:items.findIndex(entry=>entry.exerciseId===exerciseId),found=items[at];
 return found&&openSet(found)===set?at:-1;
}
// One round mark for each set, and a plus for one more. A saved one can be corrected, and a skipped one put back.
function SetMarks({item,at,onChange,onBack,onAdd}:{item:SessionItem;at:number;onChange:(at:number)=>void;onBack:(at:number)=>void;onAdd:(()=>void)|null}){
 return <ol className="wk-plain wk-marks">{item.sets.map((set,i)=>{
  const now=i===at,name='Set '+(i+1),kind=set.state==='open'&&item.ended?'none':set.state;
  return <li key={i}>{set.state==='done'?<button type="button" data-kind="done" data-now={now||undefined} aria-label={'Change set '+(i+1)+': '+amountText(set.value!,set.loadG,item,set.steps)} aria-pressed={now} onClick={()=>onChange(i)}><Icon name="tick" size={22}/></button>
   :set.state==='skipped'&&!item.ended?<button type="button" data-kind="skipped" aria-label={'Put back set '+(i+1)} onClick={()=>onBack(i)}>–</button>
   :<span data-kind={kind} data-now={now||undefined} aria-current={now?'step':undefined}><span aria-hidden="true">{kind==='open'?i+1:'–'}</span><span className="wellness-hidden">{name}{kind==='open'?now?', now':'':', not done'}</span></span>}</li>;})}{onAdd&&<li><button type="button" data-kind="add" aria-label="Add a set" onClick={onAdd}>+</button></li>}</ol>;
}
// A large number with a minus and a plus, that can also be typed. In a ring the two stand at its sides. Enter presses
// the main button, unless `onEnter` takes its place. `optional` may be left empty, and zero empties it.
function Amount({name,label,unit,value,step,wide=false,optional=wide,ring=false,onEnter=null,onChange}:{name:string;label:string;unit:string;value:string;step:number;wide?:boolean;optional?:boolean;ring?:boolean;onEnter?:(()=>void)|null;onChange:(value:string)=>void}){
 const move=(by:number)=>{const next=Math.max(0,Math.round(((Number(value.replace(',','.'))||0)+by)*1000)/1000);onChange(optional&&next===0?'':String(next));};
 const input=<input data-field={name} aria-label={label} data-long={value.length>3?value.length>4?'2':'1':undefined} placeholder={optional?'0':undefined} inputMode={wide?'decimal':'numeric'} enterKeyHint="done" maxLength={wide?7:4} autoComplete="off" value={value} onFocus={event=>event.target.select()} onKeyDown={event=>{if(onEnter&&event.key==='Enter'){event.preventDefault();onEnter();}}} onChange={event=>onChange(event.target.value)}/>;
 return <div className={ring?'wk-amount wk-amount-ring':'wk-amount'} role="group" aria-label={label}><button type="button" aria-label={'Less, '+label.toLowerCase()} onClick={()=>move(-step)}>−</button>
  {ring?<Ring part={0}>{input}<small aria-hidden="true">{unit}</small></Ring>:<>{input}<small aria-hidden="true">{unit}</small></>}<button type="button" aria-label={'More, '+label.toLowerCase()} onClick={()=>move(step)}>+</button></div>;
}
// The way out and how many exercises are over. `leave` is asked first and says whether it led away itself; otherwise this
// does what the phone's own Back does, and that comes to the list when there is nothing before it.
function Top({session,auto,listHref,leave,children}:{session:Session;auto:boolean;listHref:string;leave?:()=>boolean;children?:ReactNode}){
 const close=(event:React.MouseEvent<HTMLAnchorElement>)=>{if(plainWorkspaceClick(event)&&(leave?.()||goBack()))event.preventDefault();},total=session.items.length,over=session.items.filter((_,i)=>['done','part','swapped','skipped','stopped'].includes(itemStatus(session,i,true))).length;
 return <header className="wk-top"><a className="wk-x" href={listHref} aria-label="Back" onClick={close}><Icon name="close"/></a><h1 className="wellness-hidden">{(auto?'':'Editing: ')+session.name}</h1>
  <div className="wk-of">{total>0&&<p><span aria-hidden="true"><b>{over}</b>/{total}</span><span className="wellness-hidden">{over} of {plural(total,'exercise')} done</span></p>}</div>{children}<div className="ws-connection-place"/></header>;
}
const progress=({done,planned,extra}:ReturnType<typeof setCounts>)=>planned?done+' of '+plural(planned,'set')+(extra?', '+extra+' extra':''):plural(extra,'set');
type Props=Choice&{keeper:SessionKeeper;workouts:WorkoutsClient;listHref:string;auto:boolean;sessions:readonly Saved<Session>[];grows:readonly Grow[];usual:Usual;alike:readonly Saved<Session>[];today:string;finish:boolean;onLeave:(notice:string)=>void};
export function WorkoutLog({keeper,workouts,auto,library,retry,planHref,listHref,sessions,grows,usual,alike,today,finish,onLeave}:Props){
 const {data:session,phase,stored}=keeper.getSnapshot(),{active}=useRouteFocus();
 const [chosen,setCurrent]=useState(()=>left?.opening===keeper.opening&&session?.items[left.at]&&openSet(session.items[left.at]!)>=0?left.at:firstOpen(session)),[editing,setEditing]=useState<number|null>(null),[typed,setTyped]=useState<Typed|null>(null),[panel,setPanel]=useState<Panel>(finish?{kind:'finish'}:null);
 const [aside,setAside]=useState(false),[removing,setRemoving]=useState<number|null>(null),[error,setError]=useState(''),[said,setSaid]=useState('');
 const {odd,withdraw,asks}=useOddQuestion(),[press]=useState(()=>createPress()),page=useRef<HTMLDivElement>(null),dock=useRef<HTMLFormElement>(null),main=useRef<HTMLButtonElement>(null),refocus=useRef(false),shown=useRef(''),clock=useWorkoutTimer(keeper.opening,workouts),{timer}=clock,circuit=timer?.kind==='circuit'?timer:null,timed=!aside&&(timer?.kind==='rest'||timer?.kind==='free');
 // Another version of the workout may hold fewer exercises.
 const current=Math.min(chosen,Math.max(0,(session?.items.length??0)-1)),ended=auto&&session?.status==='finished',screen=ended?'end':circuit?circuit.ended?'finished circuit':'circuit':timed?'timer':'item '+current;
 // No timer while a saved workout is corrected, or while one of another day is filled in. One that was started goes on with
 // them for as long as it is open, also after midnight.
 const timing=auto&&session!==null&&(session.startedAtMs!==null||session.date===today);
 // Water has a page of its own, which comes only as a screen or a set comes up, and never over a set that is timed, a
 // sheet or something typed. What was there stays as it is under it. `view` is what is seen.
 const [sipped,setSipped]=useState(()=>sips?.opening===keeper.opening?sips.at:session?lastWater(activeSeconds(session,usual)):0),turn=session?.items[current]?openSet(session.items[current]!):-1,thirsty=useMemo(()=>timing&&waterDue(activeSeconds(session,usual),sipped),[screen,turn,sipped]);
 const water=thirsty&&!ended&&turn>=0&&waterFits(timer)&&panel===null&&editing===null&&typed===null,view=water?'water':screen;
 const place=[view,panel?.kind,timer?.owner&&(timer.ended?'stopped':timer.since===null?'paused':'timed')].join(' ');
 // What has just come onto the screen can lie where the press before it was.
 useLayoutEffect(()=>press.drawn(),[place]);
 useEffect(()=>{if(shown.current===view)return;shown.current=view;page.current?.querySelector<HTMLElement>('h2[tabindex]')?.focus({preventScroll:true});window.scrollTo(0,0);},[view]);
 useKeyboard(dock,main);
 useEffect(()=>{if(auto)left={opening:keeper.opening,at:current};},[auto,keeper.opening,current]);
 // Where the running stopwatch belongs. It ends with its set, and any timer ends with the workout. The
 // guide of slow reps also ends when another exercise is opened.
 const owned=timer?.owner&&session?timedAt(session,timer.owner):-1,pointless=timer!==null&&(session?.status!=='open'||timer.owner!==null&&(owned<0||timer.kind==='pace'&&owned!==current));
 useEffect(()=>{if(pointless)clock.timers.stop();},[pointless]);
 // A circuit that has ended logs what it finished before its last screen is seen. It is asked at every end and acts once.
 useLayoutEffect(()=>{const sets=circuit?.ended?logFinished(clock.timers,keeper):null;if(sets)setSaid(plural(sets,'set')+' logged');},[circuit,session]);
 useEffect(()=>setAside(false),[timer?.kind]);
 // The pressed button may be gone after a change. The focus then goes to the main one, never to the top of the page.
 useEffect(()=>{if(!refocus.current)return;refocus.current=false;const {activeElement}=document;if(!activeElement||activeElement===document.body)(main.current??page.current?.querySelector<HTMLElement>('h2[tabindex]'))?.focus({preventScroll:true});});
 // Once a deletion is stored there is nothing left to log, so the only way out is to leave. An end stays to be seen,
 // unless it was stored while another page was drawn.
 const over=isOver(keeper)||!session&&phase==='idle'&&!keeper.unsaved(),gone=over&&(!session||!active),[wasStored]=useState(stored.revision>0||keeper.unsaved());
 useEffect(()=>{if(gone)onLeave(session?'Workout saved.':isNeedless(keeper)?'This workout was saved already on another device, so nothing was added.':wasStored?'Workout deleted.':'Closed without saving.');},[gone]);
 if(gone)return null;
 // Always at the same place, because a screen reader says only what changes in a line that is there already.
 const heard=<><p className="wellness-hidden" role="status">{said}</p><p className="wellness-hidden" role="status">{clock.said}</p></>;
 const live=(children:ReactNode)=><div ref={page} className="wk-live wk-look" onClickCapture={event=>{if(press.early(event,(event.target as Element).closest('.wk-amount')!==null)){event.preventDefault();event.stopPropagation();}}}>{heard}{children}<Moves page={page} screen={view} at={current}/></div>;
 // An exercise that is opened takes the place of a circuit that has ended.
 const go=(at:number)=>{if(circuit?.ended)clock.timers.stop();setCurrent(at);setEditing(null);setTyped(null);setRemoving(null);setError('');withdraw();};
 const sign=<SaveSign keeper={keeper} what="This workout" describe={other=>other?setsText(other)+(other.status==='finished'?', finished':''):'deleted'} differs={(there,here)=>there&&here?differences(there,here):[]} onOther={other=>{setPanel(null);go(firstOpen(other));}}/>;
 if(!session)return live(<div className="wk-screen"><header className="wk-top"><a className="wk-x" href={listHref} aria-label="Back" onClick={event=>{if(plainWorkspaceClick(event)&&goBack())event.preventDefault();}}><Icon name="close"/></a><div className="ws-connection-place"/></header><div className="wk-signs">{sign}</div><div className="wk-screen-in"><h2 tabIndex={-1}>Deleting the workout</h2><SaveLine keeper={keeper}/></div></div>);
 const item=session.items[current],{items}=session,counts=setCounts(session);
 const change=(next:Session,pause=0)=>keeper.change(next,pause);
 const open=(next:Panel)=>{setPanel(next);setError('');withdraw();},shut=()=>open(null);
 const {once}=press;
 // With nothing left to log there is nothing to ask, so Finish finishes.
 const finishUp=()=>{
  if(auto&&openSets(session)===0&&worthStoring(session)&&!oddMinutes(session.minutes,stored.data?.minutes??null,'minutes').length)endWorkout(keeper,session,finishSession(session,{...session,minutes:session.minutes??activeMinutes(session,usual)}));
  open({kind:'finish'});
 };
 // A correction is kept or dropped before the page is left, unless it is just being saved.
 const leaveEdit=()=>{if(auto||phase==='saving'||phase==='waiting')return false;if(keeper.unsaved())setPanel({kind:'drop'});else onLeave('');return true;};
 const finishing=(ended||panel?.kind==='finish')&&<FinishPanel keeper={keeper} session={session} sessions={alike} auto={auto} usual={usual} sign={sign} onBack={shut} onLeave={onLeave}/>;
 if(ended)return live(finishing);
 const top=(menu:boolean)=><Top session={session} auto={auto} listHref={listHref} leave={leaveEdit}>{!auto&&<button type="button" className="wk-chip wk-save" onClick={finishUp}>Save</button>}{menu&&<button type="button" className="wk-x" aria-label="Menu" aria-haspopup="dialog" onClick={()=>open({kind:'menu'})}><Icon name="more"/></button>}</Top>;
 // How to do an exercise belongs to the person's own list. A workout keeps only its name.
 const known=(id:string)=>library?.find(x=>x.id===id)?.data;
 const stage=(at:number)=>{const {exerciseId,name}=items[at]!,video=known(exerciseId)?.video;return <div className="wk-stage"><ExercisePicture exerciseId={exerciseId} name={name} size="stage"/><span className="wk-veil"/><button type="button" className="wk-how" tabIndex={-1} aria-hidden="true" onClick={()=>open({kind:'how',at})}/>{video&&<a className="wk-chip wk-video" href={video} target="_blank" rel="noopener noreferrer" aria-label={'Watch '+name+' on YouTube, in a new tab'}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>Video</a>}</div>;};
 const act=(next:Session,text:string)=>{change(next);settle();setSaid(text);},settle=()=>{refocus.current=true;setEditing(null);setTyped(null);setError('');withdraw();};
 const at=item?editing??openSet(item):-1,set=item?.sets[at],closing=openSets(session)===0;
 const owner:TimedSet|null=item&&set?{item:current,exerciseId:item.exerciseId,name:item.name,set:at}:null,own=timer?.owner&&owned===current&&editing===null?timer:null,running=own!==null&&!own.ended;
 // One Start for the whole circuit. It leads through the sets that are still open.
 const courseOf=({id}:Circuit)=>timing?circuitCourse(session,id):[],begin=(course:ReturnType<typeof circuitCourse>)=>{open(null);setAside(false);clock.circuit(course);};
 const guide=item?.pace&&owner&&timing&&editing===null&&item.unit==='reps'?()=>{open(null);clock.pace(owner,paceCourse(item.pace!,Math.max(item.target.high,usualAmount(item))));}:null;
 // Each has a key, so that one that opens from another starts at its top, with the focus on its title.
 const sheet=():ReactNode=>{
  if(!panel)return null;
  if(panel.kind==='finish')return finishing;
  if(panel.kind==='drop')return <Sheet key="drop" title="Leave without saving?" onClose={shut}><p>Your changes here will be lost. The saved workout stays as it was.</p><button type="button" className="wk-do" onClick={shut}>Keep changing it</button><button type="button" className="wk-ghost" onClick={()=>{keeper.change(stored.data);onLeave('');}}>Drop the changes</button></Sheet>;
  if(panel.kind==='timer')return <TimerSheet clock={clock} onClose={shut}/>;
  if(panel.kind==='how'){const its=items[panel.at];return its?<How item={its} about={known(its.exerciseId)} sessions={sessions} date={session.date} guide={panel.at===current&&!circuit?guide:null} onClose={shut}/>:null;}
  if(panel.kind==='list')return <Sheet key="list" title="Exercises" onClose={shut}>{items.length>0&&<List session={session} current={current} auto={auto} onPick={at=>{go(at);if(timed)setAside(true);shut();}} beside={circuit=>{const course=courseOf(circuit);return course.length>0&&<button type="button" className="wk-chip" aria-label={'Start the circuit '+circuit.name} onClick={()=>begin(course)}>Start</button>;}}/>}{items.length<WORKOUT_LIMITS.items&&<button type="button" className="wk-ghost" onClick={()=>open({kind:'add'})}><Icon name="add" size={20}/>Add an exercise</button>}</Sheet>;
  if(panel.kind==='swap'||panel.kind==='add'){const swap=panel.kind==='swap'?item??null:null;return <Sheet key="pick" title={swap?'Swap '+swap.name:'Add an exercise'} onClose={shut}><PickPanel swap={swap} library={library} retry={retry} planHref={planHref} sessions={sessions} today={today} onPick={entry=>{change(swap?swapExercise(session,current,entry):addExercise(session,entry));go(swap?current+1:items.length);if(timed)setAside(true);setSaid(entry.data.name+' added');shut();}}/></Sheet>;}
  if(panel.kind==='menu')return <Menu session={session} auto={auto} today={today} minutes={auto?activeMinutes(session,usual):null} tiles={tiles()} onClose={shut}/>;
  if(!item)return null;
  if(panel.kind==='hurt')return <Sheet key="hurt" title="Something hurts" onClose={shut}><DiscomfortPanel name={item.name} saved={item.discomfort[panel.at]??null} onSave={entry=>{const list=[...item.discomfort];list[Math.min(panel.at,list.length)]=entry;const next=editItem(session,current,{discomfort:list});change(entry.action==='stopped'&&openSet(item)>=0?endItem(next,current):next);setEditing(null);setSaid('Discomfort recorded');shut();}}/></Sheet>;
  return <Sheet key="note" title={item.name} onClose={shut}><div className="wellness-form"><Choices title="How did it feel?" items={FELT} value={item.effort} optional onPick={effort=>change(editItem(session,current,{effort}))}/><NoteBox key={current} saved={item.note} onChange={note=>change(editItem(session,current,{note}),800)}/></div>
   {item.discomfort.length>0&&<ul className="wk-plain wk-lines">{item.discomfort.map((entry,i)=><li key={i}>{removing===i?<ConfirmDelete label="Remove the record" question="Remove this discomfort record?" busy={false} onCancel={()=>setRemoving(null)} onDelete={()=>{setRemoving(null);change(editItem(session,current,{discomfort:item.discomfort.filter((_,x)=>x!==i)}));setSaid('Discomfort record removed');}}/>:<><span>{discomfortText(entry)}</span><span className="wellness-actions"><button type="button" aria-label="Change this discomfort record" onClick={()=>open({kind:'hurt',at:i})}>Change</button><button type="button" aria-label="Remove this discomfort record" onClick={()=>setRemoving(i)}>Remove</button></span></>}</li>)}</ul>}
   <button type="button" className="wk-do" onClick={shut}>Done</button></Sheet>;
 };
 const tiles=():readonly Tile[]=>{
  // After a circuit no single exercise is on the screen.
  const act=(next:Session,text:string)=>()=>{change(next);settle();setSaid(text);shut();},item=circuit?undefined:items[current],free=item!==undefined&&openSet(item)>=0,more=items.length<WORKOUT_LIMITS.items;
  return [['list','Exercises',()=>open({kind:'list'})],
   ...(!item?[]:[...(free&&more?[['swap','Swap',()=>open({kind:'swap'})]]:[]),
    item.ended?['back','Put back',act(resumeItem(session,current),item.name+' put back')]:free&&['forward',item.sets.some(x=>x.state==='done')?'Stop here':'Skip exercise',act(endItem(session,current),item.name+' ended')],
    set&&editing===null&&(set.planned?['skip','Skip set',act(clearSet(session,current,at,'skipped'),'Set '+(at+1)+' skipped')]:['skip','Remove set',act(dropSet(session,current,at),'Set removed')]),
    ['note','Note',()=>open({kind:'note'}),item.note!==''||item.effort!==''||item.discomfort.length>0],
    item.discomfort.length<WORKOUT_LIMITS.discomfort&&['hurt','Something hurts',()=>open({kind:'hurt',at:item.discomfort.length})]]),
   timing&&!circuit&&['timer','Timer',()=>open({kind:'timer'})],['finish',auto?'Finish':'Save workout',finishUp]].filter(Boolean) as unknown as readonly Tile[];
 };
 const signs=<div className="wk-signs">{sign}{(!auto||session.date!==today)&&<span className="wk-chip wk-flat">{shortDate(session.date)}</span>}{!circuit&&!timed&&timer&&!own&&<TimerChip timers={clock.timers} name={timer.kind==='rest'?'Rest':timer.owner?.name??'Timer'} onOpen={()=>{if(timer.owner)go(owned);else setAside(false);}}/>}</div>;
 if(water)return live(<div className="wk-screen">{top(false)}<div className="wk-signs">{sign}</div><WaterScreen timers={clock.timers} onDone={once(()=>{const at=activeSeconds(session,usual);sips={opening:keeper.opening,at};setSipped(at);})}/></div>);
 if(circuit){
  // From the first exercise of the circuit on, so one that has to be logged by hand comes first.
  const first=Math.max(0,placeOf(session,circuit.course.find(({work})=>work)!.work!)),after=items[first]&&openSet(items[first])>=0?first:nextItem(session,first);
  return live(<><div className="wk-screen">{top(true)}{signs}<CircuitScreen page={page} clock={clock} session={session} main={main} stage={stage} onHow={at=>open({kind:'how',at})} onTurn={()=>{if(!panel)press.drawn();}} onOpen={at=>once(()=>go(at))()} onward={after<0?{word:'Finish',act:once(finishUp)}:{word:'Next',act:once(()=>go(after))}}/></div>{panel?.kind==='menu'&&!circuit.ended?<TimerSheet clock={clock} onClose={shut}/>:sheet()}</>);
 }
 if(timed)return live(<><div className="wk-screen">{top(true)}{signs}<div className="wk-rest-page"><TimerScreen clock={clock} after={item&&<button type="button" className="wk-item wk-next" onClick={()=>setAside(true)}><ExercisePicture exerciseId={item.exerciseId} name={item.name} size="row"/><span><small>{timer.kind==='rest'?'Next':'Back to'}</small><b>{item.name}</b></span><em>{set&&at>0?'Set '+(at+1)+' of '+item.sets.length:briefTarget(item)}</em></button>}/>{item&&<PictureAhead key={item.exerciseId} exerciseId={item.exerciseId}/>}</div></div>{sheet()}</>);
 if(!item)return live(<><div className="wk-screen">{top(true)}{signs}<div className="wk-screen-in"><h2 tabIndex={-1}>What will you do first?</h2><div className="wk-foot"><button type="button" className="wk-do" onClick={()=>open({kind:'add'})}>Add an exercise</button></div></div></div>{sheet()}</>);
 const last=lastTime(sessions,item.exerciseId,session.date),seen=repeatedDiscomfort(sessions,item.exerciseId,session.date),next=nextItem(session,current),usualRest=restAfter(session,item),instead=replacement(session,current);
 // The box starts from the low end of the target, or from more when the set before was more. It holds only what is typed until the set is confirmed.
 // The weight is that of the set before, also when that one was done without. Once the guide of slow reps has
 // counted further than the number proposed, that is what was reached. A stopwatch that stands still gives its seconds,
 // so they are seen before they can be logged.
 const id=current+' '+at+(editing===null?'':' change'),load=editing!==null?set?.loadG??null:usualLoad(item),mine=typed?.id===id?typed:null;
 const reps=clock.reached&&timedAt(session,clock.reached.owner)===current&&clock.reached.owner.set===at?clock.reached.reps:0,stoodAt=own?.kind==='hold'&&own.ended?Math.floor(own.kept/1000):0;
 const box:Box={id,value:String(stoodAt||Math.max(set?.value??usualAmount(item),reps)),load:loadInput(load),weighted:item.load==='weight'||load!==null,steps:String((editing===null?usualSteps(item):set?.steps)??''),...mine};
 // A climb has as many steps as the plan says, or the set before. While nobody said so, a small button asks for them.
 const climbs=item.unit==='climbs',stepsAsked=climbs&&(box.steps!==''||mine?.steps!==undefined),typedSteps=climbs&&box.steps.trim()?wholeNumber(box.steps,1,WORKOUT_LIMITS.steps):undefined,typedClimbs=wholeNumber(box.value,1,WORKOUT_LIMITS.amount);
 const type=(more:Partial<Box>)=>{setTyped({...mine,id,...more});setError('');withdraw();};
 const wrong=(text:string,field:string)=>{setError(text);dock.current?.querySelector<HTMLInputElement>('[data-field='+field+']')?.focus();};
 function log(sure:boolean){
  const value=wholeNumber(box.value,1,WORKOUT_LIMITS.amount),load=typedLoad(box.load,WORKOUT_LIMITS.loadG);
  if(value===null){wrong('Enter a whole number of 1 or more.','value');return;}
  if(load===undefined){wrong('Enter the weight in kg, for example 7.5.','load');return;}
  if(typedSteps===null){wrong('Enter the steps in one climb as a whole number from 1 to '+WORKOUT_LIMITS.steps+', or leave them empty.','steps');return;}
  if(!sure&&asks(oddSet(item!,last?.item??null,value,load,{value:'value',load:'load',steps:'steps'},typedSteps)))return;
  const done=confirmSet(session!,current,at,value,load,typedSteps),correcting=editing!==null,after=correcting||openSet(done.items[current]!)>=0?current:nextItem(done,current);change(done);settle();
  if(after>=0&&after!==current)go(after);
  // After the very last set there is nothing to rest for.
  if(timing&&!correcting){if(after>=0&&usualRest!==0){setAside(false);clock.rest(usualRest);}else if(timer?.kind==='rest'||timer?.kind==='pace')clock.timers.stop();}
  setSaid(item!.name+', set '+(at+1)+' logged: '+amountText(value,load,item!,typedSteps));
 }
 // The number typed is the length that the stopwatch runs. From then on the box shows what is counted.
 const count=(go:()=>void)=>{if(mine){const {value:_,...others}=mine;setTyped(others);}setError('');withdraw();go();},resume=()=>count(clock.resume);
 const start=()=>{const length=wholeNumber(box.value,1,WORKOUT_LIMITS.amount);if(length===null){wrong('Enter a whole number of 1 or more.','value');return;}setAside(false);count(()=>clock.hold(owner!,length));};
 // Less than a second is no time at all.
 const halt=()=>{const {timers}=clock,none=timers.elapsed()<1000;if(none)timers.stop();else timers.end();setSaid(none||own?.kind==='pace'?'Ended':'Ended at '+plural(Math.floor(timers.elapsed()/1000),'second'));refocus.current=true;};
 // "End set" has a key of its own, so that the focus goes to the main button once it is gone, and not to what follows it.
 const paused=own?.since===null,turnTimer=()=>{setSaid(paused?'':'Paused');if(paused)clock.resume();else clock.timers.pause();};
 // A set counted in seconds starts its stopwatch, and one of a circuit the whole circuit, which has its own times. So
 // once a number is typed there, it is logged.
 const seconds=item.unit==='seconds',circuitHere=session.circuits.find(({id})=>id===item.circuit),course=circuitHere?courseOf(circuitHere):[],ready=!!set&&editing===null&&!own&&timing&&seconds&&(!course.length||mine?.value===undefined);
 const [word,step]:readonly [string,()=>void]=running?[paused?'Resume':'Pause',turnTimer]:!set?closing||next<0?[auto?'Finish':'Save workout',finishUp]:['Next',()=>go(next)]:editing!==null?['Save',()=>log(false)]
  :ready&&course.length?['Start circuit',()=>begin(course)]:ready&&owner?['Start',start]:['Done',()=>log(false)];
 const longer=auto?longerBy(item,session.date,sessions,grows):null;
 return live(<><div className="wk-screen">{top(true)}{signs}{stage(current)}
  <form ref={dock} className="wk-body" data-ring={set&&(seconds||running)||undefined} aria-label={set?(editing===null?'Log':'Change')+' set '+(at+1)+', '+item.name:item.name} onSubmit={event=>{event.preventDefault();once(step)();}}>
   <h2 tabIndex={-1}><button type="button" className="wk-name" aria-label={item.name+', how to do it'} onClick={()=>open({kind:'how',at:current})}><span>{item.name}</span></button></h2>
   {item.lineNote&&<p className="wk-then wk-aside">{item.lineNote}</p>}
   {longer!==null&&<p className="wk-then wk-aside">A little longer now: {longer} s more.</p>}
   {circuitHere&&<p className="wk-dots">{circuitHere.name} · {plural(circuitHere.rounds,'round')}{!ready&&editing===null&&course.length>0&&<button type="button" className="wk-chip" onClick={()=>begin(course)}>Start circuit</button>}</p>}
   {seen&&<button type="button" className="wk-chip wk-care-sign" onClick={()=>open({kind:'how',at:current})}><Icon name="hurt" size={16}/>Take care: {seen.places}</button>}
   <SetMarks item={item} at={at} onChange={i=>{if(editing===i){settle();return;}settle();setEditing(i);}} onBack={i=>act(clearSet(session,current,i,'open'),'Set '+(i+1)+' put back')}
    onAdd={!item.ended&&item.sets.length<WORKOUT_LIMITS.sets?once(()=>{change(addSet(session,current));setSaid('Set '+(item.sets.length+1)+' added');refocus.current=true;}):null}/>
   {!set&&<p className="wk-then">{instead?<>Swapped for <b>{instead.name}</b></>:item.ended?STATUS[itemStatus(session,current,auto)][0]:item.sets.length?'All sets done':'No sets yet'}</p>}
   {running?<SetRing timers={clock.timers}/>:set&&<div className="wk-amounts" data-one={!box.weighted&&!stepsAsked||undefined}><Amount name="value" label={UNIT_NAMES[item.unit]+(item.side?', each '+item.side:'')} unit={unitText(item)} value={box.value} step={!seconds?1:item.target.low<45?5:15} ring={seconds} onEnter={ready?()=>main.current?.focus():null} onChange={value=>type({value})}/>
    {stepsAsked?<Amount name="steps" label="Steps in one climb" unit="steps each" value={box.steps} step={1} optional onChange={steps=>type({steps})}/>:climbs&&<button type="button" className="wk-plus" aria-label="Set the steps in one climb" onClick={()=>type({steps:''})}>+ steps</button>}
    {box.weighted?<Amount name="load" label="Weight in kg" unit="kg" value={box.load} step={1} wide onChange={load=>type({load})}/>:item.unit==='reps'&&<button type="button" className="wk-plus" aria-label="Add weight" onClick={()=>type({weighted:true})}>+ kg</button>}</div>}
   {set&&typedSteps&&typedClimbs&&<p className="wk-then wk-aside">{amountText(typedClimbs,null,item,typedSteps)}</p>}
   <p className="wellness-error" role="alert">{error}</p>
   {odd.length>0?<OddQuestion odd={odd} busy={false} onSave={()=>log(true)} onChange={withdraw}/>:<div className="wk-foot">{editing!==null?<button type="button" className="wk-ghost" aria-label="Mark this set as not done" onClick={once(()=>act(clearSet(session,current,at,item.ended?'skipped':'open'),'Set '+(at+1)+' is not done'))}>Not done</button>:item.ended&&<button type="button" className="wk-ghost" onClick={once(()=>act(resumeItem(session,current),item.name+' put back'))}>Put back</button>}
     {running?paused&&<button key="end" type="button" className="wk-ghost" onClick={once(halt)}>End set</button>:own?own.kept<own.length!&&<button type="button" className="wk-ghost" onClick={once(resume)}>Resume</button>:ready&&<button type="button" className="wk-ghost" aria-label="Done, without the timer" onClick={once(()=>log(false))}>Done</button>}
     <button ref={main} type="submit" className="wk-do" data-stop={running&&!paused||undefined}>{word}</button>{editing!==null&&<button type="button" className="wk-ghost" onClick={settle}>Cancel</button>}</div>}
  </form>{usualRest===0&&next>=0&&<PictureAhead key={next} exerciseId={items[next]!.exerciseId}/>}</div>{sheet()}</>);
}
type Tile=readonly [icon:IconName,word:string,act:()=>void,on?:boolean];
function Menu({session,auto,today,minutes,tiles,onClose}:{session:Session;auto:boolean;today:string;minutes:number|null;tiles:readonly Tile[];onClose:()=>void}){
 return <Sheet title={session.name} onClose={onClose}><p className="wk-then">{!(auto&&session.date===today)&&shortDate(session.date)+' · '}{progress(setCounts(session))}</p>{auto&&(session.startedAtMs!==null||minutes!==null)&&<p className="wk-then">{session.startedAtMs!==null&&<SinceStart from={session.startedAtMs}/>}{session.startedAtMs!==null&&minutes!==null&&' · '}{minutes!==null&&<>Active <b>{minutes}{'\u00a0'}min</b></>}</p>}
  <div className="wk-menu">{tiles.map(([icon,word,act,on])=><button key={word} type="button" data-on={on||undefined} onClick={act}><Icon name={icon} size={24}/>{word}</button>)}</div></Sheet>;
}
function List({session,current,auto,onPick,beside}:{session:Session;current:number;auto:boolean;onPick:(at:number)=>void;beside:(circuit:Circuit)=>ReactNode}){
 return <>{groupLines(session.items,session.circuits).map(({title,blocks},i)=><div key={i} className="wk-group" role={title?'group':undefined} aria-label={title||undefined}>{title&&<h3>{title}</h3>}{blocks.map(({circuit,entries},x)=><React.Fragment key={x}>{circuit&&<div className="wk-group-circuit"><p><b>{circuit.name}</b> {plural(circuit.rounds,'round')}</p>{beside(circuit)}</div>}
  <ul className="wk-plain wk-rows">{entries.map(({at,line})=>{const [word,mark]=STATUS[itemStatus(session,at,auto)],instead=replacement(session,at),done=line.sets.some(set=>set.state==='done');return <li key={at}><button type="button" className="wk-item" aria-current={at===current?'true':undefined} onClick={()=>onPick(at)}><ExercisePicture exerciseId={line.exerciseId} name={line.name} size="row"/><span><b>{line.name}</b><small>{instead?'Swapped for '+instead.name:done?doneText(line):briefTarget(line)}</small></span><span className="wk-mark" data-kind={mark}><Shape name={mark} size={24}/><span className="wellness-hidden">{word}</span></span></button></li>;})}</ul></React.Fragment>)}</div>)}</>;
}
// What the page itself leaves out: how to do an exercise safely, how slowly, what the plan says, and the last time.
function How({item,about,sessions,date,guide,onClose}:{item:SessionItem;about:Exercise|undefined;sessions:readonly Saved<Session>[];date:string;guide:(()=>void)|null;onClose:()=>void}){
 const last=lastTime(sessions,item.exerciseId,date),seen=repeatedDiscomfort(sessions,item.exerciseId,date);
 return <Sheet title={item.name} onClose={onClose}><p className="wk-then">{briefTarget(item)}{item.lineNote&&<> · {item.lineNote}</>}</p>
  {seen&&<p className="wk-care">You recorded {seen.places} discomfort here on {seen.days}. You can swap or skip it.</p>}
  {about?.how&&<p>{about.how}</p>}{about?.safety&&<div><h3>Safety</h3><p>{about.safety}</p></div>}
  {item.pace&&<div><h3>Pace</h3><p>{paceText(item.pace)}</p>{guide&&<button type="button" className="wk-ghost" onClick={guide}><Icon name="timer" size={20}/>Guide my reps</button>}</div>}
  {last&&<div><h3>Last time</h3><p>{shortDate(last.date)}: {doneText(last.item)}</p></div>}
  {item.unit==='climbs'&&<p className="wellness-hint">Calories count slow stair climbing, three steps in 4 seconds. A climb without a number of steps counts as 40 seconds.</p>}
  {!about?.how&&!about?.safety&&<p className="wellness-hint">Nothing is written about it yet.</p>}</Sheet>;
}
// The keyboard of a phone comes up over the page. The field that is typed in then stays in view, and for one of the
// log controls the main button below it too.
function useKeyboard(dock:React.RefObject<HTMLElement|null>,main:React.RefObject<HTMLElement|null>){
 useEffect(()=>{
  const view=window.visualViewport;if(!view)return;let height=view.height,timer=0;
  // It is looked at once the keyboard stands still. The bars of a browser change the height too, but by less.
  const changed=()=>{clearTimeout(timer);timer=window.setTimeout(()=>{
   const less=height-view.height,at=document.activeElement;height=view.height;
   if(less>120&&at?.matches('input,textarea'))(dock.current?.contains(at)?main.current:at)?.scrollIntoView({block:'nearest'});
  },150);};
  view.addEventListener('resize',changed);return()=>{clearTimeout(timer);view.removeEventListener('resize',changed);};
 },[]);
}
// Keeps what is typed exactly, while the record holds it without spaces around it.
function NoteBox({saved,onChange}:{saved:string;onChange:(note:string)=>void}){
 const [text,setText]=useState(saved);
 return <label>Note<textarea rows={2} maxLength={WORKOUT_LIMITS.note} value={text} onChange={event=>{setText(event.target.value);onChange(event.target.value.trim());}}/></label>;
}
