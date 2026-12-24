// Rain for the homepage banner. Each sheet of drops is painted once, larger than the banner, and then only
// slid along its own slope, so a slow device moves a few pictures instead of drawing a thousand drops.
import type {SkyPhase} from './sky-model';
type Depth=Readonly<{from:number;count:number;length:readonly [number,number];speed:number;width:number;alpha:number}>;
// Near drops are longer and faster. The last two sheets belong to heavy rain. Different speeds hide the repeat.
const DEPTHS:readonly Depth[]=[
 {from:0,count:260,length:[16,28],speed:640,width:.9,alpha:.34},{from:0,count:120,length:[34,54],speed:990,width:1.05,alpha:.36},
 {from:.36,count:520,length:[20,40],speed:790,width:.95,alpha:.34},{from:.36,count:95,length:[70,110],speed:1430,width:1.4,alpha:.26}
];
const SLOPE=.14,EDGE=9;
// Drops catch the light of the hour.
export const RAIN_LIGHT:Readonly<Record<SkyPhase,number>>={dawn:.92,day:1,dusk:.86,night:.66};
const between=(low:number,high:number)=>low+Math.random()*(high-low);
function drop():HTMLCanvasElement{
 const canvas=document.createElement('canvas'),pen=canvas.getContext('2d');canvas.width=3;canvas.height=64;if(!pen)return canvas;
 const fade=pen.createLinearGradient(0,0,0,64);for(const [stop,alpha] of [[0,0],[.45,1],[.7,1],[1,0]] as const)fade.addColorStop(stop,`rgba(232,238,244,${alpha})`);
 pen.fillStyle=fade;pen.fillRect(0,0,3,64);return canvas;
}
export type RainSheet=Readonly<{
 // The share of this sheet to show in rain of a given strength, from 0 to 1.
 share:(rain:number)=>number;canvas:HTMLCanvasElement;painted:()=>boolean;paint:(width:number,height:number,density:number)=>void;slide:(seconds:number)=>void;clear:()=>void;
}>;
export function rainSheets(parent:HTMLElement):readonly RainSheet[]{
 return DEPTHS.map(depth=>{
  const canvas=document.createElement('canvas');canvas.className='sky-rain';canvas.style.display='none';parent.append(canvas);
  let at=Math.random(),tile=0;
  const slide=(seconds:number)=>{at=(at+depth.speed*seconds/tile)%1;const y=at*tile;canvas.style.transform=`translate3d(${(y*SLOPE).toFixed(1)}px,${y.toFixed(1)}px,0)`;};
  return Object.freeze({canvas,slide,painted:()=>tile>0,
   share:(rain:number)=>Math.min(1,Math.max(0,(rain-depth.from)/(depth.from?1-depth.from:.36))),
   clear(){tile=0;canvas.width=canvas.height=0;},
   paint(width:number,height:number,density:number){
    const lean=Math.ceil(height*SLOPE)+EDGE*2,reach=width+lean+height*SLOPE,area=Math.min(1.4,Math.max(.4,width*height/700000)),image=drop(),pen=canvas.getContext('2d');
    if(!pen||!height)return;
    tile=height;canvas.width=Math.round((width+lean)*density);canvas.height=Math.round(height*2*density);
    Object.assign(canvas.style,{width:width+lean+'px',height:height*2+'px',left:EDGE-lean+'px',top:-height+'px'});
    for(let i=Math.round(depth.count*area*reach/width);i>0;i--){
     const x=between(-height*SLOPE,reach-height*SLOPE),y=between(0,height),long=between(...depth.length);pen.globalAlpha=depth.alpha*between(.6,1.1);
     // Drawn again one tile up and down the slope, so a sheet that has slid a whole tile looks as it did at first.
     for(const step of [-1,0,1]){pen.setTransform(density,0,SLOPE*density,density,(x+step*height*SLOPE)*density,(y+step*height)*density);pen.drawImage(image,0,0,depth.width,long);}
    }
    slide(0);
   }
  });
 });
}
// Rain seen from afar hangs from the cloud as soft, uneven columns. Drawn here, so there is nothing to download.
export function rainShafts():HTMLCanvasElement{
 const canvas=document.createElement('canvas'),pen=canvas.getContext('2d'),width=1200,height=256;canvas.width=width;canvas.height=height;if(!pen)return canvas;
 for(let i=0;i<46;i++){
  const column=between(40,230),x=Math.random()*width,alpha=between(.05,.2);
  for(const left of [x,x-width]){const fade=pen.createLinearGradient(left,0,left+column,0);for(let j=0;j<=6;j++)fade.addColorStop(j/6,`rgba(255,255,255,${(alpha*Math.sin(Math.PI*j/6)**2).toFixed(4)})`);pen.fillStyle=fade;pen.fillRect(left,0,column,height);}
 }
 const ends=pen.createLinearGradient(0,0,0,height);ends.addColorStop(0,'transparent');ends.addColorStop(.3,'#000');ends.addColorStop(.7,'#000');ends.addColorStop(1,'transparent');
 pen.globalCompositeOperation='destination-in';pen.fillStyle=ends;pen.fillRect(0,0,width,height);return canvas;
}
