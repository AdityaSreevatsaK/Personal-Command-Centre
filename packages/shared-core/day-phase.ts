// Time of day in India, shared by the homepage sky and the Worker's sign-in page.
// Bengaluru coordinates and arithmetic only: no location access or network request.
const DAY=86400000,IST=330*60000,RAD=Math.PI/180,LATITUDE=12.97,LONGITUDE=77.59,ZONE_MERIDIAN=82.5;
export type SkyPhase='dawn'|'day'|'dusk'|'night';
// Minutes after IST midnight, accurate to a few minutes for this latitude.
// `altitude` is the sun's height in degrees; -0.833 is the visible horizon.
export function sunAt(now:number,altitude:number):Readonly<{rising:number;setting:number}>{
 const local=new Date(now+IST),day=Math.floor((local.getTime()-Date.UTC(local.getUTCFullYear(),0,0))/DAY);
 const b=2*Math.PI*(day-81)/364,equation=9.87*Math.sin(2*b)-7.53*Math.cos(b)-1.5*Math.sin(b);
 const declination=23.45*Math.sin(b)*RAD,latitude=LATITUDE*RAD;
 const half=Math.acos((Math.sin(altitude*RAD)-Math.sin(latitude)*Math.sin(declination))/(Math.cos(latitude)*Math.cos(declination)))/RAD*4;
 const noon=720-4*(LONGITUDE-ZONE_MERIDIAN)-equation;
 return {rising:Math.round(noon-half),setting:Math.round(noon+half)};
}
export function sunTimes(now:number):Readonly<{sunrise:number;sunset:number}>{const {rising,setting}=sunAt(now,-0.833);return {sunrise:rising,sunset:setting};}
export function skyPhase(now:number):SkyPhase{
 const local=new Date(now+IST),minute=local.getUTCHours()*60+local.getUTCMinutes(),{sunrise,sunset}=sunTimes(now);
 return minute<sunrise-40||minute>=sunset+40?'night':minute<sunrise+50?'dawn':minute<sunset-50?'day':'dusk';
}
// IST clock: night runs from midnight to 5 am.
export function greetingAt(now:number):string{const hour=new Date(now+IST).getUTCHours();return hour<5?'Good night':hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';}
