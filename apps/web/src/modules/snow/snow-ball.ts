// A snowball pushed along an edge by the pointer. Lengths in CSS pixels, time in seconds.
import {clamp,noise,type Bank,type Tone,edgeDrop,slump,touch} from './snow-drift';
// The square a ball is drawn in, with room for its lumps and the crumbs it throws off.
export const ballBox=({most}:Ball)=>Math.ceil(most*2.2+20);
export type Crumb={x:number;y:number;vx:number;vy:number;size:number;age:number};
export type Ball={
 x:number;y:number;speed:number;fall:number;spin:number;hang:number;radius:number;mass:number;turn:number;
 state:'held'|'free'|'falling'|'tipping';age:number;idle:number;pushed:number;side:number;readonly most:number;readonly room:number;readonly seed:number;readonly drops:boolean;crumbs:Crumb[];
};
const START=2.4,PACKED=.8,CRUMB_LIFE=.45,MELT_LIFE=.3,WAIT=1.2;
// How strongly a ball falls, the slowest it leaves an edge and the fastest it flies.
const GRAVITY=1700,NUDGE=26,FASTEST=900;
// `room` is how far above the edge the ball may reach.
export const newBall=(x:number,side:number,most:number,room:number,seed:number,drops:boolean):Ball=>({x,y:0,speed:side*40,fall:0,spin:0,hang:0,radius:Math.min(START,most),mass:START*START,turn:0,state:'held',age:0,idle:0,pushed:x,side,most,room,seed,drops,crumbs:[]});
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
 }else ball.fall+=100*dt;
 ball.x+=ball.speed*dt;ball.y+=ball.fall*dt;ball.turn+=(ball.spin||ball.speed/ball.radius)*dt;
 return ball.state==='falling'||ball.age<MELT_LIFE;
}
// Moves the ball on by `dt`. Returns false once it has gone.
export function stepBall(ball:Ball,bank:Bank,dt:number,random:()=>number):boolean{
 if(ball.state==='falling'||ball.state==='tipping')return dropBall(ball,dt);
 age(ball,dt);
 const before=ball.x,height=ball.y;
 if(ball.state==='held'){
  // The pointer pushes from behind, so the ball runs just ahead of it, past the end too. Critically damped: no wobble.
  const goal=ball.pushed+ball.side*(ball.radius*.8+1);
  for(let left=dt;left>0;left-=.004){const t=Math.min(left,.004);ball.speed+=(420*(goal-ball.x)-41*ball.speed)*t;ball.speed=clamp(ball.speed,-1900,1900);ball.x+=ball.speed*t;}
  // A big ball may be over a label, so it does not wait long under a pointer that has stopped.
  ball.idle=Math.abs(ball.speed)<14?ball.idle+dt:0;
 }else{
  ball.speed-=Math.sign(ball.speed)*Math.min(Math.abs(ball.speed),(120+Math.abs(ball.speed)*1.1)*dt);ball.x+=ball.speed*dt;
 }
 ball.turn+=(ball.x-before)/ball.radius;
 const taken=gather(ball,bank,before),wanted=ball.most*Math.tanh(Math.sqrt(ball.mass)/ball.most);
 ball.radius+=(wanted-ball.radius)*Math.min(1,dt*16);
 // Where there is too little room it sits a little lower, in front of the edge.
 ball.y=Math.max(edgeDrop(bank,clamp(ball.x,0,bank.width))-ball.radius+.8,ball.radius*1.1-ball.room);
 if(taken>1.5&&ball.crumbs.length<9&&random()<.5)ball.crumbs.push({x:ball.x-Math.sign(ball.speed)*ball.radius*.8,y:ball.y+ball.radius*.3,vx:-ball.speed*.08+(random()-.5)*50,vy:-30-random()*75,size:.6+random()*.9,age:0});
 // Past the straight part of the edge there is nothing left to roll on. A ball leaves a card with the speed it has.
 // On a button it crumbles where it is, because the next control's label is right beside.
 const corner=bank.radius,rim=corner*.32,out=ball.x<bank.width/2?-1:1,left=out<0?ball.x:bank.width-ball.x,away=Math.max(0,ball.speed*out);
 // Too quick to follow the curve of the corner down, so it goes straight on from the top of it.
 const flies=left<corner&&away*away>GRAVITY*corner;
 if(!ball.drops&&left<rim){ball.x=clamp(ball.x,rim,bank.width-rim);ball.state='tipping';ball.age=0;ball.fall=0;ball.speed=0;}
 else if(ball.drops&&(flies||left<rim)){
  if(flies)ball.y=height;
  // At the rim the curve is almost as steep as it is wide.
  ball.state='falling';ball.age=0;ball.fall=flies||!corner?0:away*.93;ball.speed=out*Math.min(Math.hypot(away,NUDGE),FASTEST);ball.spin=ball.speed/ball.radius;
 }
 else if(ball.state==='free'?Math.abs(ball.speed)<14:ball.idle>WAIT){ball.state='tipping';ball.age=0;ball.fall=0;}
 return true;
}
export const ballAlpha=(ball:Ball)=>ball.state==='falling'?1:ball.state==='tipping'?1-ball.age/MELT_LIFE:Math.min(1,ball.age/.05);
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
 if(ball.state==='held'||ball.state==='free'){
  // The shadow it casts on the edge, drawn behind it.
  context.globalCompositeOperation='destination-over';context.fillStyle='rgba('+shadow.join()+','+tone.shade*.9+')';
  context.beginPath();context.ellipse(middle+radius*.15,middle+radius-.3,radius*.8,Math.max(1.5,radius*.09),0,0,Math.PI*2);context.fill();context.globalCompositeOperation='source-over';
 }
 for(const crumb of ball.crumbs){
  context.fillStyle='rgba('+body.join()+','+(1-crumb.age/CRUMB_LIFE)+')';
  context.beginPath();context.arc(middle+crumb.x-ball.x,middle+crumb.y-ball.y,crumb.size,0,Math.PI*2);context.fill();
 }
}
