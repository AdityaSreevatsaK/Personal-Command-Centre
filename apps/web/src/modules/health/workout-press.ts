// One press acts once, also when a thumb lands twice, and no press waits for a screen that is still moving.
// When a press has changed the screen, the second tap of that thumb comes to the same spot, where something else
// lies now: only that spot is held for a moment. When the screen changed by itself, a press in the first
// moment was still aimed at what was there before.
const TWICE_MS=500,SPOT_MS=400,UNASKED_MS=300,NEAR=48;
// A press counts from when it was made, because a slow phone may come to it only after it has drawn the screen.
type Made=Readonly<{clientX:number;clientY:number;timeStamp:number}>;
type Press=Readonly<{at:number;x:number;y:number}>;
// The press that is being acted on, until everything that it changes at once is drawn. Shared, because the press
// that brings up a sheet is made on the page under it.
let acting:Press|null=null;
export function createPress(now:()=>number=()=>performance.now(),unasked=UNASKED_MS){
 let last=-Infinity,shown=-Infinity,used=false,cause:Press|null=null,again=-Infinity;
 return Object.freeze({
  // Something else has just come onto the screen.
  drawn(){shown=now();last=-Infinity;used=false;cause=acting;again=cause?.at??-Infinity;},
  // Whether a press is to be left out. Asked once for each press, before anything acts on it. `many` is for a
  // control that is pressed several times in a row, such as a plus.
  early({clientX:x,clientY:y,timeStamp:at}:Made,many=false):boolean{
   if(!used){
    // Tapping on and on in one spot stays one press until the thumb rests.
    if(cause?at-(many?cause.at:again)<SPOT_MS&&Math.hypot(x-cause.x,y-cause.y)<NEAR:at-shown<unasked){again=at;return true;}
    used=true;
   }
   const mine=acting={at,x,y};setTimeout(()=>{if(acting===mine)acting=null;});
   return false;
  },
  once:(act:()=>void)=>()=>{const at=now(),twice=at-last<TWICE_MS;last=at;if(!twice)act();}
 });
}
