import React,{useEffect,useRef} from 'react';
import {mountConnectedFinance} from './connected-view';
import {createFinanceHttpPort,type FinanceGate} from './http-port';
import './finance.css';
export type FinancePanelGate=FinanceGate&Readonly<{current():boolean;subscribe(listener:()=>void):()=>void}>;
// The actual session registry must supply a stable, capability-bound gate.
// No fixture ledger, local/session storage, synthetic review or default authority.
export default function FinancePanel({today,gate}:{today:string;gate:FinancePanelGate}){
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const el=root.current;if(!el)return;
  let retired=false,dispose:(()=>void)|null=null;
  const retire=()=>{if(retired)return;retired=true;dispose?.();el.replaceChildren();};
  const check=()=>{if(!retired&&!gate.current())retire();};
  const unsubscribe=gate.subscribe(check);
  try{
   if(!retired&&gate.current()){
    const cleanup=mountConnectedFinance(el,today,createFinanceHttpPort(gate,fetch,false),()=>crypto.randomUUID());
    if(retired)cleanup();else dispose=cleanup;
   }else retire();
  }catch{retire();}
  return()=>{unsubscribe();retire();};
 },[today,gate]);
 return <div ref={root}/>;
}
