/** Only these three foundation routes are registered. Module reservations are not routes. */
export type FoundationRoute = Readonly<{kind:'me'|'home'|'preferences';allow:'GET'|'GET, PATCH'}>;
const me:FoundationRoute=Object.freeze({kind:'me',allow:'GET'});
const home:FoundationRoute=Object.freeze({kind:'home',allow:'GET'});
const preferences:FoundationRoute=Object.freeze({kind:'preferences',allow:'GET, PATCH'});
export function foundationRoute(path:string):FoundationRoute|null {
  switch(path){
    case '/api/v1/me':return me;
    case '/api/v1/home':return home;
    case '/api/v1/preferences':return preferences;
    default:return null;
  }
}
export function acceptsMethod(route:FoundationRoute,method:string):boolean {
  return method==='GET'||(route.kind==='preferences'&&method==='PATCH');
}
