// Light snow for the homepage banner, in the snow season only. sky-scene.ts fetches this file when snow will
// show and moves it in its own loop. Every flake has its own size, speed and sway, and falls in a new
// place each time, so the fall never repeats.
export type SkySnow=Readonly<{
 // How much of the snow to show in rain of a given strength, from 0 to 1.
 share:(rain:number)=>number;canvas:HTMLCanvasElement;painted:()=>boolean;paint:(width:number,height:number,density:number)=>void;fall:(seconds:number,wind:number)=>void;clear:()=>void;destroy:()=>void;
}>;
export type Box=Readonly<{left:number;top:number;right:number;bottom:number}>;
type Flake={near:number;x:number;y:number;radius:number;speed:number;alpha:number;sway:number;pace:number;turn:number};
// One flake for this many square pixels, within limits, so that no banner is crowded or bare.
const ROOM=5600,FEWEST=36,MOST=130;
// Flakes leave the banner by this much before they come round again, and fade over FADE px beside the words.
const EDGE=24,FADE=40;
const between=(low:number,high:number)=>low+Math.random()*(high-low);
// Rain and snow are never drawn together: the snow is gone by the time light rain has settled in.
export const snowShare=(rain:number)=>Math.max(0,1-rain/.3);
// How much of a flake to show beside the words. None behind them, so they are as easy to read as without snow.
export function besideWords(x:number,y:number,radius:number,words:readonly Box[]):number{
 let share=1;
 for(const {left,top,right,bottom} of words)share=Math.min(share,(Math.hypot(Math.max(left-x,0,x-right),Math.max(top-y,0,y-bottom))-radius)/FADE);
 return Math.max(0,share);
}
function dot():HTMLCanvasElement{
 const canvas=document.createElement('canvas'),pen=canvas.getContext('2d');canvas.width=canvas.height=32;if(!pen)return canvas;
 const soft=pen.createRadialGradient(16,16,0,16,16,16);for(const [stop,alpha] of [[0,1],[.4,.88],[.7,.34],[1,0]] as const)soft.addColorStop(stop,`rgba(250,252,255,${alpha})`);
 pen.fillStyle=soft;pen.fillRect(0,0,32,32);return canvas;
}
// Most flakes are far away: small and slow. A few near ones are larger, softer and faster.
function flake(width:number,height:number):Flake{
 const near=Math.random()**1.8;
 return {near,x:between(-EDGE,width+EDGE),y:between(-EDGE,height+EDGE),radius:1.8+5.2*near,speed:(16+32*near)*between(.85,1.15),alpha:(.95-.32*near)*between(.75,1),sway:between(3,7)+9*near,pace:between(.5,1.1),turn:between(0,Math.PI*2)};
}
export function skySnow(host:HTMLElement,banner:HTMLElement):SkySnow{
 const canvas=document.createElement('canvas'),pen=canvas.getContext('2d'),image=dot(),flakes:Flake[]=[];
 let width=0,height=0,density=1,clock=0,words:Box[]=[];
 canvas.className='sky-snow';canvas.style.display='none';host.append(canvas);
 function draw(){
  if(!pen||!width)return;
  pen.setTransform(density,0,0,density,0,0);pen.clearRect(0,0,width,height);pen.imageSmoothingQuality='medium';
  for(const {x,y,radius,alpha,sway,pace,turn} of flakes){
   const at=x+sway*Math.sin(clock*pace+turn),share=besideWords(at,y,radius,words);if(!share)continue;
   pen.globalAlpha=alpha*share;pen.drawImage(image,at-radius,y-radius,radius*2,radius*2);
  }
 }
 // The words change size when the greeting or the day's tasks do, also while the snow is still.
 const resized=new ResizeObserver(()=>{read();draw();});
 function read(){
  const from=host.getBoundingClientRect();
  words=Array.from(banner.querySelectorAll('.home-hello>*'),element=>{resized.observe(element);const {left,top,right,bottom}=element.getBoundingClientRect();return {left:left-from.left,top:top-from.top,right:right-from.left,bottom:bottom-from.top};});
 }
 return Object.freeze({canvas,share:snowShare,painted:()=>width>0,
  paint(wide:number,high:number,dots:number){
   if(!wide||!high)return;
   width=wide;height=high;density=dots;canvas.width=Math.round(wide*dots);canvas.height=Math.round(high*dots);
   const count=Math.round(Math.min(MOST,Math.max(FEWEST,wide*high/ROOM)));
   while(flakes.length<count)flakes.push(flake(wide,high));flakes.length=count;
   read();draw();
  },
  fall(seconds:number,wind:number){
   clock+=seconds;const breeze=wind+5*Math.sin(clock*.16);
   for(const one of flakes){
    one.y+=one.speed*seconds;one.x+=breeze*(.35+.75*one.near)*seconds;
    if(one.y>height+EDGE){one.y-=height+EDGE*2;one.x=between(-EDGE,width+EDGE);}
    if(one.x>width+EDGE)one.x-=width+EDGE*2;else if(one.x<-EDGE)one.x+=width+EDGE*2;
   }
   draw();
  },
  clear(){width=0;canvas.width=canvas.height=0;},
  destroy(){resized.disconnect();}
 });
}
