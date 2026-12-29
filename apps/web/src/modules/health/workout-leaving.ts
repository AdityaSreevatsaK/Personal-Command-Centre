// The way out of a workout. It can come long after the person has gone to another page: an end or a
// deletion counts only once it is stored. Then nothing may move under their hands.
type Port=Readonly<{address():string;close():void;say(notice:string):void;back():boolean;replace(href:string):void}>;
export type Leaving=Readonly<{
 // Told on every draw. Out of sight the way out is over, so the next workout asks before it is left.
 drawn(onLog:boolean):void;
 // True from the moment the page itself leads away until the log is out of sight.
 going():boolean;
 // `log` is the address of the workout, `tabs` that of the page around it.
 leave(notice:string,log:string,tabs:string):void;
}>;
export function createLeaving({address,close,say,back,replace}:Port):Leaving{
 let going=false;
 return Object.freeze({
  drawn(onLog:boolean){if(!onLog)going=false;},
  going:()=>going,
  leave(notice:string,log:string,tabs:string){
   // The address itself, because a page that was just left may not have been drawn again yet.
   going=address()===log;close();if(notice)say(notice);
   if(going&&!back())replace(tabs);
  }
 });
}
