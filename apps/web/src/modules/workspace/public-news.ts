import {controllerPath,type ControllerOperationId} from '../../../../../packages/shared-core/controller-routes';
import {NEWS_PRESSED_HEADER} from '../../../../../packages/shared-core/news-refresh';
import {readError,ReadError,readFailure,type ReadFailure} from '../../core/scoped-read';
import {createHiddenFestivals,type HiddenFestivals} from '../intelligence/hidden-festivals';
import {decodePublicIntelligence,READER_SOURCE_LABELS,type View} from '../intelligence/public-intelligence-model';
import {featureTransport,object,readData,type FeatureSession} from './feature-read';
import {eligibleFeeds} from './home-briefing';
import {createResilientRead,createStore,type ResilientRead,type Store} from './resilient-read';
export type NewsRefresh=Readonly<{running:boolean;automatic:boolean;result:Readonly<{ok:true;claimed:number;published:number}>|Readonly<{ok:false;failure:ReadFailure}>|null}>;
export type PublicNews=Readonly<{briefing:ResilientRead<View>;calendar:ResilientRead<View>;refreshing:Store<NewsRefresh>;hiddenFestivals?:HiddenFestivals;current:()=>boolean;subscribe:FeatureSession['subscribe'];open:()=>void;refresh:()=>void;refreshIfDue:()=>void;resume:()=>void}>;
// Feeds may take five seconds each in parallel, plus several database trips.
const REFRESH_TIMEOUT=30000;
// One instance per session, shared by the homepage card and the News page, so
// only one refresh runs at a time and moving between pages never repeats it.
export function createPublicNews(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):PublicNews{
 const current=()=>session.canAccess(instanceKey,'intelligence');
 const reader=(operation:ControllerOperationId)=>{const path=controllerPath(operation),read=featureTransport(session,instanceKey,'intelligence',p=>p===path,transport);
  return createResilientRead(async signal=>{const view=decodePublicIntelligence(await readData(read,path,signal));if(!view||signal.aborted||!current())throw new ReadError('failed');return view;},current);};
 const briefing=reader('getNews'),calendar=reader('getFestivals'),refreshing=createStore<NewsRefresh>({running:false,automatic:false,result:null});
 // One key per feed and eligibility window. A window moves on only when the server
 // records an attempt, so a refused or failed refresh cannot start another by itself.
 const tried=new Set<string>();
 const windows=()=>{const {data}=briefing.getSnapshot();return data?eligibleFeeds(data,Date.now()).map(s=>s.source+'@'+s.nextAttemptAt):[];};
 const due=()=>{const {pending,failure}=briefing.getSnapshot();return !pending&&!failure&&!refreshing.getSnapshot().running&&current()&&windows().some(key=>!tried.has(key));};
 async function request(automatic:boolean){
  const signal=AbortSignal.timeout(REFRESH_TIMEOUT),verify=async()=>{if(!await session.verifyFeature(instanceKey,'intelligence',signal)||signal.aborted)throw new ReadError('ended');};
  try{
   await verify();
   const csrf=session.csrfFor(instanceKey);if(!csrf)throw new ReadError('ended');
   const r=await transport(controllerPath('refreshNews'),{method:'POST',headers:{'X-CSRF-Token':csrf,...(automatic?{}:{[NEWS_PRESSED_HEADER]:'1'})},credentials:'same-origin',cache:'no-store',redirect:'error',signal});
   if(!r.ok)throw new ReadError('declined');
   await verify();
   const x:unknown=await r.json();if(!object(x)||x.ok!==true||Object.keys(x).length!==3||!Object.hasOwn(x,'data')||!object(x.refresh)||Object.keys(x.refresh).length!==2)throw new ReadError('failed');
   const {claimed,published}=x.refresh,view=decodePublicIntelligence(x.data);
   if(typeof claimed!=='number'||!Number.isSafeInteger(claimed)||claimed<0||claimed>Object.keys(READER_SOURCE_LABELS).length||typeof published!=='number'||!Number.isSafeInteger(published)||published<0||published>claimed||!view||!current())throw new ReadError('failed');
   return {view,claimed,published};
  }catch(error){throw readError(error,signal);}
 }
 function start(automatic:boolean){
  if(refreshing.getSnapshot().running||!current())return;
  for(const key of windows())tried.add(key);refreshing.set({running:true,automatic,result:null});
  void request(automatic).then(({view,claimed,published})=>{briefing.accept(view);refreshing.set({running:false,automatic,result:{ok:true,claimed,published}});},error=>{
   refreshing.set({running:false,automatic,result:{ok:false,failure:readFailure(error)}});
   // The server may have finished after we stopped waiting, so read what it saved.
   if(current())briefing.load();
  });
 }
 return Object.freeze({briefing,calendar,refreshing,...(session.canAccess(instanceKey,'notes')?{hiddenFestivals:createHiddenFestivals(session,instanceKey,transport)}:{}),current,subscribe:session.subscribe,refresh:()=>start(false),
  open(){const {running,result}=refreshing.getSnapshot();if(!running&&result&&briefing.getSnapshot().data?.briefing.data)refreshing.set({running:false,automatic:false,result:null});briefing.load();},
  // The saved stories are already on screen, so this never holds up the page.
  refreshIfDue(){if(due())start(true);},
  // Another tab, device or schedule may have refreshed meanwhile, so read what is
  // saved first. The view then calls refreshIfDue, which acts only if still due.
  resume(){if(due())briefing.load();}
 });
}
