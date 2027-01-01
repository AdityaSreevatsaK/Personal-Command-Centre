import React,{useEffect,useState} from 'react';
import {Toasts} from '../core/Toasts';
import {RouteFocusContext} from '../modules/workspace/route-focus';
import {createBills,type Bills} from '../modules/bills/bills-client';
import {createExpenses,type ExpensesClient} from '../modules/expenses/expenses-client';
import {ExpensesPage} from '../modules/expenses/ExpensesPage';
import {expensesOn} from './expenses-keeper';
import {outingsCopy} from './outings-keeper';
import {noSession,useKept} from './SavedOutings';
// There is no workspace around it, and it is the page on screen.
const SHOWN={focus:null,active:true} as const;
type Held=Readonly<{profile:string;expenses:ExpensesClient;bills:Bills}>;
// The page as it always is, over the copy on this device.
export function SavedExpenses(){
 const kept=useKept(),there=kept!==undefined&&kept.spentAtMs!==null,[held,setHeld]=useState<Held|null>(null);
 useEffect(()=>{
  if(!there){setHeld(null);return;}
  let open=true;void outingsCopy.owner().then(profile=>{if(open&&profile!==null)setHeld(now=>now?.profile===profile?now:{profile,expenses:createExpenses(noSession,'device',undefined,undefined,undefined,{port:expensesOn(profile),away:()=>true}),bills:createBills(noSession,'device')});});
  return()=>{open=false;};
 },[there,kept?.news]);
 useEffect(()=>()=>held?.expenses.dispose(),[held]);
 const title=<h2 className="offline-title">Expenses</h2>;
 if(held&&there)return <RouteFocusContext.Provider value={SHOWN}>{title}<ExpensesPage expenses={held.expenses} bills={held.bills} online={false}/><Toasts/></RouteFocusContext.Provider>;
 return <>{title}<div className="lib ex"><div className="lib-panel"><p role="status">{kept===undefined||there?'Opening the copy on this device…':'There is no copy of your expenses on this device. One is saved when you open Expenses with a connection, if the browser has room for it. It is removed when you sign out, and after 30 days without signing in.'}</p></div></div></>;
}
