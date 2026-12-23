import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {GITHUB_PATH,decodeGitHubAttention,type GitHubAttention,type GitHubGroup,type GitHubGroupId} from '../../../../../packages/shared-core/github-attention';
import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import {readData} from '../workspace/feature-read';
import {createResilientRead,failureReason,staleNotice} from '../workspace/resilient-read';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import './github.css';
const titles:Readonly<Record<GitHubGroupId,string>>={authored:'Your open pull requests',review:'Waiting for your review',assigned:'Assigned to you'};
// The server authorises every request. This read never ends the session itself.
function createRead(){
 const read=createScopedReadTransport({verify:async()=>true,invalidate:()=>{}},path=>path===GITHUB_PATH);
 return createResilientRead(async signal=>{const data:GitHubAttention|null=decodeGitHubAttention(await readData(read,GITHUB_PATH,signal));if(!data)throw new ReadError('failed');return data;},()=>true);
}
const age=(createdAt:string)=>{const days=Math.floor((Date.now()-Date.parse(createdAt))/86400000);return days<1?'opened today':days===1?'1 day old':days+' days old';};
function problem({failure,observedAt}:GitHubGroup):string|null{
 if(!failure)return null;
 const reason=failure==='rate_limited'?'GitHub is limiting requests. Try again in a few minutes.':'GitHub did not give a usable answer.';
 return observedAt?'Couldn’t refresh, showing the list from '+formatPlannerInstant(observedAt)+'. '+reason:'Couldn’t load this list. '+reason;
}
function Group({group}:{group:GitHubGroup}){
 const {id,items,total,incomplete,observedAt,failure}=group,notice=problem(group),title=titles[id];
 return <section className="gh-panel" aria-label={title}>
  <h2>{title}{observedAt&&total>0&&<span> {total}</span>}</h2>
  {notice&&<p className="gh-notice" role="status">{notice}</p>}
  {incomplete&&<p className="gh-notice">GitHub returned incomplete results, so items may be missing.</p>}
  {observedAt&&!failure&&!incomplete&&total===0&&<p className="gh-muted">Nothing open.</p>}
  {items.length>0&&<ul>{items.map(item=><li key={item.url}>
   <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
   <span className="gh-muted">{item.repo} #{item.number} · {item.kind==='pr'?'Pull request':'Issue'}{item.draft?' · Draft':''} · {age(item.createdAt)}</span>
  </li>)}</ul>}
  {items.length>0&&total>items.length&&<p className="gh-muted">Showing the {items.length} most recently updated of {total}.</p>}
 </section>;
}
function GitHubPage(){
 const [reading]=useState(createRead);
 const state=useSyncExternalStore(reading.subscribe,reading.getSnapshot);
 useEffect(()=>{reading.load();return reading.cancel;},[reading]);
 const {data,pending,failure}=state,stale=staleNotice(state,'earlier');
 return <div className="gh">
  <div className="gh-head"><p className="gh-muted">Public repositories only. Checked at most every five minutes.</p><button type="button" disabled={pending} onClick={reading.load}>Refresh</button></div>
  {stale&&<p className="gh-notice" role="status">{stale}</p>}
  {data?data.groups.map(group=><Group key={group.id} group={group}/>):<p className="gh-notice" role="status">{pending?'Loading from GitHub…':'GitHub items couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'.'}</p>}
 </div>;
}
// A menu page of its own: no homepage tile. A sign-in without any module still
// shows only the overview.
export const withGitHubPage=(modules:readonly WorkspaceModule[]):readonly WorkspaceModule[]=>modules.length===0?modules:[...modules,{id:'github',title:'GitHub',content:<GitHubPage/>}];
