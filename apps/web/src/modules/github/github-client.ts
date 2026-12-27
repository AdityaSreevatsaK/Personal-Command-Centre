import {GITHUB_PATH,decodeGitHubAttention,isCompleteList,isOwnRepository,type GitHubAttention,type GitHubFailure,type GitHubGroup,type GitHubItem} from '../../../../../packages/shared-core/github-attention';
import {createScopedReadTransport,ReadError} from '../../core/scoped-read';
import {formatPlannerInstant} from '../productivity/planner-presentation';
import {readData} from '../workspace/feature-read';
import {createResilientRead,type Reading,type Store} from '../workspace/resilient-read';
// The server keeps its own answer this long, so asking sooner brings nothing new.
const FRESH=5*60000;
export type GitHubClient=Store<Reading<GitHubAttention>>&Readonly<{open:()=>void;load:()=>void;close:()=>void}>;
// One per session, shared by the homepage card and the GitHub page. The server authorises
// every request. This read never ends the session itself.
export function createGitHubClient(transport:typeof fetch=fetch,clock:()=>number=Date.now):GitHubClient{
 const read=createScopedReadTransport({verify:async()=>true,invalidate:()=>{}},path=>path===GITHUB_PATH,transport);
 const reading=createResilientRead(async signal=>{const data=decodeGitHubAttention(await readData(read,GITHUB_PATH,signal));if(!data)throw new ReadError('failed');return data;},()=>true);
 let started:number|null=null,viewed=false;
 const load=()=>{started=clock();reading.load();};
 const failed=()=>{const {data,failure}=reading.getSnapshot();return failure!==null||data!==null&&data.groups.some(group=>group.failure!==null);};
 return Object.freeze({getSnapshot:reading.getSnapshot,subscribe:reading.subscribe,load,
  // A view that opens on a failed answer asks again; one already open waits like any other.
  open(){const back=!viewed;viewed=true;if(started===null||!reading.getSnapshot().pending&&(clock()-started>=FRESH||back&&failed()))load();},
  // A read under way goes on for the next view: stopping it would waste the few searches GitHub allows.
  close(){viewed=false;}
 });
}
export const age=(createdAt:string)=>{const days=Math.floor((Date.now()-Date.parse(createdAt))/86400000);return days<1?'opened today':days===1?'1 day old':days+' days old';};
// `button` is the one beside the message.
const REASONS:Readonly<Record<GitHubFailure,(button:string)=>string>>={
 rate_limited:button=>'GitHub is limiting requests from this app’s server. Press '+button+' in a few minutes.',
 unavailable:button=>'GitHub did not give a usable answer. Press '+button+' in a minute.'
};
export function problem({failure,observedAt}:GitHubGroup,lists:'this list'|'these lists',button='Refresh'):string|null{
 if(!failure)return null;
 return (observedAt?'Couldn’t refresh '+lists+'. Showing what was read on '+formatPlannerInstant(observedAt)+'.':'Couldn’t load '+lists+', so there may be open items.')+' '+REASONS[failure](button);
}
export type AuthoredPart=Readonly<{title:string;count:string|null;items:readonly GitHubItem[];more:string|null}>;
// The owner's pull requests in one kind of repository, at most `limit` of them. No number claims
// more than was read, and `count` is null when nothing is known.
export function authoredPart(group:GitHubGroup,own:boolean,limit=Infinity):AuthoredPart{
 const found=group.items.filter(item=>isOwnRepository(item.repo)===own),least=isCompleteList(group)?'':'at least ',hidden=found.length-limit;
 return {title:own?'In your repositories':'In other people’s repositories',count:least&&found.length===0?null:least+found.length,items:found.slice(0,limit),more:hidden>0?'and '+least+hidden+' more':null};
}
// The owner's repositories need no owner's name.
export const repositoryName=(repo:string)=>isOwnRepository(repo)?repo.slice(repo.indexOf('/')+1):repo;
// Why a part of a list that was read may still lack something.
export const partlyRead=({items,total,incomplete}:GitHubGroup):string|null=>incomplete?'GitHub returned incomplete results, so items may be missing.':total>items.length?'Only the '+items.length+' most recently updated of your '+total+' open pull requests were read, so more may be open here.':null;
export const emptyLine=(group:GitHubGroup)=>!isCompleteList(group)?'None among those read.':group.failure?'Nothing was open then.':'Nothing open.';
export const waitingCount=({items,total,incomplete,observedAt}:GitHubGroup):string|null=>observedAt===null||incomplete&&items.length===0?null:incomplete?'at least '+items.length:String(total);
// Said only when something is known to wait. An earlier answer is told as one.
export function reviewLine(group:GitHubGroup):string|null{
 const count=waitingCount(group);if(count===null||count==='0')return null;
 const one=(group.incomplete?group.items.length:group.total)===1;
 return count[0]!.toUpperCase()+count.slice(1)+(one?' pull request ':' pull requests ')+(group.failure?(one?'was':'were')+' waiting for your review when last read.':(one?'is':'are')+' waiting for your review.');
}
