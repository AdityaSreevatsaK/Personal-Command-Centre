// Weather wire contract shared by the Worker and the homepage card. Public
// forecast data plus one display label; coordinates never reach the browser.
export const WEATHER_PATH='/api/v1/weather';
// A page sends this to ask for high and low times. Earlier pages reject unknown
// keys, so the Worker leaves the times out unless asked.
export const WEATHER_TIMES_HEADER='X-PCC-Weather-Times';
export type WeatherNow=Readonly<{temperature:number;feelsLike:number;humidity:number;wind:number;code:number;day:boolean;uv:number|null}>;
// `rain` is the chance during the hour that starts at `at`, or null if unknown.
export type WeatherHour=Readonly<{at:string;temperature:number;rain:number|null;code:number;day:boolean}>;
// `highAt` and `lowAt` are the hours of that IST day when `high` and `low` are
// expected. Both are absent when the hourly forecast cannot say.
export type WeatherDay=Readonly<{date:string;high:number;low:number;rain:number|null;code:number;uv:number|null;highAt?:string;lowAt?:string}>;
// US AQI and particulates (µg/m³) from the CAMS model; India's own CPCB index is scaled differently.
export type AirQuality=Readonly<{observedAt:string;usAqi:number;pm25:number|null;pm10:number|null}>;
export type Weather=Readonly<{label:string;observedAt:string;current:WeatherNow;hours:readonly WeatherHour[];days:readonly WeatherDay[];air:AirQuality|null}>;
const HOUR=3600000,DAY=24*HOUR,IST=330*60000;
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const within=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export const degrees=(v:unknown):v is number=>within(v,-90,65);
const chance=(v:unknown):v is number|null=>v===null||within(v,0,100);
const uvIndex=(v:unknown):v is number|null=>v===null||within(v,0,25);
const particles=(v:unknown):v is number|null=>v===null||within(v,0,5000);
const code=(v:unknown):v is number=>within(v,0,99)&&Number.isInteger(v);
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const civil=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&instant(v+'T00:00:00.000Z');
export const istDate=(ms:number)=>new Date(ms+IST).toISOString().slice(0,10);
export const weatherLabel=(v:unknown):v is string=>typeof v==='string'&&v.length>=1&&v.length<=40&&v===v.trim()&&/^\p{L}[\p{L}\p{M}\p{N} .,'\u2019()-]*$/u.test(v);
export function decodeAirQuality(x:unknown):AirQuality|null{
 if(!exact(x,['observedAt','usAqi','pm25','pm10'])||!instant(x.observedAt)||!within(x.usAqi,0,1000)||!particles(x.pm25)||!particles(x.pm10))return null;
 return {observedAt:x.observedAt,usAqi:x.usAqi,pm25:x.pm25,pm10:x.pm10};
}
export function decodeWeather(x:unknown):Weather|null{
 if(!exact(x,['label','observedAt','current','hours','days','air'])||!weatherLabel(x.label)||!instant(x.observedAt)||!Array.isArray(x.hours)||x.hours.length<1||x.hours.length>24||!Array.isArray(x.days)||x.days.length<1||x.days.length>3)return null;
 const c=x.current;
 if(!exact(c,['temperature','feelsLike','humidity','wind','code','day','uv'])||!degrees(c.temperature)||!degrees(c.feelsLike)||!within(c.humidity,0,100)||!within(c.wind,0,450)||!code(c.code)||typeof c.day!=='boolean'||!uvIndex(c.uv))return null;
 const air=x.air===null?null:decodeAirQuality(x.air);
 if(x.air!==null&&!air)return null;
 const hours:WeatherHour[]=[],days:WeatherDay[]=[];
 for(const h of x.hours as unknown[]){
  const prior=hours.at(-1);
  if(!exact(h,['at','temperature','rain','code','day'])||!instant(h.at)||prior&&Date.parse(h.at)-Date.parse(prior.at)!==HOUR||!degrees(h.temperature)||!chance(h.rain)||!code(h.code)||typeof h.day!=='boolean')return null;
  hours.push({at:h.at,temperature:h.temperature,rain:h.rain,code:h.code,day:h.day});
 }
 for(const d of x.days as unknown[]){
  const prior=days.at(-1);
  const timed=d!==null&&typeof d==='object'&&Object.hasOwn(d,'highAt');
  if(!exact(d,['date','high','low','rain','code','uv',...(timed?['highAt','lowAt']:[])])||!civil(d.date)||prior&&Date.parse(d.date)-Date.parse(prior.date)!==DAY||!degrees(d.high)||!degrees(d.low)||d.low>d.high||!chance(d.rain)||!code(d.code)||!uvIndex(d.uv))return null;
  const day={date:d.date,high:d.high,low:d.low,rain:d.rain,code:d.code,uv:d.uv};
  if(!timed){days.push(day);continue;}
  const {highAt,lowAt}=d;
  if(!instant(highAt)||!instant(lowAt)||istDate(Date.parse(highAt))!==d.date||istDate(Date.parse(lowAt))!==d.date)return null;
  days.push({...day,highAt,lowAt});
 }
 return {label:x.label,observedAt:x.observedAt,current:{temperature:c.temperature,feelsLike:c.feelsLike,humidity:c.humidity,wind:c.wind,code:c.code,day:c.day,uv:c.uv},hours,days,air};
}
export type Sky='clear'|'partly'|'cloud'|'fog'|'drizzle'|'rain'|'snow'|'thunder';
// WMO weather interpretation codes, as listed in the Open-Meteo documentation.
const CONDITIONS:Readonly<Record<number,readonly [Sky,string]>>={0:['clear','Clear sky'],1:['clear','Mostly clear'],2:['partly','Partly cloudy'],3:['cloud','Overcast'],45:['fog','Fog'],48:['fog','Freezing fog'],51:['drizzle','Light drizzle'],53:['drizzle','Drizzle'],55:['drizzle','Heavy drizzle'],56:['drizzle','Freezing drizzle'],57:['drizzle','Freezing drizzle'],61:['rain','Light rain'],63:['rain','Rain'],65:['rain','Heavy rain'],66:['rain','Freezing rain'],67:['rain','Freezing rain'],71:['snow','Light snow'],73:['snow','Snow'],75:['snow','Heavy snow'],77:['snow','Snow grains'],80:['rain','Light showers'],81:['rain','Showers'],82:['rain','Heavy showers'],85:['snow','Snow showers'],86:['snow','Snow showers'],95:['thunder','Thunderstorm'],96:['thunder','Thunderstorm with hail'],97:['thunder','Heavy thunderstorm'],99:['thunder','Thunderstorm with hail']};
const UNLISTED:readonly [Sky,string]=['cloud','Mixed conditions'];
export function weatherCondition(value:number):Readonly<{sky:Sky;text:string}>{const [sky,text]=CONDITIONS[value]??UNLISTED;return {sky,text};}
// What the homepage banner draws. It starts from the same reading of the code as the weather card, so
// the two agree. There is no snow or lightning: snow shows as a grey sky, thunder as heavy rain.
export type BannerWeather='clear'|'partly'|'overcast'|'mist'|'light'|'heavy'|'wind';
const HEAVY_RAIN:readonly number[]=[65,67,82],WINDY_KMH=28,BANNER_OLD=3*HOUR;
export function bannerWeather(weather:Weather|null,now:number):BannerWeather{
 // Without a recent reading the sky is clear, never a guess.
 if(weather===null||!(now-Date.parse(weather.observedAt)<=BANNER_OLD))return 'clear';
 const {code,wind}=weather.current,{sky}=weatherCondition(code);
 if(sky==='thunder'||HEAVY_RAIN.includes(code))return 'heavy';
 if(sky==='rain'||sky==='drizzle')return 'light';
 if(sky==='fog')return 'mist';
 if(sky==='clear'||sky==='partly')return wind>=WINDY_KMH?'wind':sky;
 return 'overcast';
}
export const hoursAhead=(weather:Weather,now:number,count:number)=>weather.hours.filter(h=>Date.parse(h.at)+HOUR>now).slice(0,count);
export const daysAhead=(weather:Weather,now:number)=>{const today=istDate(now);return weather.days.filter(d=>d.date>=today);};
export function hourLabel(at:string):string{const hour=new Date(Date.parse(at)+IST).getUTCHours();return (hour%12||12)+(hour<12?' am':' pm');}
const LIKELY=60,POSSIBLE=35;
const wet=(value:number)=>['drizzle','rain','snow','thunder'].includes(weatherCondition(value).sky);
// One plain sentence about rain in the next twelve hours.
export function weatherOutlook(weather:Weather,now:number):string{
 const hours=hoursAhead(weather,now,12),known=hours.filter(h=>h.rain!==null);
 if(!known.length)return 'Rain chances are not available right now';
 if(wet(weather.current.code)){
  const dry=hours.find((h,i)=>i>0&&h.rain!==null&&h.rain<POSSIBLE&&!wet(h.code));
  return dry?'Should ease by about '+hourLabel(dry.at):'Likely to stay wet for the next several hours';
 }
 const likely=known.find(h=>(h.rain??0)>=LIKELY),next=likely??known.find(h=>(h.rain??0)>=POSSIBLE);
 if(!next)return 'No rain expected in the next '+(known.length<12?'few':'12')+' hours';
 const when=next===hours[0]?'within the hour':'after '+hourLabel(next.at);
 return likely?'Rain likely '+when:'Rain possible '+when;
}
export type Umbrella='take'|'maybe'|'no'|'unknown';
// Same twelve hours and thresholds as the rain sentence above.
export function umbrellaAdvice(weather:Weather,now:number):Umbrella{
 const hours=hoursAhead(weather,now,12),known=hours.filter(h=>h.rain!==null);
 if(!known.length)return 'unknown';
 if(wet(weather.current.code)||known.some(h=>(h.rain??0)>=LIKELY))return 'take';
 return hours.some(h=>wet(h.code)||(h.rain??0)>=POSSIBLE)?'maybe':'no';
}
// US EPA AQI categories.
export function airQualityBand(usAqi:number):string{
 return usAqi<=50?'Good':usAqi<=100?'Moderate':usAqi<=150?'Unhealthy for sensitive groups':usAqi<=200?'Unhealthy':usAqi<=300?'Very unhealthy':'Hazardous';
}
// World Health Organization UV index categories, on the rounded index.
export function uvBand(index:number):string{
 const uv=Math.round(index);
 return uv<3?'Low':uv<6?'Moderate':uv<8?'High':uv<11?'Very high':'Extreme';
}
