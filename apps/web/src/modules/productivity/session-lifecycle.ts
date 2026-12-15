// Inactive acceptance helper. Trusted core owns the manager, verified instance,
// receipt reconciliation and durable unresolved-attempt ledger across page reloads.
// A list refresh is not receipt reconciliation; this helper is not authentication.
import type {Detail,Receipt} from '../../../../api/src/modules/productivity/handler';
import type {Kind} from '../../../../api/src/modules/productivity/domain';
import type {Action,FormData,ProductivityClient} from './client';

type Draft = {form:FormData; editingId:string|null; milestoneGoal:string|null; milestoneTitle:string; confirm:boolean};
type State = {items:readonly Detail[]; kind:Kind; cursor:string|null; nextCursor:string|null; draft:Draft;
  loading:boolean; busy:boolean; needsRefresh:boolean; error:'READ_FAILED'|'CHANGE_UNCONFIRMED'|null};
type ViewState = State & {mutationBlocked:boolean};
type Attempt = Readonly<{ticket:symbol; status:'in_flight'|'unresolved'}>;
type Fence = {pending:()=>Attempt|null;begin:()=>symbol|null;settle:(ticket:symbol,confirmed:boolean)=>void};
// This verifier is a trusted core integration seam, not a user-provided assertion.
// It must bind the exact attempt to its original command/key/digest/authority and
// authoritative matching receipt or proven terminal no-effect. Absence is not proof.
export type ReceiptVerifier = (ticket:symbol,evidence:unknown)=>'committed'|'terminal_no_effect'|null;
const blankDraft=():Draft=>({form:{title:'',due:null,priority:'normal',category:null},editingId:null,milestoneGoal:null,milestoneTitle:'',confirm:false});
const blank=():State=>({items:[],kind:'task',cursor:null,nextCursor:null,draft:blankDraft(),loading:false,busy:false,needsRefresh:true,error:null});
const receiptMatches=(r:Receipt,kind:Kind,id:string|null,revision:number)=>!!r&&r.kind===kind&&typeof r.id==='string'&&r.id.length>=1&&r.id.length<=128&&!/[^A-Za-z0-9_-]/.test(r.id)&&(id===null||r.id===id)&&r.revision===revision;

function makeView(client:ProductivityClient,fence:Fence){
  let active=true,state=blank(),read:AbortController|null=null,attempt:symbol|null=null;
  function stopRead(){const previous=read;read=null;previous?.abort()}
  function retire(){if(!active)return;active=false;if(attempt!==null)fence.settle(attempt,false);stopRead();state=blank()}
  function afterReconcile(){stopRead();state={...blank(),kind:state.kind}}
  async function load(kind:Kind,cursor:string|null):Promise<boolean>{
    if(!active||state.busy)return false;
    stopRead();const controller=new AbortController();read=controller;
    state={...blank(),kind,cursor,loading:true};
    const current=()=>active&&read===controller&&!controller.signal.aborted;
    try{
      const page=await client.list(kind,cursor,controller.signal);
      if(!current())return false;
      state={...state,items:structuredClone(page.items),nextCursor:page.nextCursor,loading:false,needsRefresh:false};return true;
    }catch{if(current())state={...state,loading:false,error:'READ_FAILED'};return false}
    finally{if(read===controller)read=null}
  }
  function setDraft(draft:Draft):boolean{
    if(!active||state.loading||state.busy||state.needsRefresh)return false;
    state={...state,draft:structuredClone(draft)};return true;
  }
  async function run(send:()=>Promise<Receipt>,kind:Kind,id:string|null,revision:number):Promise<boolean>{
    if(!active||state.loading||state.busy||state.needsRefresh)return false;
    const ticket=fence.begin();if(ticket===null)return false;
    attempt=ticket;state={...state,busy:true,error:null};
    try{
      const receipt=await send();if(!active)return false;
      if(!receiptMatches(receipt,kind,id,revision))throw Error('UNCONFIRMED');
      fence.settle(ticket,true);state={...blank(),kind:state.kind};return true;
    }catch{
      if(active){fence.settle(ticket,false);state={...blank(),kind:state.kind,error:'CHANGE_UNCONFIRMED'}}
      return false;
    }finally{if(attempt===ticket)attempt=null}
  }
  const currentItem=(id:string)=>state.items.find(item=>item.id===id&&item.kind===state.kind);
  const view=Object.freeze({
    isActive:()=>active,
    // Retired snapshots are empty; external retained copies must be discarded by core.
    snapshot:():ViewState=>({...structuredClone(state),mutationBlocked:active&&fence.pending()!==null}),retire,load,setDraft,
    create:()=>run(()=>client.create(state.kind,structuredClone(state.draft.form)),state.kind,null,1),
    change:(id:string,action:Action)=>{const item=currentItem(id);return item?run(()=>client.change(item,structuredClone(action)),item.kind,item.id,item.revision+1):Promise.resolve(false)},
    remove:(id:string)=>{const item=currentItem(id);return item?run(()=>client.remove(item),item.kind,item.id,item.revision+1):Promise.resolve(false)}
  });
  return {view,afterReconcile};
}
export type ProductivityView=ReturnType<typeof makeView>['view'];
export function createProductivityLifecycle(verifyReceipt?:ReceiptVerifier){
  let mounted:{instance:object;client:ProductivityClient;view:ProductivityView;afterReconcile:()=>void}|null=null;
  let pending:Attempt|null=null;
  const fence:Fence={pending:()=>pending,begin:()=>{if(pending!==null)return null;const ticket=Symbol();pending=Object.freeze({ticket,status:'in_flight'});return ticket},
    settle:(ticket,confirmed)=>{if(pending?.ticket!==ticket||pending.status!=='in_flight')return;pending=confirmed?null:Object.freeze({ticket,status:'unresolved'})}};
  return Object.freeze({
    bind(instance:object,client:ProductivityClient):ProductivityView{
      if(mounted?.instance===instance&&mounted.client===client&&mounted.view.isActive())return mounted.view;
      mounted?.view.retire();const next=makeView(client,fence);mounted={instance,client,...next};return next.view;
    },
    revoke(){mounted?.view.retire();mounted=null},
    unmount(view:ProductivityView){view.retire();if(mounted?.view===view)mounted=null},
    // Core only. The attempt ticket is opaque and not the actual idempotency key.
    pendingMutation:()=>pending,
    reconcile(view:ProductivityView,ticket:symbol,evidence:unknown):boolean{
      if(mounted?.view!==view||!view.isActive()||pending?.ticket!==ticket||pending.status!=='unresolved'||!verifyReceipt)return false;
      let outcome:ReturnType<ReceiptVerifier>;try{outcome=verifyReceipt(ticket,evidence)}catch{return false}
      if((outcome!=='committed'&&outcome!=='terminal_no_effect')||mounted?.view!==view||!view.isActive()||pending?.ticket!==ticket||pending.status!=='unresolved')return false;
      pending=null;mounted.afterReconcile();return true;
    }
  });
}
