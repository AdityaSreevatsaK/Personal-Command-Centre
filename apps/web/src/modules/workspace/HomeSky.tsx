import React,{useState} from 'react';
import {moonLimb,moonPath,sunHeight,type Sky,type SkyPhase} from './sky-model';
// Nothing of the scene is shown until its pictures have settled: the banner stays one flat colour and
// then fades the whole scene in, so a stand-in picture is never swapped for the real one.
type Picture='loading'|'loaded'|'failed';
function usePicture(){
 const [state,setState]=useState<Picture>('loading');
 const onLoad=(event:React.SyntheticEvent<Element>)=>{const done=()=>setState('loaded'),image=event.currentTarget;if(image instanceof HTMLImageElement)image.decode().then(done,done);else done();};
 return {state,onLoad,onError:()=>setState('failed')};
}
type PictureEvents=Pick<ReturnType<typeof usePicture>,'onLoad'|'onError'>;
// All four pictures share one framing and one outline. A changed picture gets a new name, because a
// browser may keep showing the old one under the same name for up to a week.
const PICTURES:Readonly<Record<SkyPhase,string>>={dawn:'/assets/pcc-scene-dawn-v2.webp',day:'/assets/pcc-scene-day.webp',dusk:'/assets/pcc-scene-dusk-v2.webp',night:'/assets/pcc-scene-night-v2.webp'};
function Photo({phase,events}:{phase:SkyPhase;events?:PictureEvents}){
 return <picture className="sky-photo" data-phase={phase}>{phase==='night'&&<source media="(max-width:430px)" srcSet="/assets/pcc-scene-night-phone-v2.webp"/>}<img src={PICTURES[phase]} alt="" decoding="async" {...events}/></picture>;
}
function Hills(){return <svg className="sky-hills" viewBox="0 0 1200 160" preserveAspectRatio="none"><path d="M0 95C160 30 270 85 410 62S690 18 830 66 1080 50 1200 78V160H0Z"/><path d="M0 130C200 80 330 125 520 104S880 78 1200 122V160H0Z"/></svg>;}
// The full disc is one image; a softened mask leaves the lit part, and earthshine the rest.
function Moon({phase,events}:{phase:number;events:PictureEvents}){
 return <svg viewBox="-32 -32 64 64"><defs><filter id="sky-terminator" x="-40" y="-40" width="80" height="80" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="1.3"/></filter><mask id="sky-lit" x="-40" y="-40" width="80" height="80" maskUnits="userSpaceOnUse"><g filter="url(#sky-terminator)"><path d={moonPath(phase)} fill="#fff"/><path d={moonLimb(phase)} fill="none" stroke="#fff" strokeWidth="7"/></g></mask></defs>
  <circle className="sky-moon-dark" r="29.7"/><image className="sky-earthshine" href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60"/><g className="sky-moon-lit" mask="url(#sky-lit)"><circle className="sky-moon-plain" r="29.4"/><image href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60" {...events}/></g></svg>;
}
function Scene({sky}:{sky:Sky}){
 const photo=usePicture(),moon=usePicture(),night=sky.phase==='night',lost=photo.state==='failed';
 // Twilight either side of the day has no sun above the horizon.
 const sun=sky.minute>=sky.sunrise&&sky.minute<sky.sunset,place={left:sky.left+'%',top:sky.top+'%'};
 return <div className="sky-scene" data-ready={photo.state!=='loading'&&(!night||moon.state!=='loading')} aria-hidden="true">
  {!lost&&<div className="sky-plane sky-back"><Photo phase={sky.phase} events={{onLoad:photo.onLoad,onError:photo.onError}}/></div>}
  <div className="sky-veil"/>
  <div className="sky-track"><svg className="sky-arc" viewBox="0 0 1000 300" preserveAspectRatio="none"><path d="M0 300Q500 -210 1000 300" vectorEffect="non-scaling-stroke"/></svg>
   {sun&&<div className="sky-body sky-sun" style={{...place,'--noon':sunHeight(sky.top)+'%'} as React.CSSProperties}><div className="sky-disc"/></div>}
   {night&&<div className="sky-body sky-moon" style={{...place,'--glow':0.25+0.375*(1-Math.cos(2*Math.PI*sky.moon))} as React.CSSProperties}><Moon phase={sky.moon} events={{onLoad:moon.onLoad,onError:moon.onError}}/></div>}</div>
  {lost?<Hills/>:<div className="sky-plane sky-ridge"><Photo phase={sky.phase}/></div>}
 </div>;
}
// Decorative only: the greeting, clock and sun time are ordinary text beside it.
export const SkyScene=({sky}:{sky:Sky})=><Scene key={sky.phase} sky={sky}/>;
