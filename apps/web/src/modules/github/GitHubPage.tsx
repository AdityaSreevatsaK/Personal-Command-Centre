import React,{useEffect,useId,useSyncExternalStore,type ReactNode} from 'react';
import {byRepository,isCompleteList,isOwnRepository,type GitHubAttention,type GitHubGroup,type GitHubItem} from '../../../../../packages/shared-core/github-attention';
import {failureReason,staleNotice} from '../workspace/resilient-read';
import type {WorkspaceModule} from '../workspace/WorkspaceLayout';
import {age,authoredPart,emptyLine,partlyRead,problem,repositoryName,waitingCount,type GitHubClient} from './github-client';
import './github.css';
const Notice=({children}:{children:ReactNode})=><p className="gh-notice" role="status">{children}</p>;
export const Item=({item,children}:{item:GitHubItem;children:ReactNode})=><li><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a><span className="gh-muted">{children}{item.draft?' · Draft':''} · {age(item.createdAt)}</span></li>;
// `count` is null when nothing is known about the list.
function Panel({over,title,count,children}:{over?:string;title:string;count:string|null;children:ReactNode}){
 const id=useId();
 return <section className="gh-panel" aria-labelledby={id}><h2 id={id}>{over&&<small>{over} </small>}{title}{count!==null&&<> <span>{count}</span></>}</h2>{children}</section>;
}
// `told` means the page already explains the failure once for every list.
type ListProps=Readonly<{group:GitHubGroup;told:boolean}>;
function Authored({group,own,told}:ListProps&Readonly<{own:boolean}>){
 const {title,count,items}=authoredPart(group,own),notice=told?null:problem(group,'this list'),part=partlyRead(group);
 return <Panel over="Your open pull requests" title={title} count={count}>
  {notice&&<Notice>{notice}</Notice>}
  {part&&<p className="gh-notice">{part}</p>}
  {items.length===0&&<p className="gh-muted">{emptyLine(group)}</p>}
  {items.length>0&&<ul className="gh-repos" aria-label={title}>{byRepository(items).map(({repo,items:rows})=><li key={repo}>
   <h3>{repositoryName(repo)}</h3>
   <ul aria-label={repo}>{rows.map(item=><Item key={item.url} item={item}>#{item.number}</Item>)}</ul>
  </li>)}</ul>}
 </Panel>;
}
function Waiting({group,title,told}:ListProps&Readonly<{title:string}>){
 const {items,total,incomplete}=group,notice=told?null:problem(group,'this list');
 return <Panel title={title} count={waitingCount(group)}>
  {notice&&<Notice>{notice}</Notice>}
  {incomplete&&<p className="gh-notice">{partlyRead(group)}</p>}
  {isCompleteList(group)&&total===0&&<p className="gh-muted">{emptyLine(group)}</p>}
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
function GitHubPage({client}:{client:GitHubClient}){
 const state=useSyncExternalStore(client.subscribe,client.getSnapshot);
 useEffect(()=>{client.open();return client.close;},[client]);
 const {data,pending,failure}=state,stale=staleNotice(state,'earlier');
 return <div className="gh">
  <div className="gh-head"><p className="gh-muted">Public repositories only. Checked at most every five minutes.</p><button type="button" disabled={pending} onClick={client.load}>Refresh</button></div>
  {stale&&<Notice>{stale}</Notice>}
  {data?<Lists data={data}/>:<Notice>{pending?'Loading from GitHub…':'GitHub items couldn’t be loaded'+(failure?': '+failureReason(failure):'')+'. Press Refresh to try again.'}</Notice>}
 </div>;
}
// A menu page of its own: no homepage tile, but a homepage card that shares its client. A sign-in
// without any module still shows only the overview.
export const withGitHubPage=(modules:readonly WorkspaceModule[],client:GitHubClient):readonly WorkspaceModule[]=>modules.length===0?modules:[...modules,{id:'github',title:'GitHub',content:<GitHubPage client={client}/>,github:client}];
