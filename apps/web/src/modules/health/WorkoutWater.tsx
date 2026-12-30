// The page that offers a few sips of water during a workout. A rest goes on under it, with its own sound at the end.
import React,{useState} from 'react';
import {clockText,readTimer,type Timers} from './workout-timer';
import {Icon} from './WorkoutSheet';
import {useEverySecond} from './WorkoutTimer';
export function WaterScreen({timers,onDone}:{timers:Timers;onDone:()=>void}){
 const [,draw]=useState(0),timer=useEverySecond(timers,()=>draw(n=>n+1)),[rested]=useState(timer!==null);
 return <div className="wk-screen-in wk-water"><h2 tabIndex={-1}>Take a few sips of water</h2>
  <svg aria-hidden="true" viewBox="0 0 200 200"><path className="wk-water-in" d="M58 92q21-13 42 0t42 0l-7 78q-1 8-9 8H74q-8 0-9-8z"/><path d="M50 52h100l-11 118q-1 12-13 12H74q-12 0-13-12z"/><path d="M58 92q21-13 42 0t42 0"/><path d="M100 8q13 16 13 24a13 13 0 0 1-26 0q0-8 13-24z"/></svg>
  {rested&&<p className="wk-water-rest"><Icon name="timer" size={20}/>{timer?<>{timer.since===null?'Rest, paused':'Rest'} <b role="timer">{clockText(readTimer(timer,timers.elapsed()).seconds)}</b></>:'Rest is over'}</p>}
  <div className="wk-foot"><button type="button" className="wk-do" onClick={onDone}>Done</button></div></div>;
}
