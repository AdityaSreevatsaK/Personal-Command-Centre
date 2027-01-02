// Which person's records a Wellness screen shows. A screen that was hidden, or read its list
// before a profile was added on another device, may not know the person who is asked for.
// Falling back to the first person would then show, and save to, the wrong one.
import {profileSlugs} from '../workspace/workspace-navigation';
import type {SessionState} from '../workspace/session-client';
// The person in the address, and the one last chosen on any screen.
export type Asked=Readonly<{slug:string|null;profileId:string|null}>;
type Named=Readonly<{id:string;name:string;slot:number}>;
// Whose computer this is, by the name its one-time link carries. Null for the owner's own sign-in.
export const computerPerson=({remembered,displayName}:Pick<SessionState,'remembered'|'displayName'>):string|null=>remembered?displayName??null:null;
const letters=(name:string)=>name.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/gu,''),firstWord=(name:string)=>letters(name.trim().split(/\s+/u)[0]!);
// Who is shown when neither the address nor the person has chosen. Only a starting view: it limits nobody.
// The whole name decides before the first word does, and a name that fits two profiles fits neither.
export function defaultProfile<P extends Named>(profiles:readonly P[],person:string|null):P|null{
 if(person!==null)for(const part of [letters,firstWord]){
  const found=profiles.filter(({name})=>part(name)===part(person));
  if(found.length===1)return found[0]!;
  if(found.length)break;
 }
 return profiles[0]??null;
}
// `put` is what was asked for when the list was last read. `wait` means that this list cannot
// tell who is meant: read it again, and until then show, choose and rewrite nothing. `missing` means
// that the list was read again and still has nobody of the name in the address.
export function findProfile<P extends Named>(profiles:readonly P[],{slug,profileId}:Asked,{fresh,put,saving,person}:Readonly<{fresh:boolean;put:Asked;saving:boolean;person:string|null}>):Readonly<{wait:boolean;missing:boolean;profile:P|null}>{
 const slugs=profileSlugs(profiles),named=slug===null?undefined:profiles.find(p=>slugs.get(p.id)===slug.toLocaleLowerCase('en')),chosen=profiles.find(p=>p.id===profileId);
 const unnamed=slug!==null&&!named,unchosen=profileId!==null&&!chosen;
 // After a rename an older list can give the name to someone else, so there both must agree.
 const wait=fresh?unnamed&&put.slug!==slug||unchosen&&put.profileId!==profileId:unnamed||unchosen||!!named&&!!chosen&&named!==chosen;
 const missing=!wait&&unnamed;
 // A save in progress keeps its own profile. Only an address without a name leaves the choice open.
 return {wait,missing,profile:wait||missing?null:(saving?undefined:named)??chosen??defaultProfile(profiles,person)};
}
