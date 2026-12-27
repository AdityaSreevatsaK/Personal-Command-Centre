// The screen for logging a workout, and for correcting a saved one. A planned number only fills the
// box: a set is done when the person presses its button, and at no other time.
import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {WORKOUT_LIMITS,type Saved,type Session,type SessionItem} from '../../../../api/src/modules/health/workouts';
import {useRouteFocus} from '../workspace/route-focus';
import {OddQuestion,useOddQuestion} from './OddQuestion';
import {ConfirmDelete} from './WellnessForms';
import {addExercise,addSet,aimText,amountText,clearSet,confirmSet,discomfortText,doneText,dropSet,editItem,endItem,FELT,itemStatus,lastTime,loadInput,nextItem,openSet,repeatedDiscomfort,replacement,resumeItem,setsText,shortDate,swapExercise,targetText,typedLoad,UNIT_NAMES,wholeNumber} from './workout-model';
import {oddSet} from './workout-outliers';
import {Choices,Mark,Pill} from './WorkoutParts';
import {DiscomfortPanel,FinishPanel,PickPanel,type Choice} from './WorkoutPanels';
import {SaveChoice,SaveLine} from './WorkoutSaving';
import {isOver,type SessionKeeper} from './workouts-client';
type Panel=Readonly<{kind:'swap'|'add'|'finish'}>|Readonly<{kind:'hurt';at:number}>|null;
type Box=Readonly<{id:string;value:string;load:string;weighted:boolean}>;
// A workout that runs past midnight keeps its clock. One taken up again much later does not.
const CLOCK_MINUTES=6*60;
const minutesSince=(from:number)=>Math.max(0,Math.floor((Date.now()-from)/60000));
const clock=(from:number)=>{const seconds=Math.max(0,Math.floor((Date.now()-from)/1000));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');};
// Redraws only itself, so a running clock never disturbs what is being typed. It stands still while the
// page is hidden behind another one.
function Ticking({text}:{text:()=>string}){
 const [,tick]=useState(0),{active}=useRouteFocus();
 useEffect(()=>{if(!active)return;tick(n=>n+1);const timer=setInterval(()=>tick(n=>n+1),1000);return()=>clearInterval(timer);},[active]);
 return <>{text()}</>;
}
function SetRow({item,at,now,ended,children}:{item:SessionItem;at:number;now:boolean;ended:boolean;children:ReactNode}){
 const set=item.sets[at]!,mark=set.state==='done'?'done':set.state==='skipped'||ended?'skip':'plan';
 return <li data-kind={now?'now':mark} aria-current={now?'step':undefined}><Mark name={now?'plan':mark}/><div><strong>Set {at+1}</strong><span>{set.state==='done'?<><b>Done:</b> {amountText(set.value!,set.loadG,item)}</>:set.state==='skipped'?'Skipped':ended?'Not done':(set.planned?'Planned: ':'Added: ')+aimText(item.target,item)}</span>{now&&<em>{set.state==='done'?'Changing':'Not logged yet'}</em>}</div>{!now&&children}</li>;
}
function Stepper({name,label,value,step,wide,onChange}:{name:string;label:string;value:string;step:number;wide:boolean;onChange:(value:string)=>void}){
 const move=(by:number)=>{const next=Math.max(0,Math.round(((Number(value.replace(',','.'))||0)+by)*1000)/1000);onChange(wide&&next===0?'':String(next));};
 return <div className="wk-stepper" role="group" aria-label={label}><label htmlFor={'wk-'+name}>{label}</label><div><button type="button" aria-label={'Less, '+label.toLowerCase()} onClick={()=>move(-step)}>−</button><input id={'wk-'+name} data-field={name} inputMode={wide?'decimal':'numeric'} maxLength={wide?7:4} autoComplete="off" value={value} onChange={event=>onChange(event.target.value)}/><button type="button" aria-label={'More, '+label.toLowerCase()} onClick={()=>move(step)}>+</button></div></div>;
}
type Props=Choice&{keeper:SessionKeeper;auto:boolean;sessions:readonly Saved<Session>[];today:string;finish:boolean;onLeave:(notice:string)=>void};
export function WorkoutLog({keeper,auto,library,retry,planHref,sessions,today,finish,onLeave}:Props){
 const {data:session,phase,stored}=keeper.getSnapshot();
 const [chosen,setCurrent]=useState(()=>Math.max(0,session?.items.findIndex(item=>openSet(item)>=0)??0)),[editing,setEditing]=useState<number|null>(null),[typed,setTyped]=useState<Box|null>(null),[panel,setPanel]=useState<Panel>(finish||auto&&session?.status==='finished'?{kind:'finish'}:null);
 const [noting,setNoting]=useState(false),[removing,setRemoving]=useState<number|null>(null),[rested,setRested]=useState<number|null>(null),[error,setError]=useState(''),[said,setSaid]=useState(''),[cancelling,setCancelling]=useState(false);
 const {odd,withdraw,asks}=useOddQuestion(),pressed=useRef(0),top=useRef<HTMLElement>(null),heading=useRef<HTMLHeadingElement>(null),aside=useRef<HTMLElement>(null),dock=useRef<HTMLFormElement>(null),main=useRef<HTMLButtonElement>(null),refocus=useRef(false),shown=useRef('');
 // Another version of the workout may hold fewer exercises.
 const current=Math.min(chosen,Math.max(0,(session?.items.length??0)-1)),place=(panel?panel.kind:'item')+' '+current;
 // A new exercise or panel starts at its top, with the focus on its heading.
 useEffect(()=>{
  if(shown.current===place)return;const first=shown.current==='';shown.current=place;
  const target=aside.current?.querySelector<HTMLElement>('h3')??heading.current??top.current?.querySelector<HTMLElement>('h2,h3');target?.focus({preventScroll:true});
  if(first||(top.current?.getBoundingClientRect().top??0)<0)top.current?.scrollIntoView({block:'start'});
 },[place]);
 // The pressed button may be gone after a change. The focus then goes to the main one, never to the top of the page.
 useEffect(()=>{if(!refocus.current)return;refocus.current=false;const {activeElement}=document;if(!activeElement||activeElement===document.body)main.current?.focus({preventScroll:true});});
 // Once an end or a deletion is stored there is nothing left to log, so the only way is out: also when
 // that happened while another page was drawn, and this one is opened again.
 const over=isOver(keeper)||!session&&phase==='idle'&&!keeper.unsaved(),[wasStored]=useState(stored.revision>0||keeper.unsaved());
 useEffect(()=>{if(over)onLeave(session?'Workout saved.':wasStored?'Workout deleted.':'Closed without saving.');},[over]);
 if(over)return null;
 if(!session)return <><header className="wellness-head"><div><h2 tabIndex={-1}>Deleting the workout</h2><SaveLine keeper={keeper}/></div></header><SaveChoice keeper={keeper} what="This workout" describe={other=>other?setsText(other):'deleted'}/></>;
 const item=session.items[current],ticking=auto&&session.startedAtMs!==null&&minutesSince(session.startedAtMs)<CLOCK_MINUTES?session.startedAtMs:null;
 const change=(next:Session,pause=0)=>keeper.change(next,pause),{items}=session;
 const go=(at:number)=>{setCurrent(at);setEditing(null);setTyped(null);setNoting(false);setRemoving(null);setError('');withdraw();};
 const showOther=(other:Session|null)=>{setPanel(null);go(Math.max(0,other?.items.findIndex(entry=>openSet(entry)>=0)??0));};
 const open=(next:Panel)=>{setPanel(next);setError('');withdraw();};
 const header=<header ref={top} className="wellness-head wk-session-head"><div><h2 tabIndex={-1}>{auto?'':'Editing: '}{session.name}</h2><p>{(auto&&session.date===today?'':shortDate(session.date)+' · ')+setsText(session)}{ticking!==null&&<> · <span className="wk-clock"><Ticking text={()=>minutesSince(ticking)+' min'}/></span></>}</p>{(auto||phase!=='idle')&&(stored.revision>0||keeper.unsaved()?<SaveLine keeper={keeper}/>:<span className="wk-saving">Nothing is saved until you log a set</span>)}</div>
  {!panel&&<div className="wellness-actions">{!auto&&<button type="button" onClick={()=>{if(keeper.unsaved())setCancelling(true);else onLeave('');}}>Cancel</button>}<button type="button" onClick={()=>open({kind:'finish'})}>{auto?'Finish':'Review and save'}</button></div>}</header>;
 const above=<>{header}<p className="wellness-hidden" role="status">{said}</p><SaveChoice keeper={keeper} what="This workout" describe={other=>other?setsText(other)+(other.status==='finished'?', finished':''):'deleted'} onOther={showOther}/></>;
 if(panel){
  const back=()=>open(null);
  return <>{above}<section ref={aside} className="wellness-panel wk-panel">{panel.kind==='finish'?<FinishPanel keeper={keeper} session={session} auto={auto} clockMinutes={ticking===null?null:Math.max(1,minutesSince(ticking))} onBack={back} onLeave={onLeave}/>
   :panel.kind==='hurt'&&item?<DiscomfortPanel name={item.name} saved={item.discomfort[panel.at]??null} onCancel={back} onSave={entry=>{const list=[...item.discomfort];list[Math.min(panel.at,list.length)]=entry;const next=editItem(session,current,{discomfort:list});change(entry.action==='stopped'&&openSet(item)>=0?endItem(next,current):next);setEditing(null);setSaid('Discomfort recorded');back();}}/>
   :<PickPanel swap={panel.kind==='swap'?item??null:null} library={library} retry={retry} planHref={planHref} sessions={sessions} today={today} onCancel={back} onPick={entry=>{const swap=panel.kind==='swap';change(swap?swapExercise(session,current,entry):addExercise(session,entry));go(swap?current+1:items.length);setSaid(entry.data.name+' added');back();}}/>}</section></>;
 }
 if(cancelling)return <>{above}<section className="wellness-panel wk-panel"><ConfirmDelete label="Drop the changes" question="Leave without saving? The changes you made here will be lost. The saved workout stays as it was." busy={false} onCancel={()=>setCancelling(false)} onDelete={()=>{keeper.change(stored.data);onLeave('');}}/></section></>;
 const others=<section className="wellness-panel wk-others" aria-label="Exercises in this workout"><div className="wellness-heading"><h3>Exercises</h3>{items.length<WORKOUT_LIMITS.items&&<button type="button" onClick={()=>open({kind:'add'})}>Add</button>}</div><ol className="wk-plain wk-list">{items.map((entry,at)=>{const instead=replacement(session,at);return <li key={at}><button type="button" className="wk-row" aria-current={at===current?'true':undefined} onClick={()=>go(at)}><span><strong>{entry.name}</strong><small>{instead?'Swapped for '+instead.name:openSet(entry)!==0||entry.sets.some(set=>set.state==='done')?'Done: '+doneText(entry):(entry.added?'Added: ':'Planned: ')+targetText(entry)}</small></span><Pill status={itemStatus(session,at,auto)}/></button></li>;})}</ol></section>;
 if(!item)return <>{above}<div className="wk-session"><section className="wellness-panel wellness-empty" aria-label="Start"><h3 ref={heading} tabIndex={-1}>Add your first exercise</h3><p>Then log each set as you finish it.</p><button type="button" className="wellness-primary wk-big" onClick={()=>open({kind:'add'})}>Add an exercise</button></section></div></>;
 const at=editing??openSet(item),set=item.sets[at],status=itemStatus(session,current,auto),last=lastTime(sessions,item.exerciseId,session.date),seen=repeatedDiscomfort(sessions,item.exerciseId,session.date),known=library?.find(x=>x.id===item.exerciseId)?.data,next=nextItem(session,current);
 // The box starts from the low end of the target. It holds only what is typed until the set is confirmed.
 // The weight is that of the set before, also when that one was done without.
 const id=current+' '+at+(editing===null?'':' change'),lastDone=item.sets.filter(x=>x.state==='done').at(-1),usualLoad=editing!==null?set?.loadG??null:lastDone?lastDone.loadG:item.target.loadG;
 const box:Box=typed?.id===id?typed:{id,value:String(set?.value??item.target.low),load:loadInput(usualLoad),weighted:item.load==='weight'||usualLoad!==null};
 const type=(more:Partial<Box>)=>{setTyped({...box,...more});setError('');withdraw();};
 // One press logs one set, also when a thumb lands twice.
 const once=(act:()=>void)=>()=>{const now=Date.now();if(now-pressed.current<500)return;pressed.current=now;act();};
 const settle=()=>{refocus.current=true;setEditing(null);setTyped(null);setError('');withdraw();};
 function log(sure:boolean){
  const value=wholeNumber(box.value,1,WORKOUT_LIMITS.amount),load=typedLoad(box.load,WORKOUT_LIMITS.loadG),wrong=(text:string,field:string)=>{setError(text);dock.current?.querySelector<HTMLInputElement>('[data-field='+field+']')?.focus();};
  if(value===null){wrong('Enter a whole number of 1 or more, or skip the set.','value');return;}
  if(load===undefined){wrong('Enter the weight in kg, for example 7.5 or 12.','load');return;}
  if(!sure&&asks(oddSet(item!,last?.item??null,value,load,{value:'value',load:'load'})))return;
  change(confirmSet(session!,current,at,value,load));settle();
  if(auto&&editing===null)setRested(Date.now());
  setSaid('Set '+(at+1)+' logged: '+amountText(value,load,item!));
 }
 const act=(next:Session,text:string)=>{change(next);settle();setSaid(text);};
 const resting=ticking!==null&&rested!==null&&<span>Resting <b className="wk-clock"><Ticking text={()=>clock(rested)}/></b></span>;
 const finishing=next<0,forward=()=>{if(finishing)open({kind:'finish'});else go(next);};
 return <>{above}<div className="wk-session"><div className="wk-main"><section className="wellness-panel wk-now" aria-label={item.name}><div className="wellness-heading"><h3 ref={heading} tabIndex={-1}>{item.name}</h3><Pill status={status}/></div>
   <div><p className="wk-target">{item.added?'Usual target':'Planned'}: {targetText(item)}</p>{last&&<p className="wellness-hint">Last time, {shortDate(last.date)}: {doneText(last.item)}</p>}</div>
   {seen&&<p className="wk-care">You recorded {seen.places} discomfort here on {seen.days}. You can swap or skip it.</p>}
   <ol className="wk-plain wk-sets">{item.sets.map((entry,i)=><SetRow key={i} item={item} at={i} now={i===at} ended={item.ended!==''}>{entry.state==='done'?<button type="button" aria-label={'Change set '+(i+1)} onClick={()=>{settle();setEditing(i);}}>Change</button>:item.ended?null:entry.state==='skipped'?<button type="button" aria-label={'Put back set '+(i+1)} onClick={()=>act(clearSet(session,current,i,'open'),'Set '+(i+1)+' put back')}>Put back</button>:!entry.planned&&<button type="button" aria-label={'Remove set '+(i+1)} onClick={()=>act(dropSet(session,current,i),'Set removed')}>Remove</button>}</SetRow>)}</ol>
   {item.discomfort.length>0&&<ul className="wk-plain wk-hurts">{item.discomfort.map((entry,i)=><li key={i}>{removing===i?<ConfirmDelete label="Remove the record" question="Remove this discomfort record?" busy={false} onCancel={()=>setRemoving(null)} onDelete={()=>{setRemoving(null);act(editItem(session,current,{discomfort:item.discomfort.filter((_,x)=>x!==i)}),'Discomfort record removed');}}/>:<><span><strong>Discomfort:</strong> {discomfortText(entry)}</span><span className="wellness-actions"><button type="button" aria-label="Change this discomfort record" onClick={()=>open({kind:'hurt',at:i})}>Change</button><button type="button" aria-label="Remove this discomfort record" onClick={()=>setRemoving(i)}>Remove</button></span></>}</li>)}</ul>}
   <div className="wk-tools">{item.discomfort.length<WORKOUT_LIMITS.discomfort&&<button type="button" onClick={()=>open({kind:'hurt',at:item.discomfort.length})}>Something hurts</button>}
    {item.ended?<button type="button" onClick={()=>act(resumeItem(session,current),item.name+' put back')}>Put this exercise back</button>:<>{openSet(item)>=0&&items.length<WORKOUT_LIMITS.items&&<button type="button" onClick={()=>open({kind:'swap'})}>Swap</button>}{openSet(item)>=0&&<button type="button" onClick={()=>act(endItem(session,current),item.name+' ended')}>{item.sets.some(x=>x.state==='done')?'Stop here':'Skip exercise'}</button>}{item.sets.length<WORKOUT_LIMITS.sets&&<button type="button" onClick={()=>act(addSet(session,current),'Set '+(item.sets.length+1)+' added')}>Add a set</button>}</>}
    <button type="button" aria-expanded={noting} onClick={()=>setNoting(!noting)}>Note</button></div>
   {noting&&<div className="wellness-form"><Choices title="How did it feel? (optional)" items={FELT} value={item.effort} optional onPick={effort=>change(editItem(session,current,{effort}))}/><NoteBox key={current} saved={item.note} onChange={note=>change(editItem(session,current,{note}),800)}/></div>}
   {known?.how&&<details><summary>How to do it safely</summary><p>{known.how}</p><p>{known.safety}</p></details>}</section>
   <section className="wk-dock" aria-label={set?(editing===null?'Log':'Change')+' set '+(at+1)+', '+item.name:'Next step'}><form ref={dock} onSubmit={event=>{event.preventDefault();once(set?()=>log(false):forward)();}}>
    <p className="wk-dock-head"><strong>{set?(editing===null?'Set ':'Change set ')+(at+1)+' of '+item.sets.length:item.ended?<Pill status={status}/>:item.sets.length?'No sets left to log':'No sets yet'}</strong>{resting||set&&<span>{set.planned&&!item.added?'Planned':'Usual'} {aimText(item.target,{unit:item.unit,side:''})}</span>}</p>
    {set&&<div className="wk-steppers"><Stepper name="value" label={UNIT_NAMES[item.unit]+(item.side?', each '+item.side:'')} value={box.value} step={item.unit==='seconds'?5:1} wide={false} onChange={value=>type({value})}/>{box.weighted?<Stepper name="load" label="Weight in kg" value={box.load} step={1} wide onChange={load=>type({load})}/>:item.unit==='reps'&&<div className="wk-body"><span>No weight</span><button type="button" onClick={()=>type({weighted:true})}>Add weight</button></div>}</div>}
    <p className="wellness-error" role="alert">{error}</p>
    {odd.length>0?<OddQuestion odd={odd} busy={false} onSave={()=>log(true)} onChange={withdraw}/>:<div className="wk-dock-actions"><button ref={main} type="submit" className="wellness-primary wk-big">{!set?finishing?auto?'Finish workout':'Review and save':'Next: '+items[next]!.name:editing===null?'Set '+(at+1)+' is done':'Save the change'}</button>
     {set&&(editing!==null?<><button type="button" aria-label="Mark this set as not done" onClick={()=>act(clearSet(session,current,at,item.ended?'skipped':'open'),'Set '+(at+1)+' is not done')}>Not done</button><button type="button" onClick={settle}>Cancel</button></>:set.planned?<button type="button" onClick={once(()=>act(clearSet(session,current,at,'skipped'),'Set '+(at+1)+' skipped'))}>Skip set</button>:<button type="button" onClick={once(()=>act(dropSet(session,current,at),'Set removed'))}>Remove set</button>)}</div>}
   </form>   </section></div>{others}</div></>;
}
// Keeps what is typed exactly, while the record holds it without spaces around it.
function NoteBox({saved,onChange}:{saved:string;onChange:(note:string)=>void}){
 const [text,setText]=useState(saved);
 return <label>Note (optional)<textarea rows={2} maxLength={WORKOUT_LIMITS.note} value={text} onChange={event=>{setText(event.target.value);onChange(event.target.value.trim());}}/></label>;
}
