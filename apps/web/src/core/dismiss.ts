// Shared dismissal for non-modal popovers: a click or tap outside, Escape, or focus
// moving elsewhere (which covers opening another picker from the keyboard).
export type DismissReason='escape'|'outside';
export type Surface=Readonly<{contains(node:Node):boolean}>|null;
export function watchDismiss(doc:Pick<Document,'addEventListener'|'removeEventListener'>,isOpen:()=>boolean,surfaces:()=>readonly Surface[],close:(reason:DismissReason)=>void):()=>void{
 // Where the pointer interaction in progress began, if there is one.
 let press:'inside'|'outside'|null=null;
 const inside=(event:Event)=>surfaces().some(surface=>surface!==null&&event.target!==null&&surface.contains(event.target as Node));
 const leave=(event:Event)=>{if(isOpen()&&!inside(event))close('outside');};
 const handlers:Readonly<Record<string,(event:Event)=>void>>={
  pointerdown:event=>{press=inside(event)?'inside':'outside';},
  // A scroll that starts outside is not a tap.
  pointercancel:()=>{press=null;},
  // Closing on click, not on press, keeps the layout still until the tapped control has
  // had its click. A drag that starts inside, such as selecting text, keeps it open.
  click:event=>{if(press!=='inside')leave(event);press=null;},
  focusin:event=>{if(press===null)leave(event);},
  keydown:event=>{
   press=null;
   if((event as KeyboardEvent).key==='Escape'&&isOpen()){event.preventDefault();close('escape');}
  }
 };
 const entries=Object.entries(handlers);
 for(const [type,handler] of entries)doc.addEventListener(type,handler,true);
 return ()=>{for(const [type,handler] of entries)doc.removeEventListener(type,handler,true);};
}
