// The movement from one screen of a running workout to the next. The new screen is complete at once, with every
// control in its place, so a press never waits for it. Only pictures and names move, and a copy of the old
// screen, which nothing can press, goes away above them.
import React,{Component,type RefObject} from 'react';
// `screen` is "item …" for an exercise, "timer" for a rest or a plain timer, and else any name. `at` is the
// exercise that is shown, or that comes next, and only grows on the way through a workout.
type Props=Readonly<{page:RefObject<HTMLElement|null>;screen:string;at:number}>;
type Old=Readonly<{copy:HTMLElement;box:DOMRect;next:DOMRect|null}>;
const SLIDE:KeyframeAnimationOptions={duration:340,easing:'cubic-bezier(.32,.72,0,1)'},GROW={...SLIDE,duration:420},SOFT:KeyframeAnimationOptions={duration:180,easing:'ease-out'},WIDEST=640;
const isItem=({screen}:Props)=>screen.startsWith('item '),still=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const PICTURE='.wk-stage :is(.wk-photo[data-shown],.wk-drawn)',WORDS='.wk-name>span,.wk-body>.wk-then',CONTROLS='.wk-marks,.wk-amounts,.wk-body>:is(.wk-ring,.wk-dots,.wk-two)';
export class Moves extends Component<Props>{
 private moving:Animation[]=[];
 private over:(()=>void)|null=null;
 private layer:HTMLElement|null=null;
 // The last moment at which the old screen is still there.
 override getSnapshotBeforeUpdate(before:Props):Old|null{
  const screen=this.props.page.current?.querySelector<HTMLElement>('.wk-screen');
  if(before.screen===this.props.screen||!screen)return null;
  this.stop();if(document.hidden)return null;
  const grows=before.screen==='timer'&&isItem(this.props)&&before.at===this.props.at,copy=screen.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.wk-signs,.wk-foot,[role=status]').forEach(part=>part.remove());
  return {copy,box:screen.getBoundingClientRect(),next:grows?screen.querySelector('.wk-next .wk-pic')?.getBoundingClientRect()??null:null};
 }
 override componentDidUpdate(before:Props,_:unknown,old:Old|null){
  const page=this.props.page.current;if(!old||!page)return;
  // Where the page stands from now on, because places are measured below.
  window.scrollTo(0,0);
  const layer=this.lay(page,old),{at}=this.props,way=at<before.at?-1:1,width=Math.min(old.box.width,WIDEST);
  const move=(what:Element|null|undefined,frames:Keyframe[],how:KeyframeAnimationOptions)=>{if(what)this.moving.push(what.animate(frames,how));};
  const all=(what:string,frames:Keyframe[],how:KeyframeAnimationOptions)=>page.querySelectorAll(what).forEach(part=>move(part,frames,how));
  const gone=(frames:Keyframe[],how:KeyframeAnimationOptions)=>{const last=layer.animate(frames,{...how,fill:'forwards'});last.onfinish=()=>layer.remove();this.moving.push(last);};
  if(still()){gone([{opacity:1},{opacity:0}],SOFT);return;}
  if(isItem(before)&&at!==before.at){
   gone([{transform:'none'},{transform:'translateX('+-way*width+'px)',opacity:isItem(this.props)?1:0}],SLIDE);
   if(isItem(this.props))all(PICTURE+','+WORDS,[{transform:'translateX('+way*width+'px)'},{transform:'none'}],SLIDE);
  }else gone([{opacity:1},{opacity:0}],SOFT);
  all(isItem(this.props)?CONTROLS:'.wk-rest-page>*,.wk-screen-in>*,.wk-end>*',[{opacity:0},{opacity:1}],SLIDE);
  all('.wk-rest-page>:is(h2,.wk-ring)',[{transform:'scale(.94)'},{transform:'none'}],SLIDE);
  if(before.screen==='timer'&&isItem(this.props)){
   all(WORDS,[{transform:'translateY(14px)',opacity:0},{transform:'none',opacity:1}],SLIDE);
   const picture=page.querySelector<HTMLElement>(PICTURE);
   if(old.next?.width&&picture)this.grow(page.querySelector<HTMLElement>('.wk-stage')!,picture,old.next,move);
  }
 }
 // From the small picture of what comes next to the large one. It starts as the same cut-out of the picture.
 private grow(stage:HTMLElement,picture:HTMLElement,from:DOMRect,move:(what:Element|null,frames:Keyframe[],how:KeyframeAnimationOptions)=>void){
  const to=picture.getBoundingClientRect(),drawn=picture.matches('.wk-drawn'),size=drawn?Math.min(from.width,from.height)/Math.min(to.width,to.height):Math.max(from.width/to.width,from.height/to.height);
  const seen={width:from.width/size,height:from.height/size},left=(to.width-seen.width)/2,top=(to.height-seen.height)*(drawn?.5:.28);
  const small:Keyframe={transformOrigin:'0 0',transform:`translate(${from.x-to.x-left*size}px,${from.y-to.y-top*size}px) scale(${size})`},large:Keyframe={transformOrigin:'0 0',transform:'none'};
  stage.dataset.grows='';this.over=()=>{delete stage.dataset.grows;};
  const frames:Keyframe[]=drawn?[small,large]:[{...small,clipPath:`inset(${top}px ${to.width-left-seen.width}px ${to.height-top-seen.height}px ${left}px round ${17/size}px)`},{...large,clipPath:'inset(0 0 0 0 round 0)'}];
  move(picture,frames,GROW);
  this.moving.at(-1)!.onfinish=()=>this.settle();
  // The shade over a photograph goes along with it.
  move(stage.querySelector('.wk-veil'),drawn?[{opacity:0},{opacity:1}]:[{...frames[0],opacity:0},{...frames[1],opacity:1}],GROW);
 }
 // A layer of its own beside the page, so that no style of the page looks at what is in it.
 private lay(page:HTMLElement,{copy,box}:Old):HTMLElement{
  const layer=document.createElement('div');layer.className='wk-live wk-look wk-past';layer.inert=true;layer.ariaHidden='true';
  Object.assign(layer.style,{top:box.top+'px',left:box.left+'px',width:box.width+'px',height:box.height+'px'});
  layer.append(copy);page.after(layer);this.layer=layer;return layer;
 }
 private settle(){this.over?.();this.over=null;}
 private stop(){for(const one of this.moving)one.cancel();this.moving=[];this.layer?.remove();this.layer=null;this.settle();}
 override componentWillUnmount(){this.stop();}
 override render(){return null;}
}
