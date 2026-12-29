// Local sky for the homepage banner. Bengaluru coordinates and arithmetic only:
// no location access, network request or stored history.
// The time of day and the greeting are shared with the sign-in page.
import {greetingAt,skyPhase,sunAt,sunTimes,type SkyPhase} from '../../../../../packages/shared-core/day-phase';
export {greetingAt,sunTimes,type SkyPhase};
const DAY=86400000,IST=330*60000,RAD=Math.PI/180;
export type Sky=Readonly<{phase:SkyPhase;minute:number;sunrise:number;sunset:number;left:number;top:number;next:Readonly<{kind:'Sunrise'|'Sunset';minute:number}>;moon:number|null}>;
// Day length in minutes, its change since yesterday, and the golden hours:
// the sun between the horizon and 6 degrees above it.
export function sunDay(now:number){
 const {sunrise,sunset}=sunTimes(now),golden=sunAt(now,6),before=sunTimes(now-DAY);
 return {sunrise,sunset,length:sunset-sunrise,change:sunset-sunrise-(before.sunset-before.sunrise),morningGolden:{from:sunrise,to:golden.rising},eveningGolden:{from:golden.setting,to:sunset}};
}
// How far the moon stands ahead of the sun, in degrees: 0 new, 180 full. The main terms of Meeus,
// Astronomical Algorithms, ch. 25 and 47: [size, and the multiples of the moon's elongation, the sun's
// anomaly, the moon's anomaly and the moon's distance from its node]. Good to about 0.03 degrees.
const MOON_TERMS:readonly (readonly [number,number,number,number,number])[]=[
 [6.2888,0,0,1,0],[1.274,2,0,-1,0],[.6583,2,0,0,0],[.2136,0,0,2,0],[-.1851,0,1,0,0],[-.1143,0,0,0,2],[.0588,2,0,-2,0],[.0571,2,-1,-1,0],
 [.0533,2,0,1,0],[.0458,2,-1,0,0],[-.0409,0,1,-1,0],[-.0347,1,0,0,0],[-.0304,0,1,1,0],[.0153,2,0,0,-2],[-.0125,0,0,1,2],[.011,0,0,1,-2],
 [.0107,4,0,-1,0],[.01,0,0,3,0],[.0085,4,0,-2,0],[-.0079,2,1,-1,0],[-.0068,2,1,0,0],[-.0052,1,0,-1,0],[.005,1,1,0,0]];
const turn=(degrees:number)=>(degrees%360+360)%360;
export function moonElongation(now:number):number{
 // Centuries from J2000 in the even time of the tables, which runs 69 seconds ahead of the clock.
 const t=(now+69000-Date.UTC(2000,0,1,12))/DAY/36525;
 const d=297.8501921+445267.1114034*t,sun=357.5291092+35999.0502909*t,moon=134.9633964+477198.8675055*t,node=93.272095+483202.0175233*t;
 let sum=d+.0057-1.9134*Math.sin(sun*RAD)-.02*Math.sin(2*sun*RAD);
 for(const [size,a,b,c,e] of MOON_TERMS)sum+=size*Math.sin((a*d+b*sun+c*moon+e*node)*RAD);
 return turn(sum);
}
// The next instant at which the moon is that far ahead of the sun.
function moonReaches(degrees:number,from:number):number{
 const pace=360/29.530588853/DAY;let at=from+turn(degrees-moonElongation(from))/pace;
 for(let i=0;i<10;i++)at+=(turn(degrees-moonElongation(at)+180)-180)/pace;
 return Math.round(at);
}
// The Hindu lunar day: one of 30 steps of 12 degrees, 15 ending at full moon and 30 at new moon.
const TITHIS=['Pratipada','Dwitiya','Tritiya','Chaturthi','Panchami','Shashthi','Saptami','Ashtami','Navami','Dashami','Ekadashi','Dwadashi','Trayodashi','Chaturdashi'];
const TITHIS_KN=['ಪಾಡ್ಯ','ಬಿದಿಗೆ','ತದಿಗೆ','ಚೌತಿ','ಪಂಚಮಿ','ಷಷ್ಠಿ','ಸಪ್ತಮಿ','ಅಷ್ಟಮಿ','ನವಮಿ','ದಶಮಿ','ಏಕಾದಶಿ','ದ್ವಾದಶಿ','ತ್ರಯೋದಶಿ','ಚತುರ್ದಶಿ'];
// `name` is Kannada, in the everyday words of a Kannada calendar; `english` is the same day in Latin letters.
export type Tithi=Readonly<{number:number;name:string;english:string;ends:number}>;
export function tithiAt(now:number):Tithi{
 const number=Math.floor(moonElongation(now)/12)+1,day=(number-1)%15,ends=moonReaches(number*12,now);
 if(number===15)return {number,name:'ಹುಣ್ಣಿಮೆ',english:'Purnima',ends};
 if(number===30)return {number,name:'ಅಮಾವಾಸ್ಯೆ',english:'Amavasya',ends};
 const [name,english]=number<15?['ಶುಕ್ಲ','Shukla']:['ಕೃಷ್ಣ','Krishna'];
 return {number,name:name+' '+TITHIS_KN[day],english:english+' '+TITHIS[day],ends};
}
// "until 4:20 am tomorrow", in India time. The longest tithi lasts almost 27 hours.
export function tithiUntil({ends}:Tithi,now:number):string{
 const local=Math.round((ends+IST)/60000),days=Math.floor(local/1440)-Math.floor((now+IST)/DAY);
 return 'until '+clockLabel(local%1440)+(days===0?'':days===1?' tomorrow':' the day after tomorrow');
}
// Fraction of the lunar month as the banner draws it: 0 new, 0.5 full. As in the panchanga, there is no
// moon (null) for the whole of Amavasya and a full one for the whole of Purnima.
export function moonPhase(now:number):number|null{const angle=moonElongation(now);return angle>=348?null:angle>=168&&angle<180?.5:angle/360;}
// A crescent of a day or two is thinner than a pixel at this size, so thin ones are drawn a little wider.
export function moonPath(phase:number,r=30):string{
 const lit=(1-Math.cos(2*Math.PI*phase))/2,width=lit+.06*(1-lit)**6,waxing=phase<.5,gibbous=width>.5,bulge=Math.round(Math.abs(1-2*width)*r*100)/100;
 return `M0 ${-r}A${r} ${r} 0 0 ${waxing?1:0} 0 ${r}A${bulge} ${r} 0 0 ${waxing===gibbous?1:0} 0 ${-r}Z`;
}
// Outer edge of the lit side, so softening the terminator never softens the limb. A full moon is lit all round.
export function moonLimb(phase:number,r=33):string{return `M0 ${-r}A${r} ${r} 0 0 ${phase<.5?1:0} 0 ${r}`+(phase===.5?`A${r} ${r} 0 0 0 0 ${-r}`:'');}
export function skyAt(now:number):Sky{
 const local=new Date(now+IST),minute=local.getUTCHours()*60+local.getUTCMinutes(),{sunrise,sunset}=sunTimes(now);
 const phase=skyPhase(now);
 const night=1440-sunset+sunrise,travelled=phase==='night'?((minute-sunset+1440)%1440)/night:(minute-sunrise)/(sunset-sunrise);
 const t=Math.min(0.97,Math.max(0.03,travelled));
 // Same quadratic curve as the drawn arc, as percentages of its box.
 const left=Math.round(t*1000)/10,top=Math.round(1000*((1-t)**2-1.4*t*(1-t)+t*t))/10;
 const next=minute<sunrise?{kind:'Sunrise' as const,minute:sunrise}:minute<sunset?{kind:'Sunset' as const,minute:sunset}:{kind:'Sunrise' as const,minute:sunTimes(now+DAY).sunrise};
 return {phase,minute,sunrise,sunset,left,top,next,moon:moonPhase(now)};
}
export function clockLabel(minute:number):string{return ((Math.floor(minute/60)+11)%12+1)+':'+String(minute%60).padStart(2,'0')+(minute<720?' am':' pm');}
// Width of the greeting in ems of its serif face, rounded up, so CSS can size it to one line.
export function greetingEms(text:string):number{
 let ems=0;
 for(const c of text)ems+=/[MWm@%]/.test(c)?1:/[A-Z]/.test(c)?0.75:/[ijlft.,'’ :;!]/.test(c)?0.36:c<'\u0080'?0.58:1;
 return Math.ceil(ems*10)/10;
}
// How high the sun stands on the drawn arc: 0 at the horizon, 100 at the top. It sets the colour.
export function sunHeight(top:number):number{return Math.round(Math.min(1,Math.max(0,(100-top)/85))*100);}
export type SkyStyle='living'|'still'|'calm';
export function skyStyle(value:unknown):SkyStyle{return value==='calm'||value==='still'?value:'living';}
// The next full and new moon as IST calendar dates; today counts until midnight.
export function nextMoons(now:number):Readonly<{full:string;new:string}>{
 const midnight=Math.floor((now+IST)/DAY)*DAY-IST,date=(degrees:number)=>new Date(moonReaches(degrees,midnight)+IST).toISOString().slice(0,10);
 return {full:date(180),new:date(0)};
}
export type Progress=Readonly<{day:number;days:number;percent:number}>;
// How much of the IST year and month has passed, in whole percent.
export function calendarProgress(now:number):Readonly<{year:Progress;month:Progress}>{
 const local=now+IST,date=new Date(local),y=date.getUTCFullYear(),m=date.getUTCMonth();
 const span=(from:number,to:number):Progress=>({day:Math.floor((local-from)/DAY)+1,days:(to-from)/DAY,percent:Math.floor((local-from)/(to-from)*100)});
 return {year:span(Date.UTC(y,0,1),Date.UTC(y+1,0,1)),month:span(Date.UTC(y,m,1),Date.UTC(y,m+1,1))};
}
