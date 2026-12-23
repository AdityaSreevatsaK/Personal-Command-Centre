// Local sky for the homepage banner. Bengaluru coordinates and arithmetic only:
// no location access, network request or stored history.
const DAY=86400000,IST=330*60000,RAD=Math.PI/180,LATITUDE=12.97,LONGITUDE=77.59,ZONE_MERIDIAN=82.5;
export type SkyPhase='dawn'|'day'|'dusk'|'night';
export type Sky=Readonly<{phase:SkyPhase;minute:number;sunrise:number;sunset:number;left:number;top:number;next:Readonly<{kind:'Sunrise'|'Sunset';minute:number}>;moon:number}>;
// Minutes after IST midnight, accurate to a few minutes for this latitude.
// `altitude` is the sun's height in degrees; -0.833 is the visible horizon.
function sunAt(now:number,altitude:number):Readonly<{rising:number;setting:number}>{
 const local=new Date(now+IST),day=Math.floor((local.getTime()-Date.UTC(local.getUTCFullYear(),0,0))/DAY);
 const b=2*Math.PI*(day-81)/364,equation=9.87*Math.sin(2*b)-7.53*Math.cos(b)-1.5*Math.sin(b);
 const declination=23.45*Math.sin(b)*RAD,latitude=LATITUDE*RAD;
 const half=Math.acos((Math.sin(altitude*RAD)-Math.sin(latitude)*Math.sin(declination))/(Math.cos(latitude)*Math.cos(declination)))/RAD*4;
 const noon=720-4*(LONGITUDE-ZONE_MERIDIAN)-equation;
 return {rising:Math.round(noon-half),setting:Math.round(noon+half)};
}
export function sunTimes(now:number):Readonly<{sunrise:number;sunset:number}>{const {rising,setting}=sunAt(now,-0.833);return {sunrise:rising,sunset:setting};}
// Day length in minutes, its change since yesterday, and the golden hours:
// the sun between the horizon and 6 degrees above it.
export function sunDay(now:number){
 const {sunrise,sunset}=sunTimes(now),golden=sunAt(now,6),before=sunTimes(now-DAY);
 return {sunrise,sunset,length:sunset-sunrise,change:sunset-sunrise-(before.sunset-before.sunrise),morningGolden:{from:sunrise,to:golden.rising},eveningGolden:{from:golden.setting,to:sunset}};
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
// Width of the greeting in ems of its serif face, rounded up, so CSS can size it to one line.
export function greetingEms(text:string):number{
 let ems=0;
 for(const c of text)ems+=/[MWm@%]/.test(c)?1:/[A-Z]/.test(c)?0.75:/[ijlft.,'’ :;!]/.test(c)?0.36:c<'\u0080'?0.58:1;
 return Math.ceil(ems*10)/10;
}
// How high the sun stands on the drawn arc: 0 at the horizon, 100 at the top. It sets the colour.
export function sunHeight(top:number):number{return Math.round(Math.min(1,Math.max(0,(100-top)/85))*100);}
export type SkyStyle='living'|'calm';
export function skyStyle(value:unknown):SkyStyle{return value==='calm'?'calm':'living';}
// Instant of lunation k (whole: new moon, half: full moon) from the main terms of
// Meeus, Astronomical Algorithms ch. 49. The mean month used to draw the moon can
// be half a day out, enough to name the wrong date.
function moonEvent(k:number):number{
 const t=k/1236.85,full=k%1!==0,e=1-0.002516*t;
 const sun=(2.5534+29.1053567*k)*RAD,moon=(201.5643+385.81693528*k)*RAD,node=(160.7108+390.67050284*k)*RAD;
 const days=2451550.09766+29.530588861*k+0.00015437*t*t
  +(full?-0.40614:-0.4072)*Math.sin(moon)+(full?0.17302:0.17241)*e*Math.sin(sun)+(full?0.01614:0.01608)*Math.sin(2*moon)+(full?0.01043:0.01039)*Math.sin(2*node)
  +(full?0.00734:0.00739)*e*Math.sin(moon-sun)-(full?0.00515:0.00514)*e*Math.sin(moon+sun)+(full?0.00209:0.00208)*e*e*Math.sin(2*sun);
 return Math.round((days-2440587.5)*DAY);
}
// The next full and new moon as IST calendar dates; today counts until midnight.
export function nextMoons(now:number):Readonly<{full:string;new:string}>{
 const date=(ms:number)=>new Date(ms+IST).toISOString().slice(0,10),today=date(now);
 // Lunation 0 is the new moon of 6 January 2000.
 const start=Math.floor((now-Date.UTC(2000,0,6,18,14))/DAY/29.530588853)-1;
 const next=(half:number)=>{let k=start+half;while(date(moonEvent(k))<today)k++;return date(moonEvent(k));};
 return {full:next(0.5),new:next(0)};
}
export type Progress=Readonly<{day:number;days:number;percent:number}>;
// How much of the IST year and month has passed, in whole percent.
export function calendarProgress(now:number):Readonly<{year:Progress;month:Progress}>{
 const local=now+IST,date=new Date(local),y=date.getUTCFullYear(),m=date.getUTCMonth();
 const span=(from:number,to:number):Progress=>({day:Math.floor((local-from)/DAY)+1,days:(to-from)/DAY,percent:Math.floor((local-from)/(to-from)*100)});
 return {year:span(Date.UTC(y,0,1),Date.UTC(y+1,0,1)),month:span(Date.UTC(y,m,1),Date.UTC(y,m+1,1))};
}
