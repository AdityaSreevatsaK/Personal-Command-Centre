// Snow is a winter decoration: 1 December to 31 January, by the date in India.
const IST=330*60000,DECEMBER=11,JANUARY=0;
export function isSnowSeason(now:number):boolean{
 const month=new Date(now+IST).getUTCMonth();
 return month===DECEMBER||month===JANUARY;
}
// `stored` is the device's own choice. Only an explicit "off" turns snow off.
export const snowShown=(now:number,stored:string|null):boolean=>isSnowSeason(now)&&stored!=='off';
