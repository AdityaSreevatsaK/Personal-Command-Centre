// The boxes for sets, weight, pace and rest, which the plan and the exercise list share.
import React,{type ReactNode} from 'react';
import {WORKOUT_LIMITS,type Section} from '../../../../api/src/modules/health/workouts';
import {SECTIONS} from './workout-lines';
import type {PaceText,TargetText} from './workout-plan-edit';
type NumberProps={field:string;label:string;spoken?:string;value:string;most?:number;hint?:string|undefined;onType:(value:string)=>void};
export function NumberBox({field,label,spoken=label,value,most=3,hint,onType}:NumberProps){return <label>{label}<input data-field={field} aria-label={spoken} inputMode="numeric" maxLength={most} autoComplete="off" placeholder={hint} value={value} onChange={event=>onType(event.target.value)}/></label>;}
export function LoadBox({id,value,onType}:{id:string;value:string;onType:(value:string)=>void}){return <label>kg<input data-field={'load'+id} aria-label="Weight in kg, optional" inputMode="decimal" maxLength={7} autoComplete="off" value={value} onChange={event=>onType(event.target.value)}/></label>;}
export function TargetFields({id,typed,unit,weighted,children,onChange}:{id:string;typed:TargetText;unit:string;weighted:boolean;children?:ReactNode;onChange:(change:Partial<TargetText>)=>void}){
 return <div className="wk-numbers"><NumberBox field={'sets'+id} label="Sets" value={typed.sets} onType={sets=>onChange({sets})}/><NumberBox field={'low'+id} label={unit+' from'} most={4} value={typed.low} onType={low=>onChange({low})}/><NumberBox field={'high'+id} label="to" spoken={unit+' to'} most={4} value={typed.high} onType={high=>onChange({high})}/>{children}{weighted&&<LoadBox id={id} value={typed.load} onType={load=>onChange({load})}/>}</div>;
}
export function PaceFields({id,typed,onChange}:{id:string;typed:PaceText;onChange:(change:Partial<PaceText>)=>void}){
 const box=(key:keyof PaceText,label:string,spoken:string)=><NumberBox field={key+id} label={label} spoken={spoken} value={typed[key]} onType={value=>onChange({[key]:value})}/>;
 return <div role="group" aria-label="Pace of each rep, optional"><p className="wellness-hint">Pace of each rep in seconds, optional</p><div className="wk-numbers">{box('lower','Lower','Seconds to lower slowly')}{box('hold','Hold','Seconds to hold')}{box('reset','Wait','Seconds to wait before the next rep')}</div></div>;
}
export function RestField({id,value,onType}:{id:string;value:string;onType:(value:string)=>void}){return <label>Rest after a set, in seconds<input data-field={'rest'+id} inputMode="numeric" maxLength={3} autoComplete="off" placeholder="Your usual rest" value={value} onChange={event=>onType(event.target.value)}/></label>;}
export function SectionField({value,onPick}:{value:Section|'';onPick:(section:Section)=>void}){return <label>Part of the workout<select value={value} onChange={event=>onPick(event.target.value as Section)}>{value===''&&<option value="" disabled>Several parts</option>}{(Object.keys(SECTIONS) as Section[]).map(key=><option key={key} value={key}>{SECTIONS[key]}</option>)}</select></label>;}
export function NoteField({field,value,onType}:{field:string;value:string;onType:(value:string)=>void}){return <label>Note<input data-field={field} maxLength={WORKOUT_LIMITS.short} autoComplete="off" placeholder="Optional" value={value} onChange={event=>onType(event.target.value)}/></label>;}
