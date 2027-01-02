// The steps still missing for the day that is being closed. Everything goes through the Wellness
// client, so its checks, revisions and handling of lost saves apply. Values live in memory only.
import type {WellnessDays,WellnessProfile} from '../../../../api/src/modules/health/wellness';
import type {WellnessClient} from '../health/wellness-client';
import {oddValues,type Odd} from '../health/wellness-outliers';
import {planDaySave} from '../health/wellness-series';
import {createStore,type Store} from './resilient-read';
export type StepsPerson=Readonly<Pick<WellnessProfile,'id'|'name'>>;
// `arrived`: the number was already there when this one was to be saved, so it was left alone.
export type KeptSteps=StepsPerson&Readonly<{steps:number;arrived:boolean}>;
// unsure: a Wellness save got no answer, so only a check may follow. `notice` says what went wrong.
export type StepsState=Readonly<{phase:'reading'|'failed'|'ready'|'saving'|'unsure'|'checking';missing:readonly StepsPerson[];kept:readonly KeptSteps[];notice:string}>;
export type ClosingSteps=Store<StepsState>&Readonly<{
 // Without a date it reads the same day again, from the server.
 read:(date?:string)=>Promise<void>;odd:(id:string,steps:number)=>readonly Odd[];
 // True when every number was saved as it was typed. People without one are left out.
 save:(typed:Readonly<Record<string,number>>)=>Promise<boolean>;check:()=>Promise<void>;
 // What was typed but not saved yet. It is kept until another day is asked for, so closing the dialog does not lose it.
 typed:()=>Readonly<Record<string,string>>;type:(texts:Readonly<Record<string,string>>)=>void;
 // Sends nothing more and holds no records. A save already sent still ends in the Wellness client.
 leave:()=>void;
}>;
export function createClosingSteps(client:WellnessClient):ClosingSteps{
 const store=createStore<StepsState>({phase:'reading',missing:[],kept:[],notice:''}),get=store.getSnapshot,set=(change:Partial<StepsState>)=>store.set({...get(),...change});
 let run=new AbortController(),day='',asked:StepsPerson|null=null,typedSteps=0,draft:Readonly<Record<string,string>>={};
 // What was read of each person, and whose records must be read again before the next save.
 const held=new Map<string,WellnessDays>(),old=new Set<string>();
 const dayOf=(id:string)=>held.get(id)?.days.find(x=>x.date===day)??null;
 const keep=({id,name}:StepsPerson,steps:number,arrived:boolean)=>set({missing:get().missing.filter(x=>x.id!==id),kept:[...get().kept,{id,name,steps,arrived}]});
 async function read(date?:string){
  run.abort();const {signal}=run=new AbortController();if(date===undefined)client.forget();else{if(date!==day)draft={};day=date;}held.clear();old.clear();set({phase:'reading',missing:[],kept:[],notice:''});
  try{
   const overview=await client.overview(signal),profiles=overview.state==='ready'?overview.profiles:[];
   for(const days of await Promise.all(profiles.map(({id})=>client.days(id,signal))))held.set(days.profileId,days);
   if(!signal.aborted)set({phase:'ready',missing:profiles.filter(({id})=>(dayOf(id)?.steps??null)===null).map(({id,name})=>({id,name}))});
  }catch{if(!signal.aborted)set({phase:'failed'});}
 }
 // Only an empty place is filled, and every other value of the day goes back as it was read. The
 // server refuses the save when the month has changed since, so then it is read and tried once more.
 async function send(person:StepsPerson,steps:number,signal:AbortSignal):Promise<'kept'|'refused'|'unsure'>{
  for(let again=false;;again=true){
   if(old.has(person.id)){held.set(person.id,await client.days(person.id,signal));old.delete(person.id);}
   if(signal.aborted)return 'refused';
   const data=held.get(person.id)!,current=dayOf(person.id);
   if(current&&current.steps!==null){keep(person,current.steps,true);return 'kept';}
   const {version}=client.getSnapshot(),plan=planDaySave(data,current,{date:day,weightG:null,steps},true)!;
   const receipt=await client.write({command:'save-day',profileId:person.id,...plan});
   if(signal.aborted)return 'refused';
   old.add(person.id);
   if(receipt){keep(person,steps,false);return 'kept';}
   const now=client.getSnapshot();
   if(now.write.phase==='unconfirmed')return 'unsure';
   if(again||now.version===version)return 'refused';
  }
 }
 async function save(typed:Readonly<Record<string,number>>):Promise<boolean>{
  if(get().phase!=='ready')return false;
  const {signal}=run,{phase}=client.getSnapshot().write;asked=null;
  if(phase==='unconfirmed'){set({phase:'unsure',notice:'An earlier Wellness change was sent, but it hasn’t been confirmed. Nothing more is sent until it is.'});return false;}
  if(phase==='saving'||phase==='checking'){set({notice:'Wellness is still busy with an earlier change. Try again in a moment.'});return false;}
  set({phase:'saving',notice:''});
  for(const person of get().missing){
   const steps=typed[person.id];if(steps===undefined)continue;
   // A failed read here means that nothing was sent for this person.
   const outcome=await send(person,steps,signal).catch(():'unread'=>'unread');
   if(signal.aborted)return false;
   if(outcome==='kept')continue;
   if(outcome==='unsure'){asked=person;typedSteps=steps;set({phase:'unsure',notice:'The steps for '+person.name+' were sent, but haven’t been confirmed. They won’t be sent twice.'});}
   else set({phase:'ready',notice:'Steps for '+person.name+': '+(outcome==='unread'?'Not saved. Wellness could not be read. Try again.':client.getSnapshot().write.notice)});
   return false;
  }
  set({phase:'ready'});return !get().kept.some(x=>x.arrived);
 }
 async function check(){
  if(get().phase!=='unsure')return;
  const {signal}=run;set({phase:'checking'});await client.check();if(signal.aborted)return;
  const {phase}=client.getSnapshot().write;
  if(phase!=='idle'&&phase!=='refused'){set({phase:'unsure',notice:'It could not be checked just now. Nothing was sent again.'});return;}
  // An earlier change may have been to this very day.
  for(const id of held.keys())old.add(id);
  if(phase==='idle'&&asked)keep(asked,typedSteps,false);
  set({phase:'ready',notice:asked?phase==='idle'?'':'The steps for '+asked.name+' were not saved. You can save them again.':'The earlier change is settled. You can save the steps now.'});
 }
 return Object.freeze({getSnapshot:get,subscribe:store.subscribe,read,save,check,typed:()=>draft,type(texts){draft=texts;},leave(){run.abort();held.clear();},
  odd:(id:string,steps:number)=>oddValues(held.get(id)?.days??[],day,{steps},true)});
}
