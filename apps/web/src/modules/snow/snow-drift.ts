// The shape of snow lying along a top edge, and how it is painted. Lengths are in CSS pixels.
// No layout, no events: snow-layer.ts decides where snow goes and when it changes.
export type Tone=Readonly<{deep:readonly number[];body:readonly number[];lit:readonly number[];shadow:readonly number[];shade:number;rim:number}>;
// White snow on a white card needs a blue-grey underside to be seen; on dark themes full white would glare.
export const TONES:Readonly<Record<'light'|'dark',Tone>>={
 light:{deep:[150,174,207],body:[221,231,244],lit:[255,255,255],shadow:[44,70,110],shade:.3,rim:.42},
 dark:{deep:[84,104,138],body:[164,181,206],lit:[222,231,243],shadow:[0,4,14],shade:.55,rim:0}
};
export const clamp=(value:number,low:number,high:number)=>value<low?low:value>high?high:value;
const smooth=(t:number)=>{const x=clamp(t,0,1);return x*x*(3-2*x);};
export function seeded(seed:number){
 let state=seed|0;
 return()=>{state=state+0x6D2B79F5|0;let t=Math.imul(state^state>>>15,1|state);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
}
const SIZE=128,GRID=new Float32Array(SIZE*SIZE);
{const random=seeded(20261201);for(let i=0;i<GRID.length;i++)GRID[i]=random();}
// Smooth noise from 0 to 1.
export function noise(x:number,y:number){
 const fx=Math.floor(x),fy=Math.floor(y),tx=x-fx,ty=y-fy,ux=tx*tx*(3-2*tx),uy=ty*ty*(3-2*ty);
 const x0=fx&SIZE-1,x1=fx+1&SIZE-1,y0=(fy&SIZE-1)*SIZE,y1=(fy+1&SIZE-1)*SIZE;
 const a=GRID[y0+x0]!,b=GRID[y0+x1]!,c=GRID[y1+x0]!,d=GRID[y1+x1]!;
 return a+(b-a)*ux+(c-a)*uy+(a-b-c+d)*ux*uy;
}
const grain=(x:number,y:number)=>GRID[(y*37&SIZE-1)*SIZE+(x&SIZE-1)]!-.5;
// `full` is how high the snow stands at each pixel once settled, `lip` how far it hangs below the edge.
export type Heap=Readonly<{from:number;to:number}>;
export type Bank=Readonly<{width:number;radius:number;full:Float32Array;now:Float32Array;lip:Float32Array;seed:number;changed:{from:number;to:number}}>;
export const createBank=(width:number,radius:number,seed:number):Bank=>({width,radius,seed,full:new Float32Array(width),now:new Float32Array(width),lip:new Float32Array(width),changed:{from:Infinity,to:-Infinity}});
// Notes which columns need painting again.
export function touch({changed}:Bank,x:number){if(x<changed.from)changed.from=x;if(x>changed.to)changed.to=x;}
// How far a rounded corner has fallen away at x.
export function edgeDrop({width,radius}:Bank,x:number){
 const from=Math.min(x,width-x);
 return from>=radius?0:radius-Math.sqrt(Math.max(0,radius*radius-(radius-Math.max(0,from))**2));
}
// One heap: a few rounded lumps of different sizes under a lopsided outline, blurred into each other.
export function addHeap(bank:Bank,{from,to}:Heap,tall:number,overhang:number,random:()=>number){
 const start=Math.round(from),length=Math.round(to)-start,raw=new Float32Array(length);
 const left=.12+random()*.5,right=.12+random()*.5,lumps:[number,number,number][]=[];
 for(let x=-6;x<length+6;){const wide=9+random()*random()*30;lumps.push([x+wide*.6,wide,.45+random()*.55]);x+=wide*(.8+random()*.7);}
 for(let i=0;i<length;i++){
  let lump=0;for(const [centre,wide,high] of lumps){const t=(i-centre)/wide;if(t>-1&&t<1)lump=Math.max(lump,high*Math.sqrt(1-t*t));}
  raw[i]=(.22+.78*lump)*(.45+.55*smooth((i+3)/(length*left)))*(.45+.55*smooth((length-i+3)/(length*right)));
 }
 for(let pass=0;pass<3;pass++){let before=raw[0]!;for(let i=1;i<length-1;i++){const here=raw[i]!;raw[i]=(before+here*1.4+raw[i+1]!)/3.4;before=here;}}
 let top=.01;for(let i=0;i<length;i++)top=Math.max(top,raw[i]!);
 for(let i=0;i<length;i++){
  // The ends are rounded off rather than cut.
  const end=Math.min(i+.5,length-i-.5)/(tall*1.25),round=end>=1?1:Math.sqrt(1-(1-end)**2),x=start+i;
  if(x<0||x>=bank.width)continue;
  bank.full[x]=tall*raw[i]!/top*round;
  bank.lip[x]=overhang*(.25+.75*noise(x*.085+bank.seed,7))*Math.min(1,bank.full[x]!/(tall*.4));
 }
}
// A steep wall of snow slumps: neighbouring pixels may not differ by more than `steep`.
export function slump(bank:Bank,from:number,to:number,steep=1.15){
 const {now}=bank,a=Math.max(1,Math.floor(from)),b=Math.min(bank.width-1,Math.ceil(to));
 for(let x=a;x<=b;x++){const most=now[x-1]!+steep;if(now[x]!>most){now[x]=most;touch(bank,x);}}
 for(let x=b-1;x>=a-1;x--){const most=now[x+1]!+steep;if(now[x]!>most){now[x]=most;touch(bank,x);}}
}
// Paints columns `from` to `to` of a heap. `above` is how many pixels of the image lie above the edge.
export function paintHeap(image:ImageData,bank:Bank,heapFrom:number,above:number,scale:number,tone:Tone,from:number,to:number){
 const {data,width,height}=image,{now,lip,seed}=bank,{deep,body,lit,shadow}=tone;
 const first=Math.max(0,Math.floor((from-heapFrom)*scale)),last=Math.min(width,Math.ceil((to-heapFrom)*scale));
 const at=(list:Float32Array,x:number)=>{const i=clamp(x-.5,0,bank.width-1),n=Math.floor(i),v=list[n]!;return v+((list[n+1]??v)-v)*(i-n);};
 for(let column=first;column<last;column++){
  const x=heapFrom+(column+.5)/scale,high=at(now,x);
  if(high<.25){for(let row=0,k=column*4+3;row<height;row++,k+=width*4)data[k]=0;continue;}
  const base=above+edgeDrop(bank,x),firm=Math.min(1,high/3);
  const top=base-high+(noise(x*1.1+seed,3)-.5)*.8*firm,bottom=base+at(lip,x)*firm+.6,thick=bottom-top;
  // Light falls from the upper left, so a slope rising to the right is brighter than one falling away.
  const slope=clamp((at(now,x+2)-at(now,x-2))*.2,-.42,.3);
  for(let row=0,k=column*4;row<height;row++,k+=width*4){
   const y=(row+.5)/scale,under=y-top,over=bottom-y;
   if(under<-3||over<-9){data[k+3]=0;continue;}
   const cover=clamp(under*scale+.5,0,1)*clamp(over*scale+.5,0,1);
   let value=0;
   if(cover>0){
    const deepIn=Math.max(0,under),low=Math.max(0,over);
    value=.56+.44*Math.exp(-deepIn/(thick*.3+.8))-.46*Math.exp(-low/(thick*.24+.5))+slope*Math.exp(-deepIn/(thick*.6+1))
     +(noise(x*.21+seed,y*.3+seed)-.5)*.26+grain(column,row)*.07;
    value=clamp(value,0,1);
   }
   // Outside the snow: its shadow on the card below, or a thin cool rim that lifts white snow off a white page.
   const outside=cover>=1?0:over<0?tone.shade*firm*Math.exp(over/2.1):under<0?tone.rim*firm*Math.exp(under/.75):0;
   const alpha=cover+outside*(1-cover);
   if(alpha<.004){data[k+3]=0;continue;}
   const half=value<.5?value*2:value*2-1,low=value<.5?deep:body,up=value<.5?body:lit;
   for(let c=0;c<3;c++){const snow=low[c]!+(up[c]!-low[c]!)*half;data[k+c]=(snow*cover+shadow[c]!*outside*(1-cover))/alpha;}
   data[k+3]=alpha*255;
  }
 }
}
