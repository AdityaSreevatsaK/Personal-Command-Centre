// The order of a practice round. Every question comes once, in random order, before any comes again, also
// when topics are chosen or questions are added on the way. It lives in the open page only.
// shown: in the order they came. rest: still to come. now: the one on screen, or null when none is left.
export type Round=Readonly<{shown:readonly string[];rest:readonly string[];now:string|null}>;
export const newRound:Round=Object.freeze({shown:[],rest:[],now:null});
type Random=()=>number;
type InView=(id:string)=>boolean;
const upTo=(n:number,random:Random)=>Math.floor(random()*n);
// Putting each one at any place with the same chance makes every order equally likely.
function mixedIn(rest:readonly string[],added:readonly string[],random:Random):string[]{
 const order=[...rest];for(const id of added)order.splice(upTo(order.length+1,random),0,id);
 return order;
}
const onward=(round:Round,inView:InView):Round=>{
 const now=round.rest.find(inView)??null;
 return now===null?{...round,now}:{shown:[...round.shown,now],rest:round.rest.filter(id=>id!==now),now};
};
// The round for the questions there are now and the topics that are chosen. The same object when nothing changes.
export function fitRound(round:Round,ids:readonly string[],inView:InView,random:Random=Math.random):Round{
 const there=new Set(ids),known=new Set([...round.shown,...round.rest]),added=ids.filter(id=>!known.has(id));
 const same=!added.length&&[...known].every(id=>there.has(id));
 const kept=same?round:{...round,shown:round.shown.filter(id=>there.has(id)),rest:mixedIn(round.rest.filter(id=>there.has(id)),added,random)};
 if(kept.now!==null&&there.has(kept.now)&&inView(kept.now)||kept.now===null&&!kept.rest.some(inView))return kept;
 return onward(kept,inView);
}
export function nextOf(round:Round,inView:InView):Round{
 if(round.now===null)return round;
 const seen=round.shown.filter(inView),after=seen[seen.indexOf(round.now)+1];
 return after===undefined?onward(round,inView):{...round,now:after};
}
export function previousOf(round:Round,inView:InView):Round{
 const seen=round.shown.filter(inView),before=round.now===null?seen.at(-1):seen[seen.indexOf(round.now)-1];
 return before===undefined?round:{...round,now:before};
}
// The chosen topics once more. The question that came last does not come first, unless it is the only one.
export function shuffledAgain(round:Round,inView:InView,random:Random=Math.random):Round{
 const seen=round.shown.filter(inView),rest=mixedIn(round.rest,seen,random),places=rest.flatMap((id,at)=>inView(id)?[at]:[]),[first]=places;
 if(first!==undefined&&places.length>1&&rest[first]===seen.at(-1)){const other=places[1+upTo(places.length-1,random)]!;[rest[first],rest[other]]=[rest[other]!,rest[first]!];}
 return onward({shown:round.shown.filter(id=>!inView(id)),rest,now:null},inView);
}
// at: which one of the chosen questions is on screen, counted from 1.
export function placeOf({shown,rest,now}:Round,inView:InView):Readonly<{at:number;total:number}>{
 const seen=shown.filter(inView);return {at:now===null?seen.length:seen.indexOf(now)+1,total:seen.length+rest.filter(inView).length};
}
