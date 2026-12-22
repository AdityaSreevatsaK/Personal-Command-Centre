// Local sky for the homepage banner. Bengaluru coordinates and arithmetic only:
// no location access, network request or stored history.
const DAY=86400000,IST=330*60000,RAD=Math.PI/180,LATITUDE=12.97,LONGITUDE=77.59,ZONE_MERIDIAN=82.5;
export type SkyPhase='dawn'|'day'|'dusk'|'night';
export type Sky=Readonly<{phase:SkyPhase;minute:number;sunrise:number;sunset:number;left:number;top:number;next:Readonly<{kind:'Sunrise'|'Sunset';minute:number}>;moon:number}>;
// Minutes after IST midnight, accurate to a few minutes for this latitude.
export function sunTimes(now:number):Readonly<{sunrise:number;sunset:number}>{
 const local=new Date(now+IST),day=Math.floor((local.getTime()-Date.UTC(local.getUTCFullYear(),0,0))/DAY);
 const b=2*Math.PI*(day-81)/364,equation=9.87*Math.sin(2*b)-7.53*Math.cos(b)-1.5*Math.sin(b);
 const declination=23.45*Math.sin(b)*RAD,latitude=LATITUDE*RAD;
 const half=Math.acos((Math.sin(-0.833*RAD)-Math.sin(latitude)*Math.sin(declination))/(Math.cos(latitude)*Math.cos(declination)))/RAD*4;
 const noon=720-4*(LONGITUDE-ZONE_MERIDIAN)-equation;
 return {sunrise:Math.round(noon-half),sunset:Math.round(noon+half)};
}
// Fraction of the lunar month: 0 new, 0.5 full. Mean synodic month, for display only.
export function moonPhase(now:number):number{const cycle=(now-Date.UTC(2000,0,6,18,14))/DAY/29.530588853;return cycle-Math.floor(cycle);}
export function moonPath(phase:number,r=30):string{
 const waxing=phase<0.5,bulge=Math.round(Math.abs(Math.cos(2*Math.PI*phase))*r*100)/100,gibbous=phase>0.25&&phase<0.75;
 return `M0 ${-r}A${r} ${r} 0 0 ${waxing?1:0} 0 ${r}A${bulge} ${r} 0 0 ${waxing===gibbous?1:0} 0 ${-r}Z`;
}
// Outer edge of the lit side, so softening the terminator never softens the limb.
export function moonLimb(phase:number,r=33):string{return `M0 ${-r}A${r} ${r} 0 0 ${phase<0.5?1:0} 0 ${r}`;}
export type Star=readonly [x:number,y:number,r:number,opacity:number];
// Fixed star field in three groups, mostly faint with a few bright ones, so twinkling is three opacity changes.
export const stars:readonly (readonly Star[])[]=(()=>{
 let seed=20261223;const next=()=>{seed=Math.imul(seed^seed>>>15,seed|1);seed^=seed+Math.imul(seed^seed>>>7,seed|61);return ((seed^seed>>>14)>>>0)/4294967296;};
 return [90,34,22].map(count=>Array.from({length:count},():Star=>{const bright=next()**5;return [Math.round(next()*1600),Math.round(next()**1.35*300),Math.round((0.55+bright*1.15)*100)/100,Math.round((0.3+next()*0.3+bright*0.4)*100)/100];}));
})();
export function skyAt(now:number):Sky{
 const local=new Date(now+IST),minute=local.getUTCHours()*60+local.getUTCMinutes(),{sunrise,sunset}=sunTimes(now);
 const phase:SkyPhase=minute<sunrise-40||minute>=sunset+40?'night':minute<sunrise+50?'dawn':minute<sunset-50?'day':'dusk';
 const night=1440-sunset+sunrise,travelled=phase==='night'?((minute-sunset+1440)%1440)/night:(minute-sunrise)/(sunset-sunrise);
 const t=Math.min(0.97,Math.max(0.03,travelled));
 // Same quadratic curve as the drawn arc, as percentages of its box.
 const left=Math.round(t*1000)/10,top=Math.round(1000*((1-t)**2-1.4*t*(1-t)+t*t))/10;
 const next=minute<sunrise?{kind:'Sunrise' as const,minute:sunrise}:minute<sunset?{kind:'Sunset' as const,minute:sunset}:{kind:'Sunrise' as const,minute:sunTimes(now+DAY).sunrise};
 return {phase,minute,sunrise,sunset,left,top,next,moon:moonPhase(now)};
}
export function clockLabel(minute:number):string{return ((Math.floor(minute/60)+11)%12+1)+':'+String(minute%60).padStart(2,'0')+(minute<720?' am':' pm');}
// IST clock: the small hours belong to the evening before, not to the morning.
export function greetingAt(now:number):string{const hour=new Date(now+IST).getUTCHours();return hour>=5&&hour<12?'Good morning':hour>=12&&hour<17?'Good afternoon':'Good evening';}
export type SkyStyle='living'|'calm';
export function skyStyle(value:unknown):SkyStyle{return value==='calm'?'calm':'living';}
