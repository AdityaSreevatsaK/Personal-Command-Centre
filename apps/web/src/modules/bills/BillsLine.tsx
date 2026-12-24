import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {istDate} from '../../../../../packages/shared-core/recurrence';
import type {BillCounts} from '../../../../../packages/shared-core/bills';
import type {Reading} from '../workspace/resilient-read';
import {workspaceHref} from '../workspace/workspace-navigation';
import type {Bills} from './bills-client';
import {homeLine} from './bills-model';
import './bills-line.css';
const none:Reading<BillCounts|'unavailable'>=Object.freeze({data:null,pending:false,failure:null}),idle=()=>()=>{};
// One read of counts for each visit and each day, after the planner summary has answered.
export function useBillsLine(bills:Bills|undefined,ready:boolean):Readonly<{waiting:boolean;text:string|null}>{
 const {data,pending,failure}=useSyncExternalStore(bills?.counts.subscribe??idle,bills?.counts.getSnapshot??(()=>none)),[started,setStarted]=useState(false),today=istDate(Date.now());
 useEffect(()=>{if(ready)setStarted(true);},[ready]);
 useEffect(()=>{if(!bills||!started)return;bills.counts.load();return()=>bills.counts.cancel();},[bills,started,today]);
 return {waiting:data===null&&pending,text:data&&data!=='unavailable'&&!failure?homeLine(data):null};
}
export function BillsLine({text}:{text:string|null}){return text===null?null:<p className="home-bills"><a href={workspaceHref('bills')!}>{text}</a></p>;}
