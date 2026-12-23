import {weatherLabel} from '../../../../../packages/shared-core/weather';
export type WeatherLocation=Readonly<{label:string;latitude:number;longitude:number}>;
// Public city centre. The owner's own area exists only in the private setting.
export const DEFAULT_WEATHER_LOCATION:WeatherLocation=Object.freeze({label:'Bengaluru',latitude:12.97,longitude:77.59});
const coarse=(v:number)=>Math.round(v*100)/100;
const KEYS=['mode','label','latitude','longitude'];
// Up to three decimals may be configured. Only two (about 1 km) leave this
// module, which is as fine as the forecast itself and does not mark a street.
const coordinate=(v:unknown,limit:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=limit&&Math.round(v*1000)/1000===v;
// Optional private PCC_WEATHER_LOCATION. Anything unexpected uses the default.
export function readWeatherLocation(raw:unknown):WeatherLocation{
 try{
  if(typeof raw!=='string'||raw.length>512)return DEFAULT_WEATHER_LOCATION;
  const x:unknown=JSON.parse(raw);if(x===null||typeof x!=='object'||Array.isArray(x))return DEFAULT_WEATHER_LOCATION;
  const {mode,label,latitude,longitude}=x as Record<string,unknown>;
  if(Object.keys(x).length!==KEYS.length||!KEYS.every(k=>Object.hasOwn(x,k))||mode!=='weather-location-v1'||!weatherLabel(label)||!coordinate(latitude,90)||!coordinate(longitude,180))return DEFAULT_WEATHER_LOCATION;
  return Object.freeze({label,latitude:coarse(latitude),longitude:coarse(longitude)});
 }catch{return DEFAULT_WEATHER_LOCATION;}
}
