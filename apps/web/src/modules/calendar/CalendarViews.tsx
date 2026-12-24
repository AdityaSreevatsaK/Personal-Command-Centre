import React,{useState} from 'react';
import {CALENDAR_DAYS,calendarDates,eventCoversDay,type CalendarEvent} from '../../../../../packages/shared-core/calendar';
import {formatPlannerTime} from '../productivity/planner-presentation';
import {indiaDateKey} from '../../../../../packages/shared-core/daily-overview';
import {createCalendarClient,useCalendar,type CalendarView} from './calendar-client';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import './calendar.css';
const dayName=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'});
const shortDay=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'});
const clock=(at:string)=>formatPlannerTime(at).replace(/ IST$/,'').replace(/^0/,'');
// The time shown against one day. An event running across days says so.
export function eventTime(event:CalendarEvent,date:string):string{
 if(event.allDay){
  const last=Date.parse(event.end+'T00:00:00+05:30')-1;
  return indiaDateKey(last)===date?'All day':'All day, until '+shortDay.format(last);
 }
 const start=Date.parse(event.start),last=Math.max(start,Date.parse(event.end)-1),from=indiaDateKey(start),to=indiaDateKey(last);
 if(from===to)return event.start===event.end?clock(event.start):clock(event.start)+' to '+clock(event.end);
 if(date===from)return clock(event.start)+', ends '+shortDay.format(last);
 return date===to?'Until '+clock(event.end):'All day';
}
// What is missing or old, so that an empty list is never read as a free day.
export function calendarNotice({state,data}:CalendarView):string|null{
 if(state==='unavailable')return 'Google Calendar couldn’t be loaded, so its events aren’t shown.';
 if(!data)return null;
 const stale=state==='stale'?'Couldn’t update Google Calendar. Showing events as of '+formatPlannerTime(data.observedAt)+'.':'';
 const partial=data.skipped||data.truncated?'Some events can’t be shown here; check Google Calendar.':'';
 return [stale,partial].filter(Boolean).join(' ')||null;
}
export function EventList({events,date,href=null}:{events:readonly CalendarEvent[];date:string;href?:string|null}){
 return <ul className="calendar-events">{events.map((event,index)=><li key={index} className={href?'home-hit':undefined}><span className="calendar-time">{eventTime(event,date)}</span><span><strong>{href?<a className="home-stretch" href={href}>{event.title}</a>:event.title}</strong>{event.location&&<small>{event.location}</small>}</span></li>)}</ul>;
}
export function TodayEvents({view,now,href}:{view:CalendarView;now:number;href:string}){
 if(view.state==='none'||view.state==='loading')return null;
 const today=calendarDates(now,1)[0]!,events=view.data?.events.filter(event=>eventCoversDay(event,today))??[],notice=calendarNotice(view);
 return <div className="calendar-today"><h4>On your calendar today</h4>{events.length>0?<EventList events={events} date={today} href={href}/>:view.state==='ready'&&!notice&&<p>No calendar events today.</p>}{notice&&<p className="calendar-notice" role="status">{notice}</p>}</div>;
}
export function CalendarAgenda({view,now,retry}:{view:CalendarView;now:number;retry:()=>void}){
 if(view.state==='none')return <section className="calendar-agenda" aria-label="Google Calendar"><p>Google Calendar is not connected.</p></section>;
 // Each event is listed once, under its first day still ahead.
 const dates=calendarDates(now,CALENDAR_DAYS),events=view.data?.events??[],first=events.map(event=>dates.find(date=>eventCoversDay(event,date))),notice=calendarNotice(view);
 const days=dates.map(date=>({date,events:events.filter((_,i)=>first[i]===date)})).filter(day=>day.events.length);
 return <section className="calendar-agenda" aria-label="Google Calendar">
  <p>Next {CALENDAR_DAYS} days · Google Calendar, read only · IST</p>
  {view.state==='loading'&&<p role="status">Loading your calendar…</p>}
  {notice&&<p className="calendar-notice" role="status">{notice} <button type="button" onClick={retry}>Try again</button></p>}
  {view.state==='ready'&&!notice&&days.length===0&&<p>No events in the next {CALENDAR_DAYS} days.</p>}
  {days.map(day=><div key={day.date} className="calendar-day"><h3>{day.date===dates[0]?'Today':dayName.format(new Date(day.date+'T00:00:00Z'))}</h3><EventList events={day.events} date={day.date}/></div>)}
 </section>;
}
// Self-contained: loads with the Calendar page and keeps its data only while open.
function CalendarPanel(){
 const [client]=useState(()=>createCalendarClient()),view=useCalendar(client);
 return <CalendarAgenda view={view} now={Date.now()} retry={client.load}/>;
}
// A page of its own, before the planner. Like the server's read it needs only the
// owner's session, not News. A sign-in without any module still shows only the overview.
export function withCalendarPage(modules:readonly WorkspaceModule[]):readonly WorkspaceModule[]{
 if(modules.length===0)return modules;
 const planner=modules.findIndex(module=>module.id==='productivity'),at=planner<0?modules.length:planner;
 return [...modules.slice(0,at),{id:'google-calendar',title:'Calendar',content:<CalendarPanel/>},...modules.slice(at)];
}
