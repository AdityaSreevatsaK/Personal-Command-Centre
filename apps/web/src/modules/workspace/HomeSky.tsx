import React,{useState} from 'react';
import {moonLimb,moonPath,stars,sunHeight,type Sky} from './sky-model';
// Nothing of the scene is shown until its pictures have settled: the banner stays one flat colour and
// then fades the whole scene in, so a stand-in picture is never swapped for the real one.
type Picture='loading'|'loaded'|'failed';
function usePicture(){
 const [state,setState]=useState<Picture>('loading');
 const onLoad=(event:React.SyntheticEvent<Element>)=>{const done=()=>setState('loaded'),image=event.currentTarget;if(image instanceof HTMLImageElement)image.decode().then(done,done);else done();};
 return {state,onLoad,onError:()=>setState('failed')};
}
type PictureEvents=Pick<ReturnType<typeof usePicture>,'onLoad'|'onError'>;
function Scene({ready,children}:{ready:boolean;children:React.ReactNode}){return <div className="sky-scene" data-ready={ready} aria-hidden="true">{children}</div>;}
// One photograph per phase, with its own sky. The drawn hills appear only if it cannot be loaded.
// As at night, the file is shown again in front, clipped to its ridge, so the sun passes behind it.
function DayPhoto({phase,front=false,events}:{phase:Exclude<Sky['phase'],'night'>;front?:boolean;events?:PictureEvents}){
 return <picture className={front?'sky-photo sky-day sky-front':'sky-photo sky-day'}><img src={'/assets/pcc-scene-'+phase+'.webp'} alt="" decoding="async" {...events}/></picture>;
}
function DayScene({sky,phase}:{sky:Sky;phase:Exclude<Sky['phase'],'night'>}){
 const {state,onLoad,onError}=usePicture(),loaded=state==='loaded';
 // Twilight either side of the day has no sun above the horizon.
 const up=sky.minute>=sky.sunrise&&sky.minute<sky.sunset;
 return <Scene ready={state!=='loading'}><div className="sky-land" data-loaded={loaded}><Hills/><DayPhoto phase={phase} events={{onLoad,onError}}/></div>{up&&<Track sky={sky} warmth={sunHeight(sky.top)}><div className="sky-sun"/></Track>}{loaded&&<DayPhoto phase={phase} front/>}</Scene>;
}
function Hills(){return <svg viewBox="0 0 1200 160" preserveAspectRatio="none"><path d="M0 95C160 30 270 85 410 62S690 18 830 66 1080 50 1200 78V160H0Z"/><path d="M0 130C200 80 330 125 520 104S880 78 1200 122V160H0Z"/></svg>;}
// The night photo has its own sky, so it covers the drawn stars. The same file is
// shown again in front, clipped to its outline, so the moon passes behind the peak.
function NightPhoto({front=false,events}:{front?:boolean;events?:PictureEvents}){
 return <picture className={front?'sky-photo sky-front':'sky-photo'}><source media="(max-width:900px)" srcSet="/assets/pcc-scene-night-phone.webp"/><img src="/assets/pcc-scene-night.webp" alt="" decoding="async" {...events}/></picture>;
}
// The full disc is one image; a softened mask leaves the lit part, and earthshine the rest.
function Moon({phase,events}:{phase:number;events:PictureEvents}){
 return <svg className="sky-moon" viewBox="-32 -32 64 64"><defs><filter id="sky-terminator" x="-40" y="-40" width="80" height="80" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="1.3"/></filter><mask id="sky-lit" x="-40" y="-40" width="80" height="80" maskUnits="userSpaceOnUse"><g filter="url(#sky-terminator)"><path d={moonPath(phase)} fill="#fff"/><path d={moonLimb(phase)} fill="none" stroke="#fff" strokeWidth="7"/></g></mask></defs>
  <circle className="sky-moon-dark" r="29.7"/><image className="sky-earthshine" href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60"/><g mask="url(#sky-lit)"><circle className="sky-moon-plain" r="29.4"/><image href="/assets/pcc-moon.webp" x="-30" y="-30" width="60" height="60" {...events}/></g></svg>;
}
const Stars=({from=0,to=stars.length}:{from?:number;to?:number})=><>{stars.slice(from,to).map((group,index)=><svg key={index} className="sky-stars" data-group={from+index} viewBox="0 0 1600 420" preserveAspectRatio="xMidYMin slice">{group.map(([x,y,r,o])=><circle key={x+':'+y} cx={x} cy={y} r={r} opacity={o}/>)}</svg>)}</>;
function Track({sky,warmth,children}:{sky:Sky;warmth?:number;children:React.ReactNode}){
 return <div className="sky-track"><svg className="sky-arc" viewBox="0 0 1000 300" preserveAspectRatio="none"><path d="M0 300Q500 -210 1000 300" vectorEffect="non-scaling-stroke"/></svg><div className="sky-body" style={{left:sky.left+'%',top:sky.top+'%',...(warmth===undefined?{}:{'--noon':warmth+'%'})}}>{children}</div></div>;
}
function NightScene({sky}:{sky:Sky}){
 const photo=usePicture(),moon=usePicture();
 return <Scene ready={photo.state!=='loading'&&moon.state!=='loading'}><Stars to={2}/><div className="sky-land" data-loaded={photo.state==='loaded'}><Hills/><NightPhoto events={{onLoad:photo.onLoad,onError:photo.onError}}/></div><Stars from={2}/><Track sky={sky}><Moon phase={sky.moon} events={{onLoad:moon.onLoad,onError:moon.onError}}/></Track>{photo.state==='loaded'&&<NightPhoto front/>}</Scene>;
}
// Decorative only: the greeting, clock and sun time are ordinary text beside it.
export function SkyScene({sky}:{sky:Sky}){
 return sky.phase==='night'?<NightScene sky={sky}/>:<DayScene key={sky.phase} sky={sky} phase={sky.phase}/>;
}
