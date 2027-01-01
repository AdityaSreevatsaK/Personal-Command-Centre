// The homepage banner's scenery, drawn outside React: one view at four times of day, a sun and moon on
// one arc, and weather laid between the ridges. Cloud, mist and rain are painted once and then only slid along.
// With a clear sky and no snow, out of sight, in another tab, in Still or with reduced motion, nothing runs.
import type {BannerWeather} from '../../../../../packages/shared-core/weather';
import {sunHandle,wrapDay} from './sky-drag';
import {clockLabel,moonLimb,moonPath,skyAt,sunHeight,type SkyPhase} from './sky-model';
import {RAIN_LIGHT,rainShafts,rainSheets} from './sky-rain';
import type {SkySnow} from './sky-snow';
import {LOOK_NAMES,PHASES,TONE,TONE_NAMES,WEATHER,sunThrough,type Colour,type Look,type ToneName} from './sky-tones';
export type SceneOptions=Readonly<{banner:HTMLElement;host:HTMLElement;handle:HTMLElement;now:number;weather:BannerWeather;still:boolean;
 // The minute being previewed, or null for the real time.
 onPreview:(minute:number|null)=>void}>;
export type BannerScene=Readonly<{
 time:(now:number)=>void;
 // `gently` may change the sky in view. Any other change waits until the banner is out of sight.
 weather:(name:BannerWeather,gently:boolean)=>void;
 still:(on:boolean)=>void;
 // Seasonal snow. Its code is fetched the first time it will show.
 snow:(on:boolean)=>void;
 destroy:()=>void;
}>;
type Shares=Record<SkyPhase,number>;
type Land='back'|'ridge'|'mid'|'near';
type Shot={ready:boolean;failed:boolean;images:Map<Land,HTMLImageElement>;wait:Promise<void>};
type Texture='deck'|'clouds'|'mist'|'shafts';
type TextureImage=HTMLImageElement|HTMLCanvasElement;
type Strip={canvas:HTMLCanvasElement;texture:Texture;scale:number;pace:number;tone:ToneName;at:number;tile:number;tint:string};
// A changed picture gets a new name, because a browser may keep showing the old one under the same
// name for up to a week, and it would not match a new outline.
const PICTURES:Readonly<Record<SkyPhase,string>>={dawn:'/assets/pcc-scene-dawn-v2.webp',day:'/assets/pcc-scene-day.webp',dusk:'/assets/pcc-scene-dusk-v2.webp',night:'/assets/pcc-scene-night-v2.webp'};
const NIGHT_PHONE='/assets/pcc-scene-night-phone-v2.webp',MOON='/assets/pcc-moon.webp';
const TEXTURES:Readonly<Record<Exclude<Texture,'shafts'>,string>>={deck:'/assets/pcc-weather-deck.webp',clouds:'/assets/pcc-weather-clouds.webp',mist:'/assets/pcc-weather-mist.webp'};
// Drawn hills, only for when a picture cannot be loaded.
const HILLS='<svg viewBox="0 0 1200 160" preserveAspectRatio="none"><path d="M0 95C160 30 270 85 410 62S690 18 830 66 1080 50 1200 78V160H0Z"/><path d="M0 130C200 80 330 125 520 104S880 78 1200 122V160H0Z"/></svg>';
// How long a change of weather in view takes, and how long the first view waits for cloud textures.
const CHANGE_MS=2400,TEXTURE_WAIT_MS=2500;
const clamp=(value:number,low:number,high:number)=>Math.min(high,Math.max(low,value));
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const smooth=(value:number)=>{const t=clamp(value,0,1);return t*t*(3-2*t);};
const blend=(a:Colour,b:Colour,t:number):Colour=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
const css=(colour:Colour)=>'rgb('+colour.map(Math.round).join(',')+')';
// Coarse steps, so a slow change of colour repaints a strip a few times instead of every frame.
const coarse=(colour:Colour)=>'rgb('+colour.map(value=>Math.min(255,Math.round(value/4)*4)).join(',')+')';
// The same quadratic curve as the drawn arc, as percentages of its box.
const onArc=(t:number)=>({left:t*100,top:100*((1-t)**2-1.4*t*(1-t)+t*t)});
const wait=(ms:number)=>new Promise<void>(done=>{setTimeout(done,ms);});
const hazy=(look:Look)=>look.hazeFar>0||look.mistFar>0;
// True once a picture can be drawn, false if it cannot be fetched.
const settled=(image:HTMLImageElement)=>new Promise<boolean>(done=>{const good=()=>done(true);image.onload=()=>{image.decode().then(good,good);};image.onerror=()=>done(false);});
export function createSkyScene({banner,host,handle,now,weather:first,still:startStill,onPreview}:SceneOptions):BannerScene{
 function box(name:string,parent:HTMLElement=host){const element=document.createElement('div');element.className=name;parent.append(element);return element;}
 const plane=(name='')=>box(('sky-plane '+name).trim());
 function strip(name:string,parent:HTMLElement,texture:Texture,scale:number,pace:number,tone:ToneName):Strip{
  const canvas=document.createElement('canvas');canvas.className='sky-strip '+name;canvas.style.display='none';parent.append(canvas);
  return {canvas,texture,scale,pace,tone,at:Math.random(),tile:0,tint:''};
 }
 // ---- Layers, back to front
 const back=plane('sky-back'),veil=box('sky-veil'),track=box('sky-track');
 track.innerHTML='<svg class="sky-arc" viewBox="0 0 1000 300" preserveAspectRatio="none"><path d="M0 300Q500 -210 1000 300" vector-effect="non-scaling-stroke"/></svg>';
 // The sun and moon stand in front of a grey sky and behind its drifting cloud.
 const plate=box('sky-plate'),bodies=box('sky-track'),patch=box('sky-patch',bodies),sun=box('sky-body sky-sun',bodies),moon=box('sky-body sky-moon',bodies),deck=strip('sky-deck',host,'deck',.75,1,'deck'),clouds=strip('sky-clouds',host,'clouds',.85,1.15,'cloud');
 const hills=box('sky-hills');hills.innerHTML=HILLS;
 const ridge=plane('sky-ridge'),hazeFar=box('sky-haze',plane()),shafts=strip('sky-shafts',box('sky-shaft-box'),'shafts',1,1.6,'stormTop'),mid=plane('sky-mid');
 const mists=plane(),hazeMid=box('sky-haze sky-haze-mid',mists),mistFar=strip('sky-mist-far',mists,'mist',.5,1.25,'mist');
 const greyVeil=box('sky-grey-veil'); // over the haze, so its edge never shows as a band
 // The same sun and moon again, over the haze and cut off along the ridge. They let a little of what passes
 // in front of the first ones through, so cloud and mist are seen on them but never dim them much.
 const front=box('sky-track',box('sky-open',plane('sky-above-ridge'))),sunFront=box('sky-body sky-sun',front),moonFront=box('sky-body sky-moon',front),suns=[sun,sunFront],moons=[moon,moonFront];
 for(const element of suns)box('sky-disc',element);
 // A grey sky is too even to be seen moving, so small clouds in its own colour cross the disc itself.
 const crossing=strip('sky-passing',box('sky-crossing',sunFront),'clouds',.5,1.15,'haze');
 const near=plane('sky-near'),nearMists=plane(),hazeNear=box('sky-haze sky-haze-near',nearMists),mistNear=strip('sky-mist-near',nearMists,'mist',.5,1.9,'mist');
 const sheets=rainSheets(host),strips=[deck,clouds,mistFar,mistNear,shafts,crossing],lands:Readonly<Record<Land,HTMLElement>>={back,ridge,mid,near};
 // ---- State
 const reduce=matchMedia('(prefers-reduced-motion:reduce)');
 // On phones and tablets rain is a still picture, until its cost in battery has been tried on a real one.
 const handheld=matchMedia('(max-width:900px),(pointer:coarse)');
 let still=startStill,sky=skyAt(now),minute=sky.minute;
 let wanted=first,to:Look=WEATHER[first],look:Look={...to},from:Look|null=null,begun=0,held=false;
 let ready=false,dead=false,seen=true,layered=hazy(to),frame=0,timer=0,last=0,repaintAt=0,stale=false,moved=false,moonDrawn='',moonlight=0;
 let flakes:SkySnow|null=null,snowing=false;
 // While previewing, `minute` is not the time now. `glide` is the way back.
 let previewing=false,glide:{start:number;by:number;span:number;began:number}|null=null,arc={left:0,top:0,width:0,height:0};
 const weights:Shares={dawn:0,day:0,dusk:0,night:0};
 const visible=()=>seen&&!document.hidden,stopped=()=>still||reduce.matches,moving=()=>!stopped()&&!(look.rain>0&&handheld.matches);
 // ---- Pictures. Only the present one is fetched, until the sun or moon is first dragged.
 const shots=new Map<SkyPhase,Shot>(),textures=new Map<Texture,{image:TextureImage|null;wait:Promise<void>}>();
 function photo(phase:SkyPhase,land:Land):HTMLImageElement{
  const picture=document.createElement('picture'),image=new Image();picture.className='sky-photo';picture.dataset.phase=phase;image.alt='';image.decoding='async';
  if(phase==='night'){const phone=document.createElement('source');phone.media='(max-width:430px)';phone.srcset=NIGHT_PHONE;picture.append(phone);}
  picture.append(image);image.src=PICTURES[phase];
  // Kept in the order of the day, so the shares in `paint` stack correctly.
  const parent=lands[land],after=[...parent.children].find(child=>child instanceof HTMLElement&&PHASES.indexOf(child.dataset.phase as SkyPhase)>PHASES.indexOf(phase));
  parent.insertBefore(picture,after??null);return image;
 }
 function need(phase:SkyPhase):Promise<void>{
  const shot=shots.get(phase)??{ready:false,failed:false,images:new Map(),wait:Promise.resolve()};shots.set(phase,shot);
  const missing=(layered?['back','ridge','mid','near'] as const:['back','ridge'] as const).filter(land=>!shot.images.has(land));
  if(missing.length===0)return shot.wait;
  const loads=missing.map(land=>{const image=photo(phase,land);shot.images.set(land,image);return settled(image);});
  return shot.wait=Promise.all([shot.wait,...loads]).then(([,...good])=>{if(good.every(Boolean))shot.ready=true;else shot.failed=true;});
 }
 function texture(name:Texture):Promise<void>{
  const known=textures.get(name);if(known)return known.wait;
  if(name==='shafts'){textures.set(name,{image:rainShafts(),wait:Promise.resolve()});return Promise.resolve();}
  const image=new Image();image.decoding='async';image.src=TEXTURES[name];
  // Without its texture a layer simply stays empty.
  const entry:{image:TextureImage|null;wait:Promise<void>}={image:null,wait:settled(image).then(good=>{if(good){entry.image=image;if(ready&&!dead){paint();wake();}}})};
  textures.set(name,entry);return entry.wait;
 }
 function prepare(next:Look):Promise<unknown>{
  layered||=hazy(next);if(next.plate)void texture('clouds'); // only for the sun, so nothing waits for it
  return Promise.all([...PHASES.filter(phase=>shots.has(phase)).map(need),...(next.deck?[texture('deck')]:[]),...(next.clouds?[texture('clouds')]:[]),...(next.mistFar||next.mistNear?[texture('mist')]:[]),...(next.shafts?[texture('shafts')]:[])]);
 }
 function drawMoon(){
  const phase=sky.moon,path=phase===null?'':moonPath(phase);if(path===moonDrawn)return;moonDrawn=path;
  if(phase===null){moonlight=0;for(const element of moons)element.replaceChildren();return;}
  const disc='x="-30" y="-30" width="60" height="60"';
  // The full disc is one image; a softened mask leaves the lit part, and earthshine the rest.
  for(const element of moons)element.innerHTML=`<svg viewBox="-32 -32 64 64"><defs><filter id="sky-terminator" x="-40" y="-40" width="80" height="80" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="1.3"/></filter><mask id="sky-lit" x="-40" y="-40" width="80" height="80" maskUnits="userSpaceOnUse"><g filter="url(#sky-terminator)"><path d="${path}" fill="#fff"/><path d="${moonLimb(phase)}" fill="none" stroke="#fff" stroke-width="7"/></g></mask></defs><circle class="sky-moon-dark" r="29.7"/><image class="sky-earthshine" href="${MOON}" ${disc}/><g class="sky-moon-lit" mask="url(#sky-lit)"><circle class="sky-moon-plain" r="29.4"/><image href="${MOON}" ${disc}/></g></svg>`;
  moonlight=.25+.375*(1-Math.cos(2*Math.PI*phase));put(moonFront,'--glow',moonlight.toFixed(2));
 }
 // ---- Painting. A style is written only when its value changes.
 const written=new Map<HTMLElement,Map<string,string>>();
 function put(element:HTMLElement,name:string,value:string){
  let styles=written.get(element);if(!styles)written.set(element,styles=new Map());
  if(styles.get(name)===value)return;styles.set(name,value);element.style.setProperty(name,value);
 }
 function show(element:HTMLElement,opacity:number){put(element,'display',opacity>.004?'':'none');put(element,'opacity',opacity.toFixed(3));}
 function tones():Record<ToneName,Colour>{
  const total=PHASES.reduce((sum,phase)=>sum+weights[phase],0)||1,out={} as Record<ToneName,Colour>;
  for(const name of TONE_NAMES){let r=0,g=0,b=0;for(const phase of PHASES){const share=weights[phase]/total,colour=TONE[phase][name];if(share){r+=share*colour[0];g+=share*colour[1];b+=share*colour[2];}}out[name]=[r,g,b];}
  for(const [name,storm,fog] of [['plateTop','stormTop','fogTop'],['plateLow','stormLow','fogLow'],['haze','stormHaze','fogHaze'],['mist','stormHaze','fogLow']] as const)out[name]=blend(blend(out[name],out[storm],look.storm),out[fog],look.fog);
  return out;
 }
 function paint(){
  moved=stale=false;const tone=tones(),waiting=performance.now()<repaintAt,lost=shots.get(sky.phase)?.failed===true,layers=hazy(look);host.dataset.lost=String(lost);put(handle,'display',ready&&!lost?'':'none');
  const brightness=look.brightness*(1+look.lift*weights.night),grade=look.saturation===1&&look.contrast===1&&brightness===1?'none':`saturate(${look.saturation.toFixed(3)}) contrast(${look.contrast.toFixed(3)}) brightness(${brightness.toFixed(3)})`;
  // Each picture's share of all those below it, so that overlapping ones make an exact average and never dip.
  let below=0;
  for(const phase of PHASES){
   below+=weights[phase];const opacity=below?weights[phase]/below:0,shot=shots.get(phase);
   for(const [land,image] of shot?.images??[]){put(image,'display',opacity>.002&&shot?.ready&&!lost&&(layers||land==='back'||land==='ridge')?'':'none');put(image,'opacity',opacity.toFixed(3));if(land!=='back')put(image,'filter',grade);}
  }
  put(hills,'filter',grade);
  // New colours redraw the words and their shade too, so a preview changes them about nine times a second.
  if(previewing&&waiting)stale=true;else{paintColours(tone);if(previewing)repaintAt=performance.now()+110;}
  show(plate,look.plate);show(greyVeil,Math.max(look.plate*(.8-.12*look.fog),look.clouds*.9));show(deck.canvas,look.deck*.62);show(clouds.canvas,look.clouds*.9);
  show(hazeFar,look.hazeFar);show(hazeMid,look.hazeMid);show(hazeNear,look.hazeNear);show(mistFar.canvas,look.mistFar);show(mistNear.canvas,look.mistNear);show(shafts.canvas,look.shafts);
  paintBodies();paintStrips(tone,waiting);paintRain();paintSnow();
 }
 function paintColours(tone:Record<ToneName,Colour>){
  put(host,'background',`linear-gradient(180deg,${css(tone.skyTop)},${css(tone.skyMid)} 40%,${css(tone.skyLow)} 72%)`);
  const shaded=blend(tone.veil,tone.greyVeil,look.plate);
  put(banner,'--veil',css(blend(shaded,tone.greyShade,look.fog*.7)));put(banner,'--shade',css(blend(tone.shade,tone.greyShade,look.plate)));put(banner,'--shade-strength',(1-.35*look.fog).toFixed(2));
  put(host,'--grey-veil',css(blend(shaded,tone.greyShade,look.fog*.62)));put(host,'--haze',css(tone.haze));put(host,'--patch',css(tone.patch));put(host,'--grey',look.plate.toFixed(3));
  put(plate,'background',`linear-gradient(180deg,${css(tone.plateTop)},${css(blend(tone.plateTop,tone.plateLow,.5))} 44%,${css(tone.plateLow)} 70%)`);
 }
 function paintStrips(tone:Record<ToneName,Colour>,waiting:boolean){
  let painted=false;
  for(const item of strips){
   if(item.canvas.style.display==='none')continue;
   if(item.tint&&waiting){stale=true;continue;}
   const colour=tone[item.tone],base=tone.cloudBase;
   painted=(item===clouds?paintStrip(item,coarse([Math.max(0,colour[0]-base[0]),Math.max(0,colour[1]-base[1]),Math.max(0,colour[2]-base[2])]),coarse(base)):paintStrip(item,coarse(colour),''))||painted;
   if(!item.tile)layoutStrip(item);
  }
  if(painted)repaintAt=performance.now()+110;
 }
 const lightNow=()=>PHASES.reduce((sum,phase)=>sum+weights[phase]*RAIN_LIGHT[phase],0);
 function paintRain(){
  const light=lightNow()*(moving()?1:.8);
  for(const sheet of sheets){
   const share=sheet.share(look.rain);show(sheet.canvas,share*light);
   if(share>0&&!sheet.painted())sheet.paint(host.clientWidth,host.clientHeight,devicePixelRatio>1?1.25:1);
   // A sheet is several megabytes, so it is not kept once the rain has gone.
   else if(share===0&&sheet.painted()&&!from)sheet.clear();
  }
 }
 function paintSnow(){
  if(!flakes)return;
  const share=snowing?flakes.share(look.rain):0;show(flakes.canvas,share*lightNow());
  if(share>0&&!flakes.painted())flakes.paint(host.clientWidth,host.clientHeight,devicePixelRatio>1?1.5:1);
  else if(share===0&&flakes.painted()&&!from)flakes.clear();
 }
 // Each strip is its texture painted twice side by side in the colour of the hour, so sliding it by one tile never ends.
 function paintStrip(item:Strip,colour:string,shade:string):boolean{
  const image=textures.get(item.texture)?.image,pen=item.canvas.getContext('2d');if(!image||!pen||item.tint===colour+shade)return false;
  item.tint=colour+shade;const width=Math.round((image instanceof HTMLImageElement?image.naturalWidth:image.width)*item.scale),height=Math.round((image instanceof HTMLImageElement?image.naturalHeight:image.height)*item.scale);
  if(item.canvas.width!==width*2){item.canvas.width=width*2;item.canvas.height=height;item.tile=0;}
  const fill=(mode:GlobalCompositeOperation,style:string)=>{pen.globalCompositeOperation=mode;pen.fillStyle=style;pen.fillRect(0,0,width,height);};
  pen.globalCompositeOperation='copy';pen.drawImage(image,0,0,width,height);
  if(shade){fill('multiply',colour);fill('lighter',shade);pen.globalCompositeOperation='destination-in';pen.drawImage(image,0,0,width,height);}else fill('source-in',colour);
  pen.globalCompositeOperation='source-over';pen.drawImage(item.canvas,0,0,width,height,width,0,width,height);return true;
 }
 function layoutStrip(item:Strip){
  const height=item.canvas.offsetHeight,wide=item.canvas.parentElement?.offsetWidth??0;if(!height||!wide||!item.tint)return;
  item.tile=Math.max(wide,height*item.canvas.width/2/item.canvas.height*(item.texture==='mist'?1.15:1));item.canvas.style.width=item.tile*2+'px';place(item);
 }
 const place=(item:Strip)=>{item.canvas.style.transform='translate3d('+((item.at%1)*item.tile-item.tile).toFixed(2)+'px,0,0)';};
 function paintBodies(){
  const {sunrise,sunset}=sky,night=1440-sunset+sunrise,sinceSunset=(minute-sunset+1440)%1440,up=minute>=sunrise&&minute<sunset;
  const day=(minute-sunrise)/(sunset-sunrise),dark=sinceSunset/night;
  const sunShare=smooth((minute-sunrise+14)/14)*(1-smooth((minute-sunset)/14)),moonShare=up?0:smooth((sinceSunset-12)/28)*smooth((night-sinceSunset-12)/28);
  const position=(element:HTMLElement,t:number)=>{const {left,top}=onArc(t);put(element,'left',left.toFixed(2)+'%');put(element,'top',top.toFixed(2)+'%');return top;};
  for(const element of suns)put(element,'--noon',sunHeight(position(element,clamp(day,-.03,1.03)))+'%');for(const element of moons)position(element,clamp(dark,0,1));
  show(sun,sunShare);show(sunFront,sunShare*sunThrough(look));show(crossing.canvas,sunShare>0?look.plate*.34:0);
  for(const element of moons)show(element,moonlight?moonShare:0);
  const spot=clamp(up?day:dark,.03,.97),{left,top}=onArc(spot);position(patch,spot);
  put(handle,'left',(arc.left+arc.width*left/100).toFixed(1)+'px');put(handle,'top',(arc.top+arc.height*top/100).toFixed(1)+'px');
  show(patch,up?look.patch*sunShare:0);
 }
 // ---- One loop for everything, which ends as soon as nothing moves or nobody can see it
 // While previewing, neighbouring pictures blend across each change of light, as far as they have arrived.
 function previewShares():Shares{
  const {sunrise,sunset}=sky,dawn=smooth((minute-sunrise+66)/44),day=smooth((minute-sunrise-28)/48),dusk=smooth((minute-sunset+80)/52),night=smooth((minute-sunset-16)/44);
  const out:Shares={dawn:dawn*(1-day),day:day*(1-dusk),dusk:dusk*(1-night),night:minute<sunset?1-dawn:night};let sum=0;
  for(const phase of PHASES){if(!shots.get(phase)?.ready)out[phase]=0;sum+=out[phase];}
  if(!sum)return {...weights};
  for(const phase of PHASES)out[phase]/=sum;return out;
 }
 function shares():Shares{
  if(previewing)return previewShares();
  const shot=shots.get(sky.phase);if(!shot?.ready&&!shot?.failed)return {...weights};
  const out:Shares={dawn:0,day:0,dusk:0,night:0};out[sky.phase]=1;return out;
 }
 const arrived=()=>{const target=shares();return PHASES.every(phase=>target[phase]===weights[phase]);};
 const changing=()=>from!==null||glide!==null||moved||stale||hand.running()||!arrived();
 const shown=(item:Strip)=>item.tile>0&&item.canvas.style.display!=='none',drifting=()=>strips.some(shown);
 const raining=()=>look.rain>0,falling=()=>!stopped()&&flakes?.painted()===true;
 const alive=()=>ready&&!dead&&visible()&&(changing()||falling()||moving()&&(drifting()||raining()));
 function wake(){if(frame||timer||!alive())return;last=0;frame=requestAnimationFrame(tick);}
 function rest(){cancelAnimationFrame(frame);clearTimeout(timer);frame=timer=last=0;}
 function tick(time:number){
  frame=0;const seconds=last?Math.min(.1,(time-last)/1000):1/60,busy=changing();last=time;
  if(from){
   begun||=time;const start=from,share=smooth((time-begun)/CHANGE_MS),next={...to};
   if(share<1)for(const name of LOOK_NAMES)next[name]=mix(start[name],to[name],share);else from=null;
   look=next;
  }
  if(glide){
   glide.began||=time;const t=clamp((time-glide.began)/glide.span,0,1),eased=t<.5?4*t**3:1-(2-2*t)**3/2;
   minute=wrapDay(glide.start+glide.by*eased);if(t===1)arrive();else tell();
  }else hand.step(seconds);
  if(busy){const target=shares(),share=1-Math.exp(-seconds/(previewing?.11:.6));for(const phase of PHASES)weights[phase]=Math.abs(target[phase]-weights[phase])<.002?target[phase]:mix(weights[phase],target[phase],share);paint();}
  if(moving()){
   for(const item of strips)if(shown(item)){item.at+=look.drift*item.pace*seconds/item.tile;place(item);}
   for(const sheet of sheets)if(sheet.painted())sheet.slide(seconds);
  }
  if(falling())flakes?.fall(seconds,look.drift);
  if(!alive()){last=0;return;}
  if(frame||timer)return; // a step of the drag has already asked for the next frame
  // Rain runs at the screen's own rate; snow and slow drift need only about 30 frames a second.
  if(changing()||raining())frame=requestAnimationFrame(tick);else timer=window.setTimeout(()=>{timer=0;frame=requestAnimationFrame(tick);},24);
 }
 // ---- Previewing another time of day
 function tell(){
  const at=Math.floor(minute);onPreview(previewing?at:null);
  handle.setAttribute('aria-valuenow',String(at));handle.setAttribute('aria-valuetext',clockLabel(at)+(previewing?', preview':', now'));
 }
 function arrive(){glide=null;previewing=false;minute=sky.minute;delete banner.dataset.preview;tell();}
 const hand=sunHandle(handle,{minute:()=>minute,sky:()=>sky,arc:()=>track.getBoundingClientRect(),
  begin(){glide=null;previewing=true;banner.dataset.preview='true';for(const phase of PHASES)void need(phase).then(()=>{if(!dead)settle();});},
  move(next:number){minute=next;moved=true;tell();if(stopped())settle();else wake();},
  finish(){
   if(stopped()||!visible()){arrive();settle();return;}
   const by=wrapDay(sky.minute-minute+720)-720;glide={start:minute,by,span:clamp(700+Math.abs(by)*2,800,2400),began:0};wake();
  }
 });
 // In view the sky changes over a moment. Out of sight, or when the scene is still, it is simply redrawn.
 function settle(){if(!visible()||stopped()){Object.assign(weights,shares());from=null;look={...to};}paint();wake();}
 async function change(){
  held=false;const name=wanted,next=WEATHER[name];await prepare(next);if(dead||name!==wanted)return;
  to=next;from=visible()&&!stopped()?{...look}:null;begun=0;settle();
 }
 function sighted(){if(visible()){wake();return;}rest();hand.release();if(previewing)arrive();if(held)void change();else if(ready)settle();}
 function measure(){
  arc={left:track.offsetLeft,top:track.offsetTop,width:track.offsetWidth,height:track.offsetHeight};
  for(const item of strips)item.tile=0;for(const sheet of sheets)if(sheet.painted())sheet.clear();flakes?.clear();paint();
 }
 let width=0,height=0,sizing=0;
 const sight=new IntersectionObserver(entries=>{seen=entries.at(-1)?.isIntersecting??true;sighted();}),size=new ResizeObserver(()=>{
  if(!ready||host.clientWidth===width&&host.clientHeight===height)return;width=host.clientWidth;height=host.clientHeight;cancelAnimationFrame(sizing);sizing=requestAnimationFrame(measure);
 });
 const calmer=()=>{if(ready)settle();};
 sight.observe(banner);size.observe(host);document.addEventListener('visibilitychange',sighted);reduce.addEventListener('change',calmer);handheld.addEventListener('change',calmer);
 // Nothing shows until the picture, the moon and this weather's textures are here; then all of it fades in together.
 async function open(){
  weights[sky.phase]=1;drawMoon();paint();
  const moonImage=new Image(),late=wait(TEXTURE_WAIT_MS);if(sky.phase==='night')moonImage.src=MOON;
  await Promise.all([need(sky.phase),sky.phase==='night'?Promise.race([settled(moonImage),late]):null]);
  // A first reading may arrive meanwhile, and is then simply the weather the page opens with.
  let name:BannerWeather;do{name=wanted;await Promise.race([prepare(WEATHER[name]),late]);if(dead)return;}while(name!==wanted);
  tell();
  to=WEATHER[name];look={...to};Object.assign(weights,shares());ready=true;width=host.clientWidth;height=host.clientHeight;measure();host.dataset.ready='true';wake();
 }
 host.dataset.ready='false';host.dataset.still=String(still);void open();
 return Object.freeze({
  time(next:number){sky=skyAt(next);if(!previewing)minute=sky.minute;if(!ready)return;if(!previewing)tell();drawMoon();void need(sky.phase).then(()=>{if(!dead)settle();});},
  weather(name:BannerWeather,gently:boolean){
   if(name===wanted)return;wanted=name;if(!ready)return;
   if(gently||!visible())void change();else held=true;
  },
  still(on:boolean){still=on;host.dataset.still=String(on);if(ready){if(on)rest();settle();}},
  snow(on:boolean){
   snowing=on;if(ready){paint();wake();}
   // Decoration only: if the file cannot be fetched there is simply no snow.
   if(on&&!flakes)import('./sky-snow').then(({skySnow})=>{if(dead)return;flakes??=skySnow(host,banner);if(ready){paint();wake();}}).catch(()=>{});
  },
  destroy(){
   dead=true;hand.destroy();flakes?.destroy();rest();cancelAnimationFrame(sizing);sight.disconnect();size.disconnect();document.removeEventListener('visibilitychange',sighted);reduce.removeEventListener('change',calmer);handheld.removeEventListener('change',calmer);
   host.replaceChildren();delete banner.dataset.preview;onPreview(null);for(const name of ['--veil','--shade','--shade-strength'])banner.style.removeProperty(name);
  }
 });
}
