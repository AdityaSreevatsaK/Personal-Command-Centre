import React,{useEffect,useState,useSyncExternalStore} from 'react';
import type {GitHubGroup} from '../../../../../packages/shared-core/github-attention';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import {Note,Placeholder} from '../workspace/HomeCards';
import {useSteadyHeight,useTroubled} from '../workspace/home-loading';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import {workspaceHref} from '../workspace/workspace-navigation';
import {Item} from './GitHubPage';
import {authoredPart,emptyLine,partlyRead,problem,repositoryName,reviewLine,type GitHubClient} from './github-client';
const SHOWN=4;
function List({group,own}:{group:GitHubGroup;own:boolean}){
 const {title,count,items,more}=authoredPart(group,own,SHOWN);
 return <div><h4>{title}{count!==null&&<> <span>{count}</span></>}</h4>
  {items.length>0?<ul aria-label={title}>{items.map(item=><Item key={item.url} item={item}>{repositoryName(item.repo)} #{item.number}</Item>)}</ul>:<p>{emptyLine(group)}</p>}
  {more&&<p>{more}</p>}</div>;
}
// The homepage's card. It first reads once the page's own summaries have answered (`quiet`), so it
// delays none of them, and then keeps up like the weather card.
export function PullRequestCard({client,quiet}:{client:GitHubClient;quiet:boolean}){
 const reading=useSyncExternalStore(client.subscribe,client.getSnapshot),{data,pending,failure}=reading,[ready,setReady]=useState(quiet);
 useEffect(()=>{if(quiet)setReady(true);},[quiet]);
 useEffect(()=>{
  if(!ready)return;
  const tick=()=>{if(document.visibilityState==='visible')client.open();};
  client.open();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);client.close();};
 },[client,ready]);
 const authored=data?.groups[0],known=authored&&authored.observedAt!==null?authored:null,review=data?.groups[1],waiting=!data&&pending;
 const troubled=useTroubled(reading),{ref,hold}=useSteadyHeight('pull-requests',!known,known!==null&&!pending&&!failure&&!known.failure);
 const all=workspaceHref('github')!,wrong=authored?problem(authored,'these lists','Try again'):null,stale=troubled?staleNotice(reading,'earlier'):null;
 const line=review?reviewLine(review):null,part=known?partlyRead(known):null,none=known!==null&&known.items.length===0;
 return <section ref={ref} {...hold} className="home-panel home-pulls home-hit-panel" aria-label="Open pull requests" aria-busy={waiting&&!troubled}><div className="home-card-heading"><h3><a className="home-stretch" href={all}>Open pull requests</a></h3><small>{known?.observedAt&&!known.failure&&<>Updated {formatPlannerInstant(known.observedAt)} · </>}<a href={all}>All pull requests</a></small></div>
  {line&&<p className="home-pulls-review">{line}</p>}
  {waiting&&<Placeholder shape="pulls">{troubled&&<Note icon="openitems" live>Still trying to load your pull requests…</Note>}</Placeholder>}
  {!data&&!pending&&<Note icon="openitems" live>Pull requests couldn’t be loaded{failure?': '+failureReason(failure):''}.</Note>}
  {data&&!known&&<Note icon="openitems" live>{wrong}</Note>}
  {known&&(none?<p>{emptyLine(known)}</p>:<div className="home-pulls-lists"><List group={known} own/><List group={known} own={false}/></div>)}
  {part&&<p>{part}</p>}
  {/* Below the lists, so a failed update never moves them. */}{known&&wrong&&<p className="home-stale" role="status">{wrong}</p>}{stale&&<p className="home-stale" role="status">{stale}</p>}
  {(wrong||!pending&&failure)&&<button type="button" disabled={pending} onClick={client.load}>Try again</button>}</section>;
}
