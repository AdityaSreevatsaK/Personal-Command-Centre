// Exact shared controller registry, not an authority provider. No OAuth paths.
export const CONTROLLER_OPERATIONS=Object.freeze({
 getSessionScope:{method:'GET',path:'/api/v1/session/getSessionScope',legacyPath:'/api/v1/me',target:false,query:'none',capability:'owner',csrf:false,revision:false,idempotency:false},
 getDailyPriorities:{method:'GET',path:'/api/v1/productivity/getDailyPriorities',legacyPath:'/api/v1/productivity/getDailyPriorities',target:false,query:'none',capability:'productivity',csrf:false,revision:false,idempotency:false},
 getPreferences:{method:'GET',path:'/api/v1/preferences/getPreferences',legacyPath:'/api/v1/preferences',target:false,query:'none',capability:'owner',csrf:false,revision:false,idempotency:false},
 updatePreferences:{method:'PATCH',path:'/api/v1/preferences/updatePreferences',legacyPath:'/api/v1/preferences',target:false,query:'none',capability:'owner',csrf:true,revision:true,idempotency:false},
 getTasks:{method:'GET',path:'/api/v1/productivity/getTasks',legacyPath:'/api/v1/tasks',target:false,query:'page',capability:'productivity',csrf:false,revision:false,idempotency:false},
 getTask:{method:'GET',path:'/api/v1/productivity/getTask',legacyPath:'/api/v1/tasks',target:true,query:'none',capability:'productivity',csrf:false,revision:false,idempotency:false},
 addTask:{method:'POST',path:'/api/v1/productivity/addTask',legacyPath:'/api/v1/tasks',target:false,query:'none',capability:'productivity',csrf:true,revision:false,idempotency:true},
 updateTask:{method:'PATCH',path:'/api/v1/productivity/updateTask',legacyPath:'/api/v1/tasks',target:true,query:'none',capability:'productivity',csrf:true,revision:true,idempotency:true},
 deleteTask:{method:'DELETE',path:'/api/v1/productivity/deleteTask',legacyPath:'/api/v1/tasks',target:true,query:'none',capability:'productivity',csrf:true,revision:true,idempotency:true},
 getGoals:{method:'GET',path:'/api/v1/productivity/getGoals',legacyPath:'/api/v1/goals',target:false,query:'page',capability:'productivity',csrf:false,revision:false,idempotency:false},
 getGoal:{method:'GET',path:'/api/v1/productivity/getGoal',legacyPath:'/api/v1/goals',target:true,query:'none',capability:'productivity',csrf:false,revision:false,idempotency:false},
 addGoal:{method:'POST',path:'/api/v1/productivity/addGoal',legacyPath:'/api/v1/goals',target:false,query:'none',capability:'productivity',csrf:true,revision:false,idempotency:true},
 updateGoal:{method:'PATCH',path:'/api/v1/productivity/updateGoal',legacyPath:'/api/v1/goals',target:true,query:'none',capability:'productivity',csrf:true,revision:true,idempotency:true},
 deleteGoal:{method:'DELETE',path:'/api/v1/productivity/deleteGoal',legacyPath:'/api/v1/goals',target:true,query:'none',capability:'productivity',csrf:true,revision:true,idempotency:true},
 getProductivityWriteStatus:{method:'GET',path:'/api/v1/productivity/getProductivityWriteStatus',legacyPath:'/api/v1/productivity/write-status',target:false,query:'none',capability:'productivity',csrf:false,revision:false,idempotency:false},
 reconcileProductivityMutation:{method:'POST',path:'/api/v1/productivity/reconcileProductivityMutation',legacyPath:'/api/v1/productivity/reconcile',target:false,query:'none',capability:'productivity',csrf:true,revision:false,idempotency:true},
 getNews:{method:'GET',path:'/api/v1/intelligence/getNews',legacyPath:'/api/v1/intelligence/v2',target:false,query:'none',capability:'intelligence',csrf:false,revision:false,idempotency:false},
 getNewsImage:{method:'GET',path:'/api/v1/intelligence/getNewsImage',legacyPath:'/api/v1/intelligence/image',target:true,query:'none',capability:'intelligence',csrf:false,revision:false,idempotency:false},
 getFestivals:{method:'GET',path:'/api/v1/intelligence/getFestivals',legacyPath:'/api/v1/intelligence/calendar',target:false,query:'none',capability:'intelligence',csrf:false,revision:false,idempotency:false},
 refreshNews:{method:'POST',path:'/api/v1/intelligence/refreshNews',legacyPath:'/api/v1/intelligence/v2',target:false,query:'none',capability:'intelligence',csrf:true,revision:false,idempotency:false},
 getNotifications:{method:'GET',path:'/api/v1/automation/getNotifications',legacyPath:'/api/v1/notifications',target:false,query:'page',capability:'automation',csrf:false,revision:false,idempotency:false},
 // One response for the Applications page: the directory with its scope and write admission, and saved shortcuts.
 getApplications:{method:'GET',path:'/api/v1/launcher/getApplications',legacyPath:'/api/v1/launcher/getApplications',target:false,query:'none',capability:'gateway',csrf:false,revision:false,idempotency:false},
 getApplicationDirectory:{method:'GET',path:'/api/v1/launcher/getApplicationDirectory',legacyPath:'/api/v1/launcher/directory',target:false,query:'none',capability:'gateway',csrf:false,revision:false,idempotency:false},
 getApplicationScope:{method:'GET',path:'/api/v1/launcher/getApplicationScope',legacyPath:'/api/v1/launcher/scope',target:false,query:'none',capability:'gateway',csrf:false,revision:false,idempotency:false},
 getShortcuts:{method:'GET',path:'/api/v1/launcher/getShortcuts',legacyPath:'/api/v1/launcher/shortcuts',target:false,query:'none',capability:'gateway-shortcuts',csrf:false,revision:false,idempotency:false},
} as const);
export type ControllerOperationId=keyof typeof CONTROLLER_OPERATIONS;
type Operation=(typeof CONTROLLER_OPERATIONS)[ControllerOperationId];
export function controllerPath(operationId:ControllerOperationId,target?:string):string{
 const operation=CONTROLLER_OPERATIONS[operationId];
 if(operation.target?(typeof target!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(target)):target!==undefined)throw Error('INVALID_INPUT');
 return operation.path+(target===undefined?'':'/'+target);
}
export type ControllerResolution=Readonly<{kind:'route';operationId:ControllerOperationId;legacyPath:string}>|Readonly<{kind:'method';allow:string}>|Readonly<{kind:'invalid'}>;
export function resolveControllerRoute(path:string,method:string):ControllerResolution|null{
 for(const operationId of Object.keys(CONTROLLER_OPERATIONS) as ControllerOperationId[]){
  const operation:Operation=CONTROLLER_OPERATIONS[operationId];let target='';
  if(operation.target){
   if(path===operation.path)return {kind:'invalid'};
   if(!path.startsWith(operation.path+'/'))continue;
   target=path.slice(operation.path.length+1);if(!/^[A-Za-z0-9_-]{1,128}$/.test(target))return {kind:'invalid'};
  }else if(path!==operation.path)continue;
  if(method!==operation.method)return {kind:'method',allow:operation.method};
  return {kind:'route',operationId,legacyPath:operation.legacyPath+(target?'/'+target:'')};
 }
 return null;
}
// Used only to run the existing client allowlist over a known alias. Never
// changes the outbound request, query, receipt identity or security headers.
export function controllerLegacyClientPath(path:string,method:string):string{
 const index=path.indexOf('?'),pathname=index<0?path:path.slice(0,index),search=index<0?'':path.slice(index);
 const resolved=resolveControllerRoute(pathname,method);
 if(!resolved)return path;
 if(resolved.kind!=='route')throw Error('UNAVAILABLE');
 return resolved.legacyPath+search;
}
