import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {BillCounts} from '../../../../../packages/shared-core/bills';
import type {Reading} from '../workspace/resilient-read';
import {workspaceHref} from '../workspace/workspace-navigation';
import type {Bills} from './bills-client';
import {homeLine} from './bills-model';
import './bills-line.css';
const none:Reading<BillCounts|'unavailable'>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// One read of counts for each visit and each day, after the planner summary has answered. The counts of
// yesterday are not shown for a new `day`, which is null until it may be read for.
export function useBillsLine(bills:Bills|undefined,ready:boolean,day:string|null):Readonly<{waiting:boolean;text:string|null}>{
 const {data,pending,failure}=useSyncExternalStore(bills?.counts.subscribe??idle,bills?.counts.getSnapshot??(()=>none)),[started,setStarted]=useState(false),opened=useRef(day),old=day===null||pending&&day!==opened.current;
 useEffect(()=>{if(ready)setStarted(true);},[ready]);
 useEffect(()=>{if(!bills||!started||day===null)return;bills.counts.load();return()=>bills.counts.cancel();},[bills,started,day]);
 return {waiting:data===null&&pending,text:!old&&data&&data!=='unavailable'&&!failure?homeLine(data):null};
}
export function BillsLine({text}:{text:string|null}){return text===null?null:<p className="home-bills"><a href={workspaceHref('bills')!}>{text}</a></p>;}
