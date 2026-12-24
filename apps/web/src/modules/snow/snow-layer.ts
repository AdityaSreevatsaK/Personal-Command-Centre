// Lays snow along the edges of the page, lets the pointer roll it up, and lets it settle again.
// One loop drives everything and stops when nothing is changing. Positions are read only when the
// page changes, never while something is moving, except once as a ball leaves its edge.
import {addHeap,clamp,createBank,edgeDrop,noise,paintHeap,seeded,TONES,type Bank,type Heap,type Tone} from './snow-drift';
import {ballAlpha,ballBox,dropBall,newBall,paintBall,stepBall,type Ball} from './snow-ball';
import {hasSteadyEdge,pointAbove,surfaceKind,surfacesIn,type SurfaceKind} from './snow-surfaces';
import './snow.css';
type Pile=Heap&{canvas:HTMLCanvasElement;context:CanvasRenderingContext2D;image:ImageData;above:number;tall:number};
type Rolling={ball:Ball;beat:number;scale:number;canvas:HTMLCanvasElement;context:CanvasRenderingContext2D};
// A ball that has left its edge no longer belongs to it. It falls from where the edge was, `x` and `y`.
type Falling=Rolling&{x:number;y:number};
type Ledge={
 host:HTMLElement;kind:SurfaceKind;box:HTMLDivElement;seed:number;x:number;y:number;width:number;height:number;
 bank:Bank;piles:Pile[];planned:boolean;settled:boolean;visible:boolean;stale:boolean;grownAt:number;waitUntil:number;span:number;travel:number;rolling:Rolling|null;
};
type Spot={x:number;y:number;width:number;height:number};
// `DIP` is how far a ball may hang below an edge when there is little room above it.
const ROOM=24,DIP=8,DAY=86400000;
// How many balls may fall at once, and how long in seconds a fall can last if the page is scrolled along with it.
const MOST_FALLING=4,LONGEST_FALL=3;
// The share of its speed a ball keeps when it bumps into the side of the page.
const BUMP=.25;
// Seconds for snow to build up: on arrival, on something that appears later, and where it was rolled away.
const ARRIVING=6.5,LATER=2,REFILL=24,ARRIVAL_MS=9000,REST_MS=3000;
// `most` is the radius a ball comes near only after a great deal of snow.
const LIMITS={header:{tall:[6,9.5],hang:1.4,most:16},card:{tall:[7,18],hang:3.8,most:46},button:{tall:[5,7.5],hang:2.2,most:13}} as const;
// Where something sits in the page, leaving out transforms: a risen card or an entrance animation does not move its place.
function spotOf(host:HTMLElement,root:HTMLElement):Spot|null{
 if(getComputedStyle(host).visibility!=='visible')return null;
 let x=0,y=0,at=host;
 while(at!==root){
  const parent:Element|null=at.offsetParent;if(!(parent instanceof HTMLElement))return null;
  x+=at.offsetLeft+parent.clientLeft;y+=at.offsetTop+parent.clientTop;at=parent;
 }
 return host.offsetWidth>0?{x,y,width:host.offsetWidth,height:host.offsetHeight}:null;
}
// Snow is soft, so painting finer than two dots per pixel would cost time and show nothing.
const sharpness=()=>clamp(window.devicePixelRatio||1,1,2);
export function startSnow(layer:HTMLElement,still:boolean):()=>void{
 const root=layer.closest<HTMLElement>('.pcc-workspace'),body=root?.querySelector<HTMLElement>('.ws-body');
 if(!root||!body)return()=>{};
 const ledges=new Map<HTMLElement,Ledge>(),passed=new WeakSet<HTMLElement>(),falls=new Set<Falling>(),began=performance.now(),random=seeded(Date.now()|0);
 // The arrangement changes from day to day.
 const choose=seeded(Math.floor(Date.now()/DAY)*7919);
 let frame=0,timer=0,scanTimer=0,restTimer=0,followFrame=0,last=0,grewAt=0,scale=1,tone:Tone=TONES.light,pageX=0,pageY=0,pageWidth=0,bottom=0,held:Ledge|null=null,pointer:{x:number;y:number;at:number}|null=null,press:{x:number;y:number}|null=null,rolled=false,outline:Spot|null=null;
 const readTone=()=>{tone=TONES[getComputedStyle(root).colorScheme.includes('dark')?'dark':'light'];};
 const readScale=()=>{scale=sharpness();};
 const readBottom=()=>{bottom=window.scrollY+window.innerHeight-pageY;};

 // ---- Painting
 const paintPile=(ledge:Ledge,pile:Pile,from:number=pile.from,to:number=pile.to)=>{
  const a=Math.max(from,pile.from),b=Math.min(to,pile.to);if(b<=a)return;
  paintHeap(pile.image,ledge.bank,pile.from,pile.above,scale,tone,a,b);
  const left=Math.max(0,Math.floor((a-pile.from)*scale));
  pile.context.putImageData(pile.image,0,0,left,0,Math.ceil((b-a)*scale)+1,pile.image.height);
 };
 const paintLedge=(ledge:Ledge)=>{if(!ledge.visible){ledge.stale=true;return;}ledge.stale=false;for(const pile of ledge.piles)paintPile(ledge,pile);};
 // Repaints the columns a ball has just cleared. A neighbour's slope lights a pixel, so a few more on each side.
 const paintTrack=(ledge:Ledge)=>{
  const {changed}=ledge.bank;if(changed.to<changed.from)return;
  for(const pile of ledge.piles)paintPile(ledge,pile,changed.from-3,changed.to+4);
  changed.from=Infinity;changed.to=-Infinity;
 };
 // A ball fades out as it nears a keyboard focus outline and is gone before it touches it.
 const besideOutline=({x,y}:{x:number;y:number},ball:Ball)=>{
  if(!outline)return 1;
  const across=Math.abs(x+ball.x-outline.x-outline.width/2)-outline.width/2,down=Math.abs(y+ball.y-outline.y-outline.height/2)-outline.height/2;
  const away=across>0||down>0?Math.hypot(Math.max(0,across),Math.max(0,down)):-Math.max(across,down);
  return clamp((away-ball.radius*1.1-6)/12,0,1);
 };
 const placeAt=({ball,canvas}:Rolling,x:number,y:number,alpha:number)=>{
  const half=ballBox(ball)/2;
  canvas.style.transform='translate('+(x+ball.x-half)+'px,'+(y+ball.y-half)+'px)';canvas.style.opacity=String(clamp(ballAlpha(ball),0,1)*alpha);
 };
 const placeBall=(ledge:Ledge,rolling:Rolling)=>placeAt(rolling,0,ROOM,besideOutline(ledge,rolling.ball));
 const paintRolling=(ledge:Ledge,rolling:Rolling)=>{paintBall(rolling.context,rolling.ball,rolling.scale,tone);placeBall(ledge,rolling);};
 // A ball is painted again and again and is always moving, so it gets fewer dots than the snow at rest.
 const ballScale=()=>Math.min(scale,1.5);
 function canvasOf(width:number,height:number,scale:number){
  // These are painted dot by dot, so they stay in ordinary memory instead of going to the graphics chip and back.
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);canvas.style.width=canvas.width/scale+'px';canvas.style.height=canvas.height/scale+'px';
  return context?{canvas,context}:null;
 }

 // ---- Placing
 const put=(ledge:Ledge)=>{ledge.box.style.transform='translate('+ledge.x+'px,'+(ledge.y-ROOM)+'px)';};
 function heapPlan(ledge:Ledge,next:()=>number):Heap[]{
  const {width,kind,bank}=ledge,inset=Math.max(4,bank.radius*.42),room=width-inset*2;
  if(kind==='button'){const long=Math.max(room*(.42+next()*.36),Math.min(room*.9,28)),from=inset+(room-long)*(next()<.5?next()*.2:1-next()*.2);return [{from,to:from+long}];}
  const count=width<340?1:kind==='header'?width<900?1:2:width<760?1+Math.round(next()):width<1100?2:3,shares=Array.from({length:count},()=>.55+next()),whole=shares.reduce((sum,share)=>sum+share,0),heaps:Heap[]=[];
  let start=inset;
  for(let i=0;i<count;i++){
   const slot=room*shares[i]!/whole,left=start;start+=slot;
   // Sometimes a slot is left bare, so no two edges look alike.
   if(count>1&&next()<.18&&(heaps.length>0||i<count-1))continue;
   const long=clamp(slot*(.2+next()*.5),52,kind==='header'?120:270),free=slot-long-18;
   const from=left+Math.max(0,free)*(next()<.4?(next()<.5?0:1):next());heaps.push({from,to:Math.min(width-inset,from+long)});
  }
  return heaps;
 }
 function heapState(ledge:Ledge,rect:DOMRect,heap:Heap,tall:number){
  const edge=ledge.kind==='header'?rect.bottom-1:rect.top;let state:'bare'|'taken'|'unknown'='bare';
  for(const t of [.04,.35,.65,.96])for(const up of [tall+3,tall*.4]){
   // Nothing lies above the top of the page, so it is not looked at there.
   const here=pointAbove(ledge.host,rect.left+heap.from+(heap.to-heap.from)*t,edge-Math.min(up,ledge.y-1),edge);
   if(here==='taken')return here;if(here==='unknown')state=here;
  }
  return state;
 }
 // Decides where the heaps go, once the edge is on screen and what lies above it can be seen.
 function plan(ledge:Ledge){
  const {host,kind,bank}=ledge,rect=host.getBoundingClientRect(),edge=kind==='header'?rect.bottom-1:rect.top;
  if(edge>window.innerHeight)return;
  const next=seeded(ledge.seed),limits=LIMITS[kind],heaps:(Heap&{tall:number})[]=[];
  for(const whole of heapPlan(ledge,next)){
   // The header's buttons are only a few pixels from the top of the page, and a heap must fit there.
   const tall=Math.min(limits.tall[0]+next()*(limits.tall[1]-limits.tall[0]),ledge.y-1);if(tall<3)continue;
   for(const size of [tall,tall*.62]){
    // A long low heap would read as a white border, so a lower one is also shorter.
    const spare=Math.max(0,whole.to-whole.from-size*15)/2,heap={from:whole.from+spare,to:whole.to-spare};
    const state=heapState(ledge,rect,heap,size);
    if(state==='unknown')return;
    if(state==='bare'){heaps.push({...heap,tall:size});break;}
   }
  }
  ledge.planned=true;
  for(const {tall,...heap} of heaps){
   const from=Math.round(heap.from),to=Math.round(heap.to),above=Math.ceil(tall)+3,drop=Math.max(edgeDrop(bank,from),edgeDrop(bank,to));
   const made=canvasOf(to-from,above+drop+limits.hang+7,scale);if(!made)continue;
   addHeap(bank,{from,to},tall,limits.hang,next);
   made.canvas.style.transform='translate('+from+'px,'+(ROOM-above)+'px)';ledge.box.append(made.canvas);
   ledge.piles.push({...made,from,to,above,tall,image:made.context.createImageData(made.canvas.width,made.canvas.height)});
  }
  if(still||ledge.settled)bank.now.set(bank.full);
  const now=performance.now(),arriving=now-began<ARRIVAL_MS;
  ledge.grownAt=now;ledge.span=arriving?ARRIVING:LATER;ledge.waitUntil=now+(arriving?next()*1800:next()*200);
  paintLedge(ledge);wake();
 }
 function clear(ledge:Ledge){for(const pile of ledge.piles)pile.canvas.remove();ledge.rolling?.canvas.remove();ledge.rolling=null;if(held===ledge)held=null;ledge.piles=[];ledge.planned=false;}
 function reshape(ledge:Ledge,{width,height}:Spot){
  ledge.settled=ledge.settled||ledge.planned;clear(ledge);ledge.width=width;ledge.height=height;
  ledge.bank=createBank(width,radiusOf(ledge.host,ledge.kind,width,height),ledge.seed%997);ledge.box.style.width=width+'px';
 }
 const radiusOf=(host:HTMLElement,kind:SurfaceKind,width:number,height:number)=>kind==='header'?0:Math.min(parseFloat(getComputedStyle(host).borderTopLeftRadius)||0,width/2,height/2);
 const edgeOf=(spot:Spot,kind:SurfaceKind)=>kind==='header'?spot.y+spot.height-1:spot.y;
 function drop(ledge:Ledge){clear(ledge);seen.unobserve(ledge.box);sizes.unobserve(ledge.host);ledge.box.remove();ledges.delete(ledge.host);}
 // Follows cards that moved or changed height. Reads everything first, then writes.
 function follow(){
  const spots=[...ledges.values()].map(ledge=>[ledge,spotOf(ledge.host,root!)] as const),place=layer.getBoundingClientRect();
  pageX=place.left+window.scrollX;pageY=place.top+window.scrollY;pageWidth=place.width;readBottom();
  for(const [ledge,spot] of spots){
   ledge.box.hidden=!spot;if(!spot){ledge.box.style.translate='';continue;}
   const y=edgeOf(spot,ledge.kind);
   if(spot.x!==ledge.x||y!==ledge.y){ledge.x=spot.x;ledge.y=y;put(ledge);}
   if(spot.width!==ledge.width){for(const pile of ledge.piles)pile.canvas.hidden=pile.to>spot.width;later();}
  }
 }

 // ---- Finding surfaces
 function wanted(host:HTMLElement,kind:SurfaceKind,spot:Spot,taken:readonly Readonly<{kind:SurfaceKind;x:number;y:number;width:number}>[]){
  // The header and its menu button are on every page, so they always join in.
  if(host.closest('.ws-toolbar'))return true;
  const y=edgeOf(spot,kind),lucky=choose()<(kind==='button'?.75:spot.width>900?1:.7);
  if(!lucky)return false;
  return !taken.some(other=>{
   if(other.kind==='header')return false;
   const apart=Math.max(other.x-spot.x-spot.width,spot.x-other.x-other.width,0),down=Math.abs(other.y-y);
   // Edges at almost the same height would look like one striped shelf, and snowy buttons should be rare.
   return kind==='button'?down<(other.kind==='button'?170:34)&&apart<(other.kind==='button'?230:1):down<34&&apart<1;
  });
 }
 function scan(){
  scanTimer=0;
  // A page left by clicking a risen card never sends the card back down.
  for(const element of lifts.keys())if(!(element instanceof HTMLElement)||element.offsetWidth===0)lifts.delete(element);
  if(sharpness()!==scale){readScale();for(const ledge of ledges.values())reshape(ledge,ledge);}
  const fresh:{host:HTMLElement;kind:SurfaceKind;spot:Spot;radius:number}[]=[],taken=[...ledges.values()].map(({kind,x,y,width})=>({kind,x,y,width}));
  for(const host of surfacesIn(root!)){
   if(passed.has(host)||ledges.has(host)||host.offsetWidth===0)continue;
   const kind=surfaceKind(host),spot=kind&&spotOf(host,root!);
   passed.add(host);
   if(!kind||!spot||!wanted(host,kind,spot,taken)||!hasSteadyEdge(host,root!,kind))continue;
   taken.push({kind,x:spot.x,y:edgeOf(spot,kind),width:spot.width});fresh.push({host,kind,spot,radius:radiusOf(host,kind,spot.width,spot.height)});
  }
  const resized:(readonly [Ledge,Spot])[]=[],crowded:Ledge[]=[];
  for(const ledge of ledges.values()){
   if(!ledge.host.isConnected||ledge.host.closest('[class*=danger],[class*=error],[aria-invalid=true],[role=alert]')){drop(ledge);passed.delete(ledge.host);continue;}
   const spot=spotOf(ledge.host,root!);if(!spot)continue;
   if(spot.width!==ledge.width)resized.push([ledge,spot]);
   else if(ledge.visible&&ledge.piles.length){const rect=ledge.host.getBoundingClientRect();if(ledge.piles.some(pile=>heapState(ledge,rect,pile,pile.tall)==='taken'))crowded.push(ledge);}
  }
  for(const [ledge,spot] of resized)reshape(ledge,spot);
  for(const ledge of crowded)reshape(ledge,ledge);
  for(const {host,kind,spot,radius} of fresh){
   const box=document.createElement('div'),seed=Math.floor(choose()*1e9);box.className='pcc-snow-ledge';box.style.width=spot.width+'px';box.style.height=ROOM+8+'px';
   const ledge:Ledge={host,kind,box,seed,x:spot.x,y:edgeOf(spot,kind),width:spot.width,height:spot.height,bank:createBank(spot.width,radius,seed%997),piles:[],planned:false,settled:false,visible:false,stale:false,grownAt:0,waitUntil:0,span:ARRIVING,travel:0,rolling:null};
   put(ledge);layer.append(box);ledges.set(host,ledge);seen.observe(box);sizes.observe(host);
  }
  follow();planSeen();giveWay();
 }
 const planSeen=()=>{for(const ledge of ledges.values())if(ledge.visible&&!ledge.planned)plan(ledge);};
 // Not while the tab is hidden: `shown` asks again.
 const later=()=>{window.clearTimeout(scanTimer);if(!document.hidden)scanTimer=window.setTimeout(scan,180);};
 // An edge can come into view before the space above it does. It gets another look when scrolling pauses.
 const scrolled=()=>{readBottom();window.clearTimeout(restTimer);for(const ledge of ledges.values())if(ledge.visible&&!ledge.planned){restTimer=window.setTimeout(planSeen,120);return;}};
 const byBox=(box:Element)=>[...ledges.values()].find(ledge=>ledge.box===box);
 const seen=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   const ledge=byBox(target);if(!ledge)continue;
   ledge.visible=isIntersecting;
   if(isIntersecting&&!ledge.planned)plan(ledge);else if(isIntersecting&&ledge.stale)paintLedge(ledge);
  }
  wake();
 },{threshold:[0,.9]});
 // Runs before the next paint, so snow stays on a card while the card grows or is pushed down.
 const sizes=new ResizeObserver(()=>{follow();later();});

 // ---- The loop
 // Adds a little snow to one ledge. Time spent off screen counts, so it catches up when seen again.
 function grow(ledge:Ledge,now:number){
  const passedTime=(now-ledge.grownAt)/1000;ledge.grownAt=now;
  if(now<ledge.waitUntil)return;
  const {full,now:high,seed}=ledge.bank;
  for(const pile of ledge.piles){
   let changed=false;
   for(let x=pile.from;x<pile.to;x++){
    const goal=full[x]!,here=high[x]!;if(here>=goal)continue;
    high[x]=Math.min(goal,here+(goal+1)*passedTime/ledge.span*(.55+noise(x*.07+seed,19)));changed=true;
   }
   if(changed)paintPile(ledge,pile);
  }
 }
 const unfinished=({bank,piles}:Ledge)=>piles.some(pile=>{for(let x=pile.from;x<pile.to;x++)if(bank.now[x]!<bank.full[x]!)return true;return false;});
 // Hands a ball over from its edge to the page, just where it is seen: a risen card holds its snow a little higher.
 function letGo(ledge:Ledge,rolling:Rolling){
  const fall:Falling={...rolling,x:ledge.x,y:ledge.y+(parseFloat(getComputedStyle(ledge.box).translate.split(' ')[1]??'0')||0)};
  ledge.rolling=null;falls.add(fall);placeAt(fall,fall.x,fall.y,besideOutline(fall,fall.ball));layer.append(fall.canvas);
  // The oldest is nearly down. It melts, so that a flurry of balls stays smooth.
  if(falls.size>MOST_FALLING)for(const {ball} of falls)if(ball.state==='falling'){ball.state='tipping';ball.age=0;break;}
 }
 // Moves a falling ball. It is gone once it is below the window, or has met a focus outline.
 function dropOn(fall:Falling,dt:number){
  const {ball}=fall,before=ball.x,alive=dropBall(ball,dt),side=Math.sign(ball.speed),wall=(side>0?pageWidth-ball.radius:ball.radius)-fall.x;
  // Cards reach nearly to the side of the page, where a quick ball would be out of sight at once. It bumps softly and falls on.
  if((ball.x-wall)*side>0){ball.x=side>0?Math.max(before,wall):Math.min(before,wall);ball.speed*=-BUMP;ball.spin*=-BUMP;}
  const alpha=besideOutline(fall,ball);
  if(!alive||!alpha||ball.age>LONGEST_FALL||fall.y+ball.y-ball.radius*1.2>bottom){fall.canvas.remove();falls.delete(fall);return;}
  fall.beat=1-fall.beat;if(!fall.beat)paintBall(fall.context,ball,fall.scale,tone);
  placeAt(fall,fall.x,fall.y,alpha);
 }
 function step(now:number){
  frame=0;const dt=clamp((now-last)/1000,.001,.05);last=now;let oldest:Ledge|null=null;
  for(const fall of falls)dropOn(fall,dt);
  let moving=falls.size>0;
  for(const ledge of ledges.values()){
   const {rolling}=ledge;
   if(rolling){
    const {ball}=rolling;
    if(!ledge.visible||!stepBall(ball,ledge.bank,dt,random)){paintTrack(ledge);rolling.canvas.remove();ledge.rolling=null;if(held===ledge)held=null;}
    else{
     if(ball.state!=='held'&&held===ledge)held=null;
     if(ball.state==='held'||ball.state==='free'){ledge.grownAt=now;ledge.waitUntil=now+REST_MS;ledge.span=REFILL;}
     // The ball moves on every frame, but it and its track are painted on alternate ones, which halves the work.
     rolling.beat=1-rolling.beat;
     if(rolling.beat){paintTrack(ledge);placeBall(ledge,rolling);}else paintRolling(ledge,rolling);
     if(ball.state==='falling'){paintTrack(ledge);letGo(ledge,rolling);}
     // Always ends: a ball that has stopped, even under a resting pointer, soon melts, and a falling one leaves the window.
     moving=true;
    }
   }
   if(ledge.visible&&!ledge.rolling&&ledge.piles.length&&unfinished(ledge)&&(!oldest||ledge.grownAt<oldest.grownAt))oldest=ledge;
  }
  // Settling is slow, so one edge is brought up to date at a time, and seldom while a ball needs the frame.
  if(oldest&&now-grewAt>=(moving?220:40)){grewAt=now;grow(oldest,now);}
  if(moving)frame=requestAnimationFrame(step);
  else if(oldest&&!timer){const span=oldest.span;timer=window.setTimeout(()=>{timer=0;wake();},span===REFILL?160:45);}
 }
 function wake(){
  if(frame||still||document.hidden)return;
  window.clearTimeout(timer);timer=0;last=performance.now();frame=requestAnimationFrame(step);
 }

 // ---- The pointer. Listened to passively on the document: snow itself never receives an event.
 function roll(ledge:Ledge,at:number,side:number){
  // The header's buttons are close to the top of the page, and a ball must fit there without reaching their labels.
  const room=ledge.y-1,most=Math.max(1.5,Math.min(LIMITS[ledge.kind].most,(room+DIP)/2.1)),ball=newBall(at,side,most,room,ledge.seed%83+random()*20,ledge.kind==='card');
  const box=ballBox(ball),dots=ballScale(),made=canvasOf(box,box,dots);if(!made)return null;
  if(held)release();
  ledge.rolling?.canvas.remove();made.canvas.style.willChange='transform,opacity';ledge.box.append(made.canvas);
  ledge.rolling={...made,scale:dots,beat:0,ball};ledge.travel=0;paintRolling(ledge,ledge.rolling);wake();
  return ball;
 }
 function release(){const ball=held?.rolling?.ball;if(ball?.state==='held')ball.state='free';held=null;wake();}
 function track(event:PointerEvent){
  const x=event.pageX-pageX,y=event.pageY-pageY,now=event.timeStamp,from=pointer&&now-pointer.at<150?pointer:{x,y,at:now},dx=x-from.x;pointer={x,y,at:now};
  if(held){
   const ball=held.rolling?.ball,up=y-held.y;
   if(!ball||ball.state!=='held'||up<-Math.max(34,ball.radius*2+12)||up>22)release();
   else{ball.pushed=x-held.x;if(Math.abs(dx)>=1)ball.side+=(Math.sign(dx)-ball.side)*Math.min(1,Math.abs(dx)/9);wake();return;}
  }
  for(const ledge of ledges.values()){
   if(!ledge.visible||!ledge.piles.length||ledge.rolling?.ball.state==='held'||ledge.box.dataset['away']==='true')continue;
   const top=ledge.y-LIMITS[ledge.kind].tall[1]-5,bottom=ledge.y+9;
   if(Math.max(from.y,y)<top||Math.min(from.y,y)>bottom||Math.max(from.x,x)<ledge.x||Math.min(from.x,x)>ledge.x+ledge.width){ledge.travel=0;continue;}
   // Only the part of the movement that crossed the snow counts, so a fast sweep is caught between two events.
   const dy=y-from.y,enter=dy===0?0:clamp(((dy>0?top:bottom)-from.y)/dy,0,1),leave=dy===0?1:clamp(((dy>0?bottom:top)-from.y)/dy,0,1);
   const a=from.x+dx*enter-ledge.x,b=from.x+dx*leave-ledge.x,side=Math.sign(b-a);
   ledge.travel+=Math.abs(b-a);if(!side||ledge.travel<5)continue;
   for(let at=Math.round(clamp(a,0,ledge.width-1)),end=clamp(b,0,ledge.width-1);side>0?at<=end:at>=end;at+=side){
    if(ledge.bank.now[at]!<1.8)continue;
    const ball=roll(ledge,at,side);if(ball){ball.pushed=x-ledge.x;held=ledge;rolled=true;if(y<top-20||y>bottom+12)release();}
    return;
   }
  }
 }
 const down=(event:PointerEvent)=>{pointer=null;rolled=false;press=event.pointerType==='touch'?{x:event.pageX,y:event.pageY}:null;track(event);};
 // A tap on a heap sends a ball off along the longer side of the edge.
 const up=(event:PointerEvent)=>{
  if(event.pointerType!=='touch')return;
  if(press&&!rolled&&Math.hypot(event.pageX-press.x,event.pageY-press.y)<8)for(const ledge of ledges.values()){
   const at=Math.round(event.pageX-pageX-ledge.x),y=event.pageY-pageY-ledge.y;
   if(!ledge.visible||ledge.rolling||y<-18||y>12||at<0||at>=ledge.width||ledge.bank.now[at]!<1.8)continue;
   const side=at<ledge.width/2?1:-1,ball=roll(ledge,at,side);if(ball){ball.state='free';ball.speed=side*260;}
   break;
  }
  press=null;pointer=null;release();
 };
 const leave=()=>{press=null;pointer=null;release();};

 // ---- What else the page does
 // Rises with a card or button that lifts under the pointer: same distance, same timing.
 const lifts=new Map<Element,number>();
 function lifted(event:TransitionEvent){
  const target=event.target;if(event.propertyName!=='translate'||event.pseudoElement||!(target instanceof Element)||layer.contains(target))return;
  const carried=[...ledges.values()].filter(ledge=>target.contains(ledge.host));if(!carried.length)return;
  const run=target.getAnimations().find(animation=>animation instanceof CSSTransition&&animation.transitionProperty==='translate'),effect=run?.effect;
  const to=effect instanceof KeyframeEffect?effect.getKeyframes().at(-1)?.['translate']:null,rise=typeof to==='string'?parseFloat(to.split(' ')[1]??'0')||0:0;
  if(rise)lifts.set(target,rise);else lifts.delete(target);
  for(const ledge of carried){let total=0;for(const [element,by] of lifts)if(element.contains(ledge.host))total+=by;ledge.box.style.translate='0 '+total+'px';}
 }
 // Snow gives way to a focus outline: on the focused control's own edge and wherever the outline reaches.
 function giveWay(){
  outline=null;for(const ledge of ledges.values())delete ledge.box.dataset['away'];
  const target=document.activeElement;if(!(target instanceof HTMLElement)||!target.matches(':focus-visible')||target.closest('dialog'))return;
  const rect=target.getBoundingClientRect(),left=rect.left+window.scrollX-pageX-9,right=left+rect.width+18,top=rect.top+window.scrollY-pageY-9,bottom=top+rect.height+18,field=target.matches('input,select,textarea,main');
  outline={x:left+9,y:top+9,width:rect.width,height:rect.height};
  for(const ledge of ledges.values()){
   const {x,y,width}=ledge,clear=x>right||x+width<left||y+8<top||y-16>bottom,within=x>left+18&&x+width<right-18&&y-16>top+18&&y+8<bottom-18;
   if(!field&&ledge.host.contains(target)||!clear&&!within)ledge.box.dataset['away']='true';
  }
 }
 const shown=()=>{if(document.hidden){cancelAnimationFrame(frame);window.clearTimeout(timer);frame=timer=0;}else{wake();later();}};
 // A change can move a card without resizing anything that is watched, so snow follows before the next paint.
 const changes=new MutationObserver(()=>{followFrame||=requestAnimationFrame(()=>{followFrame=0;follow();});later();}),theme=new MutationObserver(()=>{const before=tone;readTone();if(tone!==before)for(const ledge of ledges.values())paintLedge(ledge);later();});
 const passive={passive:true} as const,off=new AbortController(),{signal}=off;
 readTone();readScale();
 changes.observe(body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','disabled','aria-invalid','aria-busy','open']});
 theme.observe(root,{attributes:true,attributeFilter:['data-theme','data-density']});
 sizes.observe(body);
 window.addEventListener('resize',later,{signal});document.addEventListener('focusin',giveWay,{signal});document.addEventListener('focusout',giveWay,{signal});
 window.addEventListener('scroll',scrolled,{passive:true,signal});document.addEventListener('visibilitychange',shown,{signal});
 // A dialog that covered the page hid what lies above each edge.
 document.addEventListener('close',later,{capture:true,signal});
 if(!still){
  document.addEventListener('pointermove',track,{...passive,signal});document.addEventListener('pointerdown',down,{...passive,signal});
  document.addEventListener('pointerup',up,{...passive,signal});document.addEventListener('pointercancel',leave,{...passive,signal});
  document.documentElement.addEventListener('pointerleave',leave,{...passive,signal});
  document.addEventListener('transitionrun',lifted,{signal});
 }
 later();
 return()=>{off.abort();changes.disconnect();theme.disconnect();sizes.disconnect();seen.disconnect();cancelAnimationFrame(frame);window.clearTimeout(timer);window.clearTimeout(scanTimer);window.clearTimeout(restTimer);cancelAnimationFrame(followFrame);layer.replaceChildren();ledges.clear();falls.clear();};
}
