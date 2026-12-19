// Synthetic documented metadata only; no actual account data.
export const db='00000000-0000-4000-8000-000000000004',version='00000000-0000-4000-8000-000000000005',id='00000000-0000-4000-8000-000000000006',newId='00000000-0000-4000-8000-000000000007',newVersion='00000000-0000-4000-8000-000000000008';
export const sub={enabled:false,previews_enabled:false},obs={enabled:false,logs:{enabled:false,destinations:[],invocation_logs:true},traces:{enabled:false,destinations:[]},issues:{enabled:false}};
export const bindings=[{name:'DB',type:'d1',database_id:db},{name:'ASSETS',type:'assets'},...['PCC_AUTH_KEY_HEX','PCC_OIDC_CLIENT_SECRET','PCC_PILOT_CONFIG'].map(name=>({name,type:'secret_text'}))];
export const settings={compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],bindings:bindings.filter(x=>x.name!=='ASSETS')};
export const workerInfo={name:'pcc-hosted-synthetic-pilot',subdomain:sub,observability:obs,logpush:false,tail_consumers:[],references:{dispatch_namespace_outbounds:[],domains:[],durable_objects:[],queues:[],workers:[]}};
export const script={logpush:false,tail_consumers:null,observability:null},schedules={schedules:[]};
export const active={id,version},versionInfo={id:version,compatibility_date:'2025-12-01',compatibility_flags:['fetch_redirect_error'],bindings,assets:{config:{run_worker_first:['/*'],not_found_handling:'none',base_path:'/'}}};
export const evidence={workerInfo,settings,sub,script,schedules,version:versionInfo,active};
export function responseFor(url,{deployed=false,overrides={}}={}){
 const v=deployed?newVersion:version,d=deployed?newId:id;
 const result=url.endsWith('/workers/pcc-hosted-synthetic-pilot')?workerInfo:url.endsWith('/settings')?settings:url.endsWith('/subdomain')?sub:url.endsWith('/script-settings')?script:url.endsWith('/schedules')?schedules:url.endsWith('/deployments')?{deployments:[{id:d,versions:[{version_id:v,percentage:100}]}]}:url.endsWith('/versions/'+v)?{...versionInfo,id:v}:null;
 const key=url.includes('/versions/')?'version':url.split('/').pop();
 if(result===null)throw Error('unexpected endpoint');
 const value=Object.hasOwn(overrides,key)?overrides[key]:result;
 return value instanceof Response?value:Response.json({success:true,result:value});
}
