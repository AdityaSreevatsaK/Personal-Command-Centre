import React,{useState} from 'react';
import {doneSets,plannedOn,type Saved,type Session,type Template} from '../../../../api/src/modules/health/workouts';
import {HomeIcon} from '../workspace/HomeIcon';
import type {WellnessClient,WellnessWrite} from './wellness-client';
import {blocked,ConfirmDelete} from './WellnessForms';
import type {Keeper} from './workout-keeper';
import {longDate,minutesText,plural,sessionStatus,setsText,shortDate,templateSets} from './workout-model';
import {Pill,PlannedLines,Shape,WeekMarks,type WorkoutsData} from './WorkoutParts';
import {SaveChoice,SaveLine} from './WorkoutSaving';
export type OpenActions=Readonly<{start:(template:Template|null,date:string)=>void;resume:(session:Saved<Session>,finish:boolean)=>void;see:(id:string)=>void}>;
type Props=OpenActions&{profileId:string;data:WorkoutsData;climbs:Keeper<number>;still:()=>boolean;client:WellnessClient;write:WellnessWrite;fresh:boolean;discard:(id:string)=>boolean;weekHref:string;newWorkout:()=>void;daily:React.ReactNode};
export function Chooser({templates,date,start}:{templates:readonly Template[];date:string;start:OpenActions['start']}){
 return <div className="wk-choose" role="group" aria-label={'Choose a workout for '+longDate(date)}>{templates.map(template=><button key={template.id} type="button" onClick={()=>start(template,date)}>{template.name}</button>)}<button type="button" onClick={()=>start(null,date)}>Blank workout</button></div>;
}
function Main({data,start,resume,see}:OpenActions&{data:WorkoutsData}){
 const {plan,sessions,today}=data,[choosing,setChoosing]=useState(false),here=sessions.filter(x=>x.data.date===today),open=here.filter(x=>x.data.status==='open'),saved=here.filter(x=>x.data.status==='finished');
 const planned=plannedOn(plan,today),template=planned?.kind==='workout'?plan!.templates.find(x=>x.id===planned.templateId):undefined,last=template&&sessions.filter(x=>x.data.name===template.name&&x.data.date<today).at(-1);
 const other=(label:string)=>choosing?<Chooser templates={plan?.templates??[]} date={today} start={start}/>:<button type="button" className="wellness-quiet" aria-expanded={false} onClick={()=>setChoosing(true)}>{label}</button>;
 const rest=!here.length&&planned?.kind==='rest';
 return <section className={'wellness-panel wk-hero'+(rest?' wk-rest':'')} aria-label="Today"><p className="wellness-hint">{longDate(today)}</p>
  {open.map(entry=><React.Fragment key={entry.id}><div className="wellness-heading"><h3>{entry.data.name}</h3><Pill status="doing" word="Open"/></div><p>{setsText(entry.data)} logged so far.</p><button type="button" className="wellness-primary wk-big" onClick={()=>resume(entry,false)}>Continue workout</button></React.Fragment>)}
  {saved.length>0&&<><div className="wellness-heading"><h3>Saved today</h3></div><ul className="wk-plain">{saved.map(({id,data:session})=><li key={id} className="wk-saved"><div><strong>{session.name}</strong><small>{setsText(session)}{minutesText(session)}</small></div><Pill status={sessionStatus(session)}/><button type="button" aria-label={'Open '+session.name+', '+longDate(session.date)} onClick={()=>see(id)}>Open</button></li>)}</ul>{!open.length&&other('Add another workout')}</>}
  {rest&&<><span className="wk-moon"><Shape name="rest" size={34}/></span><h3>Recovery day</h3><p>No workout is planned, and there is nothing to log.</p>{other('Log something anyway')}</>}
  {!here.length&&!rest&&(template?<><div className="wellness-heading"><h3>{template.name}</h3><Pill status="planned"/></div><p>{plural(template.lines.length,'exercise')}, {plural(templateSets(template),'set')}.{last?.data.minutes?' Last time it took '+last.data.minutes+' minutes.':''}</p>
   <button type="button" className="wellness-primary wk-big" onClick={()=>start(template,today)}>Start workout</button><PlannedLines lines={template.lines} data={data}/>{other('Do something else today')}</>
   :<><div className="wellness-heading"><h3>Nothing planned today</h3></div><Chooser templates={plan?.templates??[]} date={today} start={start}/></>)}</section>;
}
function Strip({data,weekHref}:{data:WorkoutsData;weekHref:string}){
 return <section className="wellness-panel" aria-label="This week"><div className="wellness-heading"><h3>This week</h3><a className="wellness-link wk-tap" href={weekHref}>See the week</a></div><WeekMarks data={data}/></section>;
}
function Stairs({climbs,still,sessions,today}:{climbs:Keeper<number>;still:()=>boolean;sessions:readonly Saved<Session>[];today:string}){
 const {data:outside,phase}=climbs.getSnapshot(),count=outside??0,inside=sessions.filter(x=>x.data.date===today).flatMap(x=>x.data.items).filter(item=>item.unit==='climbs').flatMap(doneSets).reduce((sum,set)=>sum+set.value,0);
 const change=(by:number)=>{if(still())climbs.change(count+by,600);};
 return <section className="wellness-panel" aria-label="Stairs today"><div className="wellness-heading"><h3>Stairs today</h3><strong className="wk-count" role="status">{plural(count+inside,'climb')}</strong></div><p className="wellness-hint">For climbs outside a workout. One climb is one time up.</p>
  <div className="wellness-actions"><button type="button" aria-disabled={count>=200||undefined} onClick={()=>{if(count<200)change(1);}}>Add 1 climb</button>{count>0&&<button type="button" className="wellness-quiet" onClick={()=>change(-1)}>Remove 1</button>}{(phase!=='idle'||climbs.unsaved())&&<SaveLine keeper={climbs}/>}</div>
  <SaveChoice keeper={climbs} what="These climbs" describe={total=>plural(total??0,'climb')}/></section>;
}
// An open workout of an earlier day is never finished by itself.
function Unfinished({entries,profileId,client,write,fresh,resume,discard}:{profileId:string;discard:(id:string)=>boolean;entries:readonly Saved<Session>[];client:WellnessClient;write:WellnessWrite;fresh:boolean;resume:OpenActions['resume']}){
 const [asking,setAsking]=useState<string|null>(null),busy=blocked(write)||!fresh;
 return <section className="wellness-panel" aria-label="Not finished"><div className="wellness-heading"><h3>Not finished</h3></div><ul className="wk-plain">{entries.map(entry=>{const {id,data:session}=entry,name=session.name+', '+shortDate(session.date);return <li key={id} className="wk-saved"><div><strong>{session.name}</strong><small>{shortDate(session.date)}. {setsText(session)}</small></div>
  {asking===id?<ConfirmDelete label="Delete workout" question={<>Delete {name}? Its sets, notes and discomfort records go with it.</>} busy={busy} onCancel={()=>setAsking(null)} onDelete={()=>{if(discard(id))setAsking(null);else void client.write({command:'delete-workout-session',profileId,id,expected:entry.revision}).then(done=>{if(done)setAsking(null);});}}/>
   :<div className="wellness-actions"><button type="button" aria-label={'Finish '+name} onClick={()=>resume(entry,true)}>Finish</button><button type="button" aria-label={'Delete '+name} disabled={busy} onClick={()=>setAsking(id)}>Delete</button></div>}</li>;})}</ul></section>;
}
export function WorkoutsToday({profileId,data,climbs,still,client,write,fresh,discard,weekHref,newWorkout,daily,...open}:Props){
 const {plan,sessions,today}=data,earlier=sessions.filter(x=>x.data.status==='open'&&x.data.date<today);
 if(!plan?.templates.length&&!sessions.length)return <><section className="wellness-panel wellness-empty" aria-label="Get started"><span className="wellness-mark" aria-hidden="true"><HomeIcon name="workouts"/></span><h3>No workouts yet</h3><p>Make a workout once, choose its days, and it will be ready here each time. You can also log one without a plan.</p><div className="wellness-actions"><button type="button" className="wellness-primary" onClick={newWorkout}>Make your first workout</button><button type="button" onClick={()=>open.start(null,today)}>Log one without a plan</button></div></section>{daily}</>;
 return <>{earlier.length>0&&<Unfinished profileId={profileId} entries={earlier} client={client} write={write} fresh={fresh} resume={open.resume} discard={discard}/>}<div className="wk-columns"><Main data={data} {...open}/><div className="wk-stack"><Strip data={data} weekHref={weekHref}/>{(plannedOn(plan,today)?.kind!=='rest'||climbs.getSnapshot().data!==0)&&<Stairs climbs={climbs} still={still} sessions={sessions} today={today}/>}{daily}</div></div></>;
}
