// Lays snow along the edges of the page, lets the pointer roll it up, and lets it settle again.
// One loop drives everything and stops when nothing is changing. Positions are read only when the
// page changes, never while something is moving, except once as a ball stops or leaves its edge.
import {addHeap,clamp,createBank,edgeDrop,noise,paintHeap,seeded,TONES,type Bank,type Heap,type Tone} from './snow-drift';
import {ballAlpha,ballBox,breakUp,dropBall,melt,meltSoon,newBall,onEdge,paintBall,paintBurst,seat,stepBall,stepBurst,type Ball,type Burst} from './snow-ball';
import {hasSteadyEdge,hidesContent,pointAbove,surfaceKind,surfacesIn,type SurfaceKind} from './snow-surfaces';
import './snow.css';
type Pile=Heap&{canvas:HTMLCanvasElement;context:CanvasRenderingContext2D;image:ImageData;above:number;tall:number};
type Rolling={ball:Ball;beat:number;scale:number;canvas:HTMLCanvasElement;context:CanvasRenderingContext2D};
// A ball that has left its edge no longer belongs to it. It falls from where the edge was, `x` and `y`.
type Falling=Rolling&{x:number;y:number};
type Breaking={burst:Burst;scale:number;canvas:HTMLCanvasElement;context:CanvasRenderingContext2D};
// Where balls have broken: on an edge, or in the air, where there is no snow to land on.
type Place={x:number;y:number;bank?:Bank;breaking:Set<Breaking>};
type Ledge={
 host:HTMLElement;kind:SurfaceKind;box:HTMLDivElement;seed:number;x:number;y:number;width:number;height:number;
 bank:Bank;piles:Pile[];planned:boolean;settled:boolean;visible:boolean;stale:boolean;grownAt:number;waitUntil:number;span:number;travel:number;
 // `goal` is how high the snow may grow back beside the balls resting here, `wide` how wide the edge is while it is being resized.
 goal:Float32Array;wide:number;balls:Set<Rolling>;breaking:Set<Breaking>;
};
type Spot={x:number;y:number;width:number;height:number};
// `DIP` is how far a ball may hang below an edge when there is little room above it.
const ROOM=24,DIP=8,DAY=86400000;
// How many balls may fall at once, and how long in seconds a fall can last if the page is scrolled along with it.
const MOST_FALLING=4,LONGEST_FALL=3;
// How many balls may rest on one edge and on the page before the oldest melts, and the smallest that stays, by radius.
const MOST_ON_EDGE=4,MOST_RESTING=10,LEAST=4;
// How far the pointer moves on, in pixels, before it picks up snow again after two balls have broken.
const AFTER_BREAK=140;
// How close behind a ball, in pixels beyond its width, the pointer comes to push it and picks up no snow of its own.
// A finger pushes only from close by, so behind that it picks up snow, or it would do nothing there.
const BEHIND=45,BEHIND_FINGER=12;
// The speed a tap or a finger gives a ball. A browser soon takes a moving finger for scrolling, so a ball is sent off
// from a little further away than the pointer has to come.
const TAPPED=260,FINGER=30;
// The share of its speed a ball keeps when it bumps into the side of the page.
const BUMP=.25;
// It may break there instead: never at `GENTLE` pixels a second or less, always at `HARD`, and about every second time at the
// 600 of a brisk roll. A ball leaves an edge with 900 at most, and a bump leaves it too slow to break afterwards.
const GENTLE=250,HARD=950;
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
 // Every page is a section of the main area, and only the one that is open is shown.
 const openPage=()=>body.querySelector('.ws-main>section:not([hidden])');
 const ledges=new Map<HTMLElement,Ledge>(),passed=new WeakSet<HTMLElement>(),falls=new Set<Falling>(),resting=new Map<Rolling,Ledge>(),began=performance.now(),random=seeded(Date.now()|0);
 // Balls that broke on the side of the page. They belong to no edge, so they are placed on the page itself.
 const air:Place={x:0,y:0,breaking:new Set()};
 // The arrangement changes from day to day.
 const choose=seeded(Math.floor(Date.now()/DAY)*7919);
 let frame=0,timer=0,scanTimer=0,restTimer=0,followFrame=0,last=0,grewAt=0,scale=1,tone:Tone=TONES.light,pageX=0,pageY=0,pageWidth=0,bottom=0,held:{ledge:Ledge;rolling:Rolling}|null=null,pointer:{x:number;y:number;at:number}|null=null,press:{x:number;y:number;high:number;sideways:boolean}|null=null,swiping=false,rolled=false,outline:Spot|null=null,page=openPage();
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
 const paintLedge=(ledge:Ledge)=>{if(!ledge.visible){ledge.stale=true;return;}ledge.stale=false;for(const pile of ledge.piles)paintPile(ledge,pile);for(const rolling of ledge.balls)paintRolling(ledge,rolling);};
 // Repaints the columns a ball has just cleared. A neighbour's slope lights a pixel, so a few more on each side.
 const paintTrack=(ledge:Ledge)=>{
  const {changed}=ledge.bank;if(changed.to<changed.from)return;
  for(const pile of ledge.piles)paintPile(ledge,pile,changed.from-3,changed.to+4);
  changed.from=Infinity;changed.to=-Infinity;
 };
 // A ball fades out as it nears a keyboard focus outline and is gone before it touches it.
 const besideOutline=({x,y}:{x:number;y:number},ball:Pick<Ball,'x'|'y'|'radius'>)=>{
  if(!outline)return 1;
  const across=Math.abs(x+ball.x-outline.x-outline.width/2)-outline.width/2,down=Math.abs(y+ball.y-outline.y-outline.height/2)-outline.height/2;
  const away=across>0||down>0?Math.hypot(Math.max(0,across),Math.max(0,down)):-Math.max(across,down);
  return clamp((away-ball.radius*1.1-6)/12,0,1);
 };
 const placeAt=({ball,canvas}:Rolling,x:number,y:number,alpha:number)=>{
  const half=ballBox(ball)/2;
  canvas.style.transform='translate('+(x+ball.x-half)+'px,'+(y+ball.y-half)+'px)';canvas.style.opacity=String(clamp(ballAlpha(ball),0,1)*alpha);
 };
 const placeBall=(ledge:Ledge,rolling:Rolling)=>placeAt(rolling,rolling.ball.x*(ledge.wide/ledge.width-1),ROOM,besideOutline(ledge,rolling.ball));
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
   made.canvas.style.transform='translate('+from+'px,'+(ROOM-above)+'px)';ledge.box.insertBefore(made.canvas,[...ledge.balls][0]?.canvas??null);
   ledge.piles.push({...made,from,to,above,tall,image:made.context.createImageData(made.canvas.width,made.canvas.height)});
  }
  fit(ledge);if(still||ledge.settled)bank.now.set(ledge.goal);
  const now=performance.now(),arriving=now-began<ARRIVAL_MS;
  ledge.grownAt=now;ledge.span=arriving?ARRIVING:LATER;ledge.waitUntil=now+(arriving?next()*1800:next()*200);
  paintLedge(ledge);wake();
 }
 function clear(ledge:Ledge){for(const pile of ledge.piles)pile.canvas.remove();ledge.piles=[];ledge.planned=false;}
 function reshape(ledge:Ledge,{width,height}:Spot){
  ledge.settled=ledge.settled||ledge.planned;clear(ledge);
  const part=width/ledge.width;ledge.width=ledge.wide=width;ledge.height=height;ledge.goal=new Float32Array(width);
  ledge.bank=createBank(width,radiusOf(ledge.host,ledge.kind,width,height),ledge.seed%997);ledge.box.style.width=width+'px';
  // Its balls stay with it, each at the same part of its length.
  for(const rolling of ledge.balls){rolling.ball.x*=part;seat(rolling.ball,ledge.bank);placeBall(ledge,rolling);}
  // A narrower edge can bring two together where they lie, so one of them melts.
  const lying=[...ledge.balls].map(({ball})=>ball).filter(({state})=>state==='resting');
  lying.forEach((ball,i)=>{if(lying.slice(i+1).some(other=>overlap(ball,other)))melt(ball);});
 }
 const radiusOf=(host:HTMLElement,kind:SurfaceKind,width:number,height:number)=>kind==='header'?0:Math.min(parseFloat(getComputedStyle(host).borderTopLeftRadius)||0,width/2,height/2);
 const edgeOf=(spot:Spot,kind:SurfaceKind)=>kind==='header'?spot.y+spot.height-1:spot.y;
 function drop(ledge:Ledge){for(const rolling of ledge.balls)takeAway(ledge,rolling);clear(ledge);seen.unobserve(ledge.box);sizes.unobserve(ledge.host);ledge.box.remove();ledges.delete(ledge.host);}
 // Follows cards that moved or changed height. Reads everything first, then writes.
 function follow(){
  const spots=[...ledges.values()].map(ledge=>[ledge,spotOf(ledge.host,root!)] as const),place=layer.getBoundingClientRect();
  pageX=place.left+window.scrollX;pageY=place.top+window.scrollY;pageWidth=place.width;readBottom();
  for(const [ledge,spot] of spots){
   ledge.box.hidden=!spot;if(!spot){ledge.box.style.translate='';continue;}
   const y=edgeOf(spot,ledge.kind);
   if(spot.x!==ledge.x||y!==ledge.y){ledge.x=spot.x;ledge.y=y;put(ledge);}
   if(spot.width!==ledge.width){for(const pile of ledge.piles)pile.canvas.hidden=pile.to>spot.width;later();}
   if(spot.width!==ledge.wide){ledge.wide=spot.width;for(const rolling of ledge.balls)placeBall(ledge,rolling);}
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
   const ledge:Ledge={host,kind,box,seed,x:spot.x,y:edgeOf(spot,kind),width:spot.width,height:spot.height,bank:createBank(spot.width,radius,seed%997),piles:[],planned:false,settled:false,visible:false,stale:false,grownAt:0,waitUntil:0,span:ARRIVING,travel:0,goal:new Float32Array(spot.width),wide:spot.width,balls:new Set(),breaking:new Set()};
   put(ledge);layer.append(box);ledges.set(host,ledge);seen.observe(box);sizes.observe(host);
  }
  follow();planSeen();giveWay();
  // The header is on every page, but a ball left on it belongs to the page it was made on. Another tab, list or day of
  // the same page has its own address too, and leaves the balls where they are.
  const before=page;page=openPage();
  for(const [rolling,ledge] of resting)if(page!==before)melt(rolling.ball);else if(hides(ledge,rolling))meltSoon(rolling.ball);
  tidy();
 }
 const planSeen=()=>{for(const ledge of ledges.values())if(ledge.visible&&!ledge.planned)plan(ledge);};
 // Not while the tab is hidden: `shown` asks again.
 const later=()=>{window.clearTimeout(scanTimer);if(!document.hidden)scanTimer=window.setTimeout(scan,180);};
 // Scrolling moves the page under the pointer, so where it was no longer counts.
 // An edge can come into view before the space above it does. It gets another look when scrolling pauses.
 const scrolled=()=>{pointer=null;readBottom();window.clearTimeout(restTimer);for(const ledge of ledges.values())if(ledge.visible&&!ledge.planned){restTimer=window.setTimeout(planSeen,120);return;}};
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
  const {goal:full,bank:{now:high,seed}}=ledge;
  for(const pile of ledge.piles){
   let changed=false;
   for(let x=pile.from;x<pile.to;x++){
    const goal=full[x]!,here=high[x]!;if(here>=goal)continue;
    high[x]=Math.min(goal,here+(goal+1)*passedTime/ledge.span*(.55+noise(x*.07+seed,19)));changed=true;
   }
   if(changed)paintPile(ledge,pile);
  }
 }
 const unfinished=({bank,goal,piles}:Ledge)=>piles.some(pile=>{for(let x=pile.from;x<pile.to;x++)if(bank.now[x]!<goal[x]!)return true;return false;});

 // ---- Balls that rest, and balls that meet
 // Snow grows back up to the underside of a resting ball, never under or over it.
 function fit(ledge:Ledge){
  const {goal,bank,balls}=ledge;goal.set(bank.full);
  for(const {ball:{x:at,radius,state}} of balls)if(state==='resting')for(let x=Math.max(0,Math.ceil(at-radius)),end=Math.min(bank.width-1,at+radius);x<=end;x++)goal[x]=Math.min(goal[x]!,radius-Math.sqrt(Math.max(0,radius*radius-(x-at)**2)));
  ledge.grownAt=performance.now();ledge.waitUntil=ledge.grownAt+REST_MS;ledge.span=REFILL;
 }
 // Whether a ball may not stay: it covers something, or its edge is no longer shown.
 const hides=(ledge:Ledge,{ball}:Rolling)=>{const box=ledge.box.getBoundingClientRect();return ledge.box.hidden||hidesContent(body!,ledge.host,box.left+ball.x,box.top+ROOM+ball.y,ball.radius);};
 // Lets go of the balls that no longer rest. They are pushed, melting or gone.
 function tidy(){for(const [rolling,ledge] of resting)if(rolling.ball.state!=='resting'){resting.delete(rolling);fit(ledge);wake();}}
 function takeAway(ledge:Ledge,rolling:Rolling){rolling.canvas.remove();ledge.balls.delete(rolling);resting.delete(rolling);if(held?.rolling===rolling)held=null;}
 function stay(ledge:Ledge,rolling:Rolling){
  if(rolling.ball.radius<LEAST||hides(ledge,rolling)){meltSoon(rolling.ball);return;}
  resting.set(rolling,ledge);fit(ledge);
  const here=[...resting].filter(([,other])=>other===ledge);
  if(here.length>MOST_ON_EDGE)melt(here[0]![0].ball);else if(resting.size>MOST_RESTING)melt([...resting.keys()][0]!.ball);
  tidy();
 }
 const overlap=(a:Ball,b:Ball)=>Math.hypot(a.x-b.x,a.y-b.y)<(a.radius+b.radius)*.96;
 const met=(ledge:Ledge,rolling:Rolling,before:number)=>{const {ball}=rolling;for(const other of ledge.balls){const {x}=other.ball;if(other!==rolling&&onEdge(other.ball)&&((before-x)*(ball.x-x)<0||overlap(ball,other.ball)))return other;}return null;};
 function smash(ledge:Ledge,a:Rolling,b:Rolling){
  const burst=breakUp(a,b,tone,random);
  takeAway(ledge,a);takeAway(ledge,b);fit(ledge);ledge.travel=-AFTER_BREAK;scatter(ledge,burst,ledge.box,ROOM);
 }
 function smashOnSide(fall:Falling){
  const {ball}=fall;ball.x+=fall.x;ball.y+=fall.y;
  const burst=breakUp(fall,null,tone,random);fall.canvas.remove();falls.delete(fall);scatter(air,burst,layer,0);
 }
 function scatter(place:Place,burst:Burst,into:HTMLElement,down:number){
  const dots=ballScale(),made=canvasOf(burst.width,burst.height,dots);if(!made)return;
  made.canvas.style.transform='translate('+burst.x+'px,'+(down+burst.y)+'px)';into.append(made.canvas);
  // Painted at once, or there would be a frame with neither the balls nor their pieces.
  const breaking={...made,burst,scale:dots};place.breaking.add(breaking);shatter(place,breaking,0);
 }
 // Hands a ball over from its edge to the page, just where it is seen: a risen card holds its snow a little higher.
 function letGo(ledge:Ledge,rolling:Rolling){
  const fall:Falling={...rolling,x:ledge.x,y:ledge.y+(parseFloat(getComputedStyle(ledge.box).translate.split(' ')[1]??'0')||0)};
  ledge.balls.delete(rolling);falls.add(fall);placeAt(fall,fall.x,fall.y,besideOutline(fall,fall.ball));layer.append(fall.canvas);
  // The oldest is nearly down. It melts, so that a flurry of balls stays smooth.
  if(falls.size>MOST_FALLING)for(const {ball} of falls)if(ball.state==='falling'){melt(ball);break;}
 }
 // The first ball on an edge that a falling one touches on the way it has just come, and how far along that is, from 0 to 1.
 function struck({ball,x:left,y:top}:Falling,fromX:number,fromY:number){
  const dx=ball.x-fromX,dy=ball.y-fromY,far=dx*dx+dy*dy;let first:{ledge:Ledge;other:Rolling;at:number}|null=null;
  for(const ledge of ledges.values())if(ledge.visible&&!ledge.box.hidden)for(const other of ledge.balls)if(onEdge(other.ball)){
   const x=left+fromX-ledge.x-other.ball.x,y=top+fromY-ledge.y-other.ball.y,gap=x*x+y*y-(ball.radius+other.ball.radius)**2,nearer=-x*dx-y*dy,reach=nearer*nearer-far*gap;
   const at=gap<=0?0:nearer>0&&reach>=0?(nearer-Math.sqrt(reach))/far:Infinity;
   if(at<=1&&(!first||at<first.at))first={ledge,other,at};
  }
  return first;
 }
 // Moves a falling ball. It is gone once it is below the window, or has met a focus outline.
 function dropOn(fall:Falling,dt:number){
  const {ball}=fall,before=ball.x,height=ball.y,alive=dropBall(ball,dt),side=Math.sign(ball.speed),wall=(side>0?pageWidth-ball.radius:ball.radius)-fall.x;
  // Cards reach nearly to the side of the page, where a quick ball would be out of sight at once. The faster it
  // comes, the likelier it breaks there. Otherwise, and beside a focus outline, it bumps softly and falls on.
  if((ball.x-wall)*side>0){
   ball.x=side>0?Math.max(before,wall):Math.min(before,wall);
   if(random()<(Math.abs(ball.speed)-GENTLE)/(HARD-GENTLE)&&besideOutline(fall,ball)===1){smashOnSide(fall);return;}
   ball.speed*=-BUMP;ball.spin*=-BUMP;
  }
  // A ball lying further down may be in the way. They break where they touch, however far the step went on.
  const hit=alive?struck(fall,before,height):null;
  if(hit){
   const {ledge,other,at}=hit,x=before+(ball.x-before)*at,y=height+(ball.y-height)*at;
   if(besideOutline(fall,{x,y,radius:ball.radius})===1){ball.x=x+fall.x-ledge.x;ball.y=y+fall.y-ledge.y;falls.delete(fall);smash(ledge,fall,other);return;}
  }
  const alpha=besideOutline(fall,ball);
  if(!alive||!alpha||ball.age>LONGEST_FALL||fall.y+ball.y-ball.radius*1.2>bottom){fall.canvas.remove();falls.delete(fall);return;}
  fall.beat=1-fall.beat;if(!fall.beat)paintBall(fall.context,ball,fall.scale,tone);
  placeAt(fall,fall.x,fall.y,alpha);
 }
 function shatter(place:Place,breaking:Breaking,dt:number){
  const {burst,canvas,context}=breaking,shown=({x,y,size}:Readonly<{x:number;y:number;size:number}>)=>besideOutline(place,{x,y,radius:size});
  if(!stepBurst(burst,place.bank,dt)){canvas.remove();place.breaking.delete(breaking);return;}
  // A piece that has met a focus outline is gone for good, or it would show again inside the control.
  burst.pieces=burst.pieces.filter(piece=>shown(piece)>0);paintBurst(context,burst,breaking.scale,shown);
 }
 function rollOn(ledge:Ledge,rolling:Rolling,dt:number,now:number){
  const {ball}=rolling,before=ball.x,fading=ball.state==='melting',alive=stepBall(ball,ledge.bank,dt,random);
  if(held?.rolling===rolling&&ball.state!=='held')held=null;
  if(!alive){paintTrack(ledge);takeAway(ledge,rolling);return;}
  if(ball.state!=='melting'){ledge.grownAt=now;ledge.waitUntil=now+REST_MS;ledge.span=REFILL;}
  // One that has just reached the end of a button melts there, but may have come up against another on its way.
  const other=fading?null:met(ledge,rolling,before);
  if(other){
   // A quick ball may already be past the other one. They break where they touched.
   const near=(ball.radius+other.ball.radius)*.9,side=Math.sign(other.ball.x-before);if(side)ball.x=other.ball.x-side*Math.max(near,(other.ball.x-ball.x)*side);
   paintTrack(ledge);smash(ledge,rolling,other);return;}
  if(ball.state==='resting')stay(ledge,rolling);
  // The ball moves on every frame, but it and its track are painted on alternate ones, which halves the work.
  rolling.beat=1-rolling.beat;
  if(ball.state==='resting'){paintTrack(ledge);paintRolling(ledge,rolling);}
  else if(rolling.beat){paintTrack(ledge);placeBall(ledge,rolling);}else paintRolling(ledge,rolling);
  if(ball.state==='falling'){paintTrack(ledge);letGo(ledge,rolling);}
 }
 function step(now:number){
  frame=0;const dt=clamp((now-last)/1000,.001,.05);last=now;let oldest:Ledge|null=null;
  for(const fall of falls)dropOn(fall,dt);
  let moving=falls.size+air.breaking.size>0;
  for(const piece of air.breaking)shatter(air,piece,dt);
  for(const ledge of ledges.values()){
   let busy=ledge.breaking.size>0;
   for(const piece of ledge.breaking)shatter(ledge,piece,dt);
   // Always ends: a ball that has stopped rests or melts, and a falling one leaves the window.
   for(const rolling of ledge.balls)if(rolling.ball.state!=='resting'){busy=true;rollOn(ledge,rolling,dt,now);}
   moving||=busy;
   if(ledge.visible&&!busy&&ledge.piles.length&&unfinished(ledge)&&(!oldest||ledge.grownAt<oldest.grownAt))oldest=ledge;
  }
  // Settling is slow, so one edge is brought up to date at a time, and seldom while a ball needs the frame.
  if(oldest&&now-grewAt>=(moving?220:40)){grewAt=now;grow(oldest,now);}
  // A ball that had to go may have asked for the next step already.
  if(moving)frame||=requestAnimationFrame(step);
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
  made.canvas.style.willChange='transform,opacity';ledge.box.append(made.canvas);
  const rolling={...made,scale:dots,beat:0,ball};ledge.balls.add(rolling);ledge.travel=0;paintRolling(ledge,rolling);wake();
  return rolling;
 }
 function release(){const ball=held?.rolling.ball;if(ball?.state==='held')ball.state='free';held=null;wake();}
 function track(event:Readonly<{pageX:number;pageY:number}>,now:number,finger:boolean){
  const x=event.pageX-pageX,y=event.pageY-pageY,start=pointer??{x,y},from=pointer&&now-pointer.at<150?pointer:{x,y},dx=x-from.x;pointer={x,y,at:now};
  if(held){
   const {ledge,rolling:{ball}}=held,up=y-ledge.y;
   if(up<-Math.max(34,ball.radius*2+12)||up>22)release();
   else{ball.pushed=x-ledge.x;if(Math.abs(dx)>=1)ball.side+=(Math.sign(dx)-ball.side)*Math.min(1,Math.abs(dx)/9);wake();}
   return;
  }
  // After a pause the pointer gathers snow afresh, but it still comes up against a ball from where it had stopped.
  for(const ledge of ledges.values())if(ledge.visible&&ledge.box.dataset['away']!=='true'&&(gathers(ledge,from,x,y,finger)||catches(ledge,start,x,y,finger)))return;
 }
 // Starts a ball where the pointer crosses snow.
 function gathers(ledge:Ledge,from:{x:number;y:number},x:number,y:number,finger:boolean){
  if(!ledge.piles.length)return false;
  const dx=x-from.x,dy=y-from.y,top=ledge.y-LIMITS[ledge.kind].tall[1]-5,bottom=ledge.y+9;
  if(Math.max(from.y,y)<top||Math.min(from.y,y)>bottom||Math.max(from.x,x)<ledge.x||Math.min(from.x,x)>ledge.x+ledge.width){ledge.travel=0;return false;}
  // Only the part of the movement that crossed the snow counts, so a fast sweep is caught between two events.
  const enter=dy===0?0:clamp(((dy>0?top:bottom)-from.y)/dy,0,1),leave=dy===0?1:clamp(((dy>0?bottom:top)-from.y)/dy,0,1);
  const a=from.x+dx*enter-ledge.x,b=from.x+dx*leave-ledge.x,side=Math.sign(b-a);
  ledge.travel+=Math.abs(b-a);if(!side||ledge.travel<5)return false;
  for(let at=Math.round(clamp(a,0,ledge.width-1)),end=clamp(b,0,ledge.width-1);side>0?at<=end:at>=end;at+=side){
   // Close behind a ball the pointer is there to push it, not to make another.
   for(const {ball} of ledge.balls){const ahead=(ball.x-at)*side;if(onEdge(ball)&&ahead>-ball.radius&&ahead<ball.radius*2+(finger?BEHIND_FINGER:BEHIND))return false;}
   if(ledge.bank.now[at]!<1.8)continue;
   const rolling=roll(ledge,at,side);if(rolling){rolling.ball.pushed=x-ledge.x;held={ledge,rolling};rolled=true;if(y<top-20||y>bottom+12)release();}
   return true;
  }
  return false;
 }
 // Takes hold of a ball that the pointer comes up against from behind.
 function catches(ledge:Ledge,from:{x:number;y:number},x:number,y:number,finger:boolean){
  const dx=x-from.x,dy=y-from.y,side=Math.sign(dx);if(!side||Math.abs(dx)<Math.abs(dy)*.5)return false;
  for(const rolling of ledge.balls){
   const {ball}=rolling,back=ledge.x+ball.x-side*(ball.radius*.8+1+(finger?FINGER:0)),height=from.y+dy*clamp((back-from.x)/dx,0,1)-ledge.y;
   if(!onEdge(ball)||(x-back)*side<=0||(from.x-ledge.x-ball.x)*side>ball.radius*(finger?1:-.3)||height<ball.y-ball.radius-4||height>9)continue;
   rolled=true;
   if(finger){push(ledge,rolling,'free',side);ball.speed=side*TAPPED;}
   else{push(ledge,rolling,'held',side);ball.pushed=x-ledge.x;held={ledge,rolling};}
   return true;
  }
  return false;
 }
 // Sets a ball that lies on its edge in motion again.
 function push(ledge:Ledge,rolling:Rolling,state:'held'|'free',side:number){const {ball}=rolling;ball.state=state;ball.side=side;ball.age=1;ball.idle=0;ledge.travel=0;tidy();wake();}
 const move=(event:PointerEvent)=>{const finger=event.pointerType==='touch';if(finger&&press)press.sideways=sideways(press,event);track(event,event.timeStamp,finger);};
 const down=(event:PointerEvent)=>{
  pointer=null;rolled=swiping=false;press=event.pointerType==='touch'?{x:event.pageX,y:event.pageY,high:event.clientY,sideways:true}:null;
  // A finger that comes down again means to pick up snow, also where two balls have just broken.
  if(press)for(const ledge of ledges.values())ledge.travel=Math.max(0,ledge.travel);
  move(event);
 };
 // A tap on a heap sends a ball off along the longer side of the edge.
 const up=(event:PointerEvent)=>{
  if(event.pointerType!=='touch')return;
  if(press&&!rolled&&Math.hypot(event.pageX-press.x,event.pageY-press.y)<8)for(const ledge of ledges.values()){
   const x=event.pageX-pageX-ledge.x,at=Math.round(x),y=event.pageY-pageY-ledge.y;if(!ledge.visible)continue;
   // A tap on a ball sends it away from the finger.
   const lying=[...ledge.balls].find(({ball})=>onEdge(ball)&&Math.hypot(x-ball.x,y-ball.y)<ball.radius+6);
   if(!lying&&(y<-18||y>12||at<0||at>=ledge.width||ledge.bank.now[at]!<1.8))continue;
   const side=(lying?x<lying.ball.x:at<ledge.width/2)?1:-1,rolling=lying??roll(ledge,at,side);if(rolling){push(ledge,rolling,'free',side);rolling.ball.speed=side*TAPPED;}
   break;
  }
  press=null;pointer=null;release();
 };
 const leave=()=>{press=null;pointer=null;swiping=false;release();};
 // A browser takes any moving finger for scrolling after some 15 pixels, also sideways where nothing scrolls, and then sends
 // no more pointer events. Touch events go on, so a sideways swipe is followed with those and rolls a ball as a mouse does.
 // They are only listened to, never held up, and a finger that scrolls up or down lets go at once.
 const sideways=(from:Readonly<{x:number;high:number}>,to:Readonly<{pageX:number;clientY:number}>)=>Math.abs(to.pageX-from.x)>=Math.abs(to.clientY-from.high);
 const cancelled=()=>{if(press?.sideways)swiping=true;else leave();};
 const swipe=(event:TouchEvent)=>{
  if(!swiping)return;
  const touch=event.touches[0];if(!press||!touch||event.touches.length>1||!sideways(press,touch)){leave();return;}
  track(touch,event.timeStamp,false);
 };
 const swiped=()=>{if(swiping)leave();};
 // This also comes after a finger's `pointercancel`, when a swipe goes on.
 const pointerLeft=(event:PointerEvent)=>{if(event.pointerType!=='touch')leave();};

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
  markOutline();for(const [rolling,ledge] of resting)placeBall(ledge,rolling);
 }
 function markOutline(){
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
  document.addEventListener('pointermove',move,{...passive,signal});document.addEventListener('pointerdown',down,{...passive,signal});
  document.addEventListener('pointerup',up,{...passive,signal});document.addEventListener('pointercancel',cancelled,{...passive,signal});
  document.addEventListener('touchmove',swipe,{...passive,signal});document.addEventListener('touchend',swiped,{...passive,signal});document.addEventListener('touchcancel',swiped,{...passive,signal});
  document.documentElement.addEventListener('pointerleave',pointerLeft,{...passive,signal});
  document.addEventListener('transitionrun',lifted,{signal});
 }
 later();
 return()=>{off.abort();changes.disconnect();theme.disconnect();sizes.disconnect();seen.disconnect();cancelAnimationFrame(frame);window.clearTimeout(timer);window.clearTimeout(scanTimer);window.clearTimeout(restTimer);cancelAnimationFrame(followFrame);layer.replaceChildren();ledges.clear();falls.clear();air.breaking.clear();resting.clear();};
}
