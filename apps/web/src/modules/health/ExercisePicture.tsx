// The picture of an exercise: one frame, or a start and an end position that take turns. Without a picture
// it is a calm drawing. Pictures live in memory only, and leaving the Workouts page forgets them, also while the
// page itself is kept and only hidden.
import React,{createContext,useContext,useEffect,useRef,useState,useSyncExternalStore,type ReactNode} from 'react';
import type {ExercisePictures as Found,PictureFrame as Frame,PicturesClient} from './workout-pictures';
import './workouts.css';
import './workouts-look.css';
import './workouts-choice.css';
import './workout-mode.css';
const Source=createContext<Readonly<{source:PicturesClient|null;profileId:string;active:boolean}>>({source:null,profileId:'',active:false}),NONE:Found={phase:'none'},still=()=>()=>{};
// Stands once around the Workouts page.
export function Pictures({source,profileId,active,children}:{source:PicturesClient;profileId:string;active:boolean;children:ReactNode}){
 useEffect(()=>active?()=>source.release():undefined,[source,profileId,active]);
 return <Source.Provider value={{source,profileId,active}}>{children}</Source.Provider>;
}
const TURN_MS=2600,calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
type Props={exerciseId:string|null;name:string;size:'tile'|'stage'|'row';className?:string};
export function ExercisePicture({exerciseId,name,size,className=''}:Props){
 const {source,profileId}=useContext(Source),box=useRef<HTMLSpanElement>(null),found=useSyncExternalStore(source?.subscribe??still,()=>source&&exerciseId?source.of(profileId,exerciseId):NONE),{phase}=found;
 // Read once it is near the screen, so a long list does not read everything at once.
 useEffect(()=>{
  if(!source||!exerciseId||phase!=='loading')return;
  const watch=new IntersectionObserver(seen=>{if(!seen.some(({isIntersecting})=>isIntersecting))return;watch.disconnect();source.open(profileId,exerciseId);},{rootMargin:'200px'});
  watch.observe(box.current!);return()=>watch.disconnect();
 },[source,profileId,exerciseId,phase]);
 return <span ref={box} className={'wk-pic '+className} data-size={size} data-phase={phase}>{phase==='ready'?<Frames key={exerciseId} frames={found.phase==='ready'?found.frames:[]} name={name} size={size}/>:phase!=='loading'&&<Drawing name={name}/>}
  {phase==='failed'&&size==='stage'&&<button type="button" className="wk-chip wk-pic-turn" onClick={()=>source!.open(profileId,exerciseId!)}>Load the picture</button>}</span>;
}
function Frames({frames,name,size}:{frames:readonly Frame[];name:string;size:Props['size']}){
 const stage=size==='stage',[at,setAt]=useState(0),[held,setHeld]=useState(calm),turns=stage&&frames.length>1,frame=frames[at]??frames[0]!;
 useEffect(()=>{if(!turns||held)return;const timer=setInterval(()=>setAt(now=>(now+1)%frames.length),TURN_MS);return()=>clearInterval(timer);},[turns,held,frames.length]);
 // A moving picture cannot be stopped, so for people who want no movement it waits for a press.
 if(frame.animated&&held)return <><Drawing name={name}/>{stage&&<button type="button" className="wk-chip wk-pic-turn" onClick={()=>setHeld(false)}>Show it moving</button>}</>;
 return <>{(stage?frames:[frame]).map((one,i)=><Photo key={i} frame={one} shown={!stage||one===frame} named={stage}/>)}
  {turns&&<button type="button" className="wk-pic-turn wk-pic-dots" aria-label={'Show the '+(at?'first':'second')+' picture'} onClick={()=>{setHeld(true);setAt((at+1)%frames.length);}}><span>{frames.map((_,i)=><i key={i} data-on={i===at||undefined}/>)}</span></button>}</>;
}
// Reads the pictures of what comes next, also when they could not be read before.
export function PictureAhead({exerciseId}:{exerciseId:string}){
 const {source,profileId,active}=useContext(Source);
 useEffect(()=>{if(active)source?.open(profileId,exerciseId);},[source,profileId,active,exerciseId]);
 return null;
}
type Kind='photo'|'drawing';
// What was seen of a frame before, so that it is shown at once the next time. It goes when the frame is forgotten.
const KINDS=new WeakMap<Frame,Kind>();
function Photo({frame,shown,named}:{frame:Frame;shown:boolean;named:boolean}){
 const {src,width,height,alt}=frame,[kind,setKind]=useState(()=>KINDS.get(frame));
 return <span className="wk-photo" data-kind={kind} data-shown={shown&&kind!==undefined||undefined} aria-hidden={shown?undefined:true}><img src={src} width={width} height={height} alt={named?alt:''} draggable={false} onLoad={event=>{const seen=KINDS.get(frame)??(isDrawing(event.currentTarget)?'drawing':'photo');KINDS.set(frame,seen);setKind(seen);}}/></span>;
}
// A drawing on white paper is shown whole. A photograph fills its place.
function isDrawing(image:HTMLImageElement):boolean{
 const side=12,canvas=document.createElement('canvas');canvas.width=canvas.height=side;
 const draw=canvas.getContext('2d',{willReadFrequently:true});if(!draw)return false;
 draw.drawImage(image,0,0,side,side);const {data}=draw.getImageData(0,0,side,side);let edge=0,light=0;
 for(let i=0;i<side*side;i++){const x=i%side,y=Math.floor(i/side);if(x&&y&&x<side-1&&y<side-1)continue;edge++;if(data[i*4+3]!<30||Math.min(data[i*4]!,data[i*4+1]!,data[i*4+2]!)>225)light++;}
 return light>edge*.8;
}
// Drawn here for this app. The movements of the neck and shoulders have their own, everything else a figure.
const NECK=/neck|chin|head|shoulder/i,DRAWN:readonly (readonly [RegExp,string])[]=[
 [/tuck/i,'M50 78V60M32 86q18-14 36 0M50 60a17 19 0 1 1 1 0M74 40H60m6-6-7 6 7 6'],
 [/turn|rotat|look/i,'M50 78V60M32 86q18-14 36 0M50 60a17 19 0 1 1 1 0M28 24q22-18 44 0m-2-9 3 10-10 1'],
 [/tilt|bend|side/i,'M50 80 54 62M32 86q18-14 36 0M57 61a17 19 14 1 1 1 0M80 26q8 14 3 28m-6-6 5 8 7-6'],
 [/roll|shrug|circle/i,'M50 74V58M50 57a15 17 0 1 1 1 0M26 88q2-16 24-16t24 16M14 68a10 10 0 1 1 8 9m-1-7v8h8M86 68a10 10 0 1 0-8 9m1-7v8h-8']
],FIGURE='M50 30a9.5 9.5 0 1 1 .1 0M50 36v25M50 42 34 53l-7-9M50 42l16 11 7-9M50 61 39 75l1 15M50 61l11 14-1 15';
const Drawing=({name}:{name:string})=><svg className="wk-drawn" aria-hidden="true" viewBox="0 0 100 100"><path d={(NECK.test(name)&&DRAWN.find(([word])=>word.test(name))?.[1])||FIGURE}/></svg>;
