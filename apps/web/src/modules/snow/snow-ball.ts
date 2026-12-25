// A snowball pushed along an edge by the pointer. Lengths in CSS pixels, time in seconds.
import {clamp,noise,type Bank,type Tone,edgeDrop,slump,touch} from './snow-drift';
// The square a ball is drawn in, with room for its lumps and the crumbs it throws off.
export const ballBox=({most}:Ball)=>Math.ceil(most*2.2+20);
export type Crumb={x:number;y:number;vx:number;vy:number;size:number;age:number};
export type Ball={
 x:number;y:number;speed:number;fall:number;spin:number;hang:number;radius:number;mass:number;turn:number;
 state:'held'|'free'|'resting'|'falling'|'melting';age:number;idle:number;pushed:number;side:number;readonly most:number;readonly room:number;readonly seed:number;readonly drops:boolean;crumbs:Crumb[];
};
const START=2.4,PACKED=.8,CRUMB_LIFE=.45,MELT_LIFE=.3;
// Seconds without moving before a ball counts as left where it is, and how much longer one lasts that may not stay there.
const PAUSE=.25,WAIT=.8;
// How strongly a ball falls, the slowest it leaves an edge and the fastest it flies.
const GRAVITY=1700,NUDGE=26,FASTEST=900;
// `room` is how far above the edge the ball may reach.
export const newBall=(x:number,side:number,most:number,room:number,seed:number,drops:boolean):Ball=>({x,y:0,speed:side*40,fall:0,spin:0,hang:0,radius:Math.min(START,most),mass:START*START,turn:0,state:'held',age:0,idle:0,pushed:x,side,most,room,seed,drops,crumbs:[]});
// Whether a ball lies on its edge, where it can be pushed or run into. A melting one still does until its wait is over.
export const onEdge=({state,age}:Ball)=>state==='held'||state==='free'||state==='resting'||state==='melting'&&age<0;
export function melt(ball:Ball,wait=0){ball.state='melting';ball.age=-wait;ball.fall=ball.speed=ball.spin=0;}
export const meltSoon=(ball:Ball)=>melt(ball,WAIT);
// Where there is too little room a ball sits a little lower, in front of the edge.
export const seat=(ball:Ball,bank:Bank)=>{ball.y=Math.max(edgeDrop(bank,clamp(ball.x,0,bank.width))-ball.radius+.8,ball.radius*1.1-ball.room);};
// Takes the snow the ball has just rolled over, all but a few thin traces, and packs it on.
function gather(ball:Ball,bank:Bank,before:number){
 const {now}=bank,ahead=ball.side*ball.radius*.35,a=Math.max(0,Math.floor(Math.min(before,ball.x)+Math.min(0,ahead))),b=Math.min(bank.width-1,Math.ceil(Math.max(before,ball.x)+Math.max(0,ahead)));
 let taken=0;
 for(let x=a;x<=b;x++){const film=Math.max(0,noise(x*.23+bank.seed,11)*2.4-1.35),here=now[x]!;if(here>film){taken+=here-film;now[x]=film;touch(bank,x);}}
 if(taken<=0)return 0;
 ball.mass+=taken*PACKED/Math.PI*2;
 slump(bank,a-22,b+22);
 return taken;
}
function age(ball:Ball,dt:number){
 ball.age+=dt;
 for(const crumb of ball.crumbs){crumb.age+=dt;crumb.vy+=620*dt;crumb.x+=crumb.vx*dt;crumb.y+=crumb.vy*dt;}
 // They are gone before they reach the text or icon under the edge, and never fly out of the ball's square.
 ball.crumbs=ball.crumbs.filter(crumb=>crumb.age<CRUMB_LIFE&&crumb.y<6&&crumb.y>-ball.most*2);
}
// Moves on a ball that no longer rolls. Returns false once it has melted; a falling one goes on until the layer ends it.
export function dropBall(ball:Ball,dt:number):boolean{
 age(ball,dt);
 if(ball.state==='falling'){
  // The edge lets go little by little while the ball moves clear of it. A slow ball tips and picks up turn meanwhile;
  // a quick one is past that at once and flies.
  ball.hang=Math.min(1,ball.hang+(Math.abs(ball.speed)+ball.fall)*dt/(ball.radius*.6));
  ball.spin+=Math.sign(ball.speed)*ball.hang*(1-ball.hang)*GRAVITY*.7/ball.radius*dt;
  ball.fall+=GRAVITY*ball.hang*dt;
 }else if(ball.age>0)ball.fall+=100*dt;
 ball.x+=ball.speed*dt;ball.y+=ball.fall*dt;ball.turn+=(ball.spin||ball.speed/ball.radius)*dt;
 return ball.state==='falling'||ball.age<MELT_LIFE;
}
// Moves the ball on by `dt`. Returns false once it has gone.
export function stepBall(ball:Ball,bank:Bank,dt:number,random:()=>number):boolean{
 if(ball.state==='falling'||ball.state==='melting')return dropBall(ball,dt);
 age(ball,dt);
 const before=ball.x,height=ball.y;
 if(ball.state==='held'){
  // The pointer pushes from behind, so the ball runs just ahead of it, past the end too. Critically damped: no wobble.
  const goal=ball.pushed+ball.side*(ball.radius*.8+1);
  for(let left=dt;left>0;left-=.004){const t=Math.min(left,.004);ball.speed+=(420*(goal-ball.x)-41*ball.speed)*t;ball.speed=clamp(ball.speed,-1900,1900);ball.x+=ball.speed*t;}
 }else{
  ball.speed-=Math.sign(ball.speed)*Math.min(Math.abs(ball.speed),(120+Math.abs(ball.speed)*1.1)*dt);ball.x+=ball.speed*dt;
 }
 ball.idle=Math.abs(ball.speed)<14?ball.idle+dt:0;
 ball.turn+=(ball.x-before)/ball.radius;
 const taken=gather(ball,bank,before),wanted=ball.most*Math.tanh(Math.sqrt(ball.mass)/ball.most);
 ball.radius+=(wanted-ball.radius)*Math.min(1,dt*16);
 seat(ball,bank);
 if(taken>1.5&&ball.crumbs.length<9&&random()<.5)ball.crumbs.push({x:ball.x-Math.sign(ball.speed)*ball.radius*.8,y:ball.y+ball.radius*.3,vx:-ball.speed*.08+(random()-.5)*50,vy:-30-random()*75,size:.6+random()*.9,age:0});
 // Past the straight part of the edge there is nothing left to roll on. A ball leaves a card with the speed it has.
 // On a button it crumbles where it is, because the next control's label is right beside.
 const corner=bank.radius,rim=corner*.32,out=ball.x<bank.width/2?-1:1,left=out<0?ball.x:bank.width-ball.x,away=Math.max(0,ball.speed*out);
 // Too quick to follow the curve of the corner down, so it goes straight on from the top of it.
 const flies=left<corner&&away*away>GRAVITY*corner;
 if(!ball.drops&&left<rim){ball.x=clamp(ball.x,rim,bank.width-rim);melt(ball);}
 else if(ball.drops&&(flies||left<rim)){
  if(flies)ball.y=height;
  // At the rim the curve is almost as steep as it is wide.
  ball.state='falling';ball.age=0;ball.fall=flies||!corner?0:away*.93;ball.speed=out*Math.min(Math.hypot(away,NUDGE),FASTEST);ball.spin=ball.speed/ball.radius;
 }
 else if(ball.idle>PAUSE&&!ball.crumbs.length){ball.state='resting';ball.speed=0;}
 return true;
}
export const ballAlpha=(ball:Ball)=>ball.state==='falling'?1:ball.state==='melting'?1-ball.age/MELT_LIFE:Math.min(1,ball.age/.05);
// A lumpy sphere. The light stays put while the lumps and the seam of the rolled-up layer turn.
export function paintBall(context:CanvasRenderingContext2D,ball:Ball,scale:number,tone:Tone){
 const middle=ballBox(ball)/2,{radius,seed}=ball,reach=Math.ceil((radius*1.1+1.5)*scale),size=reach*2,centre=Math.round(middle*scale),{deep,body,lit,shadow}=tone;
 context.setTransform(1,0,0,1,0,0);context.clearRect(0,0,context.canvas.width,context.canvas.height);
 const image=context.createImageData(size,size),{data}=image,cos=Math.cos(ball.turn),sin=Math.sin(ball.turn);
 for(let row=0,k=0;row<size;row++)for(let column=0;column<size;column++,k+=4){
  const dx=(column+.5-reach)/scale,dy=(row+.5-reach)/scale,far=Math.hypot(dx,dy);
  if(far>radius*1.1+1)continue;
  // Position on the ball itself, which turns.
  const u=dx*cos+dy*sin,v=dy*cos-dx*sin,reachHere=far>0?1/far:0;
  // Only the outline is uneven, so the inside is spared that work.
  const edge=far<radius*.8?radius*.99:radius*(.87+.2*noise(u*reachHere*2.1+seed,v*reachHere*2.1+seed)+.05*noise(u*reachHere*7+seed,v*reachHere*7)),cover=clamp((edge-far)*scale+.5,0,1),rim=(1-cover)*tone.rim*.5*Math.exp(-Math.max(0,far-edge)/.75);
  const alpha=cover+rim;if(alpha<.004)continue;
  const nx=dx/edge,ny=dy/edge,nz=Math.sqrt(Math.max(0,1-nx*nx-ny*ny));
  let value=.44+.56*(-.42*nx-.72*ny+.3*nz);
  value+=(noise(u*.42+seed,v*.42+seed)-.5)*.46+(noise(u*1.15+seed,v*1.15)-.5)*.26;
  if(radius>4){const spiral=((Math.atan2(v,u)/(2*Math.PI)+far/(radius*.62))%1+1)%1;value-=.16*Math.max(0,1-Math.abs(spiral-.5)*7)*clamp(far/radius*2-.3,0,1);}
  value=clamp(value,0,1);
  const half=value<.5?value*2:value*2-1,low=value<.5?deep:body,up=value<.5?body:lit;
  for(let c=0;c<3;c++){const snow=low[c]!+(up[c]!-low[c]!)*half;data[k+c]=(snow*cover+shadow[c]!*rim)/alpha;}
  data[k+3]=alpha*255;
 }
 context.putImageData(image,centre-reach,centre-reach);
 context.setTransform(scale,0,0,scale,0,0);
 if(onEdge(ball)){
  // The shadow it casts on the edge, drawn behind it.
  context.globalCompositeOperation='destination-over';context.fillStyle='rgba('+shadow.join()+','+tone.shade*.9+')';
  context.beginPath();context.ellipse(middle+radius*.15,middle+radius-.3,radius*.8,Math.max(1.5,radius*.09),0,0,Math.PI*2);context.fill();context.globalCompositeOperation='source-over';
 }
 for(const crumb of ball.crumbs){
  context.fillStyle='rgba('+body.join()+','+(1-crumb.age/CRUMB_LIFE)+')';
  context.beginPath();context.arc(middle+crumb.x-ball.x,middle+crumb.y-ball.y,crumb.size,0,Math.PI*2);context.fill();
 }
}

// ---- Balls that meet, or one that hits the side of the page, break apart: into chunks cut from them as they were last seen, and crumbs.
type Piece={x:number;y:number;vx:number;vy:number;turn:number;spin:number;size:number;life:number;readonly fill:CanvasPattern|string;readonly chunk:Readonly<{path:Path2D;x:number;y:number}>|null};
// `x` and `y` are the corner of the box it is drawn in, on the same scale as the balls. `wall` is the side of the page it came
// from, if any, and which way that lies.
export type Burst={readonly x:number;readonly y:number;readonly width:number;readonly height:number;readonly wall:Readonly<{x:number;side:number}>|null;age:number;pieces:Piece[]};
// `DROP` is how far pieces can fall through the air before the last has melted.
const BURST_LIFE=1.25,DEEPEST=40,DROP=520,FARTHEST=150,SLOWING=2.2;
// A ball, its painted picture, and how many dots per pixel that has.
type Torn=Readonly<{ball:Ball;context:CanvasRenderingContext2D;scale:number}>;
// Cuts a ball into a few uneven chunks: each is the part of it nearest to one of a few scattered points.
function chunksOf(radius:number,random:()=>number){
 const count=clamp(Math.round(radius/3.4),3,9),first=random()*7,middles=Array.from({length:count},(_,i)=>{const far=radius*.86*Math.sqrt((i+random())/count),angle=first+i*2.4+random()*.9;return [Math.cos(angle)*far,Math.sin(angle)*far] as const;});
 return middles.map(([x,y])=>{
  const path=new Path2D(),rim:(readonly [number,number])[]=[];let size=0;
  for(let i=0;i<18;i++){
   const u=Math.cos(i*Math.PI/9),v=Math.sin(i*Math.PI/9),along=x*u+y*v;let far=Math.sqrt(along*along+radius*radius*1.2-x*x-y*y)-along;
   for(const [a,b] of middles){const across=(a-x)*u+(b-y)*v;if(across>0)far=Math.min(far,((a-x)**2+(b-y)**2)/2/across);}
   far*=.86+random()*.18;size+=far/18;rim.push([x+u*far,y+v*far]);
  }
  // Snow breaks into soft lumps, not splinters: the outline runs through the middle of each side.
  for(let i=0;i<18;i++){const [px,py]=rim[i]!,[qx,qy]=rim[(i+1)%18]!;if(!i)path.moveTo((rim[17]![0]+px)/2,(rim[17]![1]+py)/2);path.quadraticCurveTo(px,py,(px+qx)/2,(py+qy)/2);}
  return {path,x,y,size};
 });
}
// Both keep some of the way they were going, and fly apart from where they touch. Without a second ball it is the side of
// the page that is hit, which is like meeting a mirror image that leaves no pieces.
export function breakUp(one:Torn,two:Torn|null,tone:Tone,random:()=>number):Burst{
 const a=one.ball,ahead=Math.sign(a.speed),b=two?.ball??{...a,x:a.x+ahead*a.radius*2,speed:-a.speed},away=Math.atan2(b.y-a.y,b.x-a.x),hitX=a.x+Math.cos(away)*a.radius,hitY=a.y+Math.sin(away)*a.radius;
 const heavy=a.radius**2+b.radius**2,onX=(a.speed*a.radius**2+b.speed*b.radius**2)/heavy,onY=(a.fall*a.radius**2+b.fall*b.radius**2)/heavy,force=Math.min(Math.hypot(a.speed-b.speed,a.fall-b.fall),900),pieces:Piece[]=[];
 const add=(ball:Ball,x:number,y:number,more:Pick<Piece,'size'|'life'|'fill'|'chunk'>)=>{
  const far=Math.hypot(x-hitX,y-hitY)||1,push=(60+force*.26)*(.5+random())*(1.25-.5*Math.min(1,far/ball.radius/2)),most=FARTHEST*SLOWING*.9;
  pieces.push({x,y,vx:clamp((x-hitX)/far*push+onX*.4+ball.speed*.12,-most,most),vy:clamp((y-hitY)/far*push*.7+onY*.3-(25+force*.13)*random(),-290,290),turn:0,spin:(random()-.5)*(5+force*.02),...more});
 };
 for(const {ball,context,scale} of two?[one,two]:[one]){
  const middle=ballBox(ball)/2,fill=context.createPattern(context.canvas,'no-repeat');
  if(fill){fill.setTransform(new DOMMatrix([1/scale,0,0,1/scale,-middle,-middle]));for(const {size,...chunk} of chunksOf(ball.radius,random))add(ball,ball.x+chunk.x,ball.y+chunk.y,{size,life:.75+random()*.5,fill,chunk});}
  for(let i=clamp(Math.round(ball.radius*1.1),5,26);i>0;i--){
   const angle=random()*7,far=ball.radius*Math.sqrt(random()),value=random(),colour=tone.deep.map((low,c)=>Math.round(low+(tone.body[c]!-low)*value));
   add(ball,ball.x+Math.cos(angle)*far,ball.y+Math.sin(angle)*far,{size:.7+random()**2*(1+ball.radius*.1),life:.45+random()*.45,fill:'rgb('+colour.join()+')',chunk:null});
  }
 }
 const side=a.radius+b.radius+FARTHEST,top=Math.min(a.y-a.radius,b.y-b.radius)-45;
 if(!two)return {x:ahead>0?hitX-side:hitX,y:top,width:side,height:a.y+a.radius+DROP-top,wall:{x:hitX,side:ahead},age:0,pieces};
 return {x:hitX-side,y:top,width:side*2,height:DEEPEST-top,wall:null,age:0,pieces};
}
// How much of a piece is left: it shrinks as it melts, and is gone before it is far below the edge it lay on.
const left=({age,wall}:Burst,{life,y}:Piece)=>Math.sqrt(clamp((life-age)/life*2,0,1)*(wall?1:clamp((DEEPEST-y)/DEEPEST,0,1)));
// Moves the pieces on, above their edge if they have one. Returns false once the last has melted.
export function stepBurst(burst:Burst,bank:Bank|undefined,dt:number):boolean{
 const {wall}=burst;burst.age+=dt;
 for(const piece of burst.pieces){
  piece.vy+=1050*dt;piece.vx*=Math.exp(-SLOWING*dt);piece.x+=piece.vx*dt;piece.y+=piece.vy*dt;piece.turn+=piece.spin*dt;
  if(wall){
   // With nothing under them they fall on, slowed by the air, and none goes through the side of the page.
   piece.vy*=Math.exp(-SLOWING*dt);const limit=wall.x-wall.side*piece.size*left(burst,piece)*1.15;
   if((piece.x-limit)*wall.side>0){piece.x=limit;if(piece.vx*wall.side>0)piece.vx*=-.3;}
  }
  if(!bank)continue;
  // Chunks tumble to rest on the edge. Crumbs, and whatever is past the end of the edge, drop a little way in front.
  const floor=edgeDrop(bank,clamp(piece.x,0,bank.width))-piece.size*left(burst,piece)*.8+1;
  if(piece.chunk&&piece.x>0&&piece.x<bank.width&&piece.y>floor){piece.y=floor;piece.vy*=piece.vy>60?-.28:0;piece.vx*=.7;piece.spin*=.5;}
 }
 return burst.age<BURST_LIFE;
}
// `shown` tells how much of a piece may be seen where it is.
export function paintBurst(context:CanvasRenderingContext2D,burst:Burst,scale:number,shown:(piece:Readonly<Piece>)=>number){
 context.setTransform(1,0,0,1,0,0);context.clearRect(0,0,context.canvas.width,context.canvas.height);
 for(const piece of burst.pieces){
  const size=left(burst,piece)*shown(piece),{chunk}=piece;if(size<=.05)continue;
  context.setTransform(scale,0,0,scale,(piece.x-burst.x)*scale,(piece.y-burst.y)*scale);context.fillStyle=piece.fill;
  if(chunk){context.rotate(piece.turn);context.scale(size,size);context.translate(-chunk.x,-chunk.y);context.fill(chunk.path);}
  else{context.beginPath();context.arc(0,0,piece.size*size,0,Math.PI*2);context.fill();}
 }
}
