import React,{useRef,useState} from 'react';
import {useDismiss} from '../../core/use-dismiss';
import {updatePlannerDue,splitPlannerDue,splitPlannerClock,changePlannerClock,plannerToday,shiftPlannerMonth,plannerCalendar,plannerCategories,validPlannerCategory} from './planner-fields';
import {formatRule,istWeekday,parseRule,type Every,type Rule} from '../../../../../packages/shared-core/recurrence';
const dayLabel=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'});
const monthLabel=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const hourOptions=Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'));
const minuteOptions=Array.from({length:60},(_,i)=>String(i).padStart(2,'0'));
function closePicker(ref:HTMLDetailsElement|null){if(ref){ref.open=false;ref.querySelector('summary')?.focus();}}
// Escape returns focus to the picker; an outside click leaves focus where it went.
function useDismissPicker(picker:{readonly current:HTMLDetailsElement|null}){
 useDismiss(()=>picker.current?.open===true,()=>[picker.current],reason=>{if(reason==='escape')closePicker(picker.current);else if(picker.current)picker.current.open=false;});
}
export function PlannerDueField({value,disabled,change}:{value:string|null;disabled:boolean;change:(due:string|null)=>void}){
 const selected=splitPlannerDue(value),picker=useRef<HTMLDetailsElement>(null);
 const [month,setMonth]=useState(()=> (selected?.date??plannerToday(Date.now())).slice(0,7));
 const calendar=plannerCalendar(month);
 useDismissPicker(picker);
 function choose(date:string,time:string|null){const next=updatePlannerDue(value,date,time);if(next!==null&&next!==value)change(next);}
 const time=selected?.time??null,clock=time===null?null:splitPlannerClock(time);
 function chooseClock(part:'hour'|'minute'|'period',chosen:string){if(selected)choose(selected.date,changePlannerClock(time,part,chosen));}
 return <><div className="pd-field"><span className="pd-field-label">Due date (IST, optional)</span><details className="pd-picker" ref={picker}>
 <summary aria-label="Choose due date (IST)" aria-disabled={disabled} onClick={e=>{if(disabled){e.preventDefault();return;}if(!picker.current?.open)setMonth((selected?.date??plannerToday(Date.now())).slice(0,7));}}>{selected?dayLabel.format(new Date(selected.date+'T00:00:00.000Z')):value?'Existing date (choose to change)':'Choose date'}</summary>
 <div className="pd-picker-body"><div className="pd-calendar-nav"><button type="button" aria-label="Previous month" disabled={disabled||shiftPlannerMonth(month,-1)===month} onClick={()=>setMonth(m=>shiftPlannerMonth(m,-1))}>‹</button><span aria-live="polite">{monthLabel.format(new Date(month+'-01T00:00:00.000Z'))}</span><button type="button" aria-label="Next month" disabled={disabled||shiftPlannerMonth(month,1)===month} onClick={()=>setMonth(m=>shiftPlannerMonth(m,1))}>›</button></div>
 <div className="pd-calendar">{['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=><span key={d} aria-hidden="true">{d}</span>)}{Array.from({length:calendar.offset},(_,i)=><span key={'space'+i}/>)}{calendar.days.map(d=><button key={d} type="button" disabled={disabled} aria-label={dayLabel.format(new Date(d+'T00:00:00.000Z'))} aria-pressed={d===selected?.date} aria-current={d===plannerToday(Date.now())?'date':undefined} onClick={()=>{choose(d,selected?.time??null);closePicker(picker.current);}}>{Number(d.slice(-2))}</button>)}</div>
 <div className="pd-picker-actions"><button type="button" disabled={disabled} onClick={()=>{choose(plannerToday(Date.now()),selected?.time??null);closePicker(picker.current);}}>Today</button><button type="button" disabled={disabled||value===null} onClick={()=>{change(null);closePicker(picker.current);}}>Clear date</button></div></div></details>
 </div>
 <div className="pd-field"><span className="pd-field-label">Time (IST, optional)</span>
 <div className="pd-time" role="group" aria-label="Deadline time (IST)"><select aria-label="Hour" disabled={disabled||!selected} value={clock?.hour??''} onChange={e=>chooseClock('hour',e.target.value)}><option value="">--</option>{hourOptions.map(h=><option key={h}>{h}</option>)}</select><select aria-label="Minute" disabled={disabled||!clock} value={clock?.minute??''} onChange={e=>chooseClock('minute',e.target.value)}>{!clock&&<option value="">--</option>}{minuteOptions.map(m=><option key={m}>{m}</option>)}</select><select aria-label="AM or PM" disabled={disabled||!clock} value={clock?.period??''} onChange={e=>chooseClock('period',e.target.value)}>{!clock&&<option value="">--</option>}<option value="AM">AM</option><option value="PM">PM</option></select></div>
 <small className="pd-muted">{!selected?'Choose a date to set a time.':clock?'Choose -- as the hour to remove the time.':'Due by the end of the IST day.'}</small>
 </div></>;
}
export function PlannerCategoryField({value,items,disabled,change}:{value:string|null;items:readonly (string|null)[];disabled:boolean;change:(category:string|null)=>void}){
 const picker=useRef<HTMLDetailsElement>(null),search=useRef<HTMLInputElement>(null);
 const [query,setQuery]=useState(''),choices=plannerCategories(items,value),fold=(s:string)=>s.toLocaleLowerCase('en-IN');
 const filtered=choices.filter(c=>fold(c).includes(fold(query.trim()))),exact=choices.find(c=>fold(c)===fold(query.trim()));
 const create=validPlannerCategory(query)&&!exact;
 useDismissPicker(picker);
 function select(category:string|null){change(category);setQuery('');closePicker(picker.current);}
 return <div className="pd-field pd-category-field"><span className="pd-field-label">Category (optional)</span><details ref={picker} className="pd-picker" onToggle={()=>{if(picker.current?.open&&!disabled)search.current?.focus();}}>
 <summary aria-label="Choose category" aria-disabled={disabled} onClick={e=>{if(disabled)e.preventDefault();}}>{value??'Choose category'}</summary><div className="pd-picker-body"><label>Find or create category <input ref={search} type="search" disabled={disabled} maxLength={64} value={query} placeholder="Search categories" onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(exact)select(exact);else if(create)select(query.trim());}}}/></label><div className="pd-category-options"><button type="button" disabled={disabled} aria-pressed={value===null} onClick={()=>select(null)}>No category</button>{filtered.map(c=><button key={c} type="button" disabled={disabled} aria-pressed={value===c} onClick={()=>select(c)}>{c}</button>)}{create&&<button type="button" disabled={disabled} onClick={()=>select(query.trim())}>Create category: {query.trim()}</button>}</div><small className="pd-muted">Categories from loaded records, or create a new one.</small></div></details></div>;
}
export function PlannerRepeatField({value,due,disabled,change}:{value:string|null;due:string|null;disabled:boolean;change:(repeat:string|null)=>void}){
 const rule=parseRule(value),date=splitPlannerDue(due)?.date,weekday=date?istWeekday(date):1;
 const set=(next:Partial<Rule>)=>{if(rule)change(formatRule({...rule,...next}));};
 function choose(every:string){change(every===''?null:formatRule({every:every as Every,interval:1,days:every==='week'?[weekday]:[],until:rule?.until??null}));}
 // Unticking the last weekday is ignored: a weekly schedule always has one.
 function toggle(day:number){if(!rule)return;const days=rule.days.includes(day)?rule.days.filter(d=>d!==day):[...rule.days,day].sort();if(days.length)set({days});}
 return <div className="pd-field"><label>Repeat <select disabled={disabled||!date&&!rule} value={rule?.every??''} onChange={e=>choose(e.target.value)}><option value="">Never</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option><option value="year">Yearly</option></select></label>
 {!date&&<small className="pd-muted">Choose a due date to repeat this task.</small>}
 {rule&&<><label>Every <input type="number" min={1} max={99} disabled={disabled} value={rule.interval} onChange={e=>set({interval:Math.min(99,Math.max(1,Math.trunc(Number(e.target.value))||1))})}/> {rule.every+(rule.interval===1?'':'s')}</label>
 {rule.every==='week'&&<div className="pd-weekdays" role="group" aria-label="Repeat on">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((name,i)=><label key={name}><input type="checkbox" disabled={disabled} checked={rule.days.includes(i+1)} onChange={()=>toggle(i+1)}/> {name} </label>)}</div>}
 <label>Ends on (optional) <input type="date" disabled={disabled} min={date} max="9999-12-31" value={rule.until??''} onChange={e=>set({until:e.target.value||null})}/></label></>}
 </div>;
}
