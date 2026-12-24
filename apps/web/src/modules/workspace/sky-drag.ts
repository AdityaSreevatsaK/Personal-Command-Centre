// Dragging the sun or moon along its arc, with a pointer or the arrow keys, to see the view at another time.
// Only the controls live here; sky-scene.ts draws what they ask for and leads back to the real time.
import type {Sky} from './sky-model';
type Scene=Readonly<{
 minute:()=>number;sky:()=>Pick<Sky,'sunrise'|'sunset'>;
 // The arc's box on the screen.
 arc:()=>DOMRect;begin:()=>void;move:(minute:number)=>void;finish:()=>void;
}>;
export type SunHandle=Readonly<{
 // Held at the end of the arc, time carries on into the night, or back into the day.
 running:()=>boolean;step:(seconds:number)=>void;release:()=>void;destroy:()=>void;
}>;
export const wrapDay=(minute:number)=>(minute%1440+1440)%1440;
const KEYS:Readonly<Record<string,number>>={ArrowRight:10,ArrowUp:10,ArrowLeft:-10,ArrowDown:-10,PageUp:60,PageDown:-60};
const EDGE_PX=12,RUN_MINUTES=95,MOUSE_SLACK=4,TOUCH_SLACK=8;
export function sunHandle(handle:HTMLElement,scene:Scene):SunHandle{
 let held:number|null=null,dragging=false,keys=false,startX=0,startY=0,startMinute=0,x=0,run=0;
 const down=(event:PointerEvent)=>{
  if(event.button!==0||held!==null)return;
  handle.setPointerCapture(event.pointerId);held=event.pointerId;dragging=false;run=0;x=startX=event.clientX;startY=event.clientY;handle.dataset.held='true';
 };
 const drag=(event:PointerEvent)=>{
  if(event.pointerId!==held)return;x=event.clientX;
  if(!dragging){
   // On touch, up and down scrolls the page, so only a clearly sideways move takes hold.
   const across=Math.abs(x-startX),touch=event.pointerType!=='mouse';
   if(across<(touch?TOUCH_SLACK:MOUSE_SLACK)||touch&&across<=Math.abs(event.clientY-startY))return;
   dragging=true;keys=false;startX=x;startMinute=scene.minute();scene.begin();
  }
  const box=scene.arc(),atRight=x>box.right-EDGE_PX,atLeft=x<box.left+EDGE_PX;
  if(run>0?atRight:run<0&&atLeft)return;
  const {sunrise,sunset}=scene.sky(),day=startMinute>=sunrise&&startMinute<sunset,from=day?sunrise:sunset,length=day?sunset-sunrise:1440-sunset+sunrise;
  const at=Math.min(length-1,Math.max(0,wrapDay(startMinute-from)+(x-startX)/box.width*length));
  run=atRight&&at/length>.8?1:atLeft&&at/length<.2?-1:0;scene.move(wrapDay(from+at));
 };
 // Letting go, a scroll taking over, Escape and the page being hidden all end here.
 const drop=(event:PointerEvent)=>{if(event.pointerId!==held)return;held=null;run=0;delete handle.dataset.held;if(dragging){dragging=false;scene.finish();}};
 const release=()=>{
  if(held!==null&&handle.hasPointerCapture(held))handle.releasePointerCapture(held);
  held=null;run=0;delete handle.dataset.held;if(dragging||keys){dragging=keys=false;scene.finish();}
 };
 const press=(event:KeyboardEvent)=>{
  if(event.altKey||event.ctrlKey||event.metaKey)return;
  if(event.key==='Escape'){if(dragging||keys){event.preventDefault();release();}return;}
  const by=KEYS[event.key];if(by===undefined||dragging)return;
  event.preventDefault();if(!keys){keys=true;scene.begin();}
  scene.move(wrapDay(Math.round((scene.minute()+by)/5)*5));
 };
 const leave=()=>{if(keys)release();};
 handle.addEventListener('pointerdown',down);handle.addEventListener('pointermove',drag);handle.addEventListener('lostpointercapture',drop);handle.addEventListener('keydown',press);handle.addEventListener('blur',leave);
 return Object.freeze({running:()=>run!==0,release,
  step(seconds:number){if(run===0)return;const minute=wrapDay(scene.minute()+run*RUN_MINUTES*seconds);startMinute=minute;startX=x;scene.move(minute);},
  destroy(){handle.removeEventListener('pointerdown',down);handle.removeEventListener('pointermove',drag);handle.removeEventListener('lostpointercapture',drop);handle.removeEventListener('keydown',press);handle.removeEventListener('blur',leave);}
 });
}
