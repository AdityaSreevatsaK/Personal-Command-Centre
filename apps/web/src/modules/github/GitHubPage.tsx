import React,{useEffect,useId,useState,useSyncExternalStore,type ReactNode} from 'react';
import {GITHUB_PATH,byRepository,decodeGitHubAttention,isCompleteList,isOwnRepository,type GitHubAttention,type GitHubFailure,type GitHubGroup,type GitHubItem} from '../../../../../packages/shared-core/github-attention';
import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import {readData} from '../workspace/feature-read';
import {createResilientRead,failureReason,staleNotice} from '../workspace/resilient-read';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import './github.css';
// The server authorises every request. This read never ends the session itself.
function createRead(){
 const read=createScopedReadTransport({verify:async()=>true,invalidate:()=>{}},path=>path===GITHUB_PATH);
 return createResilientRead(async signal=>{const data:GitHubAttention|null=decodeGitHubAttention(await readData(read,GITHUB_PATH,signal));if(!data)throw new ReadError('failed');return data;},()=>true);
}
const age=(createdAt:string)=>{const days=Math.floor((Date.now()-Date.parse(createdAt))/86400000);return days<1?'opened today':days===1?'1 day old':days+' days old';};
const REASONS:Readonly<Record<GitHubFailure,string>>={
 rate_limited:'GitHub is limiting requests from this app’s server. Press Refresh in a few minutes.',
 unavailable:'GitHub did not give a usable answer. Press Refresh in a minute.'
};
function problem({failure,observedAt}:GitHubGroup,lists:'this list'|'these lists'):string|null{
 if(!failure)return null;
 return (observedAt?'Couldn’t refresh '+lists+'. Showing what was read on '+formatPlannerInstant(observedAt)+'.':'Couldn’t load '+lists+', so there may be open items.')+' '+REASONS[failure];
}
const Notice=({children}:{children:ReactNode})=><p className="gh-notice" role="status">{children}</p>;
const Item=({item,children}:{item:GitHubItem;children:ReactNode})=><li><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a><span className="gh-muted">{children}{item.draft?' · Draft':''} · {age(item.createdAt)}</span></li>;
// `count` is null when nothing is known about the list.
function Panel({over,title,count,children}:{over?:string;title:string;count:string|null;children:ReactNode}){
 const id=useId();
 return <section className="gh-panel" aria-labelledby={id}><h2 id={id}>{over&&<small>{over} </small>}{title}{count!==null&&<> <span>{count}</span></>}</h2>{children}</section>;
}
const nothing=({failure}:GitHubGroup)=><p className="gh-muted">{failure?'Nothing was open then.':'Nothing open.'}</p>;
// `told` means the page already explains the failure once for every list.
type ListProps=Readonly<{group:GitHubGroup;told:boolean}>;
function Authored({group,own,told}:ListProps&Readonly<{own:boolean}>){
 const {items,total,incomplete}=group,complete=isCompleteList(group),part=items.filter(item=>isOwnRepository(item.repo)===own),notice=told?null:problem(group,'this list'),title=own?'In your repositories':'In other people’s repositories';
 return <Panel over="Your open pull requests" title={title} count={complete?String(part.length):part.length>0?'at least '+part.length:null}>
  {notice&&<Notice>{notice}</Notice>}
  {!complete&&<p className="gh-notice">{incomplete?'GitHub returned incomplete results, so items may be missing.':'Only the '+items.length+' most recently updated of your '+total+' open pull requests were read, so more may be open here.'}</p>}
  {part.length===0&&(complete?nothing(group):<p className="gh-muted">None among those read.</p>)}
  {part.length>0&&<ul className="gh-repos" aria-label={title}>{byRepository(part).map(({repo,items:rows})=><li key={repo}>
   <h3>{own?repo.slice(repo.indexOf('/')+1):repo}</h3>
   <ul aria-label={repo}>{rows.map(item=><Item key={item.url} item={item}>#{item.number}</Item>)}</ul>
  </li>)}</ul>}
 </Panel>;
}
function Waiting({group,title,told}:ListProps&Readonly<{title:string}>){
 const {items,total,incomplete,observedAt}=group,notice=told?null:problem(group,'this list');
 return <Panel title={title} count={observedAt===null||incomplete&&items.length===0?null:incomplete?'at least '+items.length:String(total)}>
  {notice&&<Notice>{notice}</Notice>}
  {incomplete&&<p className="gh-notice">GitHub returned incomplete results, so items may be missing.</p>}
  {isCompleteList(group)&&total===0&&nothing(group)}
  {items.length>0&&<ul aria-label={title}>{items.map(item=>{const own=isOwnRepository(item.repo);return <Item key={item.url} item={item}><span className="gh-whose" data-own={own}>{own?'Your repository':'Someone else’s'}</span> {item.repo} #{item.number} · {item.kind==='pr'?'Pull request':'Issue'}</Item>;})}</ul>}
  {!incomplete&&total>items.length&&<p className="gh-muted">Showing the {items.length} most recently updated of {total}.</p>}
 </Panel>;
}
function Lists({data}:{data:GitHubAttention}){
 const [authored,review,assigned]=data.groups as readonly [GitHubGroup,GitHubGroup,GitHubGroup];
 // Usually one cause stops every list, and saying it once is enough.
 const same=problem(authored,'these lists'),told=same!==null&&data.groups.every(group=>problem(group,'these lists')===same);
 if(told&&authored.observedAt===null)return <Notice>{same}</Notice>;
 return <>
  {told&&<Notice>{same}</Notice>}
  <div className="gh-columns">
   <div>{authored.observedAt===null?<Panel title="Your open pull requests" count={null}><Notice>{problem(authored,'this list')}</Notice></Panel>:<Authored group={authored} own told={told}/>}</div>
   <div>{authored.observedAt!==null&&<Authored group={authored} own={false} told={told}/>}<Waiting group={review} title="Waiting for your review" told={told}/><Waiting group={assigned} title="Assigned to you" told={told}/></div>
  </div>
 </>;
}
function GitHubPage(){
 const [reading]=useState(createRead);
 const state=useSyncExternalStore(reading.subscribe,reading.getSnapshot);
 useEffect(()=>{reading.load();return reading.cancel;},[reading]);
 const {data,pending,failure}=state,stale=staleNotice(state,'earlier');
 return <div className="gh">
  <div className="gh-head"><p className="gh-muted">Public repositories only. Checked at most every five minutes.</p><button type="button" disabled={pending} onClick={reading.load}>Refresh</button></div>
  {stale&&<Notice>{stale}</Notice>}
  {data?<Lists data={data}/>:<Notice>{pending?'Loading from GitHub…':'GitHub items couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'. Press Refresh to try again.'}</Notice>}
 </div>;
}
// A menu page of its own: no homepage tile. A sign-in without any module still
// shows only the overview.
export const withGitHubPage=(modules:readonly WorkspaceModule[]):readonly WorkspaceModule[]=>modules.length===0?modules:[...modules,{id:'github',title:'GitHub',content:<GitHubPage/>}];
