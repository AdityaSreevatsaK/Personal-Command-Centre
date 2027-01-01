// Times of day as they are shown (12-hour) and as they are kept: HH:MM, or '' for no time.
export type Clock=Readonly<{hour:string;minute:string;period:'AM'|'PM'}>;
export type ClockBox='hour'|'minute';
export function splitClock(time:string):Clock|null{
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
 const h=Number(time.slice(0,2));
 return {hour:String(h%12||12).padStart(2,'0'),minute:time.slice(3),period:h<12?'AM':'PM'};
}
export function combineClock(hour:string,minute:string,period:string):string|null{
 if(!/^(0[1-9]|1[0-2])$/.test(hour)||!/^[0-5]\d$/.test(minute)||(period!=='AM'&&period!=='PM'))return null;
 return String(Number(hour)%12+(period==='PM'?12:0)).padStart(2,'0')+':'+minute;
}
export function showClock(time:string):string{
 const clock=splitClock(time);return clock?Number(clock.hour)+':'+clock.minute+' '+clock.period:'';
}
const two=(n:number)=>String(n).padStart(2,'0');
// A first hour without AM or PM is read as in a typed task: 7 to 11 is morning, the rest is noon or later.
const usualPeriod=(hour:number)=>hour>=7&&hour<=11?'AM':'PM';
// Sets an hour from 1 to 12. The minutes and AM or PM stay as they are once there is a time.
export function withHour(time:string,hour:number):string|null{
 const clock=splitClock(time);return combineClock(two(hour),clock?.minute??'00',clock?.period??usualPeriod(hour));
}
// Minutes, AM and PM need an hour first.
export function withClock(time:string,change:Partial<Pick<Clock,'minute'|'period'>>):string|null{
 const clock=splitClock(time);return clock&&combineClock(clock.hour,change.minute??clock.minute,change.period??clock.period);
}
// What was typed into the hour or the minutes: that part alone, or a whole time such as 1507, 15:07 or
// 3:07 pm. Null when it is not a time, or not one yet.
export function readClock(text:string,box:ClockBox,time:string):string|null{
 const typed=text.trim().toLowerCase();
 if(box==='minute'&&/^\d{1,2}$/.test(typed))return withClock(time,{minute:typed.padStart(2,'0')});
 const match=/^(\d{1,2})(?:[:. ]?([0-5]\d))?\s*(?:([ap])(?:\.?m\.?)?)?$/.exec(typed);if(!match)return null;
 const clock=splitClock(time),hour=Number(match[1]),minute=match[2]??clock?.minute??'00';
 if(match[3])return combineClock(two(hour),minute,match[3]==='a'?'AM':'PM');
 if(hour>23)return null;
 // Four digits, or a whole time that starts with 0, are on the 24-hour clock.
 if(hour===0||hour>12||match[2]&&(/^\d{4}$/.test(typed)||typed.startsWith('0')))return two(hour)+':'+minute;
 return combineClock(two(hour),minute,clock?.period??usualPeriod(hour));
}
